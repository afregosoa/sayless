"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import sharp from "sharp";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { MEDIA_BUCKET } from "@/lib/event-content";
import type { GiftItem } from "@/lib/gifts";
import { supabaseUser } from "@/lib/supabase/server";

// Administración del catálogo de regalos. Se usa la sesión del usuario: las políticas de la base de datos (RLS) dejan escribir solo al dueño,
// sus colaboradores y soporte con permiso. Aquí solo se valida la forma de los datos.

export type GiftResultOk<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };

const MAX_GIFT_PHOTOS = 150;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;

const idSchema = z.uuid();
const itemSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Falta el nombre.").max(80),
  description: z.string().trim().max(300).default(""),
  image: z.string().regex(/^[0-9a-f-]{36}\/gifts\/[0-9a-f-]{36}\.webp$/).nullable().default(null),
  price: z.number().int().min(10, "El precio mínimo es $10.").max(100000),
  quantity: z.number().int().min(1).max(999),
  category: z.string().trim().max(40).default(""),
  hidden: z.boolean().default(false),
});
export type GiftInput = z.input<typeof itemSchema>;

const fail = (error: string) => ({ ok: false as const, error });
const okMsg = (msg?: string) => ({ ok: true as const, ...(msg ? { message: msg } : {}) });

async function ctx(eventId: string) {
  await requireUser();
  if (!idSchema.safeParse(eventId).success) return null;
  return supabaseUser();
}
const refresh = (eventId: string) => revalidatePath(`/app/${eventId}/regalos`);

/** Foto de un regalo: se valida, se quitan los metadatos y se reduce a 1200 px (son tarjetas pequeñas). */
export async function uploadGiftImage(eventId: string, formData: FormData): Promise<GiftResultOk<{ path: string }>> {
  const supabase = await ctx(eventId);
  if (!supabase) return fail("Evento inválido.");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Selecciona una foto.");
  if (file.size > MAX_UPLOAD_BYTES) return fail("La foto pesa más de 4 MB.");

  let webp: Buffer;
  try {
    webp = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return fail("No pudimos leer esa imagen. Usa JPG, PNG o WebP.");
  }

  // Las fotos de regalos van en una subcarpeta propia: no cuentan para el límite de fotos de la invitación.
  const { data: existing, error: listError } = await supabase.storage.from(MEDIA_BUCKET).list(`${eventId}/gifts`, { limit: MAX_GIFT_PHOTOS + 1 });
  if (listError) return fail("No se pudo subir la foto.");
  if ((existing?.length ?? 0) >= MAX_GIFT_PHOTOS) return fail("Llegaste al límite de fotos de regalos.");

  const path = `${eventId}/gifts/${randomUUID()}.webp`;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, webp, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
  if (error) return fail("No se pudo subir la foto.");
  return { ok: true, path };
}

/** Crea o actualiza un regalo. Sin id, se crea al final de la lista. */
export async function saveGift(eventId: string, input: unknown): Promise<GiftResultOk<{ item: GiftItem }>> {
  const supabase = await ctx(eventId);
  if (!supabase) return fail("Evento inválido.");
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Revisa los datos.");
  const { id, ...fields } = parsed.data;

  if (id) {
    const { data, error } = await supabase.from("gift_items").update(fields).eq("id", id).eq("event_id", eventId).select().maybeSingle();
    if (error || !data) return fail("No se pudo guardar el regalo.");
    refresh(eventId);
    return { ok: true, item: data as GiftItem };
  }
  const { data: last } = await supabase.from("gift_items").select("position").eq("event_id", eventId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase.from("gift_items").insert({ ...fields, event_id: eventId, position: (last?.position ?? -1) + 1 }).select().single();
  if (error || !data) return fail(error?.message?.includes("Máximo") ? "Máximo 150 regalos por evento." : "No se pudo crear el regalo.");
  refresh(eventId);
  return { ok: true, item: data as GiftItem };
}

/** Crea varios regalos de una vez (carga en lote). Si uno no es válido, no se crea ninguno. */
export async function createGifts(eventId: string, inputs: unknown): Promise<GiftResultOk<{ items: GiftItem[] }>> {
  const supabase = await ctx(eventId);
  if (!supabase) return fail("Evento inválido.");
  const parsed = z.array(itemSchema.omit({ id: true })).min(1).max(100).safeParse(inputs);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(`Fila ${Number(issue?.path[0]) + 1}: ${issue?.message ?? "revisa los datos."}`);
  }
  const { data: last } = await supabase.from("gift_items").select("position").eq("event_id", eventId).order("position", { ascending: false }).limit(1).maybeSingle();
  const start = (last?.position ?? -1) + 1;
  const { data, error } = await supabase.from("gift_items")
    .insert(parsed.data.map((g, i) => ({ ...g, event_id: eventId, position: start + i }))).select();
  if (error || !data) return fail(error?.message?.includes("Máximo") ? "Máximo 150 regalos por evento." : "No se pudieron crear los regalos.");
  refresh(eventId);
  return { ok: true, items: data as GiftItem[] };
}

export async function deleteGifts(eventId: string, ids: unknown): Promise<GiftResultOk> {
  const supabase = await ctx(eventId);
  const parsed = z.array(idSchema).min(1).max(150).safeParse(ids);
  if (!supabase || !parsed.success) return fail("Datos no válidos.");
  const { error } = await supabase.from("gift_items").delete().eq("event_id", eventId).in("id", parsed.data);
  if (error) return fail("No se pudieron borrar los regalos.");
  refresh(eventId);
  return okMsg();
}

/** Cambia varios regalos a la vez: ocultar o mostrar, categoría, precio o cantidad. */
export async function bulkUpdateGifts(eventId: string, ids: unknown, patch: unknown): Promise<GiftResultOk> {
  const supabase = await ctx(eventId);
  const idList = z.array(idSchema).min(1).max(150).safeParse(ids);
  const p = z.object({
    hidden: z.boolean().optional(), category: z.string().trim().max(40).optional(),
    price: z.number().int().min(10).max(100000).optional(), quantity: z.number().int().min(1).max(999).optional(),
  }).safeParse(patch);
  if (!supabase || !idList.success || !p.success || Object.keys(p.data).length === 0) return fail("Datos no válidos.");
  const { error } = await supabase.from("gift_items").update(p.data).eq("event_id", eventId).in("id", idList.data);
  if (error) return fail("No se pudieron actualizar los regalos.");
  refresh(eventId);
  return okMsg();
}

/** Guarda el orden: el primer id queda arriba. */
export async function reorderGifts(eventId: string, orderedIds: unknown): Promise<GiftResultOk> {
  const supabase = await ctx(eventId);
  const parsed = z.array(idSchema).min(1).max(150).safeParse(orderedIds);
  if (!supabase || !parsed.success) return fail("Datos no válidos.");
  const results = await Promise.all(parsed.data.map((id, i) => supabase.from("gift_items").update({ position: i }).eq("id", id).eq("event_id", eventId)));
  if (results.some((r) => r.error)) return fail("No se pudo guardar el orden.");
  refresh(eventId);
  return okMsg();
}
