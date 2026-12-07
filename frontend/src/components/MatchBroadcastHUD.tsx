import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import type { HudSnapshot } from '../game/StadiumScene';

interface MatchBroadcastHUDProps {
  hud: HudSnapshot;
  onExit: () => void;
}

export function MatchBroadcastHUD({ hud, onExit }: MatchBroadcastHUDProps) {
  const goalBannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hud.goalEvent && goalBannerRef.current) {
      gsap.fromTo(
        goalBannerRef.current,
        { y: 70, opacity: 0, scale: 0.94 },
        { y: 0, opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out' },
      );
    }
  }, [hud.goalEvent]);

  const powerPct = Math.round(hud.shotPower * 100);
  const staminaPct = Math.round(hud.stamina);
  const inStoppage = hud.matchMinute >= 90;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 select-none">
      {/* Top Broadcast Scoreboard (Champions League / Premier League Style) */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-stretch overflow-hidden rounded-lg border border-white/15 bg-[#070B14]/92 shadow-[0_8px_32px_rgba(0,0,0,0.65)] backdrop-blur-md">
          {/* Broadcast Tag */}
          <div className="flex items-center bg-[#00E5FF] px-2 font-display text-xs font-black tracking-widest text-[#070B14]">
            LIVE
          </div>
          {/* Home Club */}
          <div className="flex items-center gap-2.5 px-3 py-1.5" style={{ borderLeft: `5px solid ${hud.homeColor}` }}>
            <span className="font-display text-lg font-black tracking-wider text-white">{hud.homeCode}</span>
            <span className="font-display text-2xl font-black text-[#C8FF00]">{hud.homeScore}</span>
          </div>
          {/* Clock + Stoppage Time */}
          <div className="flex items-center gap-1 bg-[#0F1B33] px-3 py-1.5 font-display text-lg font-black text-white">
            <span>{String(hud.matchMinute).padStart(2, '0')}&apos;</span>
            {inStoppage && (
              <span className="rounded bg-[#C8FF00] px-1 text-[11px] font-black text-[#070B14]">+2</span>
            )}
          </div>
          {/* Away Club */}
          <div className="flex items-center gap-2.5 px-3 py-1.5" style={{ borderRight: `5px solid ${hud.awayColor}` }}>
            <span className="font-display text-2xl font-black text-[#C8FF00]">{hud.awayScore}</span>
            <span className="font-display text-lg font-black tracking-wider text-white">{hud.awayCode}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden rounded-lg border border-white/10 bg-[#070B14]/85 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur lg:block">
            <span className="font-bold text-[#C8FF00]">PC Controls:</span> WASD/Mũi tên ·{' '}
            <kbd className="rounded bg-slate-800 px-1">E/Shift</kbd> Chạy ·{' '}
            <kbd className="rounded bg-slate-800 px-1">S</kbd> Chuyền ·{' '}
            <kbd className="rounded bg-slate-800 px-1">D</kbd> Sút / Xoạc ·{' '}
            <kbd className="rounded bg-slate-800 px-1">Z+D</kbd> Cứa lòng ·{' '}
            <kbd className="rounded bg-slate-800 px-1">Tab</kbd> Đổi người
          </div>
          <button
            type="button"
            onClick={onExit}
            className="pointer-events-auto fco-skew border border-rose-500/50 bg-rose-950/85 px-4 py-1.5 font-display text-sm font-black tracking-wider text-rose-200 uppercase transition hover:bg-rose-900"
          >
            THOÁT TRẬN
          </button>
        </div>
      </div>

      {/* Bottom TV Goal Broadcast Banner (slides in for 4s on Goal) */}
      <div className="flex flex-col items-center gap-3">
        {hud.goalEvent && (
          <div
            ref={goalBannerRef}
            className="fco-skew-lg flex w-full max-w-2xl items-center justify-between overflow-hidden border-2 border-white/25 bg-[#070B14]/95 shadow-[0_14px_50px_rgba(0,0,0,0.85)]"
            style={{ borderLeft: `10px solid ${hud.goalEvent.teamColor}` }}
          >
            <div className="flex items-center gap-4 px-6 py-3">
              <div
                className="fco-skew px-3 py-1 font-display text-2xl font-black tracking-widest text-[#070B14]"
                style={{ backgroundColor: hud.goalEvent.teamColor }}
              >
                GOAL!
              </div>
              <div>
                <div className="font-display text-3xl leading-none font-black tracking-wide text-white uppercase">
                  {hud.goalEvent.scorerName}
                </div>
                <div className="mt-1 text-xs font-bold tracking-wider text-[#00E5FF] uppercase">
                  {hud.goalEvent.teamCode} · PHÚT {hud.goalEvent.minute}&apos;
                </div>
              </div>
            </div>
            <div className="bg-[#0F1B33] px-5 py-3 text-right">
              <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase">TỐC ĐỘ BÓNG</div>
              <div className="font-display text-3xl leading-none font-black text-[#C8FF00]">
                {hud.goalEvent.speedKmh} <span className="text-sm text-white">KM/H</span>
              </div>
            </div>
          </div>
        )}

        {/* Bottom HUD: Player Stamina (Left), Radar Minimap (Center), Shot Power Bar (Right) */}
        <div className="grid w-full grid-cols-3 items-end gap-4">
          <div className="fco-glass max-w-xs rounded-xl p-3 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display truncate text-lg font-black tracking-wide text-white uppercase">
                {hud.activePlayerName}
              </span>
              <span className="rounded bg-[#C8FF00]/20 px-1.5 py-0.5 text-xs font-black text-[#C8FF00]">
                OVR {hud.activePlayerOvr}
              </span>
            </div>
            <div className="mt-2">
              <div className="mb-1 flex justify-between text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                <span>Thể lực</span>
                <span>{staminaPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all duration-75 ${staminaPct > 35 ? 'bg-[#C8FF00]' : 'bg-[#F5C518]'}`}
                  style={{ width: `${staminaPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Center-Bottom Radar Minimap */}
          <div className="flex justify-center">
            <div className="relative h-28 w-44 overflow-hidden rounded-lg border border-[#00E5FF]/40 bg-[#071D18]/90 shadow-2xl backdrop-blur">
              <div className="absolute inset-y-0 left-1/2 w-px bg-white/30" />
              <div className="absolute top-1/2 left-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30" />
              {hud.radarPlayers.map((p, idx) => (
                <span
                  key={idx}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${
                    p.isHuman ? 'h-2.5 w-2.5 ring-2 ring-[#C8FF00]' : 'h-1.5 w-1.5'
                  }`}
                  style={{
                    left: `${Math.max(4, Math.min(96, p.x))}%`,
                    top: `${Math.max(6, Math.min(94, p.z))}%`,
                    backgroundColor: p.team === 0 ? hud.homeColor : hud.awayColor,
                  }}
                />
              ))}
              <span
                className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
                style={{
                  left: `${Math.max(3, Math.min(97, hud.radarBall.x))}%`,
                  top: `${Math.max(5, Math.min(95, hud.radarBall.z))}%`,
                }}
              />
            </div>
          </div>

          {/* Shot Power Bar */}
          <div className="flex justify-end">
            <div className="fco-glass w-full max-w-xs rounded-xl p-3 shadow-xl">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider uppercase">
                <span className={hud.isFinesse ? 'text-[#00E5FF]' : 'text-slate-300'}>
                  {hud.isFinesse ? 'Cứa lòng (Z+D)' : 'Lực sút (Giữ D)'}
                </span>
                <span className="font-display text-sm font-black text-[#C8FF00]">{powerPct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-[#00E5FF] via-[#C8FF00] to-rose-500 transition-all duration-75"
                  style={{ width: `${powerPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
