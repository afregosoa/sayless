import { DEFAULT_THEME } from "./event-starter";
import { z } from "zod";

// Todo lo que el cliente puede editar. Cada sección es opcional: si falta o tiene
// enabled=false, no se muestra. Los textos se renderizan siempre como texto (nunca HTML).
export const MAX_GALLERY = 15;
const str = (max: number) => z.string().max(max).default("");
const flag = z.boolean().default(true);
const httpUrl = z.url({ protocol: /^https?$/ }).max(500);
// Solo rutas de nuestro bucket (<event_id>/<uuid>.webp): nunca URLs externas arbitrarias.
const MEDIA_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/;
const mediaPath = z.string().regex(MEDIA_PATH);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/); // los colores ya validados se pueden inyectar en estilos
// Música: <event_id>/<uuid>.mp3 en el bucket de audio.
const AUDIO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp3$/;
const audioPath = z.string().regex(AUDIO_PATH);
const VIDEO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp4$/;
const videoPath = z.string().regex(VIDEO_PATH);

export const contentSchema = z.object({
  hero: z.object({
    title: str(120),
    date_label: str(80),
    subtitle: str(80),
    image: mediaPath.optional(),
    image_alt: str(160),
  }).default({ title: "", date_label: "", subtitle: "", image_alt: "" }),
  story: z.object({ enabled: flag, title: str(120), body: str(3000) }).optional(),
  welcome: z.object({
    enabled: flag, eyebrow: str(80), heading: str(120), heading_script: str(60),
    body: str(1200), quote: str(400),
  }).optional(),
  gallery: z.object({
    enabled: flag,
    items: z.array(z.object({ path: mediaPath, alt: str(160) })).max(MAX_GALLERY).default([]),
  }).optional(),
  countdown: z.object({ enabled: flag, date_label: str(80) }).optional(),
  venues: z.object({
    enabled: flag, eyebrow: str(80),
    items: z.array(z.object({
      label: str(80), name: str(120), time: str(40), address: str(200), map_query: str(600),
      image: mediaPath.optional(), // foto de fondo de la tarjeta (solo la usan algunas plantillas)
      // Encuadre de la foto: punto que queda al centro (0-100 %) y acercamiento (1 = ajustada a la tarjeta).
      image_x: z.number().min(0).max(100).optional(),
      image_y: z.number().min(0).max(100).optional(),
      image_zoom: z.number().min(1).max(3).optional(),
    })).max(6).default([]),
  }).optional(),
  schedule: z.object({
    enabled: flag,
    items: z.array(z.object({ time: str(40), label: str(160) })).max(30).default([]),
  }).optional(),
  dress_code: z.object({
    enabled: flag, body: str(800), quote: str(400),
    label: str(40), // etiqueta grande, p. ej. "Formal" o "Etiqueta rigurosa" (la usa Retrato)
    reserved: z.array(z.object({ name: str(30), color: hex })).max(8).default([]), // colores que no deben usar los invitados (los usa Retrato)
  }).optional(),
  gifts: z.object({
    enabled: flag, body: str(800), button_label: str(60), url: httpUrl.optional(),
    mode: z.enum(["sayless", "external"]).optional(), // a dónde lleva el botón: mesa de SayLess o enlace externo (sin valor: el catálogo si lo hay, si no el enlace)
    image: mediaPath.optional(), // foto de fondo de la sección (solo la usan algunas plantillas)
  }).optional(),
  lodging: z.object({
    enabled: flag,
    items: z.array(z.object({ name: str(120), address: str(200), map_query: str(600).default("") })).max(10).default([]),
  }).optional(),
  faq: z.object({
    enabled: flag,
    items: z.array(z.object({ q: str(200), a: str(1200) })).max(20).default([]),
  }).optional(),
  // Pantalla de entrada (solo la usa Retrato): monograma, frase y botón. Al tocar el botón empieza la música.
  intro: z.object({
    enabled: z.boolean().default(false),
    monogram: mediaPath.optional(), // mejor PNG con fondo transparente y trazo oscuro
    monogram_x: z.number().int().min(-10).max(10).optional(), // ajuste óptico: % del ancho del monograma hacia la derecha (+) o la izquierda (−)
    video: videoPath.optional(),    // video de fondo (MP4 corto, sin sonido, en bucle)
    poster: mediaPath.optional(),   // primer cuadro del video: se ve mientras carga o si el dispositivo no lo reproduce
    phrase: str(80),
    button_label: str(40),
  }).optional(),
  // Trivia de los novios (solo la muestra Retrato): preguntas con una respuesta correcta y hasta tres incorrectas.
  trivia: z.object({
    enabled: z.boolean().default(false),
    title: str(60),
    items: z.array(z.object({
      q: str(160), correct: str(80), wrong: z.array(str(80)).max(3).default([]), note: str(200),
    })).max(10).default([]),
  }).optional(),
  footer: z.object({ monogram: str(20), line: str(120) }).optional(),
  // Confirmación de asistencia: ¿se pregunta alimentación y alergias? (datos de salud: solo si el anfitrión lo activa)
  rsvp: z.object({ ask_diet: z.boolean().default(false) }).optional(),
  share: z.object({ invite: str(600).default("") }).optional(), // mensaje de WhatsApp con el que se envía la invitación (vacío = el de siempre)
  // El cliente sube su propio MP3 y declara tener derecho a usarlo (ver /terminos).
  music: z.object({
    enabled: flag,
    path: audioPath.optional(),
    title: str(120),
    button_label: str(40), // texto del botón de la portada; vacío = "Reproduce nuestra canción"
    cover: flag, // pantalla "Toca para abrir": el navegador exige un toque para reproducir audio
    start: z.number().min(0).max(3600).optional(), // segundo en que empieza (saltar la introducción)
    end: z.number().min(0).max(3600).optional(),   // segundo en que termina y vuelve a empezar (opcional)
    rights_accepted: z.boolean().default(false),
    accepted_at: z.string().max(40).optional(), // lo fija el servidor al guardar
  }).optional(),
});

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const palette = z.object({
  paper: color, ink: color, muted: color, accent: color, line: color, card: color,
}).partial();

export const themeSchema = z.object({
  hero_art: z.string().max(40).optional(),
  light: palette.optional(), // una sola paleta: la invitación se ve igual sin importar el modo del dispositivo
});

export type EventContent = z.infer<typeof contentSchema>;
export type EventTheme = z.infer<typeof themeSchema>;

// Los colores ya están validados como #RRGGBB, así que es seguro inyectarlos en un <style>.
export function themeCss(theme: EventTheme): string {
  const light = Object.entries({ ...DEFAULT_THEME.light, ...theme.light })
    .filter(([, v]) => v).map(([k, v]) => `--${k}:${v}`).join(";");
  const vars = `${light};--err:#9A3B2E;color-scheme:light`;
  // Se repite en el modo oscuro para anular la paleta oscura global: la invitación nunca cambia de color.
  return `:root{${vars}}\n@media (prefers-color-scheme: dark){:root{${vars}}}`;
}

// ── Fechas ──
export function formatDay(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(`${iso}T00:00:00Z`));
}

function offsetMs(utc: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric",
  }).formatToParts(new Date(utc));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - utc;
}

/** Instante UTC (ms) en que empieza `isoDate` (YYYY-MM-DD) en la zona horaria dada. */
export function zonedMidnightUtc(isoDate: string, timeZone: string) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - offsetMs(guess, timeZone);
  return guess - offsetMs(first, timeZone);
}

// ── Fotos ──
export const MEDIA_BUCKET = "event-media";
export const AUDIO_BUCKET = "event-audio";
export const VIDEO_BUCKET = "event-video";

export function videoUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${VIDEO_BUCKET}/${path}`;
}

export function audioUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${AUDIO_BUCKET}/${path}`;
}

export function isMediaPath(path: string) {
  return MEDIA_PATH.test(path);
}

export function mediaUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`;
}

/** Todas las fotos que referencia un contenido (portada + galería). */
export function mediaPaths(content: EventContent): string[] {
  // TODOS los campos con foto: al guardar, las fotos que no estén aquí se borran del almacenamiento (ver removeOrphanFiles).
  return [
    content.hero.image,
    ...(content.gallery?.items.map((i) => i.path) ?? []),
    ...(content.venues?.items.map((i) => i.image) ?? []),
    content.gifts?.image,
    content.intro?.monogram,
    content.intro?.poster,
  ].filter((p): p is string => !!p);
}

/** Suma días a una fecha ISO (YYYY-MM-DD) sin problemas de zona horaria. */
export function addDays(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
