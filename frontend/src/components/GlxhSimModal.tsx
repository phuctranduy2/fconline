import { useEffect, useRef, useState } from 'react';
import { Shield, Swords, Trophy, Zap } from 'lucide-react';
import { api, formatUsd, type Team, type User, type UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';

interface GlxhSimModalProps {
  user: User;
  homeTeam: Team;
  awayTeam: Team;
  startingXI: UserCard[];
  onClose: () => void;
  onFinished: () => Promise<void>;
}

type Tactic = 'defensive' | 'balanced' | 'attacking';

export function GlxhSimModal({
  user,
  homeTeam,
  awayTeam,
  startingXI,
  onClose,
  onFinished,
}: GlxhSimModalProps) {
  const [minute, setMinute] = useState(0);
  const [homeScore, setHomeScore] = useState(0);
  const [awayScore, setAwayScore] = useState(0);
  const [homeShots, setHomeShots] = useState(0);
  const [awayShots, setAwayShots] = useState(0);
  const [possession, setPossession] = useState(52);
  const [tactic, setTactic] = useState<Tactic>('balanced');
  const [feed, setFeed] = useState<Array<{ min: number; text: string; highlight?: boolean }>>([
    { min: 0, text: `Tiếng còi khai cuộc! ${homeTeam.name} vs ${awayTeam.name} (GLXH)` },
  ]);
  const [reward, setReward] = useState<{ prizeUsd: number; eloDelta: number } | null>(null);

  const tacticRef = useRef<Tactic>('balanced');
  const scoreRef = useRef({ h: 0, a: 0 });
  tacticRef.current = tactic;

  const attackers = startingXI.filter((c) => ['ST', 'CF', 'LW', 'RW', 'CAM'].includes(c.position));
  const scorersPool = attackers.length > 0 ? attackers : startingXI;

  useEffect(() => {
    let min = 0;
    const timer = window.setInterval(() => {
      min += 2;
      setMinute(Math.min(90, min));

      const tac = tacticRef.current;
      const homeAtkChance = tac === 'attacking' ? 0.085 : tac === 'defensive' ? 0.04 : 0.062;
      const awayAtkChance = tac === 'attacking' ? 0.068 : tac === 'defensive' ? 0.032 : 0.048;

      setPossession((p) => {
        const target = tac === 'attacking' ? 58 : tac === 'defensive' ? 44 : 52;
        return Math.round(p + (target - p) * 0.2 + (Math.random() - 0.5) * 3);
      });

      if (Math.random() < homeAtkChance) {
        setHomeShots((s) => s + 1);
        const p = scorersPool[Math.floor(Math.random() * Math.max(1, scorersPool.length))];
        const pname = p?.name ?? 'Tiền đạo';
        if (Math.random() < 0.42) {
          scoreRef.current.h += 1;
          setHomeScore(scoreRef.current.h);
          lobbyAudio.playConfirm();
          setFeed((f) => [{ min, text: `⚽ VÀOOO! ${pname} lập công cho ${homeTeam.code}!`, highlight: true }, ...f]);
        } else {
          setFeed((f) => [{ min, text: `🔥 ${pname} tung cú sút nguy hiểm nhưng thủ môn cản phá!` }, ...f]);
        }
      } else if (Math.random() < awayAtkChance) {
        setAwayShots((s) => s + 1);
        if (Math.random() < 0.36) {
          scoreRef.current.a += 1;
          setAwayScore(scoreRef.current.a);
          setFeed((f) => [{ min, text: `⚽ ${awayTeam.code} phản công sắc bén và ghi bàn!`, highlight: true }, ...f]);
        } else {
          setFeed((f) => [{ min, text: `🧤 Thủ môn ${homeTeam.code} bay người cứu thua xuất sắc!` }, ...f]);
        }
      }

      if (min >= 90) {
        window.clearInterval(timer);
        setFeed((f) => [{ min: 90, text: '🏁 HẾT GIỜ! Trận đấu GLXH khép lại!' }, ...f]);
        void api
          .submitMatch({
            homeUserId: user.id,
            homeScore: scoreRef.current.h,
            awayScore: scoreRef.current.a,
            mode: '3d',
          })
          .then(async (res) => {
            setReward({ prizeUsd: res.match.prizeUsd, eloDelta: res.match.eloDelta });
            await onFinished();
          });
      }
    }, 260);

    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04070E]/92 p-4 backdrop-blur-md">
      <div className="fco-glass w-full max-w-2xl rounded-3xl p-6 shadow-2xl">
        {/* Top Broadcast Scoreboard */}
        <div className="mb-4 flex items-center justify-between">
          <span className="fco-skew bg-[#00E5FF] px-3 py-0.5 font-display text-xs font-black tracking-widest text-[#070B14] uppercase">
            GLXH · MANAGER MODE LIVE
          </span>
          <span className="font-display text-2xl font-black text-[#C8FF00]">
            {String(minute).padStart(2, '0')}&apos;
          </span>
        </div>

        <div className="grid grid-cols-3 items-center rounded-2xl border border-white/15 bg-[#070B14]/85 p-4 text-center">
          <div>
            <div className="font-display text-2xl font-black text-white">{homeTeam.code}</div>
            <div className="truncate text-[11px] text-slate-400">{homeTeam.name}</div>
          </div>
          <div className="font-display text-5xl font-black text-[#C8FF00]">
            {homeScore} – {awayScore}
          </div>
          <div>
            <div className="font-display text-2xl font-black text-white">{awayTeam.code}</div>
            <div className="truncate text-[11px] text-slate-400">{awayTeam.name}</div>
          </div>
        </div>

        {/* Live Stats */}
        <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-white/10 bg-slate-950/70 p-2.5">
            <div className="mb-1 flex justify-between font-bold text-slate-300">
              <span>{possession}%</span>
              <span className="text-[10px] text-slate-400 uppercase">Kiểm soát bóng</span>
              <span>{100 - possession}%</span>
            </div>
            <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div className="bg-[#C8FF00]" style={{ width: `${possession}%` }} />
              <div className="flex-1 bg-[#00E5FF]" />
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/70 p-2.5">
            <div className="mb-1 flex justify-between font-bold text-slate-300">
              <span className="text-[#C8FF00]">{homeShots}</span>
              <span className="text-[10px] text-slate-400 uppercase">Số cú sút</span>
              <span className="text-[#00E5FF]">{awayShots}</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800" />
          </div>
        </div>

        {/* Live Tactics Switcher */}
        {minute < 90 && (
          <div className="mt-4 grid grid-cols-3 gap-2">
            {(
              [
                ['defensive', 'Phòng ngự', Shield],
                ['balanced', 'Cân bằng', Zap],
                ['attacking', 'Tấn công', Swords],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  lobbyAudio.playClick();
                  setTactic(id);
                }}
                className={`fco-tab inline-flex items-center justify-center gap-1.5 py-2 text-xs font-black uppercase ${
                  tactic === id ? 'fco-tab-active' : 'text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
        )}

        {/* Live Match Feed */}
        <div className="mt-4 max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/75 p-3 text-xs">
          {feed.map((item, idx) => (
            <div
              key={idx}
              className={`flex items-center gap-2 ${item.highlight ? 'font-black text-[#C8FF00]' : 'text-slate-300'}`}
            >
              <span className="w-8 shrink-0 font-display text-sm font-black text-[#00E5FF]">{item.min}&apos;</span>
              <span>{item.text}</span>
            </div>
          ))}
        </div>

        {/* Full-Time Reward Footer */}
        {reward && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C8FF00]/40 bg-[#C8FF00]/10 p-4">
            <div className="flex items-center gap-3">
              <Trophy className="h-7 w-7 text-[#F5C518]" />
              <div>
                <div className="font-display text-xl font-black text-white uppercase">
                  THƯỞNG: <span className="text-[#F5C518]">{formatUsd(reward.prizeUsd)}</span> · ELO{' '}
                  <span className="text-[#C8FF00]">
                    {reward.eloDelta >= 0 ? `+${reward.eloDelta}` : reward.eloDelta}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300">Đã cập nhật BXH &amp; phát sóng lên Live Ticker</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                lobbyAudio.playClick();
                onClose();
              }}
              className="fco-btn-neon font-display px-6 py-2 text-lg font-black uppercase"
            >
              VỀ SẢNH
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
