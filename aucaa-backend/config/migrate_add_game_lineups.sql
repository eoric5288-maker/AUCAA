-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_game_lineups.sql

USE aucaa_db;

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
