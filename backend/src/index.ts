import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './env';

const app = new Hono<{ Bindings: Env }>();

app.use(
  '/api/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  }),
);

// Bonus OVR by card grade (1..8) matching FC Online progression
const GRADE_BONUS: Record<number, number> = {
  1: 0,
  2: 1,
  3: 2,
  4: 4,
  5: 6,
  6: 8,
  7: 10,
  8: 13,
};

const UPGRADE_CHANCE: Record<number, number> = {
  1: 0.95,
  2: 0.85,
  3: 0.72,
  4: 0.58,
  5: 0.42,
  6: 0.28,
  7: 0.16,
};

const SQUAD_SLOTS = ['GK', 'LB', 'CB1', 'CB2', 'RB', 'CDM', 'CM1', 'CM2', 'LW', 'ST', 'RW'] as const;

async function readBody<T extends object>(c: { req: { json: <J>() => Promise<J> } }): Promise<Partial<T>> {
  try {
    const val = await c.req.json<T>();
    return typeof val === 'object' && val !== null ? val : {};
  } catch {
    return {};
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function ensureServerEventsTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS server_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
    )
    .run();
}

async function logServerEvent(db: D1Database, kind: string, message: string): Promise<void> {
  try {
    await ensureServerEventsTable(db);
    await db.prepare('INSERT INTO server_events (kind, message) VALUES (?, ?)').bind(kind, message).run();
  } catch {
    // Non-fatal ticker logging error
  }
}

async function seedStarterSquad(db: D1Database, userId: number): Promise<void> {
  const existing = await db.prepare('SELECT COUNT(*) as cnt FROM user_cards WHERE user_id = ?').bind(userId).first<{ cnt: number }>();
  if ((existing?.cnt ?? 0) > 0) return;

  const allPlayers = await db.prepare('SELECT * FROM players ORDER BY base_ovr DESC').all<{
    id: number;
    position: string;
    base_ovr: number;
  }>();
  const pool = allPlayers.results ?? [];
  if (!pool.length) return;

  const pickedIds = new Set<number>();
  const stmts: D1PreparedStatement[] = [];

  const pickForSlot = (slot: string): number | null => {
    const want =
      slot === 'GK'
        ? ['GK']
        : slot === 'LB' || slot === 'RB'
          ? [slot, 'CB']
          : slot.startsWith('CB')
            ? ['CB', 'CDM']
            : slot === 'CDM'
              ? ['CDM', 'CM']
              : slot.startsWith('CM')
                ? ['CM', 'CAM', 'CDM']
                : slot === 'LW' || slot === 'RW'
                  ? [slot, 'CAM', 'ST']
                  : ['ST', 'CF', 'LW', 'RW'];
    for (const pos of want) {
      const found = pool.find((p) => !pickedIds.has(p.id) && p.position === pos);
      if (found) return found.id;
    }
    const any = pool.find((p) => !pickedIds.has(p.id));
    return any ? any.id : null;
  };

  // Pick balanced starter XI from mid/high OVR pool so users still enjoy buying superstars with their $50M!
  for (const slot of SQUAD_SLOTS) {
    const pid = pickForSlot(slot);
    if (!pid) continue;
    pickedIds.add(pid);
    const p = pool.find((x) => x.id === pid)!;
    stmts.push(
      db
        .prepare('INSERT INTO user_cards (user_id, player_id, grade, ovr, is_in_squad, squad_slot) VALUES (?, ?, 1, ?, 1, ?)')
        .bind(userId, pid, p.base_ovr, slot),
    );
  }

  if (stmts.length) await db.batch(stmts);
}

app.get('/api/health', async (c) => {
  const counts = await c.env.DB.prepare(
    `SELECT
      (SELECT COUNT(*) FROM users) AS usersCount,
      (SELECT COUNT(*) FROM teams) AS teamsCount,
      (SELECT COUNT(*) FROM players) AS playersCount,
      (SELECT COUNT(*) FROM matches) AS matchesCount`,
  ).first();
  return c.json({ ok: true, d1: true, r2: Boolean(c.env.MEDIA_BUCKET), counts });
});

app.get('/api/teams', async (c) => {
  const res = await c.env.DB.prepare('SELECT * FROM teams ORDER BY id ASC').all();
  return c.json({ teams: res.results ?? [] });
});

app.get('/api/players', async (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const pos = (c.req.query('pos') ?? '').trim().toUpperCase();
  const all = await c.env.DB.prepare('SELECT * FROM players ORDER BY base_ovr DESC, price DESC LIMIT 200').all<{
    id: number;
    name: string;
    nation: string;
    club: string;
    position: string;
    base_ovr: number;
    pac: number;
    sho: number;
    pas: number;
    dri: number;
    def: number;
    phy: number;
    price: number;
    audio_url: string | null;
    avatar_url?: string | null;
    glb_url: string;
  }>();
  const filtered = (all.results ?? []).filter((p) => {
    const matchPos = !pos || pos === 'ALL' || p.position === pos;
    const matchQ = !q || p.name.toLowerCase().includes(q) || p.club.toLowerCase().includes(q) || p.nation.toLowerCase().includes(q);
    return matchPos && matchQ;
  });
  return c.json({ players: filtered });
});

app.post('/api/auth/register', async (c) => {
  const body = await readBody<{ username: string; password: string; teamId: number }>(c);
  const username = (body.username ?? '').trim().slice(0, 24);
  const password = body.password ?? '';
  if (username.length < 2 || password.length < 3) {
    return c.json({ error: 'Username >= 2 ký tự và password >= 3 ký tự.' }, 400);
  }
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').bind(username).first();
  if (existing) {
    return c.json({ error: 'Tên tài khoản đã tồn tại.' }, 409);
  }
  const passwordHash = await sha256Hex(`fcron:${username.toLowerCase()}:${password}`);
  const activeTeamId = Number(body.teamId) > 0 ? Number(body.teamId) : 1;

  const insert = await c.env.DB.prepare(
    'INSERT INTO users (username, password_hash, balance, elo, active_team_id) VALUES (?, ?, 50000000, 1000, ?)',
  )
    .bind(username, passwordHash, activeTeamId)
    .run();

  const userId = Number(insert.meta.last_row_id);
  await seedStarterSquad(c.env.DB, userId);

  const user = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?').bind(userId).first();
  return c.json({ user }, 201);
});

app.post('/api/auth/login', async (c) => {
  const body = await readBody<{ username: string; password: string }>(c);
  const username = (body.username ?? '').trim();
  const password = body.password ?? '';
  if (!username || !password) return c.json({ error: 'Thiếu username hoặc password.' }, 400);

  const passwordHash = await sha256Hex(`fcron:${username.toLowerCase()}:${password}`);
  const user = await c.env.DB.prepare(
    'SELECT id, username, password_hash, balance, elo, active_team_id FROM users WHERE LOWER(username) = LOWER(?)',
  )
    .bind(username)
    .first<{ id: number; username: string; password_hash: string; balance: number; elo: number; active_team_id: number }>();

  if (!user || user.password_hash !== passwordHash) {
    return c.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, 401);
  }
  await seedStarterSquad(c.env.DB, user.id);
  const { password_hash: _hidden, ...safeUser } = user;
  return c.json({ user: safeUser });
});

app.get('/api/me', async (c) => {
  const userId = Number(c.req.query('userId'));
  if (!userId) return c.json({ error: 'Missing userId' }, 400);

  const user = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?').bind(userId).first<{
    id: number;
    username: string;
    balance: number;
    elo: number;
    active_team_id: number;
  }>();
  if (!user) return c.json({ error: 'User not found' }, 404);

  const team = await c.env.DB.prepare('SELECT * FROM teams WHERE id = ?').bind(user.active_team_id || 1).first();
  const cards = await c.env.DB.prepare(
    `SELECT uc.id as user_card_id, uc.user_id, uc.player_id, uc.grade, uc.ovr, uc.is_in_squad, uc.squad_slot,
            p.name, p.nation, p.club, p.position, p.base_ovr, p.pac, p.sho, p.pas, p.dri, p.def, p.phy, p.price, p.audio_url, p.glb_url,
            '/r2/avatars/' || p.id || '.png' as avatar_url
     FROM user_cards uc
     JOIN players p ON p.id = uc.player_id
     WHERE uc.user_id = ?
     ORDER BY uc.is_in_squad DESC, uc.ovr DESC`,
  )
    .bind(userId)
    .all();

  return c.json({ user, team, cards: cards.results ?? [] });
});

app.post('/api/me/team', async (c) => {
  const body = await readBody<{ userId: number; teamId: number }>(c);
  if (!body.userId || !body.teamId) return c.json({ error: 'userId and teamId required' }, 400);
  await c.env.DB.prepare('UPDATE users SET active_team_id = ? WHERE id = ?').bind(body.teamId, body.userId).run();
  const team = await c.env.DB.prepare('SELECT * FROM teams WHERE id = ?').bind(body.teamId).first();
  return c.json({ ok: true, team });
});

app.post('/api/players/buy', async (c) => {
  const body = await readBody<{ userId: number; playerId: number }>(c);
  if (!body.userId || !body.playerId) return c.json({ error: 'userId and playerId required' }, 400);

  const user = await c.env.DB.prepare('SELECT id, balance FROM users WHERE id = ?').bind(body.userId).first<{ id: number; balance: number }>();
  const player = await c.env.DB.prepare('SELECT id, name, base_ovr, price FROM players WHERE id = ?')
    .bind(body.playerId)
    .first<{ id: number; name: string; base_ovr: number; price: number }>();

  if (!user || !player) return c.json({ error: 'User or player not found' }, 404);
  if (user.balance < player.price) return c.json({ error: `Không đủ tiền! Cần $${player.price.toLocaleString()}.` }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').bind(player.price, user.id),
    c.env.DB.prepare('INSERT INTO user_cards (user_id, player_id, grade, ovr, is_in_squad, squad_slot) VALUES (?, ?, 1, ?, 0, NULL)').bind(
      user.id,
      player.id,
      player.base_ovr,
    ),
  ]);

  const updatedUser = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?').bind(user.id).first<{ id: number; username: string; balance: number; elo: number; active_team_id: number }>();
  if (updatedUser && player.price >= 5_000_000) {
    await logServerEvent(
      c.env.DB,
      'transfer',
      `💰 ${updatedUser.username} vừa chiêu mộ ${player.name} với giá $${player.price.toLocaleString('en-US')}`,
    );
  }
  return c.json({ ok: true, user: updatedUser, bought: player.name });
});

app.post('/api/squad/assign', async (c) => {
  const body = await readBody<{ userId: number; userCardId: number; squadSlot: string }>(c);
  if (!body.userId || !body.userCardId || !body.squadSlot) return c.json({ error: 'Missing fields' }, 400);
  if (!SQUAD_SLOTS.includes(body.squadSlot as (typeof SQUAD_SLOTS)[number])) {
    return c.json({ error: 'Invalid squad slot' }, 400);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE user_cards SET is_in_squad = 0, squad_slot = NULL WHERE user_id = ? AND squad_slot = ?').bind(
      body.userId,
      body.squadSlot,
    ),
    c.env.DB.prepare('UPDATE user_cards SET is_in_squad = 1, squad_slot = ? WHERE id = ? AND user_id = ?').bind(
      body.squadSlot,
      body.userCardId,
      body.userId,
    ),
  ]);
  return c.json({ ok: true });
});

app.post('/api/packs/open', async (c) => {
  const body = await readBody<{ userId: number; packId: 'standard' | 'toty' | 'superstar' }>(c);
  if (!body.userId) return c.json({ error: 'userId required' }, 400);

  const packs: Record<string, { name: string; price: number; minOvr: number }> = {
    standard: { name: 'Gói 84+ Khởi Đầu', price: 3_000_000, minOvr: 84 },
    toty: { name: 'Gói 87+ TOTY / 25TS', price: 10_000_000, minOvr: 87 },
    superstar: { name: 'Gói 89+ Siêu Sao', price: 22_000_000, minOvr: 89 },
  };
  const pack = packs[body.packId ?? 'standard'] ?? packs.standard;

  const user = await c.env.DB.prepare('SELECT id, username, balance FROM users WHERE id = ?')
    .bind(body.userId)
    .first<{ id: number; username: string; balance: number }>();
  if (!user) return c.json({ error: 'User not found' }, 404);
  if (user.balance < pack.price) {
    return c.json({ error: `Không đủ tiền! Cần $${pack.price.toLocaleString('en-US')} để mở ${pack.name}.` }, 400);
  }

  const poolRes = await c.env.DB.prepare('SELECT * FROM players WHERE base_ovr >= ?')
    .bind(pack.minOvr)
    .all<{
      id: number;
      name: string;
      nation: string;
      club: string;
      position: string;
      base_ovr: number;
      pac: number;
      sho: number;
      pas: number;
      dri: number;
      def: number;
      phy: number;
      price: number;
      audio_url: string | null;
      glb_url: string;
    }>();
  const pool = poolRes.results ?? [];
  if (!pool.length) return c.json({ error: 'No players available in pack pool' }, 500);

  const picked = pool[Math.floor(Math.random() * pool.length)];
  const insertCard = await c.env.DB.prepare(
    'INSERT INTO user_cards (user_id, player_id, grade, ovr, is_in_squad, squad_slot) VALUES (?, ?, 1, ?, 0, NULL)',
  )
    .bind(user.id, picked.id, picked.base_ovr)
    .run();

  await c.env.DB.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').bind(pack.price, user.id).run();
  const updatedUser = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?')
    .bind(user.id)
    .first();

  if (picked.base_ovr >= 89) {
    await logServerEvent(
      c.env.DB,
      'pack',
      `🎁 ${user.username} vừa mở ${pack.name} trúng siêu sao ${picked.name} (OVR ${picked.base_ovr})!`,
    );
  }

  return c.json({
    ok: true,
    packName: pack.name,
    user: updatedUser,
    card: {
      user_card_id: Number(insertCard.meta.last_row_id),
      user_id: user.id,
      player_id: picked.id,
      grade: 1,
      ovr: picked.base_ovr,
      is_in_squad: 0,
      squad_slot: null,
      ...picked,
      avatar_url: `/r2/avatars/${picked.id}.png`,
    },
  });
});

app.post('/api/cards/upgrade', async (c) => {
  const body = await readBody<{ userId: number; userCardId: number; fodderCardIds?: number[] }>(c);
  if (!body.userId || !body.userCardId) return c.json({ error: 'Missing fields' }, 400);

  const card = await c.env.DB.prepare(
    `SELECT uc.id, uc.user_id, uc.grade, p.base_ovr, p.price, p.name
     FROM user_cards uc JOIN players p ON p.id = uc.player_id
     WHERE uc.id = ? AND uc.user_id = ?`,
  )
    .bind(body.userCardId, body.userId)
    .first<{ id: number; user_id: number; grade: number; base_ovr: number; price: number; name: string }>();

  const user = await c.env.DB.prepare('SELECT id, balance FROM users WHERE id = ?').bind(body.userId).first<{ id: number; balance: number }>();
  if (!card || !user) return c.json({ error: 'Card or user not found' }, 404);
  if (card.grade >= 8) return c.json({ error: 'Thẻ đã đạt cấp tối đa (+8)!' }, 400);

  const fodderIds = Array.isArray(body.fodderCardIds)
    ? body.fodderCardIds.filter((id) => Number.isInteger(id) && id > 0 && id !== card.id).slice(0, 5)
    : [];

  let fodderBonus = 0;
  const validFodderIds: number[] = [];
  if (fodderIds.length > 0) {
    const placeholders = fodderIds.map(() => '?').join(',');
    const fRows = await c.env.DB.prepare(
      `SELECT id, ovr FROM user_cards WHERE user_id = ? AND is_in_squad = 0 AND id IN (${placeholders})`,
    )
      .bind(body.userId, ...fodderIds)
      .all<{ id: number; ovr: number }>();
    for (const fr of fRows.results ?? []) {
      validFodderIds.push(fr.id);
      fodderBonus += fr.ovr >= 86 ? 0.12 : 0.07;
    }
  }

  const cost = Math.round(Math.max(250_000, card.price * 0.08 * card.grade));
  if (user.balance < cost) return c.json({ error: `Cần $${cost.toLocaleString()} để ép thẻ +${card.grade + 1}.` }, 400);

  const baseChance = UPGRADE_CHANCE[card.grade] ?? 0.15;
  const chance = Math.min(0.98, baseChance + fodderBonus);
  const success = Math.random() <= chance;
  const nextGrade = success ? card.grade + 1 : Math.max(1, card.grade - (card.grade >= 5 ? 1 : 0));
  const nextOvr = card.base_ovr + (GRADE_BONUS[nextGrade] ?? 0);

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').bind(cost, user.id),
    c.env.DB.prepare('UPDATE user_cards SET grade = ?, ovr = ? WHERE id = ?').bind(nextGrade, nextOvr, card.id),
  ];
  for (const fid of validFodderIds) {
    stmts.push(c.env.DB.prepare('DELETE FROM user_cards WHERE id = ? AND user_id = ?').bind(fid, user.id));
  }
  await c.env.DB.batch(stmts);

  const updatedUser = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?').bind(user.id).first<{ id: number; username: string; balance: number; elo: number; active_team_id: number }>();
  if (success && nextGrade >= 5 && updatedUser) {
    await logServerEvent(
      c.env.DB,
      'upgrade',
      `🔥 ${updatedUser.username} vừa đập thành công ${card.name} +${nextGrade} (OVR ${nextOvr})!`,
    );
  }
  return c.json({ ok: true, success, nextGrade, nextOvr, cost, chance, user: updatedUser, playerName: card.name });
});

app.get('/api/market', async (c) => {
  const listings = await c.env.DB.prepare(
    `SELECT ml.id as listing_id, ml.seller_id, ml.user_card_id, ml.price, ml.status,
            u.username as seller_name, uc.grade, uc.ovr,
            p.id as player_id, p.name, p.nation, p.club, p.position, p.base_ovr
     FROM market_listings ml
     JOIN users u ON u.id = ml.seller_id
     JOIN user_cards uc ON uc.id = ml.user_card_id
     JOIN players p ON p.id = uc.player_id
     WHERE ml.status = 'active'
     ORDER BY ml.id DESC`,
  ).all();
  return c.json({ listings: listings.results ?? [] });
});

app.post('/api/market/list', async (c) => {
  const body = await readBody<{ userId: number; userCardId: number; price: number }>(c);
  const price = Math.round(Number(body.price));
  if (!body.userId || !body.userCardId || price < 100_000) {
    return c.json({ error: 'Giá bán tối thiểu là $100,000.' }, 400);
  }
  const card = await c.env.DB.prepare('SELECT id, is_in_squad FROM user_cards WHERE id = ? AND user_id = ?')
    .bind(body.userCardId, body.userId)
    .first<{ id: number; is_in_squad: number }>();
  if (!card) return c.json({ error: 'Card not found' }, 404);
  if (card.is_in_squad === 1) return c.json({ error: 'Hãy rút cầu thủ khỏi đội hình chính trước khi rao bán!' }, 400);

  const existing = await c.env.DB.prepare("SELECT id FROM market_listings WHERE user_card_id = ? AND status = 'active'").bind(card.id).first();
  if (existing) return c.json({ error: 'Thẻ này đang được rao bán rồi.' }, 409);

  const stmt = await c.env.DB.prepare("INSERT INTO market_listings (seller_id, user_card_id, price, status) VALUES (?, ?, ?, 'active')")
    .bind(body.userId, card.id, price)
    .run();
  return c.json({ ok: true, listingId: stmt.meta.last_row_id });
});

app.post('/api/market/buy', async (c) => {
  const body = await readBody<{ buyerId: number; listingId: number }>(c);
  if (!body.buyerId || !body.listingId) return c.json({ error: 'Missing buyerId or listingId' }, 400);

  const listing = await c.env.DB.prepare("SELECT * FROM market_listings WHERE id = ? AND status = 'active'")
    .bind(body.listingId)
    .first<{ id: number; seller_id: number; user_card_id: number; price: number }>();
  if (!listing) return c.json({ error: 'Món hàng đã được mua hoặc không tồn tại.' }, 404);
  if (listing.seller_id === body.buyerId) return c.json({ error: 'Không thể tự mua thẻ của chính mình.' }, 400);

  const buyer = await c.env.DB.prepare('SELECT id, balance FROM users WHERE id = ?').bind(body.buyerId).first<{ id: number; balance: number }>();
  if (!buyer || buyer.balance < listing.price) return c.json({ error: 'Số dư $ không đủ.' }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').bind(listing.price, buyer.id),
    c.env.DB.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').bind(listing.price, listing.seller_id),
    c.env.DB.prepare('UPDATE user_cards SET user_id = ?, is_in_squad = 0, squad_slot = NULL WHERE id = ?').bind(buyer.id, listing.user_card_id),
    c.env.DB.prepare("UPDATE market_listings SET status = 'sold' WHERE id = ?").bind(listing.id),
  ]);

  const updatedBuyer = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?').bind(buyer.id).first();
  return c.json({ ok: true, user: updatedBuyer });
});

app.post('/api/matches', async (c) => {
  const body = await readBody<{
    homeUserId: number;
    awayUserId: number;
    homeScore: number;
    awayScore: number;
    mode: '3d' | 'glxh';
  }>(c);

  const homeUserId = Number(body.homeUserId);
  if (!homeUserId) return c.json({ error: 'homeUserId required' }, 400);
  const mode = body.mode === 'glxh' ? 'glxh' : '3d';

  const homeUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(homeUserId).first<{
    id: number;
    username: string;
    balance: number;
    elo: number;
  }>();
  if (!homeUser) return c.json({ error: 'Home user not found' }, 404);

  let awayUserId = Number(body.awayUserId) || 0;
  if (!awayUserId || awayUserId === homeUserId) {
    const rival = await c.env.DB.prepare('SELECT id FROM users WHERE id != ? ORDER BY RANDOM() LIMIT 1').bind(homeUserId).first<{ id: number }>();
    awayUserId = rival?.id ?? homeUserId;
  }

  let homeScore = Math.max(0, Math.min(20, Math.trunc(Number(body.homeScore) || 0)));
  let awayScore = Math.max(0, Math.min(20, Math.trunc(Number(body.awayScore) || 0)));

  if (mode === 'glxh') {
    const homeAvg = await c.env.DB.prepare('SELECT COALESCE(AVG(ovr), 80) as avg_ovr FROM user_cards WHERE user_id = ? AND is_in_squad = 1')
      .bind(homeUserId)
      .first<{ avg_ovr: number }>();
    const awayAvg = await c.env.DB.prepare('SELECT COALESCE(AVG(ovr), 80) as avg_ovr FROM user_cards WHERE user_id = ? AND is_in_squad = 1')
      .bind(awayUserId)
      .first<{ avg_ovr: number }>();
    const diff = ((homeAvg?.avg_ovr ?? 80) - (awayAvg?.avg_ovr ?? 80)) * 0.06;
    homeScore = Math.max(0, Math.round(Math.random() * 2.4 + Math.max(0, diff) + 0.4));
    awayScore = Math.max(0, Math.round(Math.random() * 2.1 + Math.max(0, -diff) + 0.2));
  }

  const eloDelta = homeScore > awayScore ? 28 : homeScore === awayScore ? 5 : -15;
  const prizeUsd = homeScore > awayScore ? 2_500_000 : homeScore === awayScore ? 1_000_000 : 400_000;
  const nextElo = Math.max(600, homeUser.elo + eloDelta);

  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO matches (home_user_id, away_user_id, home_score, away_score, mode) VALUES (?, ?, ?, ?, ?)').bind(
      homeUserId,
      awayUserId,
      homeScore,
      awayScore,
      mode,
    ),
    c.env.DB.prepare('UPDATE users SET balance = balance + ?, elo = ? WHERE id = ?').bind(prizeUsd, nextElo, homeUserId),
  ]);

  const updatedUser = await c.env.DB.prepare('SELECT id, username, balance, elo, active_team_id FROM users WHERE id = ?').bind(homeUserId).first<{ id: number; username: string; balance: number; elo: number; active_team_id: number }>();
  const awayUser = await c.env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(awayUserId).first<{ username: string }>();
  await logServerEvent(
    c.env.DB,
    'match',
    `⚽ ${homeUser.username} ${homeScore}–${awayScore} ${awayUser?.username ?? 'AI Pro'} tại ${mode === 'glxh' ? 'GLXH' : 'Đấu 3D'}`,
  );
  return c.json({
    ok: true,
    match: { homeScore, awayScore, mode, prizeUsd, eloDelta },
    user: updatedUser,
  });
});

app.get('/api/events/recent', async (c) => {
  await ensureServerEventsTable(c.env.DB);
  const res = await c.env.DB.prepare(
    'SELECT id, kind, message, created_at FROM server_events ORDER BY id DESC LIMIT 20',
  ).all<{ id: number; kind: string; message: string; created_at: string }>();
  const events = res.results ?? [];
  if (events.length === 0) {
    return c.json({
      events: [
        { id: 1, kind: 'system', message: '🏟️ Chào mừng đến với FC RON ONLINE — Dark Stadium Broadcast!', created_at: '' },
        { id: 2, kind: 'upgrade', message: '🔥 Ép thẻ lên +5..+8 để mở khóa ánh kim Holographic & vinh danh toàn server!', created_at: '' },
        { id: 3, kind: 'match', message: '⚽ Đá Trận 3D & GLXH để nhận tới $2,500,000 cùng điểm Elo leo Rank Siêu Sao!', created_at: '' },
      ],
    });
  }
  return c.json({ events });
});

app.get('/api/leaderboard', async (c) => {
  const users = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.balance, u.elo, t.name as team_name, t.code as team_code
     FROM users u LEFT JOIN teams t ON t.id = u.active_team_id
     ORDER BY u.elo DESC, u.balance DESC LIMIT 20`,
  ).all();

  const matches = await c.env.DB.prepare(
    `SELECT m.*, hu.username as home_name, au.username as away_name
     FROM matches m
     LEFT JOIN users hu ON hu.id = m.home_user_id
     LEFT JOIN users au ON au.id = m.away_user_id
     ORDER BY m.created_at DESC LIMIT 15`,
  ).all();

  return c.json({ users: users.results ?? [], matches: matches.results ?? [] });
});

// Return exact R2 audio manifest for the 2 teams + 22 active match players + shared SFX/BLV clips
app.post('/api/audio/manifest', async (c) => {
  const body = await readBody<{ playerIds: number[]; homeTeamId: number; awayTeamId: number }>(c);
  const r2Base = (c.env.R2_PUBLIC_URL ?? '/r2').replace(/\/$/, '');
  const audioBase = `${r2Base}/audio`;

  const fileMap: Record<string, string> = {
    // 9 shared SFX
    crowd_ambient: `${audioBase}/sfx/crowd_ambient.mp3`,
    crowd_buildup: `${audioBase}/sfx/crowd_buildup.mp3`,
    crowd_goal: `${audioBase}/sfx/crowd_goal.mp3`,
    crowd_miss: `${audioBase}/sfx/crowd_miss.mp3`,
    crowd_boo: `${audioBase}/sfx/crowd_boo.mp3`,
    crowd_roar_short: `${audioBase}/sfx/crowd_roar_short.mp3`,
    whistle_start: `${audioBase}/sfx/whistle_start.mp3`,
    whistle_foul: `${audioBase}/sfx/whistle_foul.mp3`,
    whistle_end: `${audioBase}/sfx/whistle_end.mp3`,
    // Intro 4 nhịp đầu trận
    intro_1: `${audioBase}/intro/intro_1.mp3`,
    intro_2: `${audioBase}/intro/intro_2.mp3`,
    intro_3: `${audioBase}/intro/intro_3.mp3`,
    intro_4: `${audioBase}/intro/intro_4.mp3`,
    // BLV 1 clips (Shuffle Bag + Context)
    blv1_pass_1: `${audioBase}/blv1/pass_1.mp3`,
    blv1_pass_2: `${audioBase}/blv1/pass_2.mp3`,
    blv1_pass_3: `${audioBase}/blv1/pass_3.mp3`,
    blv1_pass_4: `${audioBase}/blv1/pass_4.mp3`,
    blv1_pass_5: `${audioBase}/blv1/pass_5.mp3`,
    blv1_shoot_1: `${audioBase}/blv1/shoot_1.mp3`,
    blv1_shoot_2: `${audioBase}/blv1/shoot_2.mp3`,
    blv1_shoot_3: `${audioBase}/blv1/shoot_3.mp3`,
    blv1_shoot_4: `${audioBase}/blv1/shoot_4.mp3`,
    blv1_goal_1: `${audioBase}/blv1/goal_1.mp3`,
    blv1_goal_2: `${audioBase}/blv1/goal_2.mp3`,
    blv1_goal_3: `${audioBase}/blv1/goal_3.mp3`,
    blv1_goal_4: `${audioBase}/blv1/goal_4.mp3`,
    blv1_goal_5: `${audioBase}/blv1/goal_5.mp3`,
    blv1_brace: `${audioBase}/blv1/brace.mp3`,
    blv1_hattrick: `${audioBase}/blv1/hattrick.mp3`,
    blv1_late_winner: `${audioBase}/blv1/late_winner.mp3`,
    blv1_equalizer: `${audioBase}/blv1/equalizer.mp3`,
    blv1_save_1: `${audioBase}/blv1/save_1.mp3`,
    blv1_save_2: `${audioBase}/blv1/save_2.mp3`,
    blv1_save_3: `${audioBase}/blv1/save_3.mp3`,
    blv1_tackle_1: `${audioBase}/blv1/tackle_1.mp3`,
    blv1_tackle_2: `${audioBase}/blv1/tackle_2.mp3`,
    pa_goal_for: `${audioBase}/blv1/pa_goal_for.mp3`,
    // BLV 2 clips (Shuffle Bag + GK Hero)
    blv2_after_goal_1: `${audioBase}/blv2/after_goal_1.mp3`,
    blv2_after_goal_2: `${audioBase}/blv2/after_goal_2.mp3`,
    blv2_after_goal_3: `${audioBase}/blv2/after_goal_3.mp3`,
    blv2_after_miss_1: `${audioBase}/blv2/after_miss_1.mp3`,
    blv2_after_miss_2: `${audioBase}/blv2/after_miss_2.mp3`,
    blv2_after_miss_3: `${audioBase}/blv2/after_miss_3.mp3`,
    blv2_late_trailing: `${audioBase}/blv2/late_trailing.mp3`,
    blv2_midfield_1: `${audioBase}/blv2/midfield_1.mp3`,
    blv2_midfield_2: `${audioBase}/blv2/midfield_2.mp3`,
    blv2_gk_hero: `${audioBase}/blv2/gk_hero.mp3`,
  };

  if (body.homeTeamId) {
    const ht = await c.env.DB.prepare('SELECT chant_url FROM teams WHERE id = ?').bind(body.homeTeamId).first<{ chant_url: string | null }>();
    if (ht?.chant_url) fileMap.chant_home = ht.chant_url;
  }
  if (body.awayTeamId) {
    const at = await c.env.DB.prepare('SELECT chant_url FROM teams WHERE id = ?').bind(body.awayTeamId).first<{ chant_url: string | null }>();
    if (at?.chant_url) fileMap.chant_away = at.chant_url;
  }

  const ids = Array.isArray(body.playerIds)
    ? body.playerIds.slice(0, 22).filter((n) => Number.isInteger(n) && n > 0)
    : [];
  if (ids.length > 0) {
    const placeholders = ids.map(() => '?').join(',');
    const rows = await c.env.DB.prepare(`SELECT id, audio_url FROM players WHERE id IN (${placeholders})`)
      .bind(...ids)
      .all<{ id: number; audio_url: string | null }>();
    for (const row of rows.results ?? []) {
      if (row.audio_url) {
        const baseNoExt = row.audio_url.replace(/\.mp3$/i, '');
        const slug = baseNoExt.split('/').pop() || String(row.id);
        const playerPrefix = `${audioBase}/players/player_${slug}`;
        fileMap[`player_${row.id}`] = `${playerPrefix}_excited.mp3`;
        fileMap[`player_${row.id}_calm`] = `${playerPrefix}_calm.mp3`;
        fileMap[`player_${row.id}_excited`] = `${playerPrefix}_excited.mp3`;
        fileMap[`player_${row.id}_scream`] = `${playerPrefix}_scream.mp3`;
      }
    }
  }

  return c.json({ fileMap });
});

// Serve static MP3 / GLB media from Cloudflare R2 bucket (`fc-ron-media`)
app.get('/r2/*', async (c) => {
  const key = c.req.path.replace(/^\/r2\//, '');
  if (!c.env.MEDIA_BUCKET || !key) return c.notFound();
  const obj = await c.env.MEDIA_BUCKET.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Access-Control-Allow-Origin', '*');
  if (!headers.get('Cache-Control')) headers.set('Cache-Control', 'public, max-age=31536000');
  if (!headers.get('Content-Type') && key.endsWith('.mp3')) headers.set('Content-Type', 'audio/mpeg');
  if (!headers.get('Content-Type') && key.endsWith('.png')) headers.set('Content-Type', 'image/png');
  if (!headers.get('Content-Type') && (key.endsWith('.jpg') || key.endsWith('.jpeg'))) headers.set('Content-Type', 'image/jpeg');
  if (!headers.get('Content-Type') && key.endsWith('.webp')) headers.set('Content-Type', 'image/webp');
  if (!headers.get('Content-Type') && key.endsWith('.json')) headers.set('Content-Type', 'application/json; charset=utf-8');
  if (!headers.get('Content-Type') && key.endsWith('.glb')) headers.set('Content-Type', 'model/gltf-binary');
  return new Response(obj.body, { headers });
});

export default app;
