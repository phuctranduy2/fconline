import { useState } from 'react';
import { Gift, Sparkles, Star } from 'lucide-react';
import { api, formatUsd, type User, type UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';
import { Walkout3DScene } from './Walkout3DScene';

interface PackOpeningProps {
  user: User;
  onOpened: () => Promise<void>;
  onToast: (msg: string) => void;
}

const PACKS = [
  {
    id: 'standard' as const,
    name: 'Gói 84+ Khởi Đầu',
    price: 3_000_000,
    tag: 'HERO / FUT',
    desc: 'Cam kết 1 cầu thủ OVR 84+ ngẫu nhiên bổ sung đội hình.',
    accent: 'from-amber-500/25 to-emerald-500/15 border-amber-400/50',
  },
  {
    id: 'toty' as const,
    name: 'Gói 87+ TOTY / 25TS',
    price: 10_000_000,
    tag: '25TY / FS',
    desc: 'Tỉ lệ cao nổ siêu sao OVR 87–91 (Mbappe, Bellingham, Salah...).',
    accent: 'from-[#00E5FF]/25 to-blue-600/15 border-[#00E5FF]/60',
  },
  {
    id: 'superstar' as const,
    name: 'Gói 89+ Siêu Sao',
    price: 22_000_000,
    tag: 'TOTY GOLD',
    desc: 'Chỉ gồm những siêu sao đỉnh nhất thế giới OVR 89–91!',
    accent: 'from-[#F5C518]/30 to-[#C8FF00]/15 border-[#F5C518]',
  },
];

export function PackOpening({ user, onOpened, onToast }: PackOpeningProps) {
  const [opening, setOpening] = useState(false);
  const [pulledCard, setPulledCard] = useState<UserCard | null>(null);

  const handleOpen = async (packId: 'standard' | 'toty' | 'superstar') => {
    if (opening || pulledCard) return;
    setOpening(true);
    lobbyAudio.playConfirm();
    try {
      const res = await api.openPack(user.id, packId);
      setPulledCard(res.card);
      await onOpened();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể mở gói thẻ');
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 3D Three.js Walkout Tunnel & Stage */}
      {pulledCard && (
        <Walkout3DScene
          card={pulledCard}
          onFinish={() => setPulledCard(null)}
        />
      )}

      {/* Pack Shop Header */}
      <div className="fco-glass rounded-2xl p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-black tracking-[0.25em] text-[#00E5FF] uppercase">
              EA FC WALKOUT STORE · MỞ THẺ 3 NHỊP
            </div>
            <h2 className="font-display mt-0.5 flex items-center gap-2 text-3xl font-black text-white uppercase">
              <Gift className="h-6 w-6 text-[#C8FF00]" /> CỬA HÀNG GÓI THẺ SIÊU SAO
            </h2>
          </div>
          <div className="fco-skew bg-[#F5C518]/15 px-4 py-1.5 font-display text-xl font-black text-[#F5C518]">
            SỐ DƯ: {formatUsd(user.balance)}
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {PACKS.map((pk) => (
            <div
              key={pk.id}
              className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-gradient-to-b p-5 shadow-xl ${pk.accent}`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="fco-skew bg-black/50 px-2.5 py-0.5 font-display text-xs font-black tracking-widest text-[#C8FF00]">
                    {pk.tag}
                  </span>
                  <Star className="h-5 w-5 text-[#F5C518]" />
                </div>
                <div className="my-6 flex justify-center">
                  <div className="flex h-28 w-24 items-center justify-center rounded-xl border-2 border-white/25 bg-[#070B14]/80 shadow-[0_0_30px_rgba(0,229,255,0.25)]">
                    <Sparkles className="h-11 w-11 text-[#F5C518]" />
                  </div>
                </div>
                <h3 className="font-display text-2xl font-black text-white uppercase">{pk.name}</h3>
                <p className="mt-1 text-xs text-slate-300">{pk.desc}</p>
              </div>

              <button
                type="button"
                onMouseEnter={() => lobbyAudio.playHover()}
                onClick={() => void handleOpen(pk.id)}
                className="fco-btn-neon font-display mt-5 w-full py-2.5 text-xl font-black tracking-wider uppercase"
              >
                MỞ NGAY · {formatUsd(pk.price)}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
