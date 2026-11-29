-- Migración 022: video de fondo de la pantalla de entrada (plantilla Retrato).
-- Pegar en Supabase > SQL Editor > Run, primero en desarrollo y después en producción. Idempotente.
-- Requiere haber corrido 001–021 (usa can_edit_event y support_active).
--
-- Bucket público (el invitado reproduce el video desde la invitación pública). Solo video/mp4, máx. 8 MB.
-- A diferencia de las fotos y el MP3, el video NO pasa por una Server Action (Vercel limita la petición a ~4.5 MB): el
-- servidor entrega un permiso de subida de un solo uso (createSignedUploadUrl) y el navegador sube directo a Storage.
-- Ruta de cada archivo: <event_id>/<uuid>.mp4. Quien puede editar el evento (dueño, colaborador o soporte activo)
-- puede escribir en su carpeta, igual que con las fotos y la música.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-video', 'event-video', true, 8388608, array['video/mp4'])
on conflict (id) do update
  set public = true, file_size_limit = 8388608, allowed_mime_types = array['video/mp4'];

drop policy if exists event_video_editor_select on storage.objects;
create policy event_video_editor_select on storage.objects
  for select to authenticated
  using (bucket_id = 'event-video' and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[1] and public.can_edit_event(e.id)));

drop policy if exists event_video_editor_insert on storage.objects;
create policy event_video_editor_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'event-video' and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[1] and public.can_edit_event(e.id)));

drop policy if exists event_video_editor_delete on storage.objects;
create policy event_video_editor_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'event-video' and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[1] and public.can_edit_event(e.id)));

-- Soporte (superadmin) solo con el acceso temporal que da el dueño.
drop policy if exists event_video_support_select on storage.objects;
create policy event_video_support_select on storage.objects
  for select to authenticated
  using (bucket_id = 'event-video' and public.is_superadmin() and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[1] and public.support_active(e.id)));

drop policy if exists event_video_support_insert on storage.objects;
create policy event_video_support_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'event-video' and public.is_superadmin() and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[1] and public.support_active(e.id)));

drop policy if exists event_video_support_delete on storage.objects;
create policy event_video_support_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'event-video' and public.is_superadmin() and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[1] and public.support_active(e.id)));

commit;
