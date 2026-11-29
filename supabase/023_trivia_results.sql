-- Migración 023: resultado de la trivia por invitado (se juega una sola vez).
-- Pegar en Supabase > SQL Editor > Run. Idempotente. Requiere 001–022.
--
--  * guests.trivia_score / trivia_total / trivia_answers / trivia_at: aciertos, total de preguntas, respuestas elegidas y cuándo terminó.
--  * record_trivia solo guarda si el invitado aún no jugó (atómico): una segunda llamada no cambia nada y devuelve false.
--  * Solo el servidor (service_role) la puede llamar; la puntuación la calcula el servidor, no el navegador.

begin;

alter table public.guests add column if not exists trivia_score int;
alter table public.guests add column if not exists trivia_total int;
alter table public.guests add column if not exists trivia_answers jsonb;
alter table public.guests add column if not exists trivia_at timestamptz;

create or replace function public.record_trivia(p_guest uuid, p_score int, p_total int, p_answers jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.guests
  set trivia_score = p_score, trivia_total = p_total, trivia_answers = p_answers, trivia_at = now()
  where id = p_guest and anonymized_at is null and trivia_at is null;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke all on function public.record_trivia(uuid, int, int, jsonb) from public, anon, authenticated;

commit;
