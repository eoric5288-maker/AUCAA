-- Keep prior-quarter box-score totals protected from corrections in later quarters.
-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_player_stat_quarter_baselines.sql

USE aucaa_db;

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
