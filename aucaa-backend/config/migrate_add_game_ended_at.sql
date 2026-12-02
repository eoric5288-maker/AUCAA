-- Track when games actually ended for the Highlights one-week retention window.
-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_game_ended_at.sql
USE aucaa_db;

DELIMITER $$
DROP PROCEDURE IF EXISTS add_game_ended_at_if_missing$$
CREATE PROCEDURE add_game_ended_at_if_missing()
BEGIN
  IF (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'games'
      AND COLUMN_NAME = 'ended_at'
  ) = 0 THEN
    ALTER TABLE games ADD COLUMN ended_at DATETIME NULL DEFAULT NULL;
  END IF;
END$$
DELIMITER ;

CALL add_game_ended_at_if_missing();
DROP PROCEDURE IF EXISTS add_game_ended_at_if_missing;

UPDATE games
SET ended_at = COALESCE(
  CASE WHEN scheduled_time <= NOW() THEN scheduled_time END,
  created_at,
  NOW()
)
WHERE status IN ('completed', 'forfeited') AND ended_at IS NULL;
