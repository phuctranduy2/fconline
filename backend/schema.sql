-- FC Ron Online Cloudflare D1 Schema
-- Currency: USD ($) only, default user balance = 50000000 ($50M), target scale ~10 managers.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  primary_color TEXT NOT NULL,
  secondary_color TEXT NOT NULL,
  chant_url TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 50000000,
  elo INTEGER NOT NULL DEFAULT 1000,
  active_team_id INTEGER REFERENCES teams(id)
);

CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  nation TEXT NOT NULL,
  club TEXT NOT NULL,
  position TEXT NOT NULL,
  base_ovr INTEGER NOT NULL,
  pac INTEGER NOT NULL,
  sho INTEGER NOT NULL,
  pas INTEGER NOT NULL,
  dri INTEGER NOT NULL,
  def INTEGER NOT NULL,
  phy INTEGER NOT NULL,
  price INTEGER NOT NULL,
  audio_url TEXT,
  avatar_url TEXT,
  glb_url TEXT NOT NULL DEFAULT '/assets/player.glb'
);

CREATE TABLE IF NOT EXISTS user_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  grade INTEGER NOT NULL DEFAULT 1 CHECK (grade BETWEEN 1 AND 8),
  ovr INTEGER NOT NULL,
  is_in_squad INTEGER NOT NULL DEFAULT 0 CHECK (is_in_squad IN (0, 1)),
  squad_slot TEXT
);

CREATE TABLE IF NOT EXISTS market_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_card_id INTEGER NOT NULL REFERENCES user_cards(id) ON DELETE CASCADE,
  price INTEGER NOT NULL CHECK (price > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold'))
);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  home_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  away_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  home_score INTEGER NOT NULL,
  away_score INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('3d', 'glxh')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS server_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_elo ON users (elo DESC);
CREATE INDEX IF NOT EXISTS idx_players_ovr ON players (base_ovr DESC);
CREATE INDEX IF NOT EXISTS idx_user_cards_user ON user_cards (user_id, is_in_squad);
CREATE INDEX IF NOT EXISTS idx_market_status ON market_listings (status, price);
CREATE INDEX IF NOT EXISTS idx_matches_created ON matches (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_server_events_created ON server_events (created_at DESC);

-- Seed flagship European Clubs (customizable with R2 chant_url .mp3)
INSERT OR IGNORE INTO teams (id, name, code, primary_color, secondary_color, chant_url) VALUES
  (1, 'Real Madrid', 'RMA', '#f8fafc', '#d4af37', '/r2/audio/chants/real_madrid.mp3'),
  (2, 'Manchester United', 'MUN', '#dc2626', '#111827', '/r2/audio/chants/mu.mp3'),
  (3, 'FC Barcelona', 'BAR', '#1d4ed8', '#b91c1c', '/r2/audio/chants/barcelona.mp3'),
  (4, 'Manchester City', 'MCI', '#38bdf8', '#ffffff', '/r2/audio/chants/mancity.mp3'),
  (5, 'Arsenal', 'ARS', '#ef4444', '#ffffff', '/r2/audio/chants/arsenal.mp3'),
  (6, 'Liverpool', 'LIV', '#b91c1c', '#facc15', '/r2/audio/chants/liverpool.mp3'),
  (7, 'Bayern Munich', 'BAY', '#dc2626', '#ffffff', '/r2/audio/chants/bayern.mp3'),
  (8, 'Inter Milan', 'INT', '#2563eb', '#09090b', '/r2/audio/chants/inter.mp3'),
  (9, 'AC Milan', 'MIL', '#dc2626', '#09090b', '/r2/audio/chants/milan.mp3'),
  (10, 'Vietnam All-Stars', 'VNM', '#da251d', '#ffff00', '/r2/audio/chants/vn.mp3');
