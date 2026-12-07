import { useMemo, useState } from 'react';
import {
  Flame,
  Gift,
  LogOut,
  Play,
  Radio,
  Shield,
  Sparkles,
  Store,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatUsd, type ServerEvent, type Team, type User, type UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';
import { getRankBadge } from './PreMatchVSScreen';
import { PremiumPlayerCard } from './PremiumPlayerCard';
import { Lobby3DStage } from './Lobby3DStage';

export type LobbyTab = 'lobby' | 'squad' | 'market' | 'packs' | 'upgrade' | 'ranked';

interface MainLobbyProps {
  user: User;
  team: Team | null;
  teams: Team[];
  cards: UserCard[];
  squadOvr: number;
  events: ServerEvent[];
  activeTab: LobbyTab;
  onSelectTab: (tab: LobbyTab) => void;
  onChangeTeam: (teamId: number) => void;
  onOpenPreMatch: () => void;
  onLogout: () => void;
  children?: React.ReactNode;
}

function gradeTheme(grade: number): { border: string; badgeBg: string; badgeText: string; label: string } {
  if (grade >= 8) {
    return {
      border: 'border-[#F5C518] shadow-[0_0_32px_rgba(245,197,24,0.45)]',
      badgeBg: 'bg-gradient-to-r from-[#F5C518] to-[#C8FF00]',
      badgeText: 'text-[#070B14]',
      label: 'ICON +8',
    };
  }
  if (grade >= 5) {
    return {
      border: 'border-[#F5C518]/80 shadow-[0_0_24px_rgba(245,197,24,0.3)]',
      badgeBg: 'bg-[#F5C518]',
      badgeText: 'text-[#070B14]',
      label: `VÀNG +${grade}`,
    };
  }
  if (grade >= 2) {
    return {
      border: 'border-slate-300/60 shadow-[0_0_18px_rgba(203,213,225,0.2)]',
      badgeBg: 'bg-slate-200',
      badgeText: 'text-slate-950',
      label: `BẠC +${grade}`,
    };
  }
  return {
    border: 'border-amber-700/70 shadow-[0_0_16px_rgba(180,83,9,0.2)]',
    badgeBg: 'bg-amber-700',
    badgeText: 'text-amber-50',
    label: `ĐỒNG +${grade}`,
  };
}

function TiltHeroCard({ card, featured }: { card: UserCard; featured?: boolean }) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const theme = gradeTheme(card.grade);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 16, ry: px * 18 });
  };

  return (
    <div
      onMouseMove={handleMove}
      onMouseEnter={() => lobbyAudio.playHover()}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      style={{
        transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(${featured ? 1.07 : 0.95})`,
      }}
      className={`fco-holo-sweep relative overflow-hidden rounded-2xl border-2 bg-gradient-to-b from-[#132344]/95 via-[#0A1224]/95 to-[#060913]/95 p-5 transition-transform duration-150 ${theme.border} ${
        featured ? 'z-10 w-60 sm:w-64' : 'w-52 sm:w-56 opacity-95'
      }`}
    >
      {/* Top OVR & Position */}
      <div className="flex items-start justify-between">
        <div>
          <div className="font-display text-5xl leading-none font-black text-white">{card.ovr}</div>
          <div className="font-display mt-0.5 text-lg font-extrabold tracking-wider text-[#00E5FF]">
            {card.position}
          </div>
        </div>
        <span className={`fco-skew px-2.5 py-1 text-[11px] font-black tracking-wider ${theme.badgeBg} ${theme.badgeText}`}>
          {theme.label}
        </span>
      </div>

      {/* Center Stylized Player Silhouette Emblem */}
      <div className="my-5 flex flex-col items-center justify-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full border border-white/15 bg-gradient-to-br from-[#00E5FF]/20 via-transparent to-[#C8FF00]/20 shadow-inner">
          <Sparkles className={`h-9 w-9 ${featured ? 'text-[#C8FF00]' : 'text-[#00E5FF]'}`} />
        </div>
      </div>

      {/* Player Name & Club */}
      <div className="border-t border-white/10 pt-3 text-center">
        <div className="font-display truncate text-2xl font-black tracking-wide text-white uppercase">
          {card.name}
        </div>
        <div className="truncate text-[11px] font-semibold text-slate-400">
          {card.club} · {card.nation}
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-slate-950/70 p-1.5 text-[10px] font-bold text-slate-300">
          <span>PAC <b className="text-[#C8FF00]">{card.pac}</b></span>
          <span>SHO <b className="text-[#F5C518]">{card.sho}</b></span>
          <span>DRI <b className="text-[#00E5FF]">{card.dri}</b></span>
        </div>
      </div>
    </div>
  );
}

export function MainLobby({
  user,
  team,
  teams,
  cards,
  squadOvr,
  events,
  activeTab,
  onSelectTab,
  onChangeTeam,
  onOpenPreMatch,
  onLogout,
  children,
}: MainLobbyProps) {
  const [muted, setMuted] = useState(lobbyAudio.isMuted());
  const rank = getRankBadge(user.elo);

  const squadValue = useMemo(
    () => cards.reduce((sum, c) => sum + Math.round(c.price * (1 + (c.grade - 1) * 0.28)), 0),
    [cards],
  );

  // Top 3 highest OVR players in starting XI (or overall cards) arranged in V-formation: [#2, #1, #3]
  const top3 = useMemo(() => {
    const xi = cards.filter((c) => c.is_in_squad === 1);
    const pool = xi.length >= 3 ? xi : cards;
    const sorted = [...pool].sort((a, b) => b.ovr - a.ovr).slice(0, 3);
    if (sorted.length === 3) return [sorted[1], sorted[0], sorted[2]];
    return sorted;
  }, [cards]);

  const tickerItems = useMemo(() => {
    const list = events.length > 0 ? events : [{ id: 0, kind: 'system', message: '🏟️ FC RON ONLINE — Dark Stadium Broadcast Live!', created_at: '' }];
    return [...list, ...list];
  }, [events]);

  const toggleSound = () => {
    const next = lobbyAudio.toggleMute();
    setMuted(next);
    if (!next) lobbyAudio.playClick();
  };

  return (
    <div className="fco-stadium-bg relative flex min-h-screen flex-col text-slate-100">
      {/* Live 3D Three.js Captain & Stadium Pedestal Background on Main Lobby */}
      {activeTab === 'lobby' && (
        <Lobby3DStage
          primaryColor={team?.primary_color}
          secondaryColor={team?.secondary_color}
        />
      )}
      {/* Top Broadcast Bar */}
      <header className="fco-glass sticky top-0 z-30 border-b border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          {/* Left: Club Crest + Manager + Elo Rank */}
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-white/25 font-display text-lg font-black shadow-lg"
              style={{ backgroundColor: team?.primary_color ?? '#C8FF00', color: '#070B14' }}
            >
              {team?.code ?? 'FCR'}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-xl font-black tracking-wide text-white uppercase">
                  {user.username}
                </span>
                <span
                  className="fco-skew px-2 py-0.5 text-[10px] font-black tracking-wider text-[#070B14]"
                  style={{ backgroundColor: rank.color }}
                >
                  {rank.label} · {user.elo}
                </span>
                <span className="rounded bg-[#00E5FF]/15 px-2 py-0.5 text-[11px] font-black text-[#00E5FF]">
                  OVR {squadOvr}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-2">
                <select
                  value={team?.id ?? 1}
                  onChange={(e) => {
                    lobbyAudio.playClick();
                    onChangeTeam(Number(e.target.value));
                  }}
                  className="rounded border border-white/15 bg-slate-950/80 px-2 py-0.5 text-[11px] font-bold text-slate-200 outline-none focus:border-[#00E5FF]"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Right: Balance $, GTĐH, Audio Toggle, Logout */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="fco-glass fco-skew px-3.5 py-1.5 text-right">
              <div className="text-[9px] font-bold tracking-widest text-slate-400 uppercase">SỐ DƯ QUỸ CLB</div>
              <div className="font-display text-lg leading-tight font-black text-[#F5C518]">
                {formatUsd(user.balance)}
              </div>
            </div>

            <div className="fco-glass fco-skew hidden px-3.5 py-1.5 text-right sm:block">
              <div className="text-[9px] font-bold tracking-widest text-slate-400 uppercase">GIÁ TRỊ ĐỘI HÌNH (GTĐH)</div>
              <div className="font-display text-lg leading-tight font-black text-[#00E5FF]">
                {formatUsd(squadValue)}
              </div>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              title={muted ? 'Bật nhạc nền & SFX' : 'Tắt nhạc nền & SFX'}
              className="fco-tab p-2.5 text-slate-200"
            >
              {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-[#C8FF00]" />}
            </button>

            <button
              type="button"
              onClick={() => {
                lobbyAudio.playClick();
                onLogout();
              }}
              title="Đăng xuất"
              className="fco-tab p-2.5 text-slate-400 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Broadcast Ticker */}
        <div className="flex items-center overflow-hidden border-t border-white/10 bg-[#050811]/90 py-1.5 text-xs">
          <div className="fco-skew z-10 ml-3 flex shrink-0 items-center gap-1.5 bg-[#C8FF00] px-3 py-0.5 text-[10px] font-black tracking-widest text-[#070B14] uppercase">
            <Radio className="h-3 w-3 animate-pulse" /> LIVE
          </div>
          <div className="relative flex-1 overflow-hidden">
            <div className="fco-marquee-track gap-10 pl-6">
              {tickerItems.map((ev, idx) => (
                <span key={`${ev.id}-${idx}`} className="whitespace-nowrap font-semibold text-slate-200">
                  {ev.message}
                </span>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area: Hero Stage on 'lobby' tab, or sub-views */}
      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pt-6 pb-28">
        {activeTab === 'lobby' ? (
          <div className="flex flex-1 flex-col items-center justify-center">
            <div className="mb-6 text-center">
              <div className="text-[11px] font-bold tracking-[0.28em] text-[#00E5FF] uppercase">
                HERO STAGE · TOP 3 NGÔI SAO ĐỘI HÌNH CHÍNH
              </div>
              <h2 className="font-display mt-1 text-4xl font-black tracking-wider text-white uppercase sm:text-5xl">
                {team?.name ?? 'FC RON'} <span className="text-[#C8FF00]">GALACTICOS</span>
              </h2>
            </div>

            {/* 3D V-Formation Top 3 Premium Cards */}
            <div className="flex flex-wrap items-end justify-center gap-6 sm:gap-8">
              {top3.map((card, i) => (
                <PremiumPlayerCard
                  key={card.user_card_id}
                  card={card}
                  size={top3.length === 3 ? (i === 1 ? 'lg' : 'md') : 'lg'}
                />
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onMouseEnter={() => lobbyAudio.playHover()}
                onClick={() => {
                  lobbyAudio.playConfirm();
                  onOpenPreMatch();
                }}
                className="fco-btn-neon font-display inline-flex items-center gap-2.5 px-10 py-3.5 text-2xl font-black tracking-widest uppercase"
              >
                <Play className="h-5 w-5 fill-current" /> VÀO TRẬN / GLXH
              </button>
              <button
                type="button"
                onMouseEnter={() => lobbyAudio.playHover()}
                onClick={() => {
                  lobbyAudio.playClick();
                  onSelectTab('squad');
                }}
                className="fco-tab font-display inline-flex items-center gap-2 px-6 py-3.5 text-lg font-black tracking-wider text-white uppercase"
              >
                <Shield className="h-4 w-4 text-[#00E5FF]" /> QUẢN LÝ ĐỘI HÌNH
              </button>
            </div>
          </div>
        ) : (
          children
        )}
      </main>

      {/* Bottom Skewed Navigation Dock */}
      <nav className="fco-glass fixed inset-x-0 bottom-0 z-30 border-t border-white/15 px-3 py-2.5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['lobby', 'SẢNH CHÍNH', Sparkles],
                ['squad', 'ĐỘI HÌNH', Users],
                ['market', 'TTCN', Store],
                ['packs', 'MỞ THẺ', Gift],
                ['upgrade', 'ĐẬP THẺ', Flame],
                ['ranked', 'BXH', Trophy],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onMouseEnter={() => lobbyAudio.playHover()}
                onClick={() => {
                  lobbyAudio.playClick();
                  onSelectTab(id);
                }}
                className={`fco-tab font-display inline-flex items-center gap-1.5 px-4 py-2 text-base font-extrabold tracking-wider uppercase ${
                  activeTab === id ? 'fco-tab-active' : 'text-slate-300'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onMouseEnter={() => lobbyAudio.playHover()}
            onClick={() => {
              lobbyAudio.playConfirm();
              onOpenPreMatch();
            }}
            className="fco-btn-neon font-display inline-flex items-center gap-2 px-7 py-2 text-xl font-black tracking-widest uppercase"
          >
            <Play className="h-4 w-4 fill-current" /> ĐÁ NGAY / GLXH
          </button>
        </div>
      </nav>
    </div>
  );
}
