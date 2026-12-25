-- CloudChat WhatsApp Business Messaging Schema
-- Tables strictly prefixed with wa_ per PRD Section 11.
-- All tables enable RLS with zero public policies; access occurs exclusively
-- through authorized Supabase Edge Functions using the service_role key.

create extension if not exists pgcrypto;

-- 1. Opaque Session Storage (hashes only; raw bearer tokens never persisted)
create table if not exists public.wa_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_wa_sessions_expires_at
  on public.wa_sessions (expires_at);

-- 2. Persistent PIN Login Rate Limiting / Lockout State
create table if not exists public.wa_login_attempts (
  key text primary key,
  failed_count integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

-- 3. WhatsApp Contacts
create table if not exists public.wa_contacts (
  id uuid primary key default gen_random_uuid(),
  phone_number text not null unique,
  wa_id text not null unique,
  display_name text not null,
  profile_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wa_contacts_display_name
  on public.wa_contacts (display_name);

-- 4. Conversations
create table if not exists public.wa_conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null unique references public.wa_contacts(id) on delete cascade,
  last_message_at timestamptz,
  last_message_preview text,
  last_message_direction text check (last_message_direction in ('inbound', 'outbound')),
  last_message_status text check (last_message_status in ('pending', 'accepted', 'sent', 'delivered', 'read', 'failed')),
  unread_count integer not null default 0 check (unread_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wa_conversations_last_message_at
  on public.wa_conversations (last_message_at desc nulls last);

-- 5. Messages
create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  wamid text unique,
  client_request_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  message_type text not null,
  message_content jsonb not null default '{}'::jsonb,
  message_status text not null default 'pending'
    check (message_status in ('pending', 'accepted', 'sent', 'delivered', 'read', 'failed')),
  interactive_response jsonb,
  flow_response jsonb,
  raw_metadata jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wa_messages_conversation_created
  on public.wa_messages (conversation_id, created_at asc);

create index if not exists idx_wa_messages_wamid
  on public.wa_messages (wamid) where wamid is not null;

-- 6. Webhook Events (Idempotent Event Log)
create table if not exists public.wa_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  payload jsonb not null,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processed', 'ignored', 'failed')),
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists idx_wa_webhook_events_status_received
  on public.wa_webhook_events (processing_status, received_at desc);

-- Updated-at trigger helper
create or replace function public.wa_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_wa_contacts_updated_at on public.wa_contacts;
create trigger trg_wa_contacts_updated_at
  before update on public.wa_contacts
  for each row execute function public.wa_touch_updated_at();

drop trigger if exists trg_wa_conversations_updated_at on public.wa_conversations;
create trigger trg_wa_conversations_updated_at
  before update on public.wa_conversations
  for each row execute function public.wa_touch_updated_at();

drop trigger if exists trg_wa_messages_updated_at on public.wa_messages;
create trigger trg_wa_messages_updated_at
  before update on public.wa_messages
  for each row execute function public.wa_touch_updated_at();

drop trigger if exists trg_wa_login_attempts_updated_at on public.wa_login_attempts;
create trigger trg_wa_login_attempts_updated_at
  before update on public.wa_login_attempts
  for each row execute function public.wa_touch_updated_at();

-- Strict Row Level Security: deny all direct anon/authenticated client access.
alter table public.wa_sessions enable row level security;
alter table public.wa_login_attempts enable row level security;
alter table public.wa_contacts enable row level security;
alter table public.wa_conversations enable row level security;
alter table public.wa_messages enable row level security;
alter table public.wa_webhook_events enable row level security;

revoke all on public.wa_sessions from anon, authenticated;
revoke all on public.wa_login_attempts from anon, authenticated;
revoke all on public.wa_contacts from anon, authenticated;
revoke all on public.wa_conversations from anon, authenticated;
revoke all on public.wa_messages from anon, authenticated;
revoke all on public.wa_webhook_events from anon, authenticated;
