-- Add raw shooting and rebound splits to live and held player box scores.
-- Run once from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_nba_box_score_stats.sql
USE aucaa_db;

ALTER TABLE player_stats
  ADD COLUMN field_goals_made INT NOT NULL DEFAULT 0,
  ADD COLUMN field_goals_attempted INT NOT NULL DEFAULT 0,
  ADD COLUMN three_pointers_made INT NOT NULL DEFAULT 0,
  ADD COLUMN three_pointers_attempted INT NOT NULL DEFAULT 0,
  ADD COLUMN free_throws_made INT NOT NULL DEFAULT 0,
  ADD COLUMN free_throws_attempted INT NOT NULL DEFAULT 0,
  ADD COLUMN offensive_rebounds INT NOT NULL DEFAULT 0,
  ADD COLUMN defensive_rebounds INT NOT NULL DEFAULT 0;

ALTER TABLE canceled_game_player_stats
  ADD COLUMN field_goals_made INT NOT NULL DEFAULT 0,
  ADD COLUMN field_goals_attempted INT NOT NULL DEFAULT 0,
  ADD COLUMN three_pointers_made INT NOT NULL DEFAULT 0,
  ADD COLUMN three_pointers_attempted INT NOT NULL DEFAULT 0,
  ADD COLUMN free_throws_made INT NOT NULL DEFAULT 0,
  ADD COLUMN free_throws_attempted INT NOT NULL DEFAULT 0,
  ADD COLUMN offensive_rebounds INT NOT NULL DEFAULT 0,
  ADD COLUMN defensive_rebounds INT NOT NULL DEFAULT 0;
