-- Migración 027: las unidades de un regalo solo se descuentan cuando la compra se confirma.
-- Pegar en Supabase > SQL Editor > Run. Idempotente. Requiere 025 y 026.
--
--  * Antes, un pedido pendiente (el invitado llegó a la pantalla de pago de Stripe) ocupaba las unidades hasta 72 horas,
--    aunque nunca pagara. Ahora:
--      - Lo que ve el invitado ("quedan N") descuenta solo lo CONFIRMADO: pedidos pagados y pedidos con ficha de OXXO/SPEI
--        ya generada (el invitado se comprometió a pagar; se marcan con awaiting_payment).
--      - Al iniciar un pago se reserva la unidad solo mientras dura la sesión de pago (35 minutos), para que dos personas
--        no paguen a la vez la última unidad. Si abandona, la reserva se libera sola.

begin;

alter table public.gift_orders add column if not exists awaiting_payment boolean not null default false;

-- Reserva al iniciar un pago: confirmados + pendientes de los últimos 35 minutos.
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
    and (
      o.status = 'paid'
      or (o.status = 'pending' and o.awaiting_payment and o.created_at > now() - interval '72 hours')
      or (o.status = 'pending' and o.created_at > now() - interval '35 minutes')
    )
  group by i->>'id';
$$;
revoke all on function public.gift_reserved(uuid) from public, anon, authenticated;

-- Lo que ve el invitado: solo compras confirmadas.
create or replace function public.gift_taken(p_event uuid)
returns table (item_id text, qty bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select i->>'id', sum((i->>'qty')::bigint)
  from public.gift_orders o, jsonb_array_elements(o.items) i
  where o.event_id = p_event
    and (
      o.status = 'paid'
      or (o.status = 'pending' and o.awaiting_payment and o.created_at > now() - interval '72 hours')
    )
  group by i->>'id';
$$;
revoke all on function public.gift_taken(uuid) from public, anon, authenticated;

commit;
