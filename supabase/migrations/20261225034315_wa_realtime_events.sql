-- Public Realtime Signal Table for CloudChat WhatsApp UI
-- Purpose: Push instant INSERT notifications to the frontend via Supabase Realtime
-- without exposing private message bodies, phone numbers, contact names, or tokens.
-- Clients subscribe to `public.wa_realtime_events` and refetch actual data through
-- authenticated Edge Functions (`wa-get-conversations` / `wa-get-messages`).

create table if not exists public.wa_realtime_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in ('message_changed', 'conversation_changed')),
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  message_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_wa_realtime_events_created_at
  on public.wa_realtime_events (created_at desc);

create index if not exists idx_wa_realtime_events_conversation
  on public.wa_realtime_events (conversation_id, created_at desc);

-- Lock down writes completely; expose only non-PII change signals for Realtime SELECT.
alter table public.wa_realtime_events enable row level security;

revoke all on public.wa_realtime_events from anon, authenticated;
grant select on public.wa_realtime_events to anon, authenticated;

drop policy if exists "wa_realtime_events_public_read" on public.wa_realtime_events;
create policy "wa_realtime_events_public_read"
  on public.wa_realtime_events
  for select
  to anon, authenticated
  using (true);

-- Trigger helper: emits a signal row whenever wa_messages or wa_conversations changes.
create or replace function public.wa_emit_realtime_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'wa_messages' then
    insert into public.wa_realtime_events (event_type, conversation_id, message_id)
    values ('message_changed', new.conversation_id, new.id);
  elsif tg_table_name = 'wa_conversations' then
    insert into public.wa_realtime_events (event_type, conversation_id, message_id)
    values ('conversation_changed', new.id, null);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_wa_messages_realtime on public.wa_messages;
create trigger trg_wa_messages_realtime
  after insert or update on public.wa_messages
  for each row execute function public.wa_emit_realtime_event();

drop trigger if exists trg_wa_conversations_realtime on public.wa_conversations;
create trigger trg_wa_conversations_realtime
  after insert or update on public.wa_conversations
  for each row execute function public.wa_emit_realtime_event();

-- Register table inside Supabase Realtime publication idempotently.
do $$
begin
  alter publication supabase_realtime add table public.wa_realtime_events;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;
