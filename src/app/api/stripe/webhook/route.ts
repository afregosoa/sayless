import { z } from "zod";
import { getStripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase-server";
import type Stripe from "stripe";

// Stripe avisa aquí cuando un pago se completa. Es la ÚNICA vía por la que un evento pasa a "pagado y publicado".
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!secret || !signature) return new Response("Webhook no configurado", { status: 400 });

  // Se necesita el cuerpo EXACTO (sin parsear) para verificar la firma.
  const body = await request.text();
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, secret);
  } catch (e) {
    // Solo el motivo (no el secreto ni la firma): sirve para distinguir un secreto equivocado de un cuerpo alterado.
    console.error("Stripe webhook: firma inválida:", e instanceof Error ? e.message : String(e));
    return new Response("Firma inválida", { status: 400 });
  }

  // Stripe puede mandar el aviso como "instantánea" (checkout.session.completed, con los datos del pago) o como evento
  // "ligero" (v2: tipo v1.checkout.session.completed y solo una referencia). Con el ligero se consulta la sesión aquí.
  let type: string = event.type;
  let session: Stripe.Checkout.Session | null = null;
  const thin = event as unknown as { object?: string; type: string; related_object?: { id?: string } };
  if (thin.object === "v2.core.event" && thin.type.startsWith("v1.checkout.session.") && thin.related_object?.id) {
    type = thin.type.slice(3);
    try {
      session = await getStripe().checkout.sessions.retrieve(thin.related_object.id);
    } catch (e) {
      console.error("Stripe webhook: no se pudo consultar la sesión del evento ligero", e);
      return new Response("No se pudo consultar el pago", { status: 500 }); // Stripe reintenta
    }
  } else if (event.data?.object) {
    session = event.data.object as Stripe.Checkout.Session;
  }

  // Regalos de la mesa de regalos: se manejan aparte y NUNCA marcan la invitación como pagada.
  if (
    session && (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded" ||
    type === "checkout.session.async_payment_failed" || type === "checkout.session.expired")
  ) {
    if (session.metadata?.kind === "gift") {
      const ok = await handleGift(type, session);
      return ok ? new Response("ok") : new Response("Error al registrar el regalo", { status: 500 }); // Stripe reintenta
    }
  }

  if (session && (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded")) {
    if (session.payment_status === "paid") {
      const ok = await fulfill(session);
      if (!ok) return new Response("Error al registrar el pago", { status: 500 }); // Stripe reintenta
    }
  }
  return new Response("ok");
}

async function fulfill(session: Stripe.Checkout.Session): Promise<boolean> {
  const eventId = z.uuid().safeParse(session.metadata?.event_id ?? session.client_reference_id);
  const db = supabaseAdmin();

  // 1) Marcar pagado y publicar. Es idempotente: solo actúa si aún no estaba pagado.
  let matched: string | null = null;
  if (eventId.success) {
    const { data, error } = await db
      .from("events")
      .update({ paid_at: new Date().toISOString(), status: "published" })
      .eq("id", eventId.data)
      .is("paid_at", null)
      .select("id");
    if (error) {
      console.error("Stripe webhook: no se pudo actualizar el evento", error);
      return false;
    }
    matched = data?.[0]?.id ?? null;
    // Si no coincidió ninguna fila, o ya estaba pagado (reintento) o el evento ya no existe.
    if (!matched) {
      const { data: existing } = await db.from("events").select("id").eq("id", eventId.data).maybeSingle();
      matched = existing?.id ?? null;
    }
  }

  // 2) Guardar el registro del pago (único por sesión: los reintentos no duplican).
  const { error } = await db.from("payments").upsert(
    {
      event_id: matched,
      metadata_event_id: session.metadata?.event_id ?? session.client_reference_id ?? null,
      stripe_session_id: session.id,
      stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null),
      amount_total: session.amount_total ?? 0,
      currency: session.currency ?? "mxn",
      customer_email: session.customer_details?.email ?? session.customer_email ?? null,
    },
    { onConflict: "stripe_session_id", ignoreDuplicates: true },
  );
  if (error) {
    console.error("Stripe webhook: no se pudo registrar el pago", error);
    return false;
  }
  if (!matched) console.error("Stripe webhook: pago sin evento válido, revisar a mano", session.id);
  return true;
}

// Pedidos de la mesa de regalos. Es idempotente: un reintento de Stripe no cambia un pedido que ya está pagado.
async function handleGift(type: string, session: Stripe.Checkout.Session): Promise<boolean> {
  const orderId = z.uuid().safeParse(session.metadata?.order_id);
  if (!orderId.success) {
    console.error("Stripe webhook: regalo sin pedido válido", session.id);
    return true; // no tiene arreglo reintentando
  }
  const db = supabaseAdmin();
  const email = session.customer_details?.email ?? session.customer_email ?? null;

  const paid =
    type === "checkout.session.async_payment_succeeded" || (type === "checkout.session.completed" && session.payment_status === "paid");
  if (paid) {
    // Con qué se pagó (tarjeta, OXXO, SPEI): informativo; si falla la consulta, el pago se registra igual.
    let method: string | null = null;
    try {
      const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
      if (pi) {
        const full = await getStripe().paymentIntents.retrieve(pi, { expand: ["payment_method"] });
        method = typeof full.payment_method === "object" && full.payment_method ? full.payment_method.type : null;
      }
    } catch { /* ver nota arriba */ }

    const { data: order } = await db.from("gift_orders").select("id, total_cents, status").eq("id", orderId.data).maybeSingle();
    if (!order) { console.error("Stripe webhook: pedido de regalo no encontrado", orderId.data); return true; }
    if (order.total_cents !== session.amount_total) {
      console.error("Stripe webhook: el monto cobrado no coincide con el pedido", { order: order.total_cents, cobrado: session.amount_total, session: session.id });
    }
    const { error } = await db.from("gift_orders")
      .update({ status: "paid", paid_at: new Date().toISOString(), buyer_email: email, payment_method: method, stripe_session_id: session.id })
      .eq("id", orderId.data)
      .neq("status", "paid"); // un pago tardío de un pedido ya expirado también se registra: el dinero ya entró
    if (error) { console.error("Stripe webhook: no se pudo marcar el regalo como pagado", error); return false; }
    return true;
  }

  if (type === "checkout.session.completed") {
    // Pagos diferidos (OXXO, SPEI): la ficha ya se generó pero el dinero aún no llega. Sigue pendiente, pero la unidad queda apartada (awaiting_payment) hasta que pague o venza.
    await db.from("gift_orders").update({ buyer_email: email, stripe_session_id: session.id, awaiting_payment: true }).eq("id", orderId.data).eq("status", "pending");
    return true;
  }

  // Pago diferido que falló o sesión que venció: se libera la reserva (solo si seguía pendiente).
  const status = type === "checkout.session.expired" ? "expired" : "failed";
  const { error } = await db.from("gift_orders").update({ status }).eq("id", orderId.data).eq("status", "pending");
  if (error) { console.error("Stripe webhook: no se pudo cerrar el pedido de regalo", error); return false; }
  return true;
}
