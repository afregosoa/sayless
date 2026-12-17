"use server";

import { z } from "zod";
import { mediaUrl } from "@/lib/event-content";
import { getPublicEvent } from "@/lib/events";
import { loadGiftItems } from "@/lib/gift-catalog";
import { MAX_CART_LINES, MAX_LINE_QTY, OXXO_MAX_PESOS, type GiftItem, type GiftResult } from "@/lib/gifts";
import { clientKey, isBlocked, recordFailure } from "@/lib/rate-limit";
import { siteUrl } from "@/lib/site-url";
import { getStripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase-server";

// Cada compra reserva unidades hasta que se paga o expira: se limita cuántas puede abrir una misma dirección.
const MAX_CHECKOUTS = 6;
const WINDOW_SECONDS = 600;

const cartSchema = z.object({
  slug: z.string().min(3).max(60),
  code: z.string().regex(/^[A-Za-z0-9]{4,20}$/).optional(), // invitado que compra: para regresar a su invitación
  lines: z.array(z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/), qty: z.number().int().min(1).max(MAX_LINE_QTY) })).min(1).max(MAX_CART_LINES),
  name: z.string().trim().max(80),
  message: z.string().trim().max(300),
});

/** Unidades que aún se pueden regalar de cada regalo (por id). Null si no se pudo consultar. */
export async function getGiftAvailability(slug: string): Promise<Record<string, number> | null> {
  try {
    const event = await getPublicEvent(slug);
    if (!event) return null;
    const { data, error } = await supabaseAdmin().rpc("gift_taken", { p_event: event.id }); // solo compras confirmadas
    if (error) return null;
    const taken = new Map((data as { item_id: string; qty: number }[] | null ?? []).map((r) => [r.item_id, Number(r.qty)]));
    return Object.fromEntries((await loadGiftItems(event.id)).map((g) => [g.id, Math.max(0, g.quantity - (taken.get(g.id) ?? 0))]));
  } catch {
    return null;
  }
}

/**
 * Crea el pedido pendiente (reservando las unidades) y la sesión de pago de Stripe. Los precios y las cantidades salen del contenido
 * del evento en la base de datos, nunca de lo que mande el navegador.
 */
export async function createGiftCheckout(input: unknown): Promise<GiftResult> {
  const parsed = cartSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revisa tu carrito." };
  const { slug, code, lines, name, message } = parsed.data;

  const event = await getPublicEvent(slug);
  if (!event || (event.status !== "published" && event.status !== "closed") || event.demo) {
    return { ok: false, error: "La mesa de regalos no está disponible." };
  }

  const key = await clientKey("regalo");
  if (await isBlocked(key, MAX_CHECKOUTS, WINDOW_SECONDS)) {
    return { ok: false, error: "Hiciste varios intentos seguidos. Espera unos minutos e intenta de nuevo." };
  }
  await recordFailure(key, WINDOW_SECONDS);

  // Se juntan las líneas repetidas y se valida cada regalo contra el catálogo.
  const catalog = new Map<string, GiftItem>((await loadGiftItems(event.id)).map((g) => [g.id, g]));
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.id, (merged.get(l.id) ?? 0) + l.qty);
  const chosen: { item: GiftItem; qty: number }[] = [];
  for (const [id, qty] of merged) {
    const item = catalog.get(id);
    if (!item) return { ok: false, error: "Uno de los regalos ya no está disponible. Recarga la página." };
    if (qty > MAX_LINE_QTY) return { ok: false, error: "Cantidad no válida." };
    chosen.push({ item, qty });
  }
  const totalPesos = chosen.reduce((n, c) => n + c.item.price * c.qty, 0);

  // Reserva atómica de las unidades: falla si alguien más se llevó la última.
  const db = supabaseAdmin();
  const { data: orderId, error: orderErr } = await db.rpc("create_gift_order", {
    p_event: event.id,
    p_name: name,
    p_message: message,
    p_items: chosen.map((c) => ({ id: c.item.id, name: c.item.name, price_cents: c.item.price * 100, qty: c.qty, limit: c.item.quantity })),
  });
  if (orderErr || !orderId) {
    const sold = /sold_out:([0-9a-f-]{36})/.exec(orderErr?.message ?? "")?.[1];
    if (sold) return { ok: false, error: `«${catalog.get(sold)?.name ?? "Un regalo"}» ya no tiene disponibilidad suficiente. Ajusta tu carrito.` };
    console.error("Regalos: no se pudo crear el pedido", orderErr);
    return { ok: false, error: "No pudimos iniciar el pago. Intenta de nuevo." };
  }

  const base = await siteUrl();
  const params = {
    mode: "payment" as const,
    line_items: chosen.map((c) => ({
      quantity: c.qty,
      price_data: {
        currency: "mxn",
        unit_amount: c.item.price * 100,
        product_data: {
          name: c.item.name,
          ...(c.item.description.trim() ? { description: c.item.description.trim().slice(0, 300) } : {}),
          ...(c.item.image ? { images: [mediaUrl(c.item.image)] } : {}),
        },
      },
    })),
    // "kind: gift" separa estos cobros del de publicar la invitación (el webhook marca "pagado" solo los de publicación).
    metadata: { kind: "gift", order_id: String(orderId) },
    locale: "es-419" as const,
    customer_creation: "always" as const,
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60, // el mínimo de Stripe es 30 min; la reserva de la unidad dura 35 (migración 027)
    success_url: `${base}/${event.slug}/regalos?regalo=ok${code ? `&i=${code}` : ""}`,
    cancel_url: `${base}/${event.slug}/regalos?regalo=cancelado${code ? `&i=${code}` : ""}`,
  };

  let url: string | null = null;
  let sessionId: string | null = null;
  try {
    const stripe = getStripe();
    try {
      // Tarjeta, OXXO (con un tope de monto) y transferencia SPEI. Solo se ofrecen los que tengas activados en tu cuenta de Stripe.
      const s = await stripe.checkout.sessions.create({
        ...params,
        allowed_payment_method_types: totalPesos <= OXXO_MAX_PESOS ? ["card", "oxxo", "customer_balance"] : ["card", "customer_balance"],
        payment_method_options: {
          oxxo: { expires_after_days: 1 },
          customer_balance: { funding_type: "bank_transfer", bank_transfer: { type: "mx_bank_transfer" } },
        },
      });
      url = s.url; sessionId = s.id;
    } catch (e) {
      // Si la cuenta aún no tiene OXXO o SPEI, se cobra al menos con tarjeta.
      console.error("Stripe: sesión con OXXO/SPEI rechazada, se reintenta solo con tarjeta", e);
      const s = await stripe.checkout.sessions.create({ ...params, allowed_payment_method_types: ["card"] });
      url = s.url; sessionId = s.id;
    }
  } catch (e) {
    console.error("Stripe: no se pudo crear la sesión de pago del regalo", e);
  }

  if (!url || !sessionId) {
    await db.from("gift_orders").update({ status: "expired" }).eq("id", orderId); // libera las unidades reservadas
    return { ok: false, error: "No pudimos iniciar el pago. Intenta de nuevo." };
  }
  await db.from("gift_orders").update({ stripe_session_id: sessionId }).eq("id", orderId);
  return { ok: true, url };
}
