/**
 * Script import dữ liệu cầu thủ chuẩn EAFC26-DataHub (CSV) vào bảng `players` của Cloudflare D1.
 * Cách dùng:
 *   npx tsx scripts/import-eafc26.ts data/eafc26_sample.csv --local
 *   npx tsx scripts/import-eafc26.ts path/to/EAFC26.csv --remote
 *   npx tsx scripts/import-eafc26.ts data/eafc26_sample.csv --sql-only
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function sqlStr(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function clampStat(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.min(99, Math.round(n))) : fallback;
}

function estimatePrice(ovr: number, explicitPrice?: string): number {
  const p = Number(String(explicitPrice ?? '').replace(/[^0-9.]/g, ''));
  if (Number.isFinite(p) && p > 0) return Math.round(p);
  return Math.round(500_000 * Math.pow(1.22, Math.max(0, ovr - 70)));
}

function pickCol(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== '') return row[k];
  }
  return '';
}

function main() {
  const args = process.argv.slice(2);
  const csvArg = args.find((a) => !a.startsWith('--')) ?? 'data/eafc26_sample.csv';
  const mode = args.includes('--remote') ? '--remote' : args.includes('--sql-only') ? '--sql-only' : '--local';
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const maxRows = limitArg ? Number(limitArg.split('=')[1]) : 500;

  const csvPath = resolve(process.cwd(), csvArg);
  const raw = readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    console.error('CSV must contain header + at least 1 player row.');
    process.exit(1);
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const inserts: string[] = [];

  for (let i = 1; i < lines.length && inserts.length < maxRows; i++) {
    const cols = parseCsvLine(lines[i]);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? '';
    });

    const name = pickCol(rec, ['name', 'player_name', 'short_name', 'long_name']);
    if (!name) continue;
    const nation = pickCol(rec, ['nation', 'nationality_name', 'nationality']) || 'International';
    const club = pickCol(rec, ['club', 'club_name', 'team']) || 'Free Agent';
    const posRaw = pickCol(rec, ['position', 'player_positions', 'pos']) || 'CM';
    const position = posRaw.split(/[,/\s]+/)[0].toUpperCase().slice(0, 4) || 'CM';

    const baseOvr = clampStat(pickCol(rec, ['ovr', 'base_ovr', 'overall', 'overall_rating']), 75);
    const pac = clampStat(pickCol(rec, ['pac', 'pace', 'goalkeeping_speed']), 72);
    const sho = clampStat(pickCol(rec, ['sho', 'shooting', 'goalkeeping_kicking']), 70);
    const pas = clampStat(pickCol(rec, ['pas', 'passing', 'goalkeeping_positioning']), 72);
    const dri = clampStat(pickCol(rec, ['dri', 'dribbling', 'goalkeeping_reflexes']), 74);
    const def = clampStat(pickCol(rec, ['def', 'defending', 'goalkeeping_diving']), 60);
    const phy = clampStat(pickCol(rec, ['phy', 'physic', 'physical', 'goalkeeping_handling']), 72);
    const price = estimatePrice(baseOvr, pickCol(rec, ['price', 'value_eur', 'value_usd']));
    const slug = slugify(name);
    const audioUrl = pickCol(rec, ['audio_url']) || `/r2/audio/players/${slug}.mp3`;
    const glbUrl = pickCol(rec, ['glb_url']) || '/assets/player.glb';

    inserts.push(
      `INSERT INTO players (name, nation, club, position, base_ovr, pac, sho, pas, dri, def, phy, price, audio_url, glb_url) ` +
        `VALUES (${sqlStr(name)}, ${sqlStr(nation)}, ${sqlStr(club)}, ${sqlStr(position)}, ${baseOvr}, ${pac}, ${sho}, ${pas}, ${dri}, ${def}, ${phy}, ${price}, ${sqlStr(audioUrl)}, ${sqlStr(glbUrl)});`,
    );
  }

  const outSqlPath = resolve(process.cwd(), 'data/import_players.generated.sql');
  writeFileSync(outSqlPath, inserts.join('\n') + '\n', 'utf8');
  console.log(`Generated ${inserts.length} player INSERT statements -> ${outSqlPath}`);

  if (mode !== '--sql-only') {
    console.log(`Executing into Cloudflare D1 (${mode})...`);
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'fc-ron-d1', mode, `--file=${outSqlPath}`], {
      stdio: 'inherit',
    });
  }
}

main();
