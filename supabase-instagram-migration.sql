-- "Login with Instagram" connections — durable OAuth token storage so
-- connected accounts survive redeploys. Safe to run repeatedly.

create table if not exists ig_connections (
  client_id text primary key,
  account_id text not null,
  username text,
  access_token text not null,
  obtained_at timestamptz not null,
  expires_at timestamptz,
  updated_at timestamptz default now()
);

alter table ig_connections enable row level security;
