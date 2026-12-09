-- Migración 026: catálogo de la mesa de regalos en su propia tabla (gift_items).
-- Pegar en Supabase > SQL Editor > Run. Idempotente. Requiere 001–025 (usa can_edit_event, is_superadmin y support_active).
--
--  * gift_items: cada regalo (experiencia) con nombre, descripción, foto, precio en pesos, cantidad disponible, categoría,
--    orden y si está oculto. Quien puede editar el evento los administra desde la página «Regalos» (no desde el editor de la invitación),
--    así guardar la invitación nunca pisa el catálogo.
--  * La invitación pública lee el catálogo desde el servidor (service_role), no directamente.
--  * Pasa a esta tabla los regalos que ya estuvieran guardados dentro del contenido del evento (events.content.gifts.items),
--    conservando sus ids (los pedidos ya hechos los referencian), y los quita del contenido.

begin;

create table if not exists public.gift_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  image text,
  price integer not null check (price between 10 and 100000),      -- pesos enteros
  quantity integer not null default 1 check (quantity between 1 and 999),
  category text not null default '' check (char_length(category) <= 40),
  position integer not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists gift_items_event_idx on public.gift_items(event_id, position);

alter table public.gift_items enable row level security;
revoke all on public.gift_items from anon, authenticated;
grant select, insert, update, delete on public.gift_items to authenticated;

drop policy if exists gift_items_editor_all on public.gift_items;
create policy gift_items_editor_all on public.gift_items
  for all to authenticated
  using (public.can_edit_event(event_id))
  with check (public.can_edit_event(event_id));

drop policy if exists gift_items_support_all on public.gift_items;
create policy gift_items_support_all on public.gift_items
  for all to authenticated
  using (public.is_superadmin() and public.support_active(event_id))
  with check (public.is_superadmin() and public.support_active(event_id));

-- Máximo de regalos por evento.
create or replace function public.gift_items_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.gift_items where event_id = new.event_id) >= 150 then
    raise exception 'Máximo 150 regalos por evento' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists gift_items_limit on public.gift_items;
create trigger gift_items_limit before insert on public.gift_items for each row execute function public.gift_items_limit();

-- Pasar los regalos que estaban en el contenido del evento.
insert into public.gift_items (id, event_id, name, description, image, price, quantity, position)
select (t.i->>'id')::uuid, e.id, left(trim(t.i->>'name'), 80), left(coalesce(t.i->>'description', ''), 300),
       nullif(t.i->>'image', ''), least(100000, greatest(10, coalesce((t.i->>'price')::int, 500))),
       least(999, greatest(1, coalesce((t.i->>'quantity')::int, 1))), (t.ord - 1)::int
from public.events e,
     jsonb_array_elements(case when jsonb_typeof(e.content->'gifts'->'items') = 'array' then e.content->'gifts'->'items' else '[]'::jsonb end)
       with ordinality as t(i, ord)
where coalesce(trim(t.i->>'name'), '') <> '' and (t.i->>'id') ~ '^[0-9a-f-]{36}$'
on conflict (id) do nothing;

update public.events set content = content #- '{gifts,items}' where content->'gifts' ? 'items';

commit;
