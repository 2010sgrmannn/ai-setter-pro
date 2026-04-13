-- Add pause/takeover columns to conversations
-- Run this in Supabase SQL Editor before deploying the new backend code

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_paused BOOLEAN DEFAULT false;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS paused_by TEXT; -- 'manual_ig' or 'dashboard'
