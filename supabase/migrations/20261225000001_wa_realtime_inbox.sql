-- Notify the authenticated inbox UI through a public, content-free Realtime event.
-- Message content and conversation identifiers are never sent over this public channel.
-- The frontend re-fetches data through the existing session-protected Edge Functions.

create or replace function public.wa_notify_inbox_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    payload => jsonb_build_object('updated', true),
    event => 'inbox_updated',
    topic => 'wa-inbox',
    private => false
  );

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

revoke all on function public.wa_notify_inbox_update() from public, anon, authenticated;

drop trigger if exists trg_wa_messages_realtime on public.wa_messages;
create trigger trg_wa_messages_realtime
  after insert or update or delete on public.wa_messages
  for each row execute function public.wa_notify_inbox_update();

drop trigger if exists trg_wa_conversations_realtime on public.wa_conversations;
create trigger trg_wa_conversations_realtime
  after insert or update or delete on public.wa_conversations
  for each row execute function public.wa_notify_inbox_update();

drop trigger if exists trg_wa_contacts_realtime on public.wa_contacts;
create trigger trg_wa_contacts_realtime
  after insert or update or delete on public.wa_contacts
  for each row execute function public.wa_notify_inbox_update();
