-- Run from the aucaa-backend directory:
--   mysql -u root -p < config/create_mysql_db.sql
-- This script delegates to setup.sql so fresh installs and upgrades use one schema.
--
-- After setup, create a dedicated application account in MySQL with a locally
-- chosen password and grant it access to aucaa_db:
--   CREATE USER 'aucaa_user'@'127.0.0.1' IDENTIFIED BY '<your-strong-password>';
--   GRANT ALL PRIVILEGES ON aucaa_db.* TO 'aucaa_user'@'127.0.0.1';
--
-- Copy .env.example to .env and set DB_PASSWORD to that same password.

SOURCE config/setup.sql;
