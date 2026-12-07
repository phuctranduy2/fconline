import { useState } from 'react';
import { Search, Store } from 'lucide-react';
import { formatUsd, type MarketListing, type Player, type User } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';
import { getPositionColor, PlayerSilhouette } from './PremiumPlayerCard';

interface TransferMarketProps {
  user: User;
  players: Player[];
  listings: MarketListing[];
  playerQuery: string;
  onQueryChange: (q: string) => void;
  onSearch: () => void;
  onBuyPlayer: (playerId: number) => void;
  onBuyListing: (listingId: number, playerName: string) => void;
}

function MiniAvatar({ playerId, name }: { playerId: number; name: string }) {
  const [err, setErr] = useState(false);
  if (err) {
    return (
      <div className="h-9 w-9 shrink-0 overflow-hidden rounded bg-slate-900/90 p-0.5">
        <PlayerSilhouette />
      </div>
    );
  }
  return (
    <img
      src={`/r2/avatars/${playerId}.png`}
      alt={name}
      onError={() => setErr(true)}
      className="h-9 w-9 shrink-0 rounded bg-slate-900/90 object-contain object-bottom"
    />
  );
}

export function TransferMarket({
  user,
  players,
  listings,
  playerQuery,
  onQueryChange,
  onSearch,
  onBuyPlayer,
  onBuyListing,
}: TransferMarketProps) {
  const [posFilter, setPosFilter] = useState<'ALL' | 'ATK' | 'MID' | 'DEF' | 'GK'>('ALL');
  const [sortBy, setSortBy] = useState<'ovr' | 'price_asc' | 'price_desc'>('ovr');

  const visiblePlayers = players
    .filter((p) => {
      if (posFilter === 'ALL') return true;
      const pos = p.position.toUpperCase();
      if (posFilter === 'GK') return pos === 'GK';
      if (posFilter === 'DEF') return ['CB', 'LB', 'RB', 'LWB', 'RWB'].includes(pos);
      if (posFilter === 'MID') return ['CM', 'CDM', 'CAM', 'LM', 'RM'].includes(pos);
      return ['ST', 'CF', 'LW', 'RW'].includes(pos);
    })
    .sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      return b.base_ovr - a.base_ovr;
    });

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Main FC Online Transfer Table */}
      <div className="fco-glass rounded-2xl p-5 lg:col-span-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display flex items-center gap-2 text-2xl font-black tracking-wide text-[#C8FF00] uppercase">
            <Store className="h-5 w-5" /> THỊ TRƯỜNG CHUYỂN NHƯỢNG (TTCN)
          </h2>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={playerQuery}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onSearch()}
                placeholder="Tìm tên cầu thủ, CLB..."
                className="w-48 rounded-lg border border-white/15 bg-slate-950/85 py-1.5 pr-3 pl-8 text-xs text-white outline-none focus:border-[#00E5FF] sm:w-56"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                lobbyAudio.playClick();
                onSearch();
              }}
              className="fco-tab px-4 py-1.5 font-display text-sm font-black tracking-wider text-[#00E5FF] uppercase"
            >
              TÌM
            </button>
          </div>
        </div>

        {/* Position & Sort Filters */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['ALL', 'Tất cả'],
                ['ATK', 'Tiền đạo'],
                ['MID', 'Tiền vệ'],
                ['DEF', 'Hậu vệ'],
                ['GK', 'Thủ môn'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  lobbyAudio.playClick();
                  setPosFilter(id);
                }}
                className={`fco-tab px-2.5 py-1 text-[11px] font-black ${
                  posFilter === id ? 'fco-tab-active' : 'text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'ovr' | 'price_asc' | 'price_desc')}
            className="rounded border border-white/15 bg-slate-950/85 px-2.5 py-1 text-[11px] font-bold text-slate-200 outline-none focus:border-[#00E5FF]"
          >
            <option value="ovr">Sắp xếp: OVR cao nhất</option>
            <option value="price_asc">Giá: Thấp → Cao</option>
            <option value="price_desc">Giá: Cao → Thấp</option>
          </select>
        </div>

        <div className="max-h-[540px] overflow-y-auto pr-1">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#0A1224] text-[10px] font-black tracking-widest text-slate-400 uppercase">
              <tr className="border-b border-white/15">
                <th className="py-2.5 pl-2">Cầu thủ</th>
                <th className="py-2.5 text-center">OVR / Cấp</th>
                <th className="py-2.5 text-right">Giá ($)</th>
                <th className="py-2.5 pr-2 text-right">Giao dịch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {visiblePlayers.map((p) => {
                const posColor = getPositionColor(p.position);
                return (
                  <tr
                    key={p.id}
                    className="transition hover:bg-white/[0.04]"
                  >
                    <td className="py-2 pl-2">
                      <div className="flex items-center gap-2.5">
                        <MiniAvatar playerId={p.id} name={p.name} />
                        <span
                          className="w-9 shrink-0 rounded py-0.5 text-center font-display text-[11px] font-black text-[#070B14]"
                          style={{ backgroundColor: posColor }}
                        >
                          {p.position}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-display text-base leading-tight font-black text-white uppercase">
                            {p.name}
                          </div>
                          <div className="truncate text-[10px] text-slate-400">
                            {p.club} · {p.nation}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 text-center">
                      <span className="font-display text-lg font-black text-white">{p.base_ovr}</span>
                      <span className="ml-1.5 rounded bg-amber-700 px-1.5 py-0.5 text-[10px] font-black text-amber-50">
                        +1
                      </span>
                    </td>
                    <td className="py-2 text-right font-display text-lg font-black text-[#F5C518]">
                      {formatUsd(p.price)}
                    </td>
                    <td className="py-2 pr-2 text-right">
                      <button
                        type="button"
                        onMouseEnter={() => lobbyAudio.playHover()}
                        onClick={() => {
                          lobbyAudio.playClick();
                          onBuyPlayer(p.id);
                        }}
                        className="fco-btn-neon px-4 py-1 font-display text-sm font-black tracking-wider uppercase"
                      >
                        MUA
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right: P2P Manager Listings */}
      <div className="fco-glass rounded-2xl p-5 lg:col-span-4">
        <h2 className="font-display mb-4 text-xl font-black tracking-wide text-[#00E5FF] uppercase">
          SÀN P2P GIỮA HLV ({listings.length})
        </h2>
        <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
          {listings.length === 0 ? (
            <p className="rounded-xl border border-white/10 bg-slate-950/60 p-4 text-xs text-slate-400">
              Chưa có thẻ nào được rao bán. Vào tab <b className="text-white">ĐỘI HÌNH</b> để rao bán thẻ dự bị lên sàn P2P!
            </p>
          ) : (
            listings.map((l) => {
              const posColor = getPositionColor(l.position);
              return (
                <div
                  key={l.listing_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/75 p-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="rounded px-1.5 py-0.5 font-display text-[10px] font-black text-[#070B14]"
                      style={{ backgroundColor: posColor }}
                    >
                      {l.position}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-display text-base font-black text-white uppercase">
                        {l.name}{' '}
                        <span className="text-[#F5C518]">+{l.grade}</span>{' '}
                        <span className="text-[#C8FF00]">({l.ovr})</span>
                      </div>
                      <div className="text-[10px] text-slate-400">HLV: {l.seller_name}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={l.seller_id === user.id}
                    onClick={() => {
                      lobbyAudio.playClick();
                      onBuyListing(l.listing_id, l.name);
                    }}
                    className="fco-btn-neon shrink-0 px-3 py-1 font-display text-xs font-black uppercase disabled:opacity-40"
                  >
                    {l.seller_id === user.id ? 'CỦA BẠN' : formatUsd(l.price)}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
