import { useEffect, useState } from 'react';
import { Radio, Sparkles, Volume2 } from 'lucide-react';
import { resolveR2AudioBase } from '../audio/StadiumAudioManager';
import { lobbyAudio } from '../audio/LobbyAudio';

interface SplashScreenProps {
  onEnter: () => void;
}

interface LoadStep {
  label: string;
  run: () => Promise<void>;
}

export function SplashScreen({ onEnter }: SplashScreenProps) {
  const [progress, setProgress] = useState(8);
  const [statusText, setStatusText] = useState('Khởi tạo kết nối sân vận động...');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const audioBase = resolveR2AudioBase();

    const steps: LoadStep[] = [
      {
        label: 'Đang nạp gói bình luận tiếng Việt (manifest.json)...',
        run: async () => {
          await fetch(`${audioBase}/manifest.json?t=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
        },
      },
      {
        label: 'Đang đồng bộ dữ liệu CLB & thị trường chuyển nhượng...',
        run: async () => {
          await Promise.all([
            fetch('/api/teams').catch(() => null),
            fetch('/api/events/recent').catch(() => null),
          ]);
        },
      },
      {
        label: 'Đang kiểm tra tài nguyên 3D sân vận động (.glb)...',
        run: async () => {
          await fetch('/assets/player.glb', { method: 'HEAD' }).catch(() => null);
        },
      },
    ];

    void (async () => {
      for (let i = 0; i < steps.length; i++) {
        if (cancelled) return;
        setStatusText(steps[i].label);
        await steps[i].run();
        if (cancelled) return;
        setProgress(Math.round(((i + 1) / steps.length) * 92));
      }
      await new Promise((r) => setTimeout(r, 260));
      if (cancelled) return;
      setProgress(100);
      setStatusText('Sân vận động đã sẵn sàng — Bấm VÀO SẢNH để kích hoạt âm thanh!');
      setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleEnter = async () => {
    await lobbyAudio.unlock();
    lobbyAudio.playConfirm();
    lobbyAudio.startBgm(1400);
    onEnter();
  };

  return (
    <div className="fco-stadium-bg relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 text-white">
      {/* Sweeping Stadium Spotlights */}
      <div className="fco-spotlight pointer-events-none absolute -top-40 left-1/4 h-[520px] w-[260px] bg-gradient-to-b from-[#00E5FF]/25 via-[#00E5FF]/5 to-transparent blur-3xl" />
      <div
        className="fco-spotlight pointer-events-none absolute -top-40 right-1/4 h-[520px] w-[260px] bg-gradient-to-b from-[#C8FF00]/20 via-[#C8FF00]/5 to-transparent blur-3xl"
        style={{ animationDelay: '-4.5s' }}
      />

      {/* Broadcast Badge */}
      <div className="fco-glass fco-skew mb-6 inline-flex items-center gap-2 px-4 py-1.5 text-[11px] font-bold tracking-[0.2em] text-[#00E5FF] uppercase">
        <Radio className="h-3.5 w-3.5 animate-pulse text-[#C8FF00]" />
        DARK STADIUM BROADCAST · SEASON 26
      </div>

      {/* Main Logo */}
      <div className="relative text-center">
        <h1 className="font-display text-7xl font-black tracking-wider text-white italic drop-shadow-[0_0_32px_rgba(0,229,255,0.35)] sm:text-8xl">
          FC RON <span className="text-[#C8FF00]">ONLINE</span>
        </h1>
        <p className="mt-2 text-xs font-semibold tracking-[0.28em] text-slate-300 uppercase">
          3D WebGL Stadium · Bình luận tiếng Việt PES 90Phút · Cloudflare D1 &amp; R2
        </p>
      </div>

      {/* Preloader Bar & Enter CTA */}
      <div className="fco-glass mt-10 w-full max-w-lg rounded-2xl p-6 shadow-2xl">
        <div className="mb-2 flex items-center justify-between text-xs font-bold">
          <span className="text-slate-300">{statusText}</span>
          <span className="font-display text-lg font-black text-[#C8FF00]">{progress}%</span>
        </div>

        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900/90 p-0.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#00E5FF] via-[#C8FF00] to-[#F5C518] transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="mt-6 flex flex-col items-center">
          <button
            type="button"
            disabled={!ready}
            onMouseEnter={() => ready && lobbyAudio.playHover()}
            onClick={() => void handleEnter()}
            className={`font-display inline-flex w-full items-center justify-center gap-3 py-3.5 text-2xl font-black tracking-widest uppercase ${
              ready
                ? 'fco-btn-neon cursor-pointer'
                : 'fco-skew cursor-not-allowed bg-slate-800/70 text-slate-500'
            }`}
          >
            <Sparkles className="h-5 w-5" />
            {ready ? 'VÀO SẢNH' : 'ĐANG NẠP TÀI NGUYÊN...'}
          </button>

          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
            <Volume2 className="h-3.5 w-3.5 text-[#00E5FF]" />
            <span>Bấm VÀO SẢNH để mở khóa Web Audio API, nhạc nền sảnh &amp; BLV tiếng Việt</span>
          </div>
        </div>
      </div>
    </div>
  );
}
