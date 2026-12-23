-- Card data is loaded from Scryfall bulk files; decks are user data.
CREATE TABLE IF NOT EXISTS cards (
  scryfall_id   TEXT PRIMARY KEY,
  oracle_id     TEXT NOT NULL,
  name          TEXT NOT NULL,
  face_name     TEXT,           -- front face name for DFC/split cards, else same as name
  mana_cost     TEXT,
  cmc           REAL,
  type_line     TEXT,
  oracle_text   TEXT,
  color_identity TEXT,          -- JSON array
  legal_commander TEXT,         -- legal | not_legal | banned | restricted
  image_normal  TEXT,           -- remote URL; local copy cached on disk
  image_art_crop TEXT,
  artist        TEXT,
  set_code      TEXT,
  collector_no  TEXT,
  released_at   TEXT,
  is_paper      INTEGER NOT NULL DEFAULT 1,
  raw           TEXT            -- full JSON, for fields not yet modelled
);
CREATE INDEX IF NOT EXISTS idx_cards_oracle ON cards(oracle_id);
CREATE INDEX IF NOT EXISTS idx_cards_name   ON cards(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_cards_face   ON cards(face_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_cards_print  ON cards(set_code, collector_no);

CREATE TABLE IF NOT EXISTS decks (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  format     TEXT NOT NULL DEFAULT 'commander',
  notes      TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS deck_cards (
  deck_id   INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  oracle_id TEXT NOT NULL,
  name      TEXT NOT NULL,        -- canonical card name, used to build engine deck lists
  printing  TEXT,                 -- preferred scryfall_id, optional
  board     TEXT NOT NULL DEFAULT 'main',  -- commander | main | maybe
  quantity  INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (deck_id, oracle_id, board)
);

-- Cached third-party suggestion data (EDHREC, Commander Spellbook).
CREATE TABLE IF NOT EXISTS http_cache (
  url        TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL,
  body       TEXT NOT NULL
);

-- Finished and running games, for history and rematch. setup is the createGame request body (JSON).
CREATE TABLE IF NOT EXISTS games (
  id         TEXT PRIMARY KEY,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at   TEXT,
  setup      TEXT NOT NULL,
  players    TEXT NOT NULL,       -- JSON [{name, deck, human}]
  winner     TEXT,                -- player name; null for a draw or an unfinished game
  turns      INTEGER
);

-- Printings fetched from Scryfall for the art picker (docs/adr/0019). Kept out of `cards` so browsing
-- never changes another card's default printing.
CREATE TABLE IF NOT EXISTS card_prints (
  scryfall_id TEXT PRIMARY KEY,
  oracle_id   TEXT NOT NULL,
  raw         TEXT NOT NULL
);

-- The art a player chose for a card in a deck. Beats the skip rules; survives deck list edits.
CREATE TABLE IF NOT EXISTS card_art (
  deck_id   INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  oracle_id TEXT NOT NULL,
  printing  TEXT NOT NULL,
  PRIMARY KEY (deck_id, oracle_id)
);
