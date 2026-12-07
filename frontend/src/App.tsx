import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { api, formatUsd, type MarketListing, type Player, type ServerEvent, type Team, type User, type UserCard } from './api/client';
import { StadiumScene, type HudSnapshot, type MatchPlayerSpec } from './game/StadiumScene';
import { StadiumAudioManager } from './audio/StadiumAudioManager';
import { lobbyAudio } from './audio/LobbyAudio';
import { MatchBroadcastHUD } from './components/MatchBroadcastHUD';
import { SplashScreen } from './components/SplashScreen';
import { MainLobby, type LobbyTab } from './components/MainLobby';
import { PreMatchVSScreen, type PreMatchOptions } from './components/PreMatchVSScreen';
import { SquadBuilder } from './components/SquadBuilder';
import { EnhancementModal } from './components/EnhancementModal';
import { TransferMarket } from './components/TransferMarket';
import { PackOpening } from './components/PackOpening';
import { GlxhSimModal } from './components/GlxhSimModal';
import { PostMatchSummary, type MatchSummaryData } from './components/PostMatchSummary';

const SLOTS = ['GK', 'LB', 'CB1', 'CB2', 'RB', 'CDM', 'CM1', 'CM2', 'LW', 'ST', 'RW'];

const INITIAL_HUD: HudSnapshot = {
  homeName: 'Home',
  homeCode: 'HOM',
  homeColor: '#dc2626',
  awayName: 'Away',
  awayCode: 'AWY',
  awayColor: '#2563eb',
  homeScore: 0,
  awayScore: 0,
  matchMinute: 0,
  shotPower: 0,
  isChargingShot: false,
  isFinesse: false,
  stamina: 100,
  activePlayerName: '',
  activePlayerOvr: 80,
  radarPlayers: [],
  radarBall: { x: 50, z: 50 },
  goalBanner: null,
  goalEvent: null,
  subtitle: null,
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [cards, setCards] = useState<UserCard[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [listings, setListings] = useState<MarketListing[]>([]);
  const [leaderboard, setLeaderboard] = useState<{
    users: Array<{ id: number; username: string; balance: number; elo: number; team_name: string; team_code: string }>;
    matches: Array<{ id: number; home_name: string; away_name: string; home_score: number; away_score: number; mode: string; created_at: string }>;
  }>({ users: [], matches: [] });

  const [events, setEvents] = useState<ServerEvent[]>([]);
  const [enteredLobby, setEnteredLobby] = useState(false);
  const [inPreMatch, setInPreMatch] = useState(false);
  const [matchOpts, setMatchOpts] = useState<PreMatchOptions | null>(null);
  const [upgradeTarget, setUpgradeTarget] = useState<UserCard | null>(null);
  const [inGlxhSim, setInGlxhSim] = useState(false);
  const [postMatchSummary, setPostMatchSummary] = useState<MatchSummaryData | null>(null);
  const [tab, setTab] = useState<LobbyTab>('lobby');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<string>('ST');
  const [playerQuery, setPlayerQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const [inMatch, setInMatch] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<StadiumScene | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3600);
  };

  const refreshAll = async (uid: number) => {
    const [meRes, teamsRes, playersRes, marketRes, lbRes, evRes] = await Promise.all([
      api.me(uid),
      api.teams(),
      api.players(playerQuery, 'ALL'),
      api.market(),
      api.leaderboard(),
      api.recentEvents().catch(() => ({ events: [] })),
    ]);
    setUser(meRes.user);
    setTeam(meRes.team);
    setCards(meRes.cards);
    setTeams(teamsRes.teams);
    setPlayers(playersRes.players);
    setListings(marketRes.listings);
    setLeaderboard(lbRes);
    setEvents(evRes.events);
  };

  useEffect(() => {
    const savedId = Number(localStorage.getItem('fc_ron_user_id') || 0);
    void api.teams().then((r) => setTeams(r.teams)).catch(() => undefined);
    if (savedId > 0) {
      void refreshAll(savedId).catch(() => localStorage.removeItem('fc_ron_user_id'));
    }
  }, []);

  useEffect(() => {
    if (panelRef.current && user) {
      gsap.fromTo(panelRef.current, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out' });
    }
  }, [tab, user?.id]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res =
        authMode === 'register'
          ? await api.register(username, password, 1)
          : await api.login(username, password);
      localStorage.setItem('fc_ron_user_id', String(res.user.id));
      await refreshAll(res.user.id);
      showToast(`Chào mừng HLV ${res.user.username}! Quỹ CLB: ${formatUsd(res.user.balance)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi xác thực');
    }
  };

  const startingXI = useMemo(() => {
    const map = new Map<string, UserCard>();
    cards.filter((c) => c.is_in_squad === 1 && c.squad_slot).forEach((c) => map.set(c.squad_slot!, c));
    return map;
  }, [cards]);

  const squadOvr = useMemo(() => {
    const xi = Array.from(startingXI.values());
    if (!xi.length) return 80;
    return Math.round(xi.reduce((s, c) => s + c.ovr, 0) / xi.length);
  }, [startingXI]);

  const handleQuickGlxh = async () => {
    if (!user) return;
    try {
      const res = await api.submitMatch({ homeUserId: user.id, mode: 'glxh' });
      await refreshAll(user.id);
      showToast(
        `GLXH: ${res.match.homeScore}–${res.match.awayScore} | Thưởng ${formatUsd(res.match.prizeUsd)} | ELO ${
          res.match.eloDelta >= 0 ? '+' : ''
        }${res.match.eloDelta}`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi GLXH');
    }
  };

  const launch3dMatch = (opts?: PreMatchOptions) => {
    if (!user || !team) return;
    void StadiumAudioManager.unlock();
    lobbyAudio.fadeOutBgm(600);
    if (opts) setMatchOpts(opts);
    setInPreMatch(false);
    setInMatch(true);
  };

  useEffect(() => {
    if (!inMatch || !stageRef.current || !user || !team) return;

    // Tính buff Team Color thật vào chỉ số trận đấu 3D (+3 cho 5+ cùng CLB, +2 cho 3-4, +1 cho 2)
    const clubCounts = new Map<string, number>();
    SLOTS.forEach((slot, i) => {
      const card = startingXI.get(slot) ?? cards[i];
      if (card?.club) clubCounts.set(card.club, (clubCounts.get(card.club) ?? 0) + 1);
    });

    const xiSpecs: MatchPlayerSpec[] = SLOTS.map((slot, i) => {
      const card = startingXI.get(slot) ?? cards[i];
      const cnt = card?.club ? clubCounts.get(card.club) ?? 0 : 0;
      const tcBuff = cnt >= 5 ? 3 : cnt >= 3 ? 2 : cnt >= 2 ? 1 : 0;
      return {
        id: card?.player_id ?? 100 + i,
        name: card?.name ?? `Player ${slot}`,
        slot,
        ovr: Math.min(99, (card?.ovr ?? 82) + tcBuff),
        pac: Math.min(99, (card?.pac ?? 80) + tcBuff),
        sho: Math.min(99, (card?.sho ?? 78) + tcBuff),
        pas: Math.min(99, (card?.pas ?? 80) + tcBuff),
        dri: Math.min(99, (card?.dri ?? 80) + tcBuff),
        def: Math.min(99, (card?.def ?? 76) + tcBuff),
        audio_url: card?.audio_url ?? null,
        glb_url: card?.glb_url ?? '/assets/player.glb',
      };
    });

    const awayClub =
      (matchOpts?.awayTeamId ? teams.find((t) => t.id === matchOpts.awayTeamId) : undefined) ??
      teams.find((t) => t.id !== team.id) ??
      teams[1] ??
      team;
    const awaySpecs: MatchPlayerSpec[] = players.slice(0, 11).map((p, i) => ({
      id: p.id,
      name: p.name,
      slot: SLOTS[i] ?? p.position,
      ovr: p.base_ovr,
      pac: p.pac,
      sho: p.sho,
      pas: p.pas,
      dri: p.dri,
      def: p.def,
      audio_url: p.audio_url,
      glb_url: p.glb_url || '/assets/player.glb',
    }));

    const scene = new StadiumScene({
      container: stageRef.current,
      homeTeam: {
        id: team.id,
        name: team.name,
        code: team.code,
        primaryColor: team.primary_color,
        secondaryColor: team.secondary_color,
        chantUrl: team.chant_url,
        players: xiSpecs,
      },
      awayTeam: {
        id: awayClub.id,
        name: awayClub.name,
        code: awayClub.code,
        primaryColor: awayClub.primary_color,
        secondaryColor: awayClub.secondary_color,
        chantUrl: awayClub.chant_url,
        players: awaySpecs,
      },
      onHudUpdate: setHud,
      onMatchEnd: ({ homeScore, awayScore }) => {
        void api
          .submitMatch({ homeUserId: user.id, homeScore, awayScore, mode: '3d' })
          .then(async (r) => {
            await refreshAll(user.id);
            const motm = [...xiSpecs].sort((a, b) => b.ovr - a.ovr)[0]?.name ?? 'K. Mbappe';
            setPostMatchSummary({
              homeTeam: team,
              awayTeam: awayClub,
              homeScore,
              awayScore,
              prizeUsd: r.match.prizeUsd,
              eloDelta: r.match.eloDelta,
              motmName: motm,
            });
          })
          .finally(() => setInMatch(false));
      },
    });
    sceneRef.current = scene;

    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [inMatch]);

  if (inMatch) {
    return (
      <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
        <div ref={stageRef} className="h-full w-full" />
        <MatchBroadcastHUD
          hud={hud}
          onExit={() => {
            setInMatch(false);
            lobbyAudio.startBgm(1000);
          }}
        />
      </div>
    );
  }

  if (!enteredLobby) {
    return <SplashScreen onEnter={() => setEnteredLobby(true)} />;
  }

  if (!user) {
    return (
      <div className="fco-stadium-bg flex min-h-screen items-center justify-center p-4">
        <div className="fco-glass w-full max-w-md rounded-2xl p-7 shadow-2xl">
          <div className="mb-6 text-center">
            <span className="fco-skew inline-block bg-[#00E5FF]/15 px-3 py-1 text-[11px] font-black tracking-widest text-[#00E5FF] uppercase">
              FC Online Web 3D · Cloudflare D1 + R2
            </span>
            <h1 className="font-display mt-3 text-4xl font-black tracking-wider text-white uppercase">
              FC RON <span className="text-[#C8FF00]">ONLINE</span>
            </h1>
            <p className="mt-1 text-sm text-slate-400">Tạo CLB với quỹ khởi điểm $50,000,000 &amp; đội hình 11 cầu thủ</p>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-950/80 p-1">
            <button
              type="button"
              onClick={() => {
                lobbyAudio.playClick();
                setAuthMode('register');
              }}
              className={`fco-tab py-2 text-xs font-bold ${authMode === 'register' ? 'fco-tab-active' : 'text-slate-400'}`}
            >
              Đăng ký ($50M)
            </button>
            <button
              type="button"
              onClick={() => {
                lobbyAudio.playClick();
                setAuthMode('login');
              }}
              className={`fco-tab py-2 text-xs font-bold ${authMode === 'login' ? 'fco-tab-active' : 'text-slate-400'}`}
            >
              Đăng nhập
            </button>
          </div>

          <form onSubmit={handleAuth} className="space-y-3">
            <input
              type="text"
              required
              minLength={2}
              placeholder="Tên HLV (VD: RonCoach)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-slate-950/80 px-4 py-2.5 text-sm text-white outline-none focus:border-[#00E5FF]"
            />
            <input
              type="password"
              required
              minLength={3}
              placeholder="Mật khẩu"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-slate-950/80 px-4 py-2.5 text-sm text-white outline-none focus:border-[#00E5FF]"
            />
            <button
              type="submit"
              className="fco-btn-neon font-display w-full py-2.5 text-xl font-black tracking-wider uppercase"
            >
              {authMode === 'register' ? 'KHỞI TẠO CLB NGAY' : 'VÀO SẢNH CHÍNH'}
            </button>
          </form>
          {toast && <p className="mt-3 text-center text-xs font-semibold text-[#F5C518]">{toast}</p>}
        </div>
      </div>
    );
  }

  if (postMatchSummary) {
    return (
      <PostMatchSummary
        data={postMatchSummary}
        onContinue={() => {
          setPostMatchSummary(null);
          lobbyAudio.startBgm(1000);
        }}
      />
    );
  }

  if (inPreMatch && team) {
    const topCard = [...cards].sort((a, b) => b.ovr - a.ovr)[0];
    const awayTop = players[0];
    return (
      <PreMatchVSScreen
        user={user}
        homeTeam={team}
        teams={teams}
        homeOvr={squadOvr}
        homeStar={{
          name: topCard?.name ?? 'Kylian Mbappe',
          ovr: topCard?.ovr ?? 91,
          position: topCard?.position ?? 'ST',
          grade: topCard?.grade ?? 1,
        }}
        awayStar={{
          name: awayTop?.name ?? 'Erling Haaland',
          ovr: awayTop?.base_ovr ?? 91,
          position: awayTop?.position ?? 'ST',
        }}
        onBack={() => setInPreMatch(false)}
        onLaunch3D={(opts) => launch3dMatch(opts)}
        onQuickGlxh={() => {
          setInPreMatch(false);
          setInGlxhSim(true);
        }}
      />
    );
  }

  return (
    <MainLobby
      user={user}
      team={team}
      teams={teams}
      cards={cards}
      squadOvr={squadOvr}
      events={events}
      activeTab={tab}
      onSelectTab={setTab}
      onChangeTeam={(tid) => void api.setTeam(user.id, tid).then(() => refreshAll(user.id))}
      onOpenPreMatch={() => setInPreMatch(true)}
      onLogout={() => {
        localStorage.removeItem('fc_ron_user_id');
        setUser(null);
      }}
    >
      {toast && (
        <div className="mb-4 rounded-xl border border-[#F5C518]/40 bg-[#F5C518]/15 px-4 py-2.5 text-xs font-bold text-[#F5C518]">
          {toast}
        </div>
      )}

      {/* Tab Body */}
      <div ref={panelRef} className="pb-8">
        {(tab === 'squad' || tab === 'upgrade') && (
          <SquadBuilder
            startingXI={startingXI}
            cards={cards}
            selectedSlot={selectedSlot}
            onSelectSlot={setSelectedSlot}
            onAssignSlot={(userCardId, slot) =>
              void api.assignSquad(user.id, userCardId, slot).then(() => refreshAll(user.id))
            }
            onOpenUpgrade={(card) => setUpgradeTarget(card)}
            onListMarket={(c) =>
              void api
                .listCard(user.id, c.user_card_id, Math.round(c.price * (1 + c.grade * 0.2)))
                .then(() => refreshAll(user.id))
                .then(() => showToast(`Đã rao bán ${c.name} lên TTCN`))
                .catch((e) => showToast(e.message))
            }
          />
        )}

        {tab === 'packs' && (
          <PackOpening
            user={user}
            onOpened={() => refreshAll(user.id)}
            onToast={showToast}
          />
        )}

        {tab === 'market' && (
          <TransferMarket
            user={user}
            players={players}
            listings={listings}
            playerQuery={playerQuery}
            onQueryChange={(val) => {
              setPlayerQuery(val);
              void api.players(val, 'ALL').then((r) => setPlayers(r.players));
            }}
            onSearch={() => void api.players(playerQuery, 'ALL').then((r) => setPlayers(r.players))}
            onBuyPlayer={(pid) =>
              void api
                .buyPlayer(user.id, pid)
                .then(async (r) => {
                  await refreshAll(user.id);
                  showToast(`Chiêu mộ thành công ${r.bought}!`);
                })
                .catch((e) => showToast(e.message))
            }
            onBuyListing={(lid, name) =>
              void api
                .buyMarket(user.id, lid)
                .then(async () => {
                  await refreshAll(user.id);
                  showToast(`Đã mua ${name} trên sàn P2P!`);
                })
                .catch((e) => showToast(e.message))
            }
          />
        )}

          {tab === 'ranked' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 lg:col-span-7">
                <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-amber-300">Bảng xếp hạng HLV (~10 người chơi)</h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2">#</th>
                      <th className="py-2">HLV</th>
                      <th className="py-2">CLB</th>
                      <th className="py-2">ELO</th>
                      <th className="py-2 text-right">Quỹ ($)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboard.users.map((u, idx) => (
                      <tr key={u.id} className="border-b border-slate-800/50">
                        <td className="py-2 font-bold text-slate-400">#{idx + 1}</td>
                        <td className="py-2 font-bold text-white">{u.username}</td>
                        <td className="py-2 text-slate-300">{u.team_name ?? u.team_code}</td>
                        <td className="py-2 font-black text-sky-300">{u.elo}</td>
                        <td className="py-2 text-right font-bold text-amber-300">{formatUsd(u.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 lg:col-span-5">
                <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-emerald-400">Lịch sử trận đấu (3D &amp; GLXH)</h2>
                <div className="space-y-2">
                  {leaderboard.matches.map((m) => (
                    <div key={m.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs">
                      <span>
                        <b>{m.home_name}</b> {m.home_score} – {m.away_score} <b>{m.away_name}</b>
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-black uppercase text-sky-300">
                        {m.mode}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      {upgradeTarget && (
        <EnhancementModal
          userId={user.id}
          card={upgradeTarget}
          benchCards={cards}
          onClose={() => setUpgradeTarget(null)}
          onCompleted={() => refreshAll(user.id)}
        />
      )}
      {inGlxhSim && team && (
        <GlxhSimModal
          user={user}
          homeTeam={team}
          awayTeam={teams.find((t) => t.id !== team.id) ?? teams[1] ?? team}
          startingXI={Array.from(startingXI.values())}
          onClose={() => setInGlxhSim(false)}
          onFinished={() => refreshAll(user.id)}
        />
      )}
    </MainLobby>
  );
}
