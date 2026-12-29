"use server";

import { getCurrentUser } from "@/lib/auth";
import { getPublicEvent } from "@/lib/events";
import { findGuest, RateLimitedError } from "@/lib/guests";
import { triviaItems } from "@/lib/trivia";
import { rsvpSchema, type Guest } from "@/lib/rsvp-schema";
import { supabaseAdmin } from "@/lib/supabase-server";
import { supabaseUser } from "@/lib/supabase/server";

const RATE_LIMITED_MESSAGE = "Demasiados intentos con códigos incorrectos. Espera unos minutos e intenta de nuevo.";

/** Devuelve la invitación, null si el código no existe, o "limitado" si esa dirección ya falló demasiadas veces. */
export async function lookupGuest(slug: string, code: string): Promise<Guest | null | "limitado"> {
  const event = await getPublicEvent(slug);
  if (!event) return null;
  let guest;
  try {
    guest = await findGuest(event.id, code);
  } catch (e) {
    if (e instanceof RateLimitedError) return "limitado";
    throw e;
  }
  if (!guest) return null;
  const { name, passes, attending, confirmedCount, message, members, trivia } = guest;
  return { name, passes, attending, confirmedCount, message, members, trivia };
}

export async function submitRsvp(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = rsvpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revisa los datos del formulario." };

  const { slug, code, members, message } = parsed.data;
  const event = await getPublicEvent(slug);
  if (!event) return { ok: false, error: "Evento no encontrado." };
  if (event.status === "closed") return { ok: false, error: "La confirmación de asistencia ya cerró." };

  let guest;
  try {
    guest = await findGuest(event.id, code);
  } catch (e) {
    if (e instanceof RateLimitedError) return { ok: false, error: RATE_LIMITED_MESSAGE };
    throw e;
  }
  if (!guest) return { ok: false, error: "Invitación no encontrada." };

  // Deben venir exactamente las personas de esta invitación, ni más ni menos.
  const ids = new Set(guest.members.map((m) => m.id));
  if (members.length !== ids.size || members.some((m) => !ids.has(m.id)) || new Set(members.map((m) => m.id)).size !== ids.size) {
    return { ok: false, error: "La invitación cambió. Recarga la página e intenta de nuevo." };
  }
  // El nombre que definió el anfitrión no se puede cambiar: se usa el guardado, sin importar lo que llegue.
  const stored = new Map(guest.members.map((m) => [m.id, m]));
  for (const m of members) {
    const prev = stored.get(m.id);
    if (prev?.locked && prev.name) m.name = prev.name;
  }
  if (members.some((m) => m.attending && !m.name)) {
    return { ok: false, error: "Escribe el nombre de cada persona que asistirá." };
  }

  const askDiet = !!event.content.rsvp?.ask_diet;

  // service_role: el invitado no tiene sesión. Un trigger de la base de datos recalcula attending y confirmed_count.
  const db = supabaseAdmin();
  // Una por una, no en paralelo: cada cambio dispara un trigger que recalcula el resumen de la invitación (attending y confirmed_count).
  // En paralelo, dos cambios simultáneos no se ven entre sí y el resumen puede quedar con una persona de menos.
  const results = [];
  for (const m of members) {
    results.push(await db.from("guest_members")
      .update({
        // Los nombres bloqueados no se tocan; los demás los escribe el invitado y quedan editables por él.
        ...(stored.get(m.id)?.locked ? {} : { name: m.name || null }),
        attending: m.attending,
        // Solo si el anfitrión activó la pregunta: si no, no se pisa lo que ya hubiera.
        ...(askDiet ? { diet: m.attending ? m.diet : [], allergies: m.attending ? m.allergies || null : null } : {}),
      })
      .eq("id", m.id)
      .eq("guest_id", guest.id));
  }
  if (results.some((r) => r.error)) return { ok: false, error: "No pudimos guardar tu respuesta. Intenta de nuevo." };

  const { error } = await db
    .from("guests")
    .update({ message: message || null, confirmed_at: new Date().toISOString() })
    .eq("id", guest.id);
  if (error) return { ok: false, error: "No pudimos guardar tu respuesta. Intenta de nuevo." };

  return { ok: true };
}

/**
 * Registra que el invitado abrió su enlace personal. Lo llama el navegador (no el servidor al renderizar), así las vistas previas
 * que WhatsApp o iMessage descargan sin ejecutar JavaScript no cuentan. Tampoco cuentan el anfitrión ni sus colaboradores.
 * Si algo falla (por ejemplo, la migración aún no está aplicada) se ignora: nunca debe estorbar a quien abre su invitación.
 */
export async function recordOpen(slug: string, code: string): Promise<void> {
  try {
    const event = await getPublicEvent(slug);
    if (!event || event.status !== "published") return;
    const guest = await findGuest(event.id, code);
    if (!guest) return;

    // Quien puede editar el evento está probando el enlace, no es un invitado que lo abre.
    if (await getCurrentUser()) {
      const { data } = await (await supabaseUser()).from("events").select("id").eq("id", event.id).maybeSingle(); // RLS: solo si puede editarlo
      if (data) return;
    }
    await supabaseAdmin().rpc("record_guest_open", { p_guest: guest.id });
  } catch {
    /* ver nota arriba */
  }
}

/**
 * Guarda el resultado de la trivia del invitado. Se juega una sola vez: la base de datos solo guarda la primera vez.
 * El navegador manda las respuestas elegidas (texto) y la puntuación la calcula el servidor.
 */
export async function submitTrivia(slug: string, code: string, answers: string[]): Promise<{ score: number; total: number } | null> {
  try {
    const event = await getPublicEvent(slug);
    if (!event || event.status !== "published") return null;
    const items = triviaItems(event.content);
    if (!items.length || answers.length !== items.length || answers.some((a) => typeof a !== "string" || a.length > 300)) return null;
    const guest = await findGuest(event.id, code);
    if (!guest) return null;
    if (guest.trivia) return guest.trivia; // ya jugó: se conserva el primer resultado
    const score = items.filter((it, i) => answers[i].trim() === it.correct.trim()).length;
    await supabaseAdmin().rpc("record_trivia", { p_guest: guest.id, p_score: score, p_total: items.length, p_answers: answers });
    return { score, total: items.length };
  } catch {
    return null;
  }
}
