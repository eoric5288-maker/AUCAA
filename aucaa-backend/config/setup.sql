-- ─────────────────────────────────────────────
--  AUCAA Database Setup
--  Run once: mysql -u root -p < setup.sql
-- ─────────────────────────────────────────────

CREATE DATABASE IF NOT EXISTS aucaa_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
ALTER DATABASE aucaa_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
USE aucaa_db;

-- ── USERS ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  role ENUM('admin', 'league_manager', 'player', 'coach', 'fan') DEFAULT 'fan',
  parent_user_id INT NULL,
  status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (parent_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  used TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  used_at TIMESTAMP NULL DEFAULT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ── REGISTRATION CODES ────────────────────────
CREATE TABLE IF NOT EXISTS reg_codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(50) UNIQUE NOT NULL,
  role ENUM('admin', 'league_manager', 'player', 'coach', 'fan') DEFAULT 'fan',
  parent_user_id INT NULL,
  used TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (parent_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- ── LEAGUES ───────────────────────────────────
CREATE TABLE IF NOT EXISTS leagues (
  league_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  season VARCHAR(50),
  status ENUM('active', 'completed', 'upcoming') DEFAULT 'active',
  format ENUM('elimination', 'round_robin') DEFAULT 'elimination',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

SET @add_league_format := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE leagues ADD COLUMN format ENUM(\'elimination\', \'round_robin\') DEFAULT \'elimination\'',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'leagues' AND column_name = 'format'
);
PREPARE s0 FROM @add_league_format; EXECUTE s0; DEALLOCATE PREPARE s0;

-- ── TEAMS ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS teams (
  team_id INT AUTO_INCREMENT PRIMARY KEY,
  team_name VARCHAR(100) NOT NULL,
  league_id INT,
  coach_id INT,
  division VARCHAR(50) DEFAULT 'Open',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (league_id) REFERENCES leagues(league_id),
  FOREIGN KEY (coach_id) REFERENCES users(id)
);

-- ── PLAYERS ───────────────────────────────────
CREATE TABLE IF NOT EXISTS players (
  player_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  team_id INT,
  user_id INT,
  student_id VARCHAR(50),
  date_of_birth DATE,
  height VARCHAR(20),
  weight VARCHAR(20),
  barangay VARCHAR(100),
  verification_status ENUM('pending', 'verified', 'rejected') DEFAULT 'verified',
  verified_at TIMESTAMP NULL DEFAULT NULL,
  jersey_number INT,
  position VARCHAR(30),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (team_id) REFERENCES teams(team_id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Migration for databases created before student_id/verification_status existed.
-- MySQL 8 has no "ADD COLUMN IF NOT EXISTS", so guard via information_schema.
SET @add_student_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN student_id VARCHAR(50)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'student_id'
);
PREPARE s1 FROM @add_student_id; EXECUTE s1; DEALLOCATE PREPARE s1;

SET @add_date_of_birth := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN date_of_birth DATE',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'date_of_birth'
);
PREPARE s1b FROM @add_date_of_birth; EXECUTE s1b; DEALLOCATE PREPARE s1b;

SET @add_height := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN height VARCHAR(20)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'height'
);
PREPARE s1c FROM @add_height; EXECUTE s1c; DEALLOCATE PREPARE s1c;

SET @add_weight := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN weight VARCHAR(20)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'weight'
);
PREPARE s1d FROM @add_weight; EXECUTE s1d; DEALLOCATE PREPARE s1d;

SET @add_barangay := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay VARCHAR(100)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay'
);
PREPARE s1e FROM @add_barangay; EXECUTE s1e; DEALLOCATE PREPARE s1e;

SET @add_region := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN region VARCHAR(100)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'region'
);
PREPARE s1f FROM @add_region; EXECUTE s1f; DEALLOCATE PREPARE s1f;

SET @add_province := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN province VARCHAR(100)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'province'
);
PREPARE s1g FROM @add_province; EXECUTE s1g; DEALLOCATE PREPARE s1g;

SET @add_city := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN city VARCHAR(100)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'city'
);
PREPARE s1h FROM @add_city; EXECUTE s1h; DEALLOCATE PREPARE s1h;

SET @add_ver := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN verification_status ENUM(''pending'', ''verified'', ''rejected'') DEFAULT ''verified''',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'verification_status'
);
PREPARE s2 FROM @add_ver; EXECUTE s2; DEALLOCATE PREPARE s2;

-- Migration for profile_picture column
SET @add_profile_pic := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN profile_picture VARCHAR(255)',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'profile_picture'
);
PREPARE s3 FROM @add_profile_pic; EXECUTE s3; DEALLOCATE PREPARE s3;

SET @add_verified_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN verified_at TIMESTAMP NULL DEFAULT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'verified_at'
);
PREPARE s4 FROM @add_verified_at; EXECUTE s4; DEALLOCATE PREPARE s4;

SET @add_barangay_lat := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay_lat DECIMAL(10,8) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay_lat'
);
PREPARE s5 FROM @add_barangay_lat; EXECUTE s5; DEALLOCATE PREPARE s5;

SET @add_barangay_lng := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay_lng DECIMAL(11,8) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay_lng'
);
PREPARE s6 FROM @add_barangay_lng; EXECUTE s6; DEALLOCATE PREPARE s6;

SET @add_barangay_place_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay_place_id VARCHAR(255) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay_place_id'
);
PREPARE s7 FROM @add_barangay_place_id; EXECUTE s7; DEALLOCATE PREPARE s7;

-- ── GAMES ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS games (
  game_id INT AUTO_INCREMENT PRIMARY KEY,
  league_id INT,
  home_team_id INT,
  away_team_id INT,
  home_score INT DEFAULT 0,
  away_score INT DEFAULT 0,
  status ENUM('upcoming', 'live', 'halftime', 'completed', 'forfeited', 'canceled') DEFAULT 'upcoming',
  current_quarter INT DEFAULT 1,
  venue VARCHAR(150),
  live_link VARCHAR(255),
  bracket_stage ENUM('quarterfinal', 'semifinal', 'final', 'third_place') DEFAULT NULL,
  scheduled_time DATETIME,
  archived_at TIMESTAMP NULL DEFAULT NULL,
  ended_at DATETIME NULL DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (league_id) REFERENCES leagues(league_id),
  FOREIGN KEY (home_team_id) REFERENCES teams(team_id),
  FOREIGN KEY (away_team_id) REFERENCES teams(team_id)
);

SET @add_bracket_stage := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN bracket_stage ENUM(\'quarterfinal\', \'semifinal\', \'final\', \'third_place\') DEFAULT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'bracket_stage'
);
PREPARE s8 FROM @add_bracket_stage; EXECUTE s8; DEALLOCATE PREPARE s8;

SET @add_games_archived_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN archived_at TIMESTAMP NULL DEFAULT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'archived_at'
);
PREPARE s25 FROM @add_games_archived_at; EXECUTE s25; DEALLOCATE PREPARE s25;

SET @add_games_ended_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN ended_at DATETIME NULL DEFAULT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'ended_at'
);
PREPARE s26 FROM @add_games_ended_at; EXECUTE s26; DEALLOCATE PREPARE s26;

UPDATE games
SET ended_at = COALESCE(
  CASE WHEN scheduled_time <= NOW() THEN scheduled_time END,
  created_at,
  NOW()
)
WHERE status IN ('completed', 'forfeited') AND ended_at IS NULL;

ALTER TABLE games
  MODIFY status ENUM('upcoming', 'live', 'halftime', 'completed', 'forfeited', 'canceled')
  DEFAULT 'upcoming';

-- ── ANNOUNCEMENTS ────────────────────────────
CREATE TABLE IF NOT EXISTS announcements (
  announcement_id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(150) NOT NULL,
  message TEXT NOT NULL,
  type ENUM('general','schedule','live','important') DEFAULT 'general',
  author_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (author_id) REFERENCES users(id)
);

SET @add_announcements := (
  SELECT IF(COUNT(*) = 0,
    'CREATE TABLE announcements (announcement_id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(150) NOT NULL, message TEXT NOT NULL, type ENUM(''general'',''schedule'',''live'',''important'') DEFAULT ''general'', author_id INT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (author_id) REFERENCES users(id))',
    'SELECT 1')
  FROM information_schema.tables
  WHERE table_schema = 'aucaa_db' AND table_name = 'announcements'
);
PREPARE s9 FROM @add_announcements; EXECUTE s9; DEALLOCATE PREPARE s9;

-- Create before guarded column migrations so a fresh install has the base table.
CREATE TABLE IF NOT EXISTS player_stats (
  stat_id INT AUTO_INCREMENT PRIMARY KEY,
  game_id INT,
  player_id INT,
  played TINYINT(1) NOT NULL DEFAULT 0,
  points INT DEFAULT 0,
  field_goals_made INT NOT NULL DEFAULT 0,
  field_goals_attempted INT NOT NULL DEFAULT 0,
  three_pointers_made INT NOT NULL DEFAULT 0,
  three_pointers_attempted INT NOT NULL DEFAULT 0,
  free_throws_made INT NOT NULL DEFAULT 0,
  free_throws_attempted INT NOT NULL DEFAULT 0,
  offensive_rebounds INT NOT NULL DEFAULT 0,
  defensive_rebounds INT NOT NULL DEFAULT 0,
  rebounds INT DEFAULT 0,
  assists INT DEFAULT 0,
  steals INT DEFAULT 0,
  blocks INT DEFAULT 0,
  turnovers INT DEFAULT 0,
  fouls INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (game_id) REFERENCES games(game_id),
  FOREIGN KEY (player_id) REFERENCES players(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS player_stat_quarter_baselines (
  game_id INT NOT NULL,
  player_id INT NOT NULL,
  quarter INT NOT NULL,
  played INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 0,
  field_goals_made INT NOT NULL DEFAULT 0,
  field_goals_attempted INT NOT NULL DEFAULT 0,
  three_pointers_made INT NOT NULL DEFAULT 0,
  three_pointers_attempted INT NOT NULL DEFAULT 0,
  free_throws_made INT NOT NULL DEFAULT 0,
  free_throws_attempted INT NOT NULL DEFAULT 0,
  offensive_rebounds INT NOT NULL DEFAULT 0,
  defensive_rebounds INT NOT NULL DEFAULT 0,
  rebounds INT NOT NULL DEFAULT 0,
  assists INT NOT NULL DEFAULT 0,
  steals INT NOT NULL DEFAULT 0,
  blocks INT NOT NULL DEFAULT 0,
  turnovers INT NOT NULL DEFAULT 0,
  fouls INT NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, player_id, quarter),
  FOREIGN KEY (game_id) REFERENCES games(game_id) ON DELETE CASCADE,
  FOREIGN KEY (player_id) REFERENCES players(player_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS game_lineups (
  game_id INT NOT NULL,
  player_id INT NOT NULL,
  is_starter TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (game_id, player_id),
  INDEX idx_game_lineups_active (game_id, is_active),
  FOREIGN KEY (game_id) REFERENCES games(game_id) ON DELETE CASCADE,
  FOREIGN KEY (player_id) REFERENCES players(player_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS game_cancellation_records (
  game_id INT PRIMARY KEY,
  home_score INT NOT NULL,
  away_score INT NOT NULL,
  current_quarter INT NOT NULL,
  canceled_by INT NULL,
  canceled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  confirmed_by INT NULL,
  confirmed_at TIMESTAMP NULL DEFAULT NULL,
  FOREIGN KEY (game_id) REFERENCES games(game_id) ON DELETE CASCADE,
  FOREIGN KEY (canceled_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (confirmed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS canceled_game_player_stats (
  game_id INT NOT NULL,
  player_id INT NOT NULL,
  played TINYINT(1) NOT NULL DEFAULT 0,
  points INT DEFAULT 0,
  field_goals_made INT NOT NULL DEFAULT 0,
  field_goals_attempted INT NOT NULL DEFAULT 0,
  three_pointers_made INT NOT NULL DEFAULT 0,
  three_pointers_attempted INT NOT NULL DEFAULT 0,
  free_throws_made INT NOT NULL DEFAULT 0,
  free_throws_attempted INT NOT NULL DEFAULT 0,
  offensive_rebounds INT NOT NULL DEFAULT 0,
  defensive_rebounds INT NOT NULL DEFAULT 0,
  rebounds INT DEFAULT 0,
  assists INT DEFAULT 0,
  steals INT DEFAULT 0,
  blocks INT DEFAULT 0,
  turnovers INT DEFAULT 0,
  fouls INT DEFAULT 0,
  PRIMARY KEY (game_id, player_id),
  FOREIGN KEY (game_id) REFERENCES games(game_id) ON DELETE CASCADE,
  FOREIGN KEY (player_id) REFERENCES players(player_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── SCHEMA REQUIRED BY CURRENT BACKEND ─────────
-- These guarded changes also upgrade databases created by earlier setup scripts.
SET @add_users_parent_user_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN parent_user_id INT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'users' AND column_name = 'parent_user_id'
);
PREPARE s10a FROM @add_users_parent_user_id; EXECUTE s10a; DEALLOCATE PREPARE s10a;

SET @add_reg_codes_parent_user_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE reg_codes ADD COLUMN parent_user_id INT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'reg_codes' AND column_name = 'parent_user_id'
);
PREPARE s10b FROM @add_reg_codes_parent_user_id; EXECUTE s10b; DEALLOCATE PREPARE s10b;

SET @add_email_verified_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMP NULL DEFAULT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'users' AND column_name = 'email_verified_at'
);
PREPARE s10 FROM @add_email_verified_at; EXECUTE s10; DEALLOCATE PREPARE s10;

SET @add_email_verification_token_hash := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN email_verification_token_hash VARCHAR(128) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'users' AND column_name = 'email_verification_token_hash'
);
PREPARE s11 FROM @add_email_verification_token_hash; EXECUTE s11; DEALLOCATE PREPARE s11;

SET @add_email_verification_expires_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN email_verification_expires_at DATETIME NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'users' AND column_name = 'email_verification_expires_at'
);
PREPARE s12 FROM @add_email_verification_expires_at; EXECUTE s12; DEALLOCATE PREPARE s12;

-- Existing accounts predate email verification and remain verified; newly
-- registered accounts receive a verification token from the application.
UPDATE users
SET email_verified_at = COALESCE(email_verified_at, created_at)
WHERE email_verified_at IS NULL
  AND email_verification_token_hash IS NULL;

SET @add_player_profile_picture := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN profile_picture VARCHAR(255) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'profile_picture'
);
PREPARE s13 FROM @add_player_profile_picture; EXECUTE s13; DEALLOCATE PREPARE s13;

SET @add_player_barangay_lat := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay_lat DECIMAL(10,8) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay_lat'
);
PREPARE s14 FROM @add_player_barangay_lat; EXECUTE s14; DEALLOCATE PREPARE s14;

SET @add_player_barangay_lng := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay_lng DECIMAL(11,8) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay_lng'
);
PREPARE s15 FROM @add_player_barangay_lng; EXECUTE s15; DEALLOCATE PREPARE s15;

SET @add_player_barangay_place_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE players ADD COLUMN barangay_place_id VARCHAR(255) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'players' AND column_name = 'barangay_place_id'
);
PREPARE s16 FROM @add_player_barangay_place_id; EXECUTE s16; DEALLOCATE PREPARE s16;

SET @add_games_bracket_round := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN bracket_round INT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'bracket_round'
);
PREPARE s17 FROM @add_games_bracket_round; EXECUTE s17; DEALLOCATE PREPARE s17;

SET @add_games_bracket_slot := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN bracket_slot INT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'bracket_slot'
);
PREPARE s18 FROM @add_games_bracket_slot; EXECUTE s18; DEALLOCATE PREPARE s18;

SET @add_games_next_game_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN next_game_id INT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'next_game_id'
);
PREPARE s19 FROM @add_games_next_game_id; EXECUTE s19; DEALLOCATE PREPARE s19;

SET @add_games_next_game_side := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN next_game_side ENUM(\'home\', \'away\') NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'next_game_side'
);
PREPARE s24 FROM @add_games_next_game_side; EXECUTE s24; DEALLOCATE PREPARE s24;

SET @add_games_winner_team_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN winner_team_id INT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'winner_team_id'
);
PREPARE s20 FROM @add_games_winner_team_id; EXECUTE s20; DEALLOCATE PREPARE s20;

SET @add_games_bracket_id := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE games ADD COLUMN bracket_id BIGINT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'games' AND column_name = 'bracket_id'
);
PREPARE s21 FROM @add_games_bracket_id; EXECUTE s21; DEALLOCATE PREPARE s21;

SET @rename_player_stats_id := (
  SELECT IF(
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'aucaa_db' AND table_name = 'player_stats' AND column_name = 'id') > 0
    AND
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'aucaa_db' AND table_name = 'player_stats' AND column_name = 'stat_id') = 0,
    'ALTER TABLE player_stats CHANGE COLUMN id stat_id INT NOT NULL AUTO_INCREMENT',
    'SELECT 1')
);
PREPARE s22 FROM @rename_player_stats_id; EXECUTE s22; DEALLOCATE PREPARE s22;

SET @add_player_stats_fouls := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE player_stats ADD COLUMN fouls INT DEFAULT 0',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = 'aucaa_db' AND table_name = 'player_stats' AND column_name = 'fouls'
);
PREPARE s23 FROM @add_player_stats_fouls; EXECUTE s23; DEALLOCATE PREPARE s23;

CREATE TABLE IF NOT EXISTS user_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  session_id VARCHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL,
  last_seen TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_sessions_user_id (user_id),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS brackets (
  bracket_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  league_id INT NOT NULL,
  size INT NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  INDEX idx_brackets_league_id (league_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bracket_audit (
  audit_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  bracket_id BIGINT NULL,
  league_id INT NULL,
  action VARCHAR(64) NOT NULL,
  user_id INT NULL,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bracket_audit_bracket_id (bracket_id),
  INDEX idx_bracket_audit_league_id (league_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS game_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  game_id INT NOT NULL,
  team_id INT NOT NULL,
  player_id INT NULL,
  action_type VARCHAR(50),
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_game_logs_game_id (game_id),
  FOREIGN KEY (game_id) REFERENCES games(game_id),
  FOREIGN KEY (team_id) REFERENCES teams(team_id),
  FOREIGN KEY (player_id) REFERENCES players(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_activity (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  action VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── STANDINGS VIEW ────────────────────────────
CREATE OR REPLACE VIEW standings_view AS
SELECT
  t.team_id,
  t.team_name,
  t.league_id,
  COUNT(CASE WHEN (g.home_team_id = t.team_id AND g.home_score > g.away_score)
              OR (g.away_team_id = t.team_id AND g.away_score > g.home_score)
             THEN 1 END) AS wins,
  COUNT(CASE WHEN (g.home_team_id = t.team_id AND g.home_score < g.away_score)
              OR (g.away_team_id = t.team_id AND g.away_score < g.home_score)
             THEN 1 END) AS losses,
  COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.home_score
                    WHEN g.away_team_id = t.team_id THEN g.away_score END), 0) AS points_for,
  COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.away_score
                    WHEN g.away_team_id = t.team_id THEN g.home_score END), 0) AS points_against,
  COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.home_score - g.away_score
                    WHEN g.away_team_id = t.team_id THEN g.away_score - g.home_score END), 0) AS point_diff,
  ROUND(
    COUNT(CASE WHEN (g.home_team_id = t.team_id AND g.home_score > g.away_score)
                OR (g.away_team_id = t.team_id AND g.away_score > g.home_score)
               THEN 1 END) /
    NULLIF(COUNT(CASE WHEN g.status = 'completed' AND (g.home_team_id = t.team_id OR g.away_team_id = t.team_id) THEN 1 END), 0),
  3) AS win_pct
FROM teams t
LEFT JOIN games g ON (g.home_team_id = t.team_id OR g.away_team_id = t.team_id)
  AND g.status = 'completed'
GROUP BY t.team_id, t.team_name, t.league_id;

-- ─────────────────────────────────────────────
--  SEED DATA
-- ─────────────────────────────────────────────

-- Default admin (password: admin123)
INSERT IGNORE INTO users (username, email, password, role, status)
VALUES ('admin', 'admin@aucaa.com', '$2a$10$Bz1PypsmTSN7knDlLgVl7eoSPEhrtBVsE1DxN4GYZZu6wB/1gZa5O', 'admin', 'approved');

-- Registration codes
INSERT IGNORE INTO reg_codes (code, role) VALUES
('AUCAA-SEN-2026', 'player'),
('AUCAA-PLAYER-2026', 'player'),
('AUCAA-MANAGER-2026', 'league_manager'),
('AUCAA-2026', 'fan');
