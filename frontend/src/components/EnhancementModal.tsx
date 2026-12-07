import { useEffect, useRef, useState } from 'react';
import { Flame, Sparkles, X } from 'lucide-react';
import { api, formatUsd, type UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';
import { PremiumPlayerCard } from './PremiumPlayerCard';

interface EnhancementModalProps {
  userId: number;
  card: UserCard;
  benchCards?: UserCard[];
  onClose: () => void;
  onCompleted: () => Promise<void>;
}

type Phase = 'idle' | 'charging' | 'blackout' | 'result';

function playHeartbeatSequence(durationMs = 2500): void {
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const beats = [0, 0.55, 1.0, 1.38, 1.7, 1.96, 2.18, 2.36];
  beats.forEach((offsetSec, i) => {
    if (offsetSec * 1000 > durationMs) return;
    const t = ctx.currentTime + offsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(68 + i * 5, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.14);
    gain.gain.setValueAtTime(0.24, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  });
  window.setTimeout(() => void ctx.close().catch(() => {}), durationMs + 400);
}

export function EnhancementModal({ userId, card, benchCards = [], onClose, onCompleted }: EnhancementModalProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [selectedFodder, setSelectedFodder] = useState<number[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    success: boolean;
    nextGrade: number;
    nextOvr: number;
    cost: number;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const fodderPool = benchCards.filter((c) => c.is_in_squad === 0 && c.user_card_id !== card.user_card_id);
  const baseRates: Record<number, number> = { 1: 95, 2: 85, 3: 72, 4: 58, 5: 42, 6: 28, 7: 16 };
  const bonusPct = selectedFodder.reduce((sum, id) => {
    const fc = fodderPool.find((x) => x.user_card_id === id);
    return sum + (fc && fc.ovr >= 86 ? 12 : 7);
  }, 0);
  const totalChancePct = Math.min(98, (baseRates[card.grade] ?? 15) + bonusPct);
  const bars = Math.max(1, Math.min(5, Math.ceil(totalChancePct / 20)));

  const toggleFodder = (id: number) => {
    setSelectedFodder((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 5 ? [...prev, id] : prev,
    );
  };

  const estCost = Math.round(Math.max(250_000, card.price * 0.08 * card.grade));

  // Canvas gold/neon confetti burst when success >= +5
  useEffect(() => {
    if (phase !== 'result' || !result?.success || result.nextGrade < 5 || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#F5C518', '#C8FF00', '#00E5FF', '#FFFFFF'];
    const particles = Array.from({ length: 140 }, () => ({
      x: canvas.width / 2 + (Math.random() - 0.5) * 160,
      y: canvas.height / 2 + (Math.random() - 0.5) * 80,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 13 - 3,
      size: 4 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.25,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 1,
    }));

    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28;
        p.rot += p.vrot;
        p.life -= 0.012;
        if (p.life > 0) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
        }
      }
      if (alive) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, result]);

  const handleStartUpgrade = async () => {
    if (phase !== 'idle') return;
    setErrorMsg(null);
    lobbyAudio.playConfirm();
    setPhase('charging');
    playHeartbeatSequence(2500);

    try {
      const apiPromise = api.upgradeCard(userId, card.user_card_id, selectedFodder);
      await new Promise((r) => setTimeout(r, 2500));
      setPhase('blackout');
      const [res] = await Promise.all([apiPromise, new Promise((r) => setTimeout(r, 600))]);
      setResult({
        success: res.success,
        nextGrade: res.nextGrade,
        nextOvr: res.nextOvr,
        cost: res.cost,
      });
      setPhase('result');
      await onCompleted();
    } catch (err) {
      setPhase('idle');
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi nâng cấp thẻ');
    }
  };

  const displayCard: UserCard = result
    ? { ...card, grade: result.nextGrade, ovr: result.nextOvr }
    : card;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04070E]/90 p-4 backdrop-blur-md">
      {/* Confetti Canvas */}
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-50" />

      {/* 0.6s Dramatic Blackout Overlay */}
      {phase === 'blackout' && <div className="fixed inset-0 z-50 bg-black transition-opacity duration-200" />}

      <div className="fco-glass relative w-full max-w-2xl overflow-hidden rounded-3xl p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-black tracking-[0.25em] text-[#00E5FF] uppercase">
              ENHANCEMENT CHAMBER · NÂNG CẤP THẺ
            </div>
            <h2 className="font-display text-3xl font-black text-white uppercase">
              {card.name} <span className="text-[#F5C518]">+{card.grade} → +{Math.min(8, card.grade + 1)}</span>
            </h2>
          </div>
          {phase !== 'charging' && phase !== 'blackout' && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 p-2 text-slate-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Center Stage: Fodder Beams -> Main Card */}
        <div className="relative my-6 flex items-center justify-center gap-6">
          {/* Left Fodder */}
          <div
            className={`hidden h-36 w-24 flex-col items-center justify-center rounded-xl border border-[#00E5FF]/40 bg-slate-950/80 text-center transition-all duration-700 sm:flex ${
              phase === 'charging' ? 'translate-x-12 scale-75 opacity-25 shadow-[0_0_30px_#00E5FF]' : ''
            }`}
          >
            <Sparkles className="h-6 w-6 text-[#00E5FF]" />
            <span className="mt-1 text-[10px] font-black text-slate-300">PHÔI OVR 82</span>
          </div>

          {/* Main Card */}
          <div className={phase === 'charging' ? 'animate-pulse scale-105 transition-transform' : ''}>
            <PremiumPlayerCard card={displayCard} size="md" flippable={false} />
          </div>

          {/* Right Fodder */}
          <div
            className={`hidden h-36 w-24 flex-col items-center justify-center rounded-xl border border-[#C8FF00]/40 bg-slate-950/80 text-center transition-all duration-700 sm:flex ${
              phase === 'charging' ? '-translate-x-12 scale-75 opacity-25 shadow-[0_0_30px_#C8FF00]' : ''
            }`}
          >
            <Sparkles className="h-6 w-6 text-[#C8FF00]" />
            <span className="mt-1 text-[10px] font-black text-slate-300">PHÔI OVR 82</span>
          </div>
        </div>

        {phase === 'charging' && (
          <div className="text-center font-display text-2xl font-black tracking-widest text-[#C8FF00] uppercase animate-pulse">
            ĐANG HỘI TỤ NĂNG LƯỢNG...
          </div>
        )}

        {phase === 'result' && result && (
          <div className="text-center">
            <div
              className={`font-display text-4xl font-black tracking-wider uppercase ${
                result.success ? 'text-[#C8FF00]' : 'text-rose-400'
              }`}
            >
              {result.success
                ? `THÀNH CÔNG! LÊN +${result.nextGrade} (OVR ${result.nextOvr})`
                : `THẤT BẠI! CÒN +${result.nextGrade} (OVR ${result.nextOvr})`}
            </div>
            {result.success && result.nextGrade >= 5 && (
              <p className="mt-1 text-xs font-bold text-[#F5C518]">
                🔥 Đã phát sóng thông báo lên Live Ticker toàn server!
              </p>
            )}
            <button
              type="button"
              onClick={onClose}
              className="fco-btn-neon font-display mt-4 px-8 py-2.5 text-xl font-black uppercase"
            >
              XÁC NHẬN
            </button>
          </div>
        )}

        {phase === 'idle' && (
          <div className="flex flex-col items-center gap-3">
            {/* 5-Bar Success Chance Meter */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-300">TỈ LỆ THÀNH CÔNG:</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span
                    key={n}
                    className={`h-2.5 w-6 rounded-sm ${n <= bars ? 'bg-[#C8FF00] shadow-[0_0_8px_#C8FF00]' : 'bg-slate-800'}`}
                  />
                ))}
              </div>
              <span className="font-display text-base font-black text-[#C8FF00]">{totalChancePct}%</span>
            </div>

            {/* Select Fodder Cards from Bench */}
            {fodderPool.length > 0 && (
              <div className="w-full rounded-xl border border-white/10 bg-slate-950/70 p-2.5">
                <div className="mb-1.5 text-[10px] font-black tracking-wider text-[#00E5FF] uppercase">
                  CHỌN PHÔI TỪ KHO DỰ BỊ ({selectedFodder.length}/5) ĐỂ TĂNG TỈ LỆ
                </div>
                <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
                  {fodderPool.map((fc) => {
                    const picked = selectedFodder.includes(fc.user_card_id);
                    return (
                      <button
                        key={fc.user_card_id}
                        type="button"
                        onClick={() => {
                          lobbyAudio.playClick();
                          toggleFodder(fc.user_card_id);
                        }}
                        className={`rounded border px-2 py-0.5 text-[10px] font-bold transition ${
                          picked
                            ? 'border-[#C8FF00] bg-[#C8FF00]/20 text-[#C8FF00]'
                            : 'border-white/15 bg-slate-900 text-slate-300 hover:border-[#00E5FF]'
                        }`}
                      >
                        {fc.name} ({fc.ovr}) {fc.ovr >= 86 ? '+12%' : '+7%'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="text-xs font-semibold text-slate-300">
              Chi phí nâng cấp: <b className="text-[#F5C518]">{formatUsd(estCost)}</b>
            </div>
            {errorMsg && <div className="text-xs font-bold text-rose-400">{errorMsg}</div>}
            <button
              type="button"
              disabled={card.grade >= 8}
              onClick={() => void handleStartUpgrade()}
              className="fco-btn-neon font-display inline-flex items-center gap-2 px-10 py-3 text-2xl font-black tracking-wider uppercase disabled:opacity-40"
            >
              <Flame className="h-5 w-5" />
              {card.grade >= 8 ? 'ĐÃ ĐẠT CẤP TỐI ĐA (+8)' : `BẮT ĐẦU ĐẬP +${card.grade + 1}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
