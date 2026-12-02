-- Add reversible archive metadata for finished games.
-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_game_archived_at.sql
USE aucaa_db;

DELIMITER $$
DROP PROCEDURE IF EXISTS add_game_archived_at_if_missing$$
CREATE PROCEDURE add_game_archived_at_if_missing()
BEGIN
  IF (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'games'
      AND COLUMN_NAME = 'archived_at'
  ) = 0 THEN
    ALTER TABLE games ADD COLUMN archived_at TIMESTAMP NULL DEFAULT NULL;
  END IF;
END$$
DELIMITER ;

CALL add_game_archived_at_if_missing();
DROP PROCEDURE IF EXISTS add_game_archived_at_if_missing;
