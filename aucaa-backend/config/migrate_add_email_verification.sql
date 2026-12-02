USE aucaa_db;

SET @add_email_verified_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMP NULL DEFAULT NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'email_verified_at'
);
PREPARE s1 FROM @add_email_verified_at; EXECUTE s1; DEALLOCATE PREPARE s1;

SET @add_email_verification_token_hash := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN email_verification_token_hash VARCHAR(128) NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'email_verification_token_hash'
);
PREPARE s2 FROM @add_email_verification_token_hash; EXECUTE s2; DEALLOCATE PREPARE s2;

SET @add_email_verification_expires_at := (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN email_verification_expires_at DATETIME NULL',
    'SELECT 1')
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'email_verification_expires_at'
);
PREPARE s3 FROM @add_email_verification_expires_at; EXECUTE s3; DEALLOCATE PREPARE s3;

UPDATE users
SET email_verified_at = COALESCE(email_verified_at, created_at)
WHERE email_verified_at IS NULL
  AND email_verification_token_hash IS NULL;
