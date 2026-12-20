-- ============================================================
-- TAMY — MySQL schema (converted from the Cloudflare D1/SQLite schema)
-- Run this first, then 02-seed.sql.
-- Charset utf8mb4 so Arabic text is stored correctly.
-- ============================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  id INT NOT NULL AUTO_INCREMENT,
  name_ar VARCHAR(255) NOT NULL,
  name_en VARCHAR(255) NOT NULL,
  price INT NOT NULL,
  detail_ar TEXT NULL,
  detail_en TEXT NULL,
  image_key VARCHAR(255) NULL DEFAULT '',
  image_data MEDIUMTEXT NULL,
  category VARCHAR(64) NULL DEFAULT 'mugs',
  tone VARCHAR(64) NULL DEFAULT 'tone-rose',
  active TINYINT NOT NULL DEFAULT 1,
  sort INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  compare_price INT NULL DEFAULT 0,
  stock INT NULL DEFAULT NULL,
  low_stock_at INT NOT NULL DEFAULT 5,
  PRIMARY KEY (id),
  KEY idx_products_sort (sort, id),
  KEY idx_products_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id INT NOT NULL AUTO_INCREMENT,
  customer_name VARCHAR(255) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  governorate VARCHAR(100) NULL DEFAULT '',
  address VARCHAR(500) NULL DEFAULT '',
  payment VARCHAR(40) NULL DEFAULT '',
  items MEDIUMTEXT NOT NULL,
  total INT NOT NULL,
  note VARCHAR(1000) NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  shipping INT NULL DEFAULT 0,
  deposit INT NULL DEFAULT 0,
  payment_status VARCHAR(30) NULL DEFAULT 'awaiting',
  payment_ref VARCHAR(60) NULL DEFAULT '',
  token VARCHAR(64) NULL DEFAULT '',
  subtotal INT NULL DEFAULT 0,
  discount INT NULL DEFAULT 0,
  coupon_code VARCHAR(64) NULL DEFAULT NULL,
  archived_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_orders_created (created_at),
  KEY idx_orders_phone (phone),
  KEY idx_orders_coupon (coupon_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(64) NOT NULL,
  `value` MEDIUMTEXT NOT NULL,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admins (
  id INT NOT NULL AUTO_INCREMENT,
  email VARCHAR(190) NOT NULL,
  pass_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  name VARCHAR(190) NOT NULL DEFAULT '',
  role VARCHAR(20) NOT NULL DEFAULT 'admin',
  active TINYINT NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL DEFAULT NULL,
  created_by VARCHAR(190) NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_admins_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tickets (
  id INT NOT NULL AUTO_INCREMENT,
  token VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL DEFAULT '',
  email VARCHAR(190) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  subject VARCHAR(255) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'new',
  ip VARCHAR(64) NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  type VARCHAR(40) NOT NULL DEFAULT 'support',
  logo_data MEDIUMTEXT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_tickets_token (token),
  KEY idx_tickets_status (status),
  KEY idx_tickets_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ticket_messages (
  id INT NOT NULL AUTO_INCREMENT,
  ticket_id INT NOT NULL,
  author VARCHAR(20) NOT NULL DEFAULT 'customer',
  author_name VARCHAR(190) NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ticket_messages_ticket (ticket_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  slug VARCHAR(64) NOT NULL,
  name_ar VARCHAR(100) NOT NULL DEFAULT '',
  name_en VARCHAR(100) NOT NULL DEFAULT '',
  sort INT NOT NULL DEFAULT 0,
  PRIMARY KEY (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS testimonials (
  id INT NOT NULL AUTO_INCREMENT,
  name_ar VARCHAR(190) NOT NULL DEFAULT '',
  name_en VARCHAR(190) NOT NULL DEFAULT '',
  body_ar TEXT NULL,
  body_en TEXT NULL,
  date_label VARCHAR(60) NOT NULL DEFAULT '',
  image_data MEDIUMTEXT NULL,
  sort INT NOT NULL DEFAULT 0,
  active TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
  id INT NOT NULL AUTO_INCREMENT,
  text_ar VARCHAR(255) NOT NULL DEFAULT '',
  text_en VARCHAR(255) NULL DEFAULT '',
  sort INT NOT NULL DEFAULT 0,
  active TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  text2_ar VARCHAR(255) NULL DEFAULT '',
  text2_en VARCHAR(255) NULL DEFAULT '',
  link1 VARCHAR(400) NULL DEFAULT '',
  link2 VARCHAR(400) NULL DEFAULT '',
  starts_at VARCHAR(30) NULL DEFAULT '',
  ends_at VARCHAR(30) NULL DEFAULT '',
  coupon_code VARCHAR(64) NULL DEFAULT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  `key` VARCHAR(190) NOT NULL,
  hits INT NOT NULL DEFAULT 0,
  window_started BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS revoked_sessions (
  jti VARCHAR(64) NOT NULL,
  exp BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (jti)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS coupons (
  id INT NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'percent',
  value INT NOT NULL DEFAULT 0,
  min_subtotal INT NOT NULL DEFAULT 0,
  starts_at VARCHAR(20) NULL DEFAULT NULL,
  ends_at VARCHAR(20) NULL DEFAULT NULL,
  max_uses INT NULL DEFAULT NULL,
  used_count INT NOT NULL DEFAULT 0,
  active TINYINT NOT NULL DEFAULT 1,
  note VARCHAR(255) NULL DEFAULT NULL,
  created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_coupons_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
