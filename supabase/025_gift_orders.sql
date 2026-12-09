-- Migración 025: pedidos de la mesa de regalos (catálogo de experiencias con cobro por Stripe).
-- Pegar en Supabase > SQL Editor > Run. Idempotente. Requiere 001–024 (usa can_edit_event, is_superadmin y support_active).
--
--  * El catálogo (nombre, foto, precio y cantidad de cada regalo) vive en el contenido del evento (events.content.gifts.items).
--    Aquí solo se guardan los PEDIDOS: quién regaló qué, cuánto, su mensaje y el estado del pago.
--  * gift_orders.items: copia de lo comprado (id, nombre, precio y cantidad), para que el historial no cambie si luego editas el catálogo.
--  * El invitado nunca lee ni escribe aquí: todo pasa por el servidor (service_role). El dueño, sus colaboradores y soporte (con permiso) los leen.
--  * create_gift_order reserva la cantidad de forma atómica: dos invitados no pueden comprar la última unidad a la vez.
--    Cuentan como ocupados los pedidos pagados y los pendientes recientes (OXXO y SPEI tardan en pagarse); al expirar o fallar se liberan.

begin;

create table if not exists public.gift_orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  buyer_name text not null default '' check (char_length(buyer_name) <= 80),
  message text check (message is null or char_length(message) <= 500),
  buyer_email text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),   -- [{ id, name, price_cents, qty }]
  total_cents integer not null check (total_cents > 0),
  currency text not null default 'mxn',
  stripe_session_id text unique,
  payment_method text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists gift_orders_event_idx on public.gift_orders(event_id, created_at desc);
create index if not exists gift_orders_status_idx on public.gift_orders(event_id, status);

alter table public.gift_orders enable row level security;
revoke all on public.gift_orders from anon, authenticated;
grant select on public.gift_orders to authenticated;

drop policy if exists gift_orders_editor_select on public.gift_orders;
create policy gift_orders_editor_select on public.gift_orders
  for select to authenticated using (public.can_edit_event(event_id));

drop policy if exists gift_orders_support_select on public.gift_orders;
create policy gift_orders_support_select on public.gift_orders
  for select to authenticated using (public.is_superadmin() and public.support_active(event_id));

-- Unidades ocupadas por regalo: pagadas + pendientes de las últimas 72 horas.
create or replace function public.gift_reserved(p_event uuid)
returns table (item_id text, qty bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select i->>'id', sum((i->>'qty')::bigint)
  from public.gift_orders o, jsonb_array_elements(o.items) i
  where o.event_id = p_event
    and (o.status = 'paid' or (o.status = 'pending' and o.created_at > now() - interval '72 hours'))
  group by i->>'id';
$$;
revoke all on function public.gift_reserved(uuid) from public, anon, authenticated;

-- Crea el pedido pendiente si hay unidades suficientes. p_items: [{ id, name, price_cents, qty, limit }] (limit = cantidad total del regalo,
-- leída por el servidor del contenido del evento, no del navegador). Falla con 'sold_out:<id>' si no alcanza.
create or replace function public.create_gift_order(p_event uuid, p_name text, p_message text, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  it jsonb;
  taken bigint;
  total bigint := 0;
  new_id uuid;
  clean jsonb := '[]'::jsonb;
begin
  -- Un candado por evento: las compras simultáneas se atienden una por una.
  perform pg_advisory_xact_lock(hashtext('gift:' || p_event::text));

  for it in select * from jsonb_array_elements(p_items) loop
    select coalesce(sum(r.qty), 0) into taken from public.gift_reserved(p_event) r where r.item_id = it->>'id';
    if taken + (it->>'qty')::bigint > (it->>'limit')::bigint then
      raise exception 'sold_out:%', it->>'id' using errcode = 'P0001';
    end if;
    total := total + (it->>'price_cents')::bigint * (it->>'qty')::bigint;
    clean := clean || jsonb_build_object('id', it->>'id', 'name', it->>'name', 'price_cents', (it->>'price_cents')::int, 'qty', (it->>'qty')::int);
  end loop;

  insert into public.gift_orders (event_id, buyer_name, message, items, total_cents)
  values (p_event, left(coalesce(p_name, ''), 80), nullif(left(coalesce(p_message, ''), 500), ''), clean, total)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.create_gift_order(uuid, text, text, jsonb) from public, anon, authenticated;

-- Borrado de datos de invitados: el nombre, el mensaje y el correo de quien regaló son datos personales.
-- (El borrado automático de eventos pasados queda para una migración posterior; el dueño puede borrar el evento completo.)

commit;
