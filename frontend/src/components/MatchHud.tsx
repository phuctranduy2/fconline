import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import type { HudSnapshot } from '../game/StadiumScene';

interface MatchHudProps {
  hud: HudSnapshot;
  onExit: () => void;
}

export function MatchHud({ hud, onExit }: MatchHudProps) {
  const goalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hud.goalBanner && goalRef.current) {
      gsap.fromTo(
        goalRef.current,
        { scale: 0.72, opacity: 0, y: -20 },
        { scale: 1, opacity: 1, y: 0, duration: 0.45, ease: 'back.out(1.7)' },
      );
    }
  }, [hud.goalBanner]);

  const powerPct = Math.round(hud.shotPower * 100);
  const staminaPct = Math.round(hud.stamina);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 select-none">
      {/* Top Broadcast Scoreboard & Exit Button */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center overflow-hidden rounded-lg border border-slate-700/80 bg-slate-950/90 shadow-2xl backdrop-blur">
          <div className="flex items-center gap-2 px-3 py-1.5" style={{ borderLeft: `5px solid ${hud.homeColor}` }}>
            <span className="text-xs font-extrabold tracking-wider text-slate-200">{hud.homeCode}</span>
            <span className="text-xl font-black text-white">{hud.homeScore}</span>
          </div>
          <div className="bg-slate-800/90 px-2.5 py-2 text-xs font-bold text-emerald-400 tabular-nums">
            {String(hud.matchMinute).padStart(2, '0')}&apos;
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5" style={{ borderRight: `5px solid ${hud.awayColor}` }}>
            <span className="text-xl font-black text-white">{hud.awayScore}</span>
            <span className="text-xs font-extrabold tracking-wider text-slate-200">{hud.awayCode}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden rounded-lg border border-slate-700/70 bg-slate-950/80 px-3 py-1.5 text-[11px] text-slate-300 lg:block">
            <span className="font-bold text-emerald-400">PC Controls:</span> Mũi tên/WASD Di chuyển ·{' '}
            <kbd className="rounded bg-slate-800 px-1">E/Shift</kbd> Chạy nhanh ·{' '}
            <kbd className="rounded bg-slate-800 px-1">S</kbd> Chuyền ·{' '}
            <kbd className="rounded bg-slate-800 px-1">D</kbd> Sút / Xoạc ·{' '}
            <kbd className="rounded bg-slate-800 px-1">Z+D</kbd> Cứa lòng ·{' '}
            <kbd className="rounded bg-slate-800 px-1">Tab</kbd> Đổi người
          </div>
          <button
            type="button"
            onClick={onExit}
            className="pointer-events-auto rounded-lg border border-rose-500/50 bg-rose-950/80 px-3 py-1.5 text-xs font-bold text-rose-200 transition hover:bg-rose-900"
          >
            Thoát trận
          </button>
        </div>
      </div>

      {/* Center Goal Banner */}
      <div className="flex flex-col items-center gap-2">
        {hud.goalBanner && (
          <div
            ref={goalRef}
            className="rounded-2xl border-2 border-amber-400 bg-gradient-to-r from-emerald-950/95 via-slate-950/95 to-emerald-950/95 px-8 py-3 text-center shadow-2xl"
          >
            <div className="text-3xl font-black tracking-widest text-amber-300 drop-shadow">{hud.goalBanner}</div>
          </div>
        )}
      </div>

      {/* Bottom HUD: Player Stamina (Left), Radar Minimap (Bottom-Center), Shot Power Bar (Right & Bottom) */}
      <div className="grid grid-cols-3 items-end gap-4">
        {/* Active Player + Stamina Bar */}
        <div className="max-w-xs rounded-xl border border-slate-700/80 bg-slate-950/88 p-3 shadow-xl backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-extrabold text-white">{hud.activePlayerName}</span>
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-xs font-black text-emerald-300">
              OVR {hud.activePlayerOvr}
            </span>
          </div>
          <div className="mt-2">
            <div className="mb-1 flex justify-between text-[10px] font-bold tracking-wider text-slate-400 uppercase">
              <span>Thể lực (E / Shift)</span>
              <span>{staminaPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-75 ${staminaPct > 35 ? 'bg-emerald-400' : 'bg-amber-400'}`}
                style={{ width: `${staminaPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Center-Bottom Radar Minimap */}
        <div className="flex justify-center">
          <div className="relative h-28 w-44 overflow-hidden rounded-lg border border-emerald-500/50 bg-emerald-950/85 shadow-2xl backdrop-blur">
            {/* Pitch lines */}
            <div className="absolute inset-y-0 left-1/2 w-px bg-white/30" />
            <div className="absolute top-1/2 left-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30" />
            <div className="absolute top-1/4 left-0 h-1/2 w-4 border border-l-0 border-white/30" />
            <div className="absolute top-1/4 right-0 h-1/2 w-4 border border-r-0 border-white/30" />

            {hud.radarPlayers.map((p, i) => (
              <span
                key={i}
                className={`absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                  p.isHuman
                    ? 'z-10 h-2.5 w-2.5 bg-amber-300 ring-2 ring-white'
                    : p.team === 0
                      ? 'bg-emerald-400'
                      : 'bg-rose-400'
                }`}
                style={{ left: `${p.x}%`, top: `${p.z}%` }}
              />
            ))}
            <span
              className="absolute z-20 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
              style={{ left: `${hud.radarBall.x}%`, top: `${hud.radarBall.z}%` }}
            />
          </div>
        </div>

        {/* Bottom-Right Shot Power Bar (Hold D / Z+D) */}
        <div className="ml-auto w-full max-w-xs rounded-xl border border-slate-700/80 bg-slate-950/88 p-3 shadow-xl backdrop-blur">
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-slate-400 uppercase">
            <span>{hud.isFinesse ? 'Lực Cứa lòng (Z + D)' : 'Lực Sút (Giữ D)'}</span>
            <span className={hud.isChargingShot ? 'text-amber-300' : 'text-slate-400'}>
              {hud.isChargingShot ? `${powerPct}%` : 'Sẵn sàng'}
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-75 ${
                hud.isFinesse
                  ? 'bg-gradient-to-r from-sky-400 to-indigo-500'
                  : 'bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500'
              }`}
              style={{ width: `${hud.isChargingShot ? powerPct : 0}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
