-- ARCANTIS M0/M1: Accounts, Ränge, Berechtigungen, Sessions, System
-- Alle Zeiten UTC, DATETIME(3). Engine InnoDB, utf8mb4.

CREATE TABLE roles (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  role_key VARCHAR(32) NOT NULL,
  name VARCHAR(32) NOT NULL,
  color_primary CHAR(7) NOT NULL,
  color_secondary CHAR(7) NOT NULL,
  symbol VARCHAR(16) NOT NULL,
  is_staff TINYINT(1) NOT NULL DEFAULT 0,
  sort_order TINYINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_roles_key (role_key),
  UNIQUE KEY uq_roles_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permissions (
  id SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  perm_key VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  is_critical TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_permissions_key (perm_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  role_id TINYINT UNSIGNED NOT NULL,
  permission_id SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE accounts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role_id TINYINT UNSIGNED NOT NULL DEFAULT 6,
  status ENUM('active','suspended','banned') NOT NULL DEFAULT 'active',
  totp_secret_enc VARCHAR(255) NULL,
  chat_safety ENUM('strict','standard') NOT NULL DEFAULT 'strict',
  premium_until DATETIME(3) NULL,
  last_character_id INT UNSIGNED NULL,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_accounts_email (email),
  KEY ix_accounts_role (role_id),
  CONSTRAINT fk_accounts_role FOREIGN KEY (role_id) REFERENCES roles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Individuelle Grant/Deny-Overrides je Account
CREATE TABLE account_permissions (
  account_id INT UNSIGNED NOT NULL,
  permission_id SMALLINT UNSIGNED NOT NULL,
  effect ENUM('grant','deny') NOT NULL,
  granted_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (account_id, permission_id),
  CONSTRAINT fk_ap_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE,
  CONSTRAINT fk_ap_perm FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Betreiberaccounts (volle Systemrechte, kein eigener öffentlicher Rang)
CREATE TABLE account_operators (
  account_id INT UNSIGNED NOT NULL PRIMARY KEY,
  created_at DATETIME(3) NOT NULL,
  created_by INT UNSIGNED NULL,
  CONSTRAINT fk_op_account FOREIGN KEY (account_id) REFERENCES accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE account_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  user_agent VARCHAR(255) NOT NULL DEFAULT '',
  ip_hash CHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY ix_sessions_account (account_id),
  KEY ix_sessions_seen (last_seen_at),
  CONSTRAINT fk_sessions_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE rate_limits (
  bucket_key CHAR(64) NOT NULL,
  window_start INT UNSIGNED NOT NULL,
  hits INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_key, window_start),
  KEY ix_rate_window (window_start)
) ENGINE=InnoDB DEFAULT CHARSET=ascii;

CREATE TABLE security_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_type VARCHAR(48) NOT NULL,
  account_id INT UNSIGNED NULL,
  ip_hash CHAR(64) NULL,
  details JSON NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_secev_type_time (event_type, created_at),
  KEY ix_secev_account (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE characters (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_id INT UNSIGNED NOT NULL,
  name VARCHAR(16) NULL,
  deleted_name VARCHAR(16) NULL,
  school VARCHAR(16) NOT NULL,
  level SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  xp INT UNSIGNED NOT NULL DEFAULT 0,
  appearance JSON NOT NULL,
  is_staff_character TINYINT(1) NOT NULL DEFAULT 0,
  map_key VARCHAR(48) NOT NULL DEFAULT 'arcantis.portal_hall',
  created_at DATETIME(3) NOT NULL,
  last_played_at DATETIME(3) NULL,
  deleted_at DATETIME(3) NULL,
  UNIQUE KEY uq_characters_name (name),
  KEY ix_characters_account (account_id, deleted_at),
  CONSTRAINT fk_characters_account FOREIGN KEY (account_id) REFERENCES accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE system_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  updated_by INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE feature_flags (
  flag_key VARCHAR(64) NOT NULL PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  description VARCHAR(255) NOT NULL DEFAULT '',
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE announcements (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('news','event','maintenance','patch') NOT NULL DEFAULT 'news',
  title VARCHAR(120) NOT NULL,
  body TEXT NOT NULL,
  published_at DATETIME(3) NULL,
  expires_at DATETIME(3) NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_announcements_pub (published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only: die Anwendung führt kein UPDATE/DELETE auf dieser Tabelle aus.
CREATE TABLE admin_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_account_id INT UNSIGNED NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(32) NULL,
  target_id VARCHAR(64) NULL,
  reason VARCHAR(500) NULL,
  details JSON NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_audit_actor (actor_account_id, created_at),
  KEY ix_audit_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE idempotency_keys (
  account_id INT UNSIGNED NOT NULL,
  idem_key CHAR(36) NOT NULL,
  endpoint VARCHAR(64) NOT NULL,
  response_status SMALLINT UNSIGNED NOT NULL,
  response_body MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (account_id, idem_key),
  KEY ix_idem_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
