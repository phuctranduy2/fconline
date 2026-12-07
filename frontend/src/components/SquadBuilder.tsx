import { useMemo, useState } from 'react';
import { Flame, Shield, Sparkles } from 'lucide-react';
import type { UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';
import { getCardFrame, getPositionColor, PlayerSilhouette, PremiumPlayerCard } from './PremiumPlayerCard';

interface SquadBuilderProps {
  startingXI: Map<string, UserCard>;
  cards: UserCard[];
  selectedSlot: string;
  onSelectSlot: (slot: string) => void;
  onAssignSlot: (userCardId: number, slot: string) => void;
  onOpenUpgrade: (card: UserCard) => void;
  onListMarket: (card: UserCard) => void;
}

type FormationId = '4-3-3' | '4-2-3-1' | '4-4-2';

interface SlotPos {
  slot: string;
  label: string;
  x: number;
  y: number;
}

const FORMATIONS: Record<FormationId, SlotPos[]> = {
  '4-3-3': [
    { slot: 'LW', label: 'LW', x: 18, y: 17 },
    { slot: 'ST', label: 'ST', x: 50, y: 12 },
    { slot: 'RW', label: 'RW', x: 82, y: 17 },
    { slot: 'CM1', label: 'CM', x: 26, y: 40 },
    { slot: 'CM2', label: 'CM', x: 74, y: 40 },
    { slot: 'CDM', label: 'CDM', x: 50, y: 52 },
    { slot: 'LB', label: 'LB', x: 14, y: 71 },
    { slot: 'CB1', label: 'CB', x: 38, y: 74 },
    { slot: 'CB2', label: 'CB', x: 62, y: 74 },
    { slot: 'RB', label: 'RB', x: 86, y: 71 },
    { slot: 'GK', label: 'GK', x: 50, y: 90 },
  ],
  '4-2-3-1': [
    { slot: 'ST', label: 'ST', x: 50, y: 12 },
    { slot: 'LW', label: 'LAM', x: 19, y: 30 },
    { slot: 'CM1', label: 'CAM', x: 50, y: 30 },
    { slot: 'RW', label: 'RAM', x: 81, y: 30 },
    { slot: 'CDM', label: 'CDM', x: 36, y: 50 },
    { slot: 'CM2', label: 'CDM', x: 64, y: 50 },
    { slot: 'LB', label: 'LB', x: 14, y: 71 },
    { slot: 'CB1', label: 'CB', x: 38, y: 74 },
    { slot: 'CB2', label: 'CB', x: 62, y: 74 },
    { slot: 'RB', label: 'RB', x: 86, y: 71 },
    { slot: 'GK', label: 'GK', x: 50, y: 90 },
  ],
  '4-4-2': [
    { slot: 'ST', label: 'ST', x: 37, y: 14 },
    { slot: 'RW', label: 'ST', x: 63, y: 14 },
    { slot: 'LW', label: 'LM', x: 15, y: 40 },
    { slot: 'CM1', label: 'CM', x: 38, y: 44 },
    { slot: 'CDM', label: 'CM', x: 62, y: 44 },
    { slot: 'CM2', label: 'RM', x: 85, y: 40 },
    { slot: 'LB', label: 'LB', x: 14, y: 71 },
    { slot: 'CB1', label: 'CB', x: 38, y: 74 },
    { slot: 'CB2', label: 'CB', x: 62, y: 74 },
    { slot: 'RB', label: 'RB', x: 86, y: 71 },
    { slot: 'GK', label: 'GK', x: 50, y: 90 },
  ],
};

const ADJACENT_LINKS: Array<[string, string]> = [
  ['LW', 'ST'], ['ST', 'RW'],
  ['LW', 'CM1'], ['ST', 'CM1'], ['ST', 'CM2'], ['RW', 'CM2'],
  ['CM1', 'CDM'], ['CM2', 'CDM'], ['CM1', 'CM2'],
  ['LB', 'CB1'], ['CB1', 'CB2'], ['CB2', 'RB'],
  ['CB1', 'GK'], ['CB2', 'GK'],
];

function MiniShieldNode({
  node,
  card,
  active,
  onClick,
}: {
  node: SlotPos;
  card?: UserCard;
  active: boolean;
  onClick: () => void;
}) {
  const [imgErr, setImgErr] = useState(false);
  const posColor = getPositionColor(node.label);
  const avatarSrc = card ? card.avatar_url || `/r2/avatars/${card.player_id}.png` : null;
  const frameSrc = card ? getCardFrame(card).src : '/assets/cards/card_hero.png';

  return (
    <button
      type="button"
      onMouseEnter={() => lobbyAudio.playHover()}
      onClick={onClick}
      style={{
        left: `${node.x}%`,
        top: `${node.y}%`,
        filter: active
          ? 'drop-shadow(0 0 14px rgba(200,255,0,0.9))'
          : 'drop-shadow(0 6px 10px rgba(0,0,0,0.8))',
      }}
      className={`absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-150 ${
        active ? 'z-30 scale-115' : 'z-10 hover:z-20 hover:scale-105'
      }`}
    >
      <div className="relative h-[96px] w-[70px]">
        {/* Official FUT Card Frame PNG */}
        <img
          src={frameSrc}
          alt={node.slot}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
        />

        {/* Top-Left OVR */}
        <span className="absolute top-[16%] left-[15%] z-20 font-display text-sm leading-none font-black text-[#FFF7D6] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
          {card?.ovr ?? '--'}
        </span>

        {/* Top-Right Grade */}
        {card && (
          <span
            className={`absolute top-[16%] right-[14%] z-20 rounded px-1 text-[7.5px] font-black shadow ${
              card.grade >= 8
                ? 'bg-[#F5C518] text-[#070B14]'
                : card.grade >= 5
                  ? 'bg-slate-200 text-[#070B14]'
                  : 'bg-slate-700 text-white'
            }`}
          >
            +{card.grade}
          </span>
        )}

        {/* Center Cutout PNG or Silhouette */}
        <div
          className="absolute top-[18%] right-[13%] z-10 h-[44%] w-[62%] overflow-hidden"
          style={{
            WebkitMaskImage: 'linear-gradient(to bottom, black 78%, transparent 100%)',
            maskImage: 'linear-gradient(to bottom, black 78%, transparent 100%)',
          }}
        >
          {avatarSrc && !imgErr ? (
            <img
              src={avatarSrc}
              alt={card?.name ?? node.slot}
              onError={() => setImgErr(true)}
              className="h-full w-full object-contain object-bottom"
            />
          ) : (
            <PlayerSilhouette />
          )}
        </div>

        {/* Bottom Name + Position Color Bar */}
        <div className="absolute inset-x-[12%] bottom-[11%] z-20 text-center">
          <div className="truncate font-display text-[10px] leading-tight font-black text-white uppercase drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
            {card ? card.name.split(' ').slice(-1)[0] : 'Trống'}
          </div>
          <div
            className="mx-auto mt-0.5 w-8 rounded-sm text-[7.5px] leading-tight font-black text-[#070B14]"
            style={{ backgroundColor: posColor }}
          >
            {node.label}
          </div>
        </div>
      </div>
    </button>
  );
}

export function SquadBuilder({
  startingXI,
  cards,
  selectedSlot,
  onSelectSlot,
  onAssignSlot,
  onOpenUpgrade,
  onListMarket,
}: SquadBuilderProps) {
  const [formation, setFormation] = useState<FormationId>('4-3-3');
  const nodes = FORMATIONS[formation];

  const posMap = useMemo(() => {
    const m = new Map<string, SlotPos>();
    nodes.forEach((p) => m.set(p.slot, p));
    return m;
  }, [nodes]);

  const chemistryLinks = useMemo(() => {
    const out: Array<{ x1: number; y1: number; x2: number; y2: number; strong: boolean }> = [];
    for (const [a, b] of ADJACENT_LINKS) {
      const ca = startingXI.get(a);
      const cb = startingXI.get(b);
      if (!ca || !cb) continue;
      const sameClub = ca.club && cb.club && ca.club === cb.club;
      const sameNation = ca.nation && cb.nation && ca.nation === cb.nation;
      if (!sameClub && !sameNation) continue;
      const pa = posMap.get(a);
      const pb = posMap.get(b);
      if (!pa || !pb) continue;
      out.push({ x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, strong: Boolean(sameClub) });
    }
    return out;
  }, [startingXI, posMap]);

  const activeTeamColors = useMemo(() => {
    const counts = new Map<string, number>();
    startingXI.forEach((c) => {
      if (c.club) counts.set(c.club, (counts.get(c.club) ?? 0) + 1);
    });
    return Array.from(counts.entries())
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1]);
  }, [startingXI]);

  const totalSalary = useMemo(() => {
    let sum = 0;
    startingXI.forEach((c) => {
      sum += Math.min(31, Math.max(20, Math.round(c.ovr - 61)));
    });
    return sum;
  }, [startingXI]);
  const salaryCap = 310;
  const overCap = totalSalary > salaryCap;

  const selectedCard = startingXI.get(selectedSlot) ?? cards[0] ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Full Night Stadium Tactical Pitch with 11 Mini Shield Cards */}
      <div className="fco-glass rounded-2xl p-5 lg:col-span-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-display flex items-center gap-2 text-2xl font-black tracking-wide text-[#C8FF00] uppercase">
              <Shield className="h-5 w-5" /> SÂN CHIẾN THUẬT
            </h2>
            <div className="ml-2 flex items-center gap-1">
              {(['4-3-3', '4-2-3-1', '4-4-2'] as FormationId[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    lobbyAudio.playClick();
                    setFormation(f);
                  }}
                  className={`fco-tab px-2.5 py-1 font-display text-xs font-black ${
                    formation === f ? 'fco-tab-active' : 'text-slate-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`fco-skew px-2.5 py-0.5 font-display text-xs font-black ${
                overCap ? 'bg-rose-500/25 text-rose-300' : 'bg-[#C8FF00]/20 text-[#C8FF00]'
              }`}
            >
              LƯƠNG: {totalSalary} / {salaryCap}
            </span>
            {activeTeamColors.slice(0, 2).map(([club, cnt]) => {
              const buff = cnt >= 5 ? '+3 ALL' : cnt >= 3 ? '+2 ALL' : '+1 ALL';
              return (
                <span
                  key={club}
                  className="fco-skew inline-flex items-center gap-1 bg-[#00E5FF]/20 px-2.5 py-0.5 text-[10px] font-black text-[#00E5FF]"
                >
                  <Sparkles className="h-3 w-3" /> {club} ({cnt}) · {buff}
                </span>
              );
            })}
          </div>
        </div>

        {/* Stadium Pitch (#0d2b1d -> #071a11) with full white markings */}
        <div
          className="relative mx-auto h-[540px] w-full max-w-[600px] overflow-hidden rounded-2xl border-2 border-emerald-400/25 shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
          style={{ background: 'linear-gradient(180deg, #0d2b1d 0%, #071a11 100%)' }}
        >
          {/* Subtle grass mowing stripes */}
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'repeating-linear-gradient(180deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 44px, transparent 44px, transparent 88px)',
            }}
          />

          {/* Full Pitch Markings + Chemistry Links */}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
            <rect x="3" y="3" width="94" height="94" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.5" />
            <line x1="3" y1="50" x2="97" y2="50" stroke="rgba(255,255,255,0.22)" strokeWidth="0.5" />
            <circle cx="50" cy="50" r="10" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.5" />
            <circle cx="50" cy="50" r="0.8" fill="rgba(255,255,255,0.3)" />
            {/* Top Penalty Box + 6-yard + Penalty Spot */}
            <rect x="24" y="3" width="52" height="15" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.5" />
            <rect x="37" y="3" width="26" height="6" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.45" />
            <circle cx="50" cy="13.5" r="0.7" fill="rgba(255,255,255,0.35)" />
            {/* Bottom Penalty Box + 6-yard + Penalty Spot */}
            <rect x="24" y="82" width="52" height="15" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.5" />
            <rect x="37" y="91" width="26" height="6" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.45" />
            <circle cx="50" cy="86.5" r="0.7" fill="rgba(255,255,255,0.35)" />

            {/* Team Color Chemistry Lines */}
            {chemistryLinks.map((lnk, idx) => (
              <line
                key={idx}
                x1={lnk.x1}
                y1={lnk.y1}
                x2={lnk.x2}
                y2={lnk.y2}
                stroke={lnk.strong ? '#C8FF00' : '#00E5FF'}
                strokeWidth={lnk.strong ? '1.1' : '0.8'}
                strokeOpacity="0.8"
                strokeDasharray={lnk.strong ? undefined : '2 1.4'}
              />
            ))}
          </svg>

          {/* 11 Mini Shield Player Cards */}
          {nodes.map((node) => (
            <MiniShieldNode
              key={node.slot}
              node={node}
              card={startingXI.get(node.slot)}
              active={selectedSlot === node.slot}
              onClick={() => {
                lobbyAudio.playClick();
                onSelectSlot(node.slot);
              }}
            />
          ))}
        </div>
      </div>

      {/* Right: Selected Player Shield Card + Bench Swap List */}
      <div className="flex flex-col gap-5 lg:col-span-5">
        {selectedCard && (
          <div className="fco-glass flex flex-col items-center rounded-2xl p-5">
            <div className="mb-2 text-[10px] font-black tracking-widest text-[#00E5FF] uppercase">
              VỊ TRÍ {selectedSlot} · BẤM THẺ ĐỂ LẬT XEM RADAR 6 CHỈ SỐ
            </div>
            <PremiumPlayerCard card={selectedCard} size="md" onUpgradeClick={onOpenUpgrade} />
          </div>
        )}

        <div className="fco-glass rounded-2xl p-4">
          <h3 className="font-display mb-2.5 text-lg font-black tracking-wide text-white uppercase">
            CẦU THỦ DỰ BỊ &amp; KHO THẺ ({cards.length}) → THAY VÀO [{selectedSlot}]
          </h3>
          <div className="max-h-[260px] space-y-2 overflow-y-auto pr-1">
            {cards.map((c) => {
              const pColor = getPositionColor(c.position);
              return (
                <div
                  key={c.user_card_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="rounded px-1.5 py-0.5 font-display text-[11px] font-black text-[#070B14]"
                      style={{ backgroundColor: pColor }}
                    >
                      {c.position}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-white">
                        {c.name} <span className="text-[#F5C518]">+{c.grade}</span>{' '}
                        <span className="text-[#C8FF00]">({c.ovr})</span>
                      </div>
                      <div className="truncate text-[10px] text-slate-400">
                        {c.club} {c.is_in_squad ? `· Đang đá ${c.squad_slot}` : '· Dự bị'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        lobbyAudio.playClick();
                        onAssignSlot(c.user_card_id, selectedSlot);
                      }}
                      className="fco-tab px-2.5 py-1 text-[10px] font-black text-[#00E5FF]"
                    >
                      Thay {selectedSlot}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        lobbyAudio.playClick();
                        onOpenUpgrade(c);
                      }}
                      className="fco-btn-neon inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-black"
                    >
                      <Flame className="h-3 w-3" /> Đập
                    </button>
                    {!c.is_in_squad && (
                      <button
                        type="button"
                        onClick={() => {
                          lobbyAudio.playClick();
                          onListMarket(c);
                        }}
                        className="fco-tab px-2 py-1 text-[10px] font-bold text-slate-300"
                      >
                        Bán
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
