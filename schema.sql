-- Jade Bead Studio · 国风拼豆图纸生成器 数据库建表脚本 (SQLite)
-- 运行 server.py 时会自动执行本脚本初始化 douzi_xuanji.db

PRAGMA foreign_keys = ON;

-- 1. 用户账号与个性化偏好表（自定义账号密码登录）
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt          TEXT NOT NULL,
  nickname      TEXT NOT NULL,
  prefs         TEXT NOT NULL DEFAULT '{"theme":"xuanzhi","beadSizeMm":2.6,"guideInterval":10,"soundOn":false,"sealText":"宣姬雅制","sealStyle":"zhuwen"}',
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- 2. 色卡表（保存用户自定义色卡及内置色卡覆盖）
CREATE TABLE IF NOT EXISTS palettes (
  id            TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  name          TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  is_builtin    INTEGER NOT NULL DEFAULT 0,
  colors        TEXT NOT NULL DEFAULT '[]',
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_palettes_user ON palettes(user_id);

-- 3. 拼豆画稿项目表
CREATE TABLE IF NOT EXISTS projects (
  id               TEXT NOT NULL,
  user_id          TEXT NOT NULL,
  name             TEXT NOT NULL,
  width            INTEGER NOT NULL CHECK (width BETWEEN 4 AND 200),
  height           INTEGER NOT NULL CHECK (height BETWEEN 4 AND 200),
  palette_id       TEXT NOT NULL,
  cells            TEXT NOT NULL,
  settings         TEXT NOT NULL DEFAULT '{}',
  completed_colors TEXT NOT NULL DEFAULT '{}',
  is_sample        INTEGER NOT NULL DEFAULT 0,
  is_deleted       INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON projects(user_id, updated_at DESC);

-- 4. 短码分享快照表（?sharecode=XXXXXXXX）
CREATE TABLE IF NOT EXISTS shares (
  code          TEXT PRIMARY KEY,
  project_id    TEXT,
  owner_id      TEXT,
  snapshot      TEXT NOT NULL,
  view_count    INTEGER NOT NULL DEFAULT 0,
  fork_count    INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
);
