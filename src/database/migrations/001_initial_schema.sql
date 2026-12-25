-- Premier Bank QR Studio — Initial Normalized Schema (Migration 001)
-- Safe, idempotent table creation (never drops or resets the database).

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(191) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'demo') NOT NULL DEFAULT 'admin',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_active (role, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS qr_records (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  unique_qr_id CHAR(36) NOT NULL,
  statement_reference VARCHAR(64) NOT NULL,
  account_holder_name VARCHAR(150) NOT NULL,
  account_number VARCHAR(64) NOT NULL,
  opening_balance DECIMAL(18, 2) NOT NULL,
  closing_balance DECIMAL(18, 2) NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  generated_on DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  verification_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_verified_at DATETIME NULL DEFAULT NULL,
  created_by INT UNSIGNED NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_qr_records_unique_qr_id (unique_qr_id),
  UNIQUE KEY uq_qr_records_statement_reference (statement_reference),
  KEY idx_qr_records_status (status),
  KEY idx_qr_records_account_number (account_number),
  KEY idx_qr_records_account_holder_name (account_holder_name),
  KEY idx_qr_records_created_at (created_at),
  KEY idx_qr_records_updated_at (updated_at),
  KEY idx_qr_records_created_by (created_by),
  CONSTRAINT fk_qr_records_created_by
    FOREIGN KEY (created_by) REFERENCES users(id)
    ON DELETE SET NULL
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS verification_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  qr_record_id INT UNSIGNED NOT NULL,
  verification_number INT UNSIGNED NOT NULL,
  verification_reference VARCHAR(64) NOT NULL,
  verified_from_date DATE NOT NULL,
  verified_to_date DATE NOT NULL,
  verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_verification_logs_reference (verification_reference),
  KEY idx_verification_logs_qr_record_id (qr_record_id),
  KEY idx_verification_logs_verified_at (verified_at),
  CONSTRAINT fk_verification_logs_qr_record
    FOREIGN KEY (qr_record_id) REFERENCES qr_records(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
