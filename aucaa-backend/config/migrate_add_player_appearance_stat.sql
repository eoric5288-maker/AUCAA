-- Track game appearances so GP is independent of whether a player recorded another stat.
-- Run once after migrate_add_nba_box_score_stats.sql:
--   mysql -u root -p < config/migrate_add_player_appearance_stat.sql
USE aucaa_db;

ALTER TABLE player_stats
  ADD COLUMN played TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE canceled_game_player_stats
  ADD COLUMN played TINYINT(1) NOT NULL DEFAULT 0;

UPDATE player_stats SET played = 1;
UPDATE canceled_game_player_stats SET played = 1;
