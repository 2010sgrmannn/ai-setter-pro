-- AI Setter Pro — FULL setup (base schema + takeover + Mochi parity)
-- Safe to run on ANY existing Supabase project, and safe to run repeatedly:
-- everything is IF NOT EXISTS, nothing touches tables that aren't ours.
--
-- Security note: tables have RLS enabled with NO permissive policies.
-- The backend uses the service_role key which bypasses RLS, so the app works
-- while the public anon key sees nothing. (The old setup's `using (true)`
-- policies exposed these tables to the anon key — on a shared project that
-- would leak DM contents. Those policies are dropped below if present.)

-- 1. Conversations: tracks every DM conversation
create table if not exists conversations (
  id uuid default gen_random_uuid() primary key,
  client_id text not null,
  subscriber_id text not null,
  ig_username text,
  ig_name text,
  country text,
  niche text,
  playbook text default 'default',
  vehicle text,
  messages jsonb default '[]'::jsonb,
  message_count int default 0,
  outcome text default 'active',
  phase text default 'opening',
  lead_score int default 0,
  booking_at_message int,
  first_message_at timestamptz default now(),
  last_message_at timestamptz default now(),
  booked_at timestamptz,
  created_at timestamptz default now()
);

create index if not exists idx_conv_client_sub on conversations(client_id, subscriber_id);
create index if not exists idx_conv_outcome on conversations(outcome);
create index if not exists idx_conv_client_outcome on conversations(client_id, outcome);

-- 2. Playbooks: different conversation strategies to A/B test
create table if not exists playbooks (
  id uuid default gen_random_uuid() primary key,
  name text not null unique,
  niche text,
  phase text not null,
  prompt_content text not null,
  total_uses int default 0,
  total_bookings int default 0,
  conversion_rate float default 0,
  active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 3. Conversation events: what happened at each step
create table if not exists conversation_events (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade,
  event_type text not null,
  phase text,
  message_number int,
  data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create index if not exists idx_events_conv on conversation_events(conversation_id);
create index if not exists idx_events_type on conversation_events(event_type);

-- 4. Follow-ups: scheduled messages for ghosted leads
create table if not exists follow_ups (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade,
  client_id text not null,
  subscriber_id text not null,
  follow_up_number int default 1,
  scheduled_at timestamptz not null,
  sent_at timestamptz,
  message text,
  status text default 'pending',
  created_at timestamptz default now()
);

create index if not exists idx_followups_pending on follow_ups(status, scheduled_at);

-- 5. Manual takeover columns (pause/resume)
alter table conversations add column if not exists ai_paused boolean default false;
alter table conversations add column if not exists paused_at timestamptz;
alter table conversations add column if not exists paused_by text; -- 'manual_ig' | 'dashboard' | 'ai_ended' | 'ai_escalation'

-- 6. Mochi parity columns: funnel stage, tags, escalation, distribution
alter table conversations add column if not exists tags text[] default '{}';
alter table conversations add column if not exists stage text;         -- opener | nurture | cta | objection_handling | follow_up | booked
alter table conversations add column if not exists needs_human boolean default false;
alter table conversations add column if not exists escalation_reason text;
alter table conversations add column if not exists suggested_reply text;
alter table conversations add column if not exists ai_assignment text; -- 'ai' | 'human'

create index if not exists idx_conversations_needs_human
  on conversations (client_id, needs_human) where needs_human = true;
create index if not exists idx_conversations_stage
  on conversations (client_id, stage);
create index if not exists idx_conversations_tags
  on conversations using gin (tags);

-- 7. Away mode: one row per completed away session (post-mission debrief)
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

-- 8. Lock down: RLS on, no permissive policies (service_role bypasses RLS)
alter table conversations enable row level security;
alter table playbooks enable row level security;
alter table conversation_events enable row level security;
alter table follow_ups enable row level security;
alter table away_sessions enable row level security;

drop policy if exists "service_all_conversations" on conversations;
drop policy if exists "service_all_playbooks" on playbooks;
drop policy if exists "service_all_events" on conversation_events;
drop policy if exists "service_all_followups" on follow_ups;
