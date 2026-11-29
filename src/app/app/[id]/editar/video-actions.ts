"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { VIDEO_BUCKET } from "@/lib/event-content";
import { supabaseUser } from "@/lib/supabase/server";

export type VideoUploadTicket = { ok: true; path: string; token: string } | { ok: false; error: string };

const MAX_FILES_PER_EVENT = 3; // el actual + reemplazos aún no limpiados

/**
 * Entrega un permiso de subida de un solo uso para el video. El archivo NO pasa por el servidor: el navegador lo sube
 * directo a Storage (Vercel limita la petición a ~4.5 MB). Se hace con la sesión del usuario, así que la política de
 * Storage solo lo permite en carpetas de eventos editables; el tipo (MP4) y el tamaño (8 MB) los impone el bucket.
 */
export async function createVideoUpload(eventId: string): Promise<VideoUploadTicket> {
  await requireUser();
  if (!z.uuid().safeParse(eventId).success) return { ok: false, error: "Evento inválido." };

  const supabase = await supabaseUser();
  const { data: existing, error: listError } = await supabase.storage
    .from(VIDEO_BUCKET)
    .list(eventId, { limit: MAX_FILES_PER_EVENT + 1 });
  if (listError) return { ok: false, error: "No se pudo preparar la subida del video." };
  if ((existing?.length ?? 0) >= MAX_FILES_PER_EVENT) {
    return { ok: false, error: "Guarda tus cambios antes de subir otro video." };
  }

  const path = `${eventId}/${randomUUID()}.mp4`;
  const { data, error } = await supabase.storage.from(VIDEO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "No se pudo preparar la subida. ¿Es tu evento?" };
  return { ok: true, path, token: data.token };
}
