-- AI Setter Pro — Supabase Schema
-- Paste this in Supabase Dashboard → SQL Editor → New Query → Run

-- 1. Conversations: tracks every DM conversation
create table conversations (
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

create index idx_conv_client_sub on conversations(client_id, subscriber_id);
create index idx_conv_outcome on conversations(outcome);
create index idx_conv_client_outcome on conversations(client_id, outcome);

-- 2. Playbooks: different conversation strategies to A/B test
create table playbooks (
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
create table conversation_events (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references conversations(id) on delete cascade,
  event_type text not null,
  phase text,
  message_number int,
  data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create index idx_events_conv on conversation_events(conversation_id);
create index idx_events_type on conversation_events(event_type);

-- 4. Follow-ups: scheduled messages for ghosted leads
create table follow_ups (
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

create index idx_followups_pending on follow_ups(status, scheduled_at);

-- 5. Enable RLS with service role full access
alter table conversations enable row level security;
alter table playbooks enable row level security;
alter table conversation_events enable row level security;
alter table follow_ups enable row level security;

create policy "service_all_conversations" on conversations for all using (true) with check (true);
create policy "service_all_playbooks" on playbooks for all using (true) with check (true);
create policy "service_all_events" on conversation_events for all using (true) with check (true);
create policy "service_all_followups" on follow_ups for all using (true) with check (true);
