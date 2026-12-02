-- Add a hold-and-confirm workflow for games canceled before the final quarter.
-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_game_cancellation.sql
USE aucaa_db;

ALTER TABLE games
  MODIFY status ENUM('upcoming', 'live', 'halftime', 'completed', 'forfeited', 'canceled')
  DEFAULT 'upcoming';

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
  points INT DEFAULT 0,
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
