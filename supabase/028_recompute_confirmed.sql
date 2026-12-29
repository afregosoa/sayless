-- Repara el resumen de las invitaciones (attending y confirmed_count) a partir de las personas.
-- Corrige las que quedaron con una persona de menos cuando dos personas confirmaron a la vez. Es idempotente.
update public.guests g
set attending = s.att,
    confirmed_count = s.cnt
from (
  select m.guest_id,
         case when count(m.attending) = 0 then null when bool_or(m.attending) then true else false end as att,
         case when count(m.attending) = 0 then null else count(*) filter (where m.attending is true) end as cnt
  from public.guest_members m
  group by m.guest_id
) s
where s.guest_id = g.id
  and (g.attending is distinct from s.att or g.confirmed_count is distinct from s.cnt);
