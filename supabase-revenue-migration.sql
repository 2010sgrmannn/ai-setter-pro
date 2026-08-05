-- Personalisation round: AI summaries + revenue attribution columns.
-- Run in Supabase → SQL Editor. Safe to run repeatedly.
-- Everything works without this (file-backed) — these columns let the
-- dashboard read summaries/revenue straight from Supabase.

alter table conversations add column if not exists ai_summary text;
alter table conversations add column if not exists deal_value numeric;
alter table conversations add column if not exists cash_collected numeric;
