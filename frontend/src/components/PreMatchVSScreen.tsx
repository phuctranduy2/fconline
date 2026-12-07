import { useEffect, useState } from 'react';
import { ArrowLeft, CloudRain, Moon, Play, Shield, Sun, Swords, Zap } from 'lucide-react';
import type { Team, User } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';

export interface PreMatchOptions {
  awayTeamId: number;
  kitMode: 'home' | 'away';
  weather: 'night' | 'sunset' | 'rain';
}

interface PreMatchVSScreenProps {
  user: User;
  homeTeam: Team;
  teams: Team[];
  homeOvr: number;
  homeStar: { name: string; ovr: number; position: string; grade: number };
  awayStar: { name: string; ovr: number; position: string };
  onBack: () => void;
  onLaunch3D: (opts: PreMatchOptions) => void;
  onQuickGlxh: () => void;
}

export function getRankBadge(elo: number): { label: string; color: string } {
  if (elo >= 1400) return { label: 'SIÊU SAO', color: '#F5C518' };
  if (elo >= 1200) return { label: 'THẾ GIỚI', color: '#00E5FF' };
  if (elo >= 1050) return { label: 'VÀNG', color: '#C8FF00' };
  return { label: 'BẠC', color: '#CBD5E1' };
}

export function PreMatchVSScreen({
  user,
  homeTeam,
  teams,
  homeOvr,
  homeStar,
  awayStar,
  onBack,
  onLaunch3D,
  onQuickGlxh,
}: PreMatchVSScreenProps) {
  const rivalTeams = teams.filter((t) => t.id !== homeTeam.id);
  const [awayTeamId, setAwayTeamId] = useState<number>(rivalTeams[0]?.id ?? homeTeam.id);
  const [kitMode, setKitMode] = useState<'home' | 'away'>('home');
  const [weather, setWeather] = useState<'night' | 'sunset' | 'rain'>('night');
  const [vsCountdown, setVsCountdown] = useState<number | null>(null);

  const awayTeam = teams.find((t) => t.id === awayTeamId) ?? rivalTeams[0] ?? homeTeam;
  const homeRank = getRankBadge(user.elo);
  const awayOvr = Math.max(80, Math.min(92, homeOvr - 1 + (awayTeam.id % 3)));

  useEffect(() => {
    if (vsCountdown === null) return;
    if (vsCountdown <= 0) {
      onLaunch3D({ awayTeamId, kitMode, weather });
      return;
    }
    const id = window.setTimeout(() => setVsCountdown((c) => (c !== null ? c - 1 : null)), 950);
    return () => window.clearTimeout(id);
  }, [vsCountdown, awayTeamId, kitMode, weather, onLaunch3D]);

  const startCountdown = async () => {
    await lobbyAudio.unlock();
    lobbyAudio.playConfirm();
    lobbyAudio.fadeOutBgm(950);
    setVsCountdown(3);
  };

  if (vsCountdown !== null) {
    return (
      <div className="fco-stadium-bg relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_50%,rgba(0,229,255,0.22),transparent_45%),radial-gradient(circle_at_80%_50%,rgba(245,197,24,0.18),transparent_45%)]" />

        <div className="fco-glass fco-skew mb-6 px-5 py-1.5 text-xs font-black tracking-[0.25em] text-[#C8FF00] uppercase">
          MATCHDAY LIVE · ĐANG NẠP ÂM THANH &amp; SÂN VẬN ĐỘNG ({vsCountdown}s)
        </div>

        <div className="grid w-full max-w-5xl items-center gap-6 md:grid-cols-11">
          {/* Home Side */}
          <div className="fco-glass fco-skew-lg relative overflow-hidden p-6 text-left md:col-span-5">
            <div className="flex items-center gap-4">
              <div
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border-2 border-white/25 font-display text-2xl font-black shadow-xl"
                style={{ backgroundColor: homeTeam.primary_color, color: '#070B14' }}
              >
                {homeTeam.code}
              </div>
              <div>
                <div className="text-[11px] font-bold tracking-widest text-[#00E5FF] uppercase">ĐỘI NHÀ · {user.username}</div>
                <h2 className="font-display text-3xl font-black uppercase">{homeTeam.name}</h2>
                <div className="mt-1 flex items-center gap-2 text-xs font-bold">
                  <span className="rounded bg-[#C8FF00]/20 px-2 py-0.5 text-[#C8FF00]">OVR {homeOvr}</span>
                  <span className="rounded bg-white/10 px-2 py-0.5" style={{ color: homeRank.color }}>
                    {homeRank.label} ({user.elo})
                  </span>
                </div>
              </div>
            </div>
            <div className="mt-5 rounded-xl border border-white/10 bg-slate-950/60 p-3.5">
              <div className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">NGÔI SAO SỐ 1</div>
              <div className="mt-1 flex items-center justify-between">
                <span className="font-display text-2xl font-black text-white">{homeStar.name}</span>
                <span className="font-display text-2xl font-black text-[#F5C518]">
                  {homeStar.ovr} <span className="text-sm text-[#00E5FF]">+{homeStar.grade}</span>
                </span>
              </div>
              <div className="mt-1 text-[11px] font-semibold text-emerald-400">
                Team Color: {homeTeam.name} (+2 ALL STATS)
              </div>
            </div>
          </div>

          {/* Center VS */}
          <div className="flex flex-col items-center justify-center md:col-span-1">
            <div className="font-display text-6xl font-black italic text-[#C8FF00] drop-shadow-[0_0_25px_rgba(200,255,0,0.65)]">
              VS
            </div>
          </div>

          {/* Away Side */}
          <div className="fco-glass fco-skew-lg relative overflow-hidden p-6 text-right md:col-span-5">
            <div className="flex flex-row-reverse items-center gap-4">
              <div
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border-2 border-white/25 font-display text-2xl font-black shadow-xl"
                style={{ backgroundColor: awayTeam.primary_color, color: '#070B14' }}
              >
                {awayTeam.code}
              </div>
              <div>
                <div className="text-[11px] font-bold tracking-widest text-[#F5C518] uppercase">ĐỘI KHÁCH · AI PRO</div>
                <h2 className="font-display text-3xl font-black uppercase">{awayTeam.name}</h2>
                <div className="mt-1 flex justify-end gap-2 text-xs font-bold">
                  <span className="rounded bg-[#00E5FF]/20 px-2 py-0.5 text-[#00E5FF]">OVR {awayOvr}</span>
                  <span className="rounded bg-white/10 px-2 py-0.5 text-slate-200">ELO 1180</span>
                </div>
              </div>
            </div>
            <div className="mt-5 rounded-xl border border-white/10 bg-slate-950/60 p-3.5 text-right">
              <div className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">NGÔI SAO SỐ 1</div>
              <div className="mt-1 flex flex-row-reverse items-center justify-between">
                <span className="font-display text-2xl font-black text-white">{awayStar.name}</span>
                <span className="font-display text-2xl font-black text-[#00E5FF]">{awayStar.ovr}</span>
              </div>
              <div className="mt-1 text-[11px] font-semibold text-amber-300">
                Team Color: {awayTeam.name} (+1 ALL STATS)
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fco-stadium-bg min-h-screen px-5 py-6 text-white">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-center justify-between">
          <button
            type="button"
            onMouseEnter={() => lobbyAudio.playHover()}
            onClick={() => {
              lobbyAudio.playClick();
              onBack();
            }}
            className="fco-tab inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" /> QUAY LẠI SẢNH
          </button>
          <div className="font-display text-2xl font-black tracking-wider text-[#00E5FF] uppercase">
            CHUẨN BỊ TRẬN ĐẤU · PRE-MATCH ROOM
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Opponent Selection */}
          <div className="fco-glass rounded-2xl p-5 lg:col-span-7">
            <h3 className="font-display mb-3 flex items-center gap-2 text-xl font-black tracking-wide text-[#C8FF00] uppercase">
              <Swords className="h-5 w-5" /> Chọn CLB Đối Thủ
            </h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {rivalTeams.map((t) => {
                const selected = t.id === awayTeamId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onMouseEnter={() => lobbyAudio.playHover()}
                    onClick={() => {
                      lobbyAudio.playClick();
                      setAwayTeamId(t.id);
                    }}
                    className={`rounded-xl border p-3 text-left transition ${
                      selected
                        ? 'border-[#C8FF00] bg-[#C8FF00]/15 shadow-[0_0_18px_rgba(200,255,0,0.2)]'
                        : 'border-white/10 bg-slate-950/60 hover:border-[#00E5FF]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/40"
                        style={{ backgroundColor: t.primary_color }}
                      />
                      <span className="font-display text-lg font-black text-white">{t.code}</span>
                    </div>
                    <div className="mt-1 truncate text-xs font-semibold text-slate-300">{t.name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Match Settings: Kit + Weather + Launch */}
          <div className="fco-glass flex flex-col justify-between rounded-2xl p-5 lg:col-span-5">
            <div className="space-y-5">
              <div>
                <div className="font-display mb-2 flex items-center gap-2 text-lg font-black text-[#00E5FF] uppercase">
                  <Shield className="h-4 w-4" /> Áo Đấu
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ['home', 'Sân nhà (Home)'],
                    ['away', 'Sân khách (Away)'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        lobbyAudio.playClick();
                        setKitMode(id as 'home' | 'away');
                      }}
                      className={`fco-tab py-2.5 text-xs font-bold ${kitMode === id ? 'fco-tab-active' : 'text-slate-300'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-display mb-2 text-lg font-black text-[#00E5FF] uppercase">
                  Thời Tiết &amp; Khung Giờ Sân
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    ['night', 'Đêm', Moon],
                    ['sunset', 'Chiều', Sun],
                    ['rain', 'Mưa', CloudRain],
                  ].map(([id, label, Icon]) => {
                    const Comp = Icon as typeof Moon;
                    return (
                      <button
                        key={id as string}
                        type="button"
                        onClick={() => {
                          lobbyAudio.playClick();
                          setWeather(id as 'night' | 'sunset' | 'rain');
                        }}
                        className={`fco-tab inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold ${
                          weather === id ? 'fco-tab-active' : 'text-slate-300'
                        }`}
                      >
                        <Comp className="h-3.5 w-3.5" />
                        {label as string}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onMouseEnter={() => lobbyAudio.playHover()}
                onClick={() => void startCountdown()}
                className="fco-btn-neon font-display inline-flex w-full items-center justify-center gap-2 py-3.5 text-2xl font-black tracking-wider uppercase"
              >
                <Play className="h-5 w-5 fill-current" /> BẮT ĐẦU TRẬN 3D
              </button>
              <button
                type="button"
                onMouseEnter={() => lobbyAudio.playHover()}
                onClick={() => {
                  lobbyAudio.playClick();
                  onQuickGlxh();
                }}
                className="fco-tab inline-flex w-full items-center justify-center gap-2 py-2.5 text-xs font-black tracking-wider text-[#00E5FF] uppercase"
              >
                <Zap className="h-4 w-4" /> ĐÁ NHANH GLXH (MÔ PHỎNG)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
