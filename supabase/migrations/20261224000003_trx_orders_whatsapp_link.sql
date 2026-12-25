-- Connect order updates to the existing non-PII WhatsApp Realtime signal table.
-- Keep order identifiers and customer/order data inside public.trx_orders.

create index if not exists idx_trx_orders_whatsapp_confirmation_wamid
  on public.trx_orders (whatsapp_confirmation_wamid)
  where whatsapp_confirmation_wamid is not null;

alter table public.wa_realtime_events
  alter column conversation_id drop not null;

alter table public.wa_realtime_events
  drop constraint if exists wa_realtime_events_event_type_check;

alter table public.wa_realtime_events
  add constraint wa_realtime_events_event_type_check
  check (event_type in ('message_changed', 'conversation_changed', 'order_changed'));

create or replace function public.wa_emit_order_realtime_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.wa_realtime_events (event_type, conversation_id, message_id)
  values ('order_changed', null, null);
  return new;
end;
$$;

drop trigger if exists trg_trx_orders_realtime on public.trx_orders;
create trigger trg_trx_orders_realtime
  after insert or update on public.trx_orders
  for each row execute function public.wa_emit_order_realtime_event();
