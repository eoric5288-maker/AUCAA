-- Add explicit destination-side metadata for tournament game progression.
-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/migrate_add_tournament_advance_side.sql
USE aucaa_db;

DELIMITER $$
DROP PROCEDURE IF EXISTS add_tournament_advance_side_if_missing$$
CREATE PROCEDURE add_tournament_advance_side_if_missing()
BEGIN
  IF (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'games'
      AND COLUMN_NAME = 'next_game_side'
  ) = 0 THEN
    ALTER TABLE games ADD COLUMN next_game_side ENUM('home', 'away') NULL;
  END IF;
END$$
DELIMITER ;

CALL add_tournament_advance_side_if_missing();
DROP PROCEDURE IF EXISTS add_tournament_advance_side_if_missing;
