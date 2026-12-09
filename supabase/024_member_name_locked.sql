-- Migración 024: nombres de personas definidos por el anfitrión (el invitado ya no los puede cambiar).
-- Pegar en Supabase > SQL Editor > Run. Idempotente. Requiere 001–023.
--
--  * guest_members.name_locked: true cuando el nombre lo escribió el anfitrión (al crear al invitado o al editarlo en el panel).
--    El invitado ve ese nombre fijo al confirmar; solo puede cambiar los lugares sin nombre, que él mismo completa.
--  * Los nombres que ya existían y cuya invitación aún no se ha respondido se marcan como definidos por el anfitrión.
--    Los de invitaciones ya respondidas se dejan editables: no se puede saber quién los escribió.
--  * La regla se aplica en el servidor (el invitado no escribe en la base directamente).

begin;

alter table public.guest_members add column if not exists name_locked boolean not null default false;

update public.guest_members m
set name_locked = true
where m.name is not null and m.name_locked = false
  and exists (select 1 from public.guests g where g.id = m.guest_id and g.confirmed_at is null);

grant update (name_locked) on public.guest_members to authenticated;

commit;
