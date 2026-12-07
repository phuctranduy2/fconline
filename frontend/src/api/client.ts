export interface Team {
  id: number;
  name: string;
  code: string;
  primary_color: string;
  secondary_color: string;
  chant_url: string | null;
}

export interface User {
  id: number;
  username: string;
  balance: number;
  elo: number;
  active_team_id: number;
}

export interface Player {
  id: number;
  name: string;
  nation: string;
  club: string;
  position: string;
  base_ovr: number;
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
  price: number;
  audio_url: string | null;
  avatar_url?: string | null;
  glb_url: string;
}

export interface UserCard extends Player {
  user_card_id: number;
  user_id: number;
  player_id: number;
  grade: number;
  ovr: number;
  is_in_squad: number;
  squad_slot: string | null;
}

export interface MarketListing {
  listing_id: number;
  seller_id: number;
  user_card_id: number;
  price: number;
  status: string;
  seller_name: string;
  grade: number;
  ovr: number;
  player_id: number;
  name: string;
  nation: string;
  club: string;
  position: string;
  base_ovr: number;
}

export interface ServerEvent {
  id: number;
  kind: string;
  message: string;
  created_at: string;
}

export function formatUsd(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const api = {
  health: () => apiFetch<{ ok: boolean; d1: boolean; r2: boolean }>('/api/health'),
  teams: () => apiFetch<{ teams: Team[] }>('/api/teams'),
  register: (username: string, password: string, teamId = 1) =>
    apiFetch<{ user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password, teamId }) }),
  login: (username: string, password: string) =>
    apiFetch<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  me: (userId: number) => apiFetch<{ user: User; team: Team; cards: UserCard[] }>(`/api/me?userId=${userId}`),
  setTeam: (userId: number, teamId: number) =>
    apiFetch<{ ok: boolean; team: Team }>('/api/me/team', { method: 'POST', body: JSON.stringify({ userId, teamId }) }),
  players: (q = '', pos = 'ALL') =>
    apiFetch<{ players: Player[] }>(`/api/players?q=${encodeURIComponent(q)}&pos=${encodeURIComponent(pos)}`),
  buyPlayer: (userId: number, playerId: number) =>
    apiFetch<{ ok: boolean; user: User; bought: string }>('/api/players/buy', {
      method: 'POST',
      body: JSON.stringify({ userId, playerId }),
    }),
  assignSquad: (userId: number, userCardId: number, squadSlot: string) =>
    apiFetch<{ ok: boolean }>('/api/squad/assign', {
      method: 'POST',
      body: JSON.stringify({ userId, userCardId, squadSlot }),
    }),
  openPack: (userId: number, packId: 'standard' | 'toty' | 'superstar') =>
    apiFetch<{ ok: boolean; packName: string; user: User; card: UserCard }>('/api/packs/open', {
      method: 'POST',
      body: JSON.stringify({ userId, packId }),
    }),
  upgradeCard: (userId: number, userCardId: number, fodderCardIds?: number[]) =>
    apiFetch<{ ok: boolean; success: boolean; nextGrade: number; nextOvr: number; cost: number; chance: number; user: User; playerName: string }>(
      '/api/cards/upgrade',
      { method: 'POST', body: JSON.stringify({ userId, userCardId, fodderCardIds }) },
    ),
  market: () => apiFetch<{ listings: MarketListing[] }>('/api/market'),
  listCard: (userId: number, userCardId: number, price: number) =>
    apiFetch<{ ok: boolean; listingId: number }>('/api/market/list', {
      method: 'POST',
      body: JSON.stringify({ userId, userCardId, price }),
    }),
  buyMarket: (buyerId: number, listingId: number) =>
    apiFetch<{ ok: boolean; user: User }>('/api/market/buy', {
      method: 'POST',
      body: JSON.stringify({ buyerId, listingId }),
    }),
  submitMatch: (payload: {
    homeUserId: number;
    awayUserId?: number;
    homeScore?: number;
    awayScore?: number;
    mode: '3d' | 'glxh';
  }) =>
    apiFetch<{ ok: boolean; match: { homeScore: number; awayScore: number; mode: string; prizeUsd: number; eloDelta: number }; user: User }>(
      '/api/matches',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  leaderboard: () =>
    apiFetch<{
      users: Array<{ id: number; username: string; balance: number; elo: number; team_name: string; team_code: string }>;
      matches: Array<{ id: number; home_name: string; away_name: string; home_score: number; away_score: number; mode: string; created_at: string }>;
    }>('/api/leaderboard'),
  recentEvents: () => apiFetch<{ events: ServerEvent[] }>('/api/events/recent'),
  audioManifest: (payload: { playerIds: number[]; homeTeamId: number; awayTeamId: number }) =>
    apiFetch<{ fileMap: Record<string, string> }>('/api/audio/manifest', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
