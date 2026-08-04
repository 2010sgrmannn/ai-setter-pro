-- ── Mochi-parity migration ──
-- Adds funnel stage, lead tags, smart escalation, AI/human distribution,
-- and away-mode session logging.
-- Run this in Supabase → SQL Editor. Safe to run more than once.

-- Conversations: new columns
alter table conversations add column if not exists tags text[] default '{}';
alter table conversations add column if not exists stage text;                  -- opener | nurture | cta | objection_handling | follow_up | booked
alter table conversations add column if not exists needs_human boolean default false;
alter table conversations add column if not exists escalation_reason text;
alter table conversations add column if not exists suggested_reply text;
alter table conversations add column if not exists ai_assignment text;          -- 'ai' | 'human' (percentage-based distribution)

create index if not exists idx_conversations_needs_human
  on conversations (client_id, needs_human) where needs_human = true;
create index if not exists idx_conversations_stage
  on conversations (client_id, stage);
create index if not exists idx_conversations_tags
  on conversations using gin (tags);

-- Away mode: one row per completed away session (the "post-mission debrief")
create table if not exists away_sessions (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  dms_handled int default 0,
  leads_touched int default 0,
  qualified int default 0,
  booked int default 0,
  escalated int default 0,
  summary text,
  created_at timestamptz default now()
);

create index if not exists idx_away_sessions_client
  on away_sessions (client_id, ended_at desc);
