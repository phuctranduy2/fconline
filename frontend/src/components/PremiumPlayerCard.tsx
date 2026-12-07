import { useState } from 'react';
import { Flame, RotateCw } from 'lucide-react';
import type { UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';

interface PremiumPlayerCardProps {
  card: UserCard;
  size?: 'sm' | 'md' | 'lg';
  flippable?: boolean;
  onUpgradeClick?: (card: UserCard) => void;
  onSelectClick?: (card: UserCard) => void;
}

export function getPositionColor(pos: string): string {
  const p = pos.toUpperCase();
  if (p === 'GK') return '#eab308';
  if (['CB', 'CB1', 'CB2', 'LB', 'RB', 'LWB', 'RWB'].includes(p)) return '#3b82f6';
  if (['CM', 'CM1', 'CM2', 'CDM', 'CAM', 'LM', 'RM'].includes(p)) return '#22c55e';
  return '#ef4444';
}

const NATION_FLAG_MAP: Record<string, string> = {
  france: 'fr',
  brazil: 'br',
  england: 'gb-eng',
  spain: 'es',
  norway: 'no',
  egypt: 'eg',
  netherlands: 'nl',
  germany: 'de',
  argentina: 'ar',
  uruguay: 'uy',
  portugal: 'pt',
  belgium: 'be',
  cameroon: 'cm',
  morocco: 'ma',
  croatia: 'hr',
  italy: 'it',
  vietnam: 'vn',
};

function getFlagUrl(nation: string): string | null {
  const code = NATION_FLAG_MAP[nation.trim().toLowerCase()];
  return code ? `/assets/flags/${code}.svg` : null;
}

function getClubShort(club: string): string {
  const c = club.toLowerCase();
  if (c.includes('real madrid')) return 'RMA';
  if (c.includes('manchester city')) return 'MCI';
  if (c.includes('manchester united')) return 'MUN';
  if (c.includes('barcelona')) return 'BAR';
  if (c.includes('arsenal')) return 'ARS';
  if (c.includes('liverpool')) return 'LIV';
  if (c.includes('bayern')) return 'BAY';
  if (c.includes('inter')) return 'INT';
  if (c.includes('milan')) return 'MIL';
  if (c.includes('paris')) return 'PSG';
  return club.slice(0, 3).toUpperCase();
}

function formatShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}

function getHiddenTraits(card: UserCard): string[] {
  const traits: string[] = [];
  if (card.sho >= 84) traits.push('Sút xoáy (Finesse)');
  if (card.pas >= 83) traits.push('Kiến tạo (Playmaker)');
  if (card.pac >= 88) traits.push('Tốc độ xé gió');
  if (card.dri >= 87) traits.push('Kỹ thuật 5★');
  if (card.def >= 84) traits.push('Cắt bóng thông minh');
  if (card.phy >= 83) traits.push('Đánh đầu mạnh');
  if (traits.length === 0) traits.push('Bền bỉ (Engine)', 'Xử lý gọn');
  return traits.slice(0, 3);
}

export function getCardFrame(card: UserCard): { src: string; tag: string; glow: string } {
  if (card.grade >= 8 || card.ovr >= 91) {
    return {
      src: '/assets/cards/card_toty_ornate.png',
      tag: 'TOTY',
      glow: 'drop-shadow(0 0 22px rgba(245,197,24,0.48))',
    };
  }
  if (card.ovr >= 90 || card.grade >= 5) {
    return {
      src: '/assets/cards/card_toty_crystal.png',
      tag: '25TY',
      glow: 'drop-shadow(0 0 20px rgba(0,229,255,0.45))',
    };
  }
  if (card.ovr >= 88) {
    return {
      src: '/assets/cards/card_neon.png',
      tag: 'FS',
      glow: 'drop-shadow(0 0 18px rgba(192,132,252,0.45))',
    };
  }
  if (card.ovr >= 86) {
    return {
      src: '/assets/cards/card_pink.png',
      tag: 'FUT',
      glow: 'drop-shadow(0 0 18px rgba(244,114,182,0.42))',
    };
  }
  return {
    src: '/assets/cards/card_hero.png',
    tag: 'HERO',
    glow: 'drop-shadow(0 0 16px rgba(251,146,60,0.4))',
  };
}

export function PlayerSilhouette({ className = 'h-full w-full' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 140" className={`${className} opacity-55 drop-shadow-[0_8px_14px_rgba(0,0,0,0.85)]`}>
      <defs>
        <linearGradient id="fcoSilGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#94A3B8" />
          <stop offset="100%" stopColor="#1E293B" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="38" r="21" fill="url(#fcoSilGrad)" />
      <path d="M22 138 C22 92 38 70 60 70 C82 70 98 92 98 138 Z" fill="url(#fcoSilGrad)" />
    </svg>
  );
}

function RadarHex({ card }: { card: UserCard }) {
  const stats = [
    { label: 'PAC', val: card.pac },
    { label: 'SHO', val: card.sho },
    { label: 'PAS', val: card.pas },
    { label: 'DRI', val: card.dri },
    { label: 'DEF', val: card.def },
    { label: 'PHY', val: card.phy },
  ];
  const cx = 70;
  const cy = 70;
  const r = 42;

  const pt = (idx: number, ratio: number) => {
    const angle = (Math.PI / 3) * idx - Math.PI / 2;
    return [cx + Math.cos(angle) * r * ratio, cy + Math.sin(angle) * r * ratio];
  };

  const poly = (ratio: number) =>
    stats.map((_, i) => pt(i, ratio).map((n) => n.toFixed(1)).join(',')).join(' ');

  const dataPoly = stats
    .map((s, i) => pt(i, Math.max(0.18, Math.min(1, s.val / 99))).map((n) => n.toFixed(1)).join(','))
    .join(' ');

  return (
    <svg viewBox="0 0 140 140" className="mx-auto h-28 w-28">
      {[1, 0.7, 0.4].map((lvl) => (
        <polygon key={lvl} points={poly(lvl)} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
      ))}
      {stats.map((s, i) => {
        const [x, y] = pt(i, 1);
        const [lx, ly] = pt(i, 1.25);
        return (
          <g key={s.label}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
            <text x={lx} y={ly + 3} textAnchor="middle" fill="#E2E8F0" fontSize="8.5" fontWeight="800">
              {s.label}
            </text>
          </g>
        );
      })}
      <polygon points={dataPoly} fill="rgba(200,255,0,0.32)" stroke="#C8FF00" strokeWidth="2" />
    </svg>
  );
}

export function PremiumPlayerCard({
  card,
  size = 'md',
  flippable = true,
  onUpgradeClick,
  onSelectClick,
}: PremiumPlayerCardProps) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [flipped, setFlipped] = useState(false);
  const [imgErr, setImgErr] = useState(false);

  const frame = getCardFrame(card);
  const isIcon = card.grade >= 8;
  const isSilver = card.grade >= 5 && card.grade < 8;

  const sizeCls =
    size === 'lg'
      ? 'w-[254px] h-[356px]'
      : size === 'sm'
        ? 'w-[180px] h-[252px]'
        : 'w-[218px] h-[306px]';

  const gradeBoxCls = isIcon
    ? 'bg-gradient-to-b from-[#FDE047] via-[#F5C518] to-[#B45309] text-[#070B14] border-[#FEF9C3]'
    : isSilver
      ? 'bg-gradient-to-b from-[#F8FAFC] via-[#CBD5E1] to-[#64748B] text-[#070B14] border-white'
      : 'bg-gradient-to-b from-[#64748B] via-[#475569] to-[#334155] text-white border-slate-300/70';

  const avatarSrc = card.avatar_url || `/r2/avatars/${card.player_id}.png`;
  const flagUrl = getFlagUrl(card.nation);
  const clubShort = getClubShort(card.club);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({ rx: -(py - 0.5) * 16, ry: (px - 0.5) * 18 });
  };

  const handleClick = () => {
    lobbyAudio.playClick();
    if (onSelectClick) {
      onSelectClick(card);
    } else if (flippable) {
      setFlipped((f) => !f);
    }
  };

  const traits = getHiddenTraits(card);

  return (
    <div
      className={`relative cursor-pointer select-none ${sizeCls}`}
      style={{ perspective: '1000px', filter: frame.glow }}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => lobbyAudio.playHover()}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      onClick={handleClick}
    >
      <div
        className="relative h-full w-full transition-transform duration-300"
        style={{
          transformStyle: 'preserve-3d',
          transform: `rotateX(${tilt.rx}deg) rotateY(${flipped ? 180 + tilt.ry : tilt.ry}deg)`,
        }}
      >
        {/* FRONT FACE — Official High-Res FUT Card Frame PNG */}
        <div
          className="absolute inset-0"
          style={{ backfaceVisibility: 'hidden', transformStyle: 'preserve-3d' }}
        >
          {/* Real Official Card Frame Artwork */}
          <img
            src={frame.src}
            alt={frame.tag}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />

          {/* Top-Left OVR + Position (tucked cleanly inside frame inner border) */}
          <div
            className="absolute top-[19%] left-[19%] z-20 flex flex-col items-center"
            style={{ transform: 'translateZ(26px)' }}
          >
            <div className="font-display text-[34px] leading-[0.88] font-black text-[#FFF7D6] drop-shadow-[0_3px_6px_rgba(0,0,0,0.9)]">
              {card.ovr}
            </div>
            <div className="font-display mt-0.5 text-xs leading-none font-black tracking-wider text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
              {card.position}
            </div>
          </div>

          {/* Center-Right Cutout Player Portrait (safely inside frame, soft bottom fade) */}
          <div
            className="absolute top-[16%] right-[16%] z-10 flex h-[47%] w-[56%] items-end justify-center overflow-hidden"
            style={{
              transform: 'translateZ(38px)',
              WebkitMaskImage: 'linear-gradient(to bottom, black 78%, transparent 100%)',
              maskImage: 'linear-gradient(to bottom, black 78%, transparent 100%)',
            }}
          >
            {!imgErr ? (
              <img
                src={avatarSrc}
                alt={card.name}
                onError={() => setImgErr(true)}
                className="h-full w-full object-contain object-bottom drop-shadow-[0_10px_16px_rgba(0,0,0,0.85)]"
              />
            ) : (
              <div className="h-[92%] w-[82%]">
                <PlayerSilhouette />
              </div>
            )}
          </div>

          {/* Authentic FC Online Grade Box (cleanly inside left border) */}
          <div
            className={`absolute bottom-[35%] left-[19%] z-30 flex h-6 w-7 items-center justify-center rounded-sm border font-display text-sm font-black shadow-lg ${gradeBoxCls}`}
            style={{ transform: 'translateZ(34px)' }}
          >
            +{card.grade}
          </div>

          {/* Bottom Name + Compact 3-Stat Row + Nation Flag & Club (safely above bottom gold V) */}
          <div
            className="absolute inset-x-[20%] bottom-[15.5%] z-20 text-center"
            style={{ transform: 'translateZ(30px)' }}
          >
            <div className="font-display truncate text-lg leading-none font-black tracking-wide text-white uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
              {formatShortName(card.name)}
            </div>

            <div className="mt-1 flex items-center justify-center gap-1.5 text-[9.5px] font-black text-slate-200 drop-shadow">
              <span>PAC <b className="text-[#C8FF00]">{card.pac}</b></span>
              <span>SHO <b className="text-[#F5C518]">{card.sho}</b></span>
              <span>DRI <b className="text-[#00E5FF]">{card.dri}</b></span>
            </div>

            <div className="mt-1 flex items-center justify-center gap-1.5">
              {flagUrl && (
                <img
                  src={flagUrl}
                  alt={card.nation}
                  className="h-3 w-4.5 rounded-[2px] border border-white/40 object-cover shadow"
                />
              )}
              <span className="rounded bg-black/60 px-1.5 py-0.5 font-display text-[9.5px] leading-none font-black tracking-wider text-[#FFF7D6]">
                {clubShort}
              </span>
            </div>
          </div>

          {flippable && (
            <div className="absolute right-[19%] bottom-[16%] z-30 text-white/45">
              <RotateCw className="h-2.5 w-2.5" />
            </div>
          )}
        </div>

        {/* BACK FACE — Official Frame with Dark Glass Overlay + 6-Stat Radar */}
        <div
          className="absolute inset-0 flex flex-col justify-between overflow-hidden px-7 pt-10 pb-10"
          style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
        >
          <img
            src={frame.src}
            alt={frame.tag}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain brightness-50"
          />
          <div className="relative z-10 flex items-center justify-between">
            <span className="font-display truncate text-lg font-black text-white uppercase">
              {formatShortName(card.name)}
            </span>
            <span className="rounded bg-[#C8FF00]/25 px-1.5 py-0.5 text-[10px] font-black text-[#C8FF00]">
              OVR {card.ovr}
            </span>
          </div>

          <div className="relative z-10">
            <RadarHex card={card} />
          </div>

          <div className="relative z-10 space-y-1 text-center">
            <div className="text-[9px] font-black tracking-widest text-[#00E5FF] uppercase">CHỈ SỐ ẨN</div>
            <div className="flex flex-wrap justify-center gap-1">
              {traits.map((tr) => (
                <span key={tr} className="rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-bold text-slate-100">
                  {tr}
                </span>
              ))}
            </div>
          </div>

          {onUpgradeClick && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                lobbyAudio.playClick();
                onUpgradeClick(card);
              }}
              className="fco-btn-neon font-display relative z-10 mt-1 inline-flex w-full items-center justify-center gap-1 py-1 text-sm font-black uppercase"
            >
              <Flame className="h-3.5 w-3.5" /> ĐẬP THẺ +{card.grade + 1}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
