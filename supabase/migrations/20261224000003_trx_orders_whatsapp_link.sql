-- Integrate existing public.trx_orders with CloudChat WhatsApp Cloud API & Realtime
-- Safe, additive migration: NEVER drops or modifies existing trx_orders data.

-- 1. Fast webhook status lookup index by WhatsApp Message ID (wamid)
create index if not exists idx_trx_orders_whatsapp_confirmation_wamid
  on public.trx_orders (whatsapp_confirmation_wamid)
  where whatsapp_confirmation_wamid is not null;

-- 2. Extend wa_realtime_events (non-PII signal table) to support order updates too
alter table public.wa_realtime_events
  alter column conversation_id drop not null;

alter table public.wa_realtime_events
  add column if not exists order_id uuid references public.trx_orders(id) on delete cascade;

alter table public.wa_realtime_events
  drop constraint if exists wa_realtime_events_event_type_check;

alter table public.wa_realtime_events
  add constraint wa_realtime_events_event_type_check
  check (event_type in ('message_changed', 'conversation_changed', 'order_changed'));

create index if not exists idx_wa_realtime_events_order
  on public.wa_realtime_events (order_id, created_at desc)
  where order_id is not null;

-- 3. Trigger to emit non-PII Realtime signal whenever trx_orders is inserted or updated
create or replace function public.wa_emit_order_realtime_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.wa_realtime_events (event_type, conversation_id, message_id, order_id)
  values ('order_changed', null, null, new.id);
  return new;
end;
$$;

drop trigger if exists trg_trx_orders_realtime on public.trx_orders;
create trigger trg_trx_orders_realtime
  after insert or update on public.trx_orders
  for each row execute function public.wa_emit_order_realtime_event();
