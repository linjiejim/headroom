-- Jim 的账号服务（Cloudflare D1 / SQLite）。多个站点共用一套账号，学习进度按站点（app）分开存。
-- 站点清单不在库里，在 wrangler.toml 的 [vars.APPS]。
-- Local:  cd worker && npx wrangler d1 migrations apply jim-account --local
-- Remote: cd worker && npx wrangler d1 migrations apply jim-account --remote

-- username / password_hash 允许为空：以后加第三方登录时另建 identities 表，只靠第三方登录的账号没有密码。
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT,
  username_lower TEXT UNIQUE,
  password_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- app = 'account'：账号中心自己的会话，只放在 account 域名的 HttpOnly Cookie 里。
-- 其余 app：某个站点的会话，站点拿 Bearer token 调 /v1 接口，只能读写这个站点的进度。
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- 账号中心登录后发给站点的一次性授权码（只存哈希），60 秒内站点凭 PKCE verifier 换成自己的会话。
CREATE TABLE IF NOT EXISTS auth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  item_key TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, app, item_key)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits(reset_at);
