import { Award, Trophy } from 'lucide-react';
import { formatUsd, type Team } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';

export interface MatchSummaryData {
  homeTeam: Team;
  awayTeam: Team;
  homeScore: number;
  awayScore: number;
  prizeUsd: number;
  eloDelta: number;
  motmName: string;
}

interface PostMatchSummaryProps {
  data: MatchSummaryData;
  onContinue: () => void;
}

export function PostMatchSummary({ data, onContinue }: PostMatchSummaryProps) {
  const isWin = data.homeScore > data.awayScore;
  const isDraw = data.homeScore === data.awayScore;
  const banner = isWin ? 'CHIẾN THẮNG!' : isDraw ? 'HÒA KỊCH TÍNH!' : 'THẤT BẠI!';
  const bannerColor = isWin ? '#C8FF00' : isDraw ? '#00E5FF' : '#F43F5E';

  return (
    <div className="fco-stadium-bg fixed inset-0 z-50 flex items-center justify-center p-4 text-white">
      <div className="fco-glass w-full max-w-xl rounded-3xl p-7 text-center shadow-2xl">
        <div
          className="fco-skew inline-block px-5 py-1 font-display text-sm font-black tracking-[0.25em] text-[#070B14] uppercase"
          style={{ backgroundColor: bannerColor }}
        >
          FULL TIME · TỔNG KẾT TRẬN ĐẤU
        </div>

        <h1 className="font-display mt-3 text-5xl font-black tracking-wider uppercase" style={{ color: bannerColor }}>
          {banner}
        </h1>

        <div className="mt-5 grid grid-cols-3 items-center rounded-2xl border border-white/15 bg-[#070B14]/85 p-5">
          <div>
            <div className="font-display text-3xl font-black text-white">{data.homeTeam.code}</div>
            <div className="truncate text-xs text-slate-400">{data.homeTeam.name}</div>
          </div>
          <div className="font-display text-6xl font-black text-[#C8FF00]">
            {data.homeScore} – {data.awayScore}
          </div>
          <div>
            <div className="font-display text-3xl font-black text-white">{data.awayTeam.code}</div>
            <div className="truncate text-xs text-slate-400">{data.awayTeam.name}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-white/10 bg-slate-950/75 p-3">
            <Award className="mx-auto h-5 w-5 text-[#00E5FF]" />
            <div className="mt-1 text-[10px] font-bold text-slate-400 uppercase">MOTM</div>
            <div className="font-display truncate text-base font-black text-white">{data.motmName}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/75 p-3">
            <Trophy className="mx-auto h-5 w-5 text-[#F5C518]" />
            <div className="mt-1 text-[10px] font-bold text-slate-400 uppercase">TIỀN THƯỞNG</div>
            <div className="font-display text-lg font-black text-[#F5C518]">{formatUsd(data.prizeUsd)}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/75 p-3">
            <div className="text-[10px] font-bold text-slate-400 uppercase">ĐIỂM ELO</div>
            <div className="font-display mt-2 text-2xl font-black text-[#C8FF00]">
              {data.eloDelta >= 0 ? `+${data.eloDelta}` : data.eloDelta}
            </div>
          </div>
        </div>

        <button
          type="button"
          onMouseEnter={() => lobbyAudio.playHover()}
          onClick={() => {
            lobbyAudio.playClick();
            onContinue();
          }}
          className="fco-btn-neon font-display mt-6 w-full py-3 text-2xl font-black tracking-widest uppercase"
        >
          TIẾP TỤC VỀ SẢNH
        </button>
      </div>
    </div>
  );
}
