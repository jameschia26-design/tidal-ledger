CREATE TABLE users (
  id             text PRIMARY KEY,
  email          text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  password_hash  text NOT NULL DEFAULT '',
  disabled       boolean NOT NULL DEFAULT false
);

CREATE TABLE identities (
  issuer  text NOT NULL,
  subject text NOT NULL,
  user_id text NOT NULL REFERENCES users(id),
  PRIMARY KEY (issuer, subject)
);

-- One live challenge per (user, purpose).
CREATE TABLE challenges (
  id           text PRIMARY KEY,
  user_id      text NOT NULL,
  purpose      text NOT NULL,
  code_hash    text NOT NULL,
  browser_hash text NOT NULL,
  expires_at   timestamptz NOT NULL,
  attempts     integer NOT NULL DEFAULT 0,
  UNIQUE (user_id, purpose)
);
CREATE INDEX challenges_expires_idx ON challenges (expires_at);

CREATE TABLE oidc_states (
  state_hash   text PRIMARY KEY,
  nonce        text NOT NULL,
  verifier     text NOT NULL,
  binding_hash text NOT NULL,
  next         text NOT NULL,
  expires_at   timestamptz NOT NULL
);
CREATE INDEX oidc_states_expires_idx ON oidc_states (expires_at);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked    boolean NOT NULL DEFAULT false
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE rate_limits (
  key        text PRIMARY KEY,
  n          integer NOT NULL,
  window_end timestamptz NOT NULL
);
CREATE INDEX rate_limits_end_idx ON rate_limits (window_end);

CREATE TABLE memberships (
  user_id   text NOT NULL,
  tenant_id text NOT NULL,
  role      text NOT NULL CHECK (role IN ('admin', 'member')),
  active    boolean NOT NULL,
  PRIMARY KEY (user_id, tenant_id)
);

CREATE TABLE invitations (
  id         text PRIMARY KEY,
  tenant_id  text NOT NULL,
  email      text NOT NULL,
  role       text NOT NULL CHECK (role IN ('admin', 'member')),
  created_by text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked    boolean NOT NULL DEFAULT false,
  accepted   boolean NOT NULL DEFAULT false
);
CREATE INDEX invitations_email_idx ON invitations (email);

CREATE TABLE audit (
  id     bigserial PRIMARY KEY,
  at     timestamptz NOT NULL,
  actor  text NOT NULL,
  action text NOT NULL,
  target text NOT NULL
);
