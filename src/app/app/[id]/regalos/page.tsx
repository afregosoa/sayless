import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { eventAccess } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { money, type GiftItem } from "@/lib/gifts";
import { isEventMember } from "@/lib/membership";
import { supabaseUser } from "@/lib/supabase/server";
import { timeAgo } from "@/lib/time-ago";
import { GiftProducts } from "./gift-products";

export const metadata: Metadata = { title: "Regalos recibidos", robots: { index: false, follow: false } };

const STATUS: Record<string, string> = { pending: "Pendiente de pago", paid: "Pagado", failed: "Falló", expired: "Expirado" };
const METHOD: Record<string, string> = { card: "Tarjeta", oxxo: "OXXO", customer_balance: "SPEI" };

export default function Page(props: PageProps<"/app/[id]/regalos">) {
  return (
    <main className="admin">
      <Suspense fallback={<p>Cargando…</p>}>
        <Content params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

type Order = {
  id: string; buyer_name: string; message: string | null; buyer_email: string | null; status: string; total_cents: number;
  payment_method: string | null; created_at: string; paid_at: string | null; items: { name: string; qty: number; price_cents: number }[];
};

async function Content({ params, searchParams }: { params: PageProps<"/app/[id]/regalos">["params"]; searchParams: PageProps<"/app/[id]/regalos">["searchParams"] }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await supabaseUser();
  const { data: event } = await supabase.from("events").select("id, title, owner_id, support_access_until").eq("id", id).maybeSingle();
  if (!event) notFound();
  const isMember = event.owner_id !== user.id && (await isEventMember(supabase, event.id, user.id));
  if (eventAccess(user, event, isMember) === "readonly") {
    return (
      <div className="adm-card">
        <h2>Acceso restringido</h2>
        <p>Solo el dueño, sus colaboradores o soporte (con permiso del dueño) ven los regalos.</p>
        <Link href="/admin" className="adm-link">← Volver</Link>
      </div>
    );
  }

  const back = <Link href={`/app/${event.id}`} className="adm-hint">← {event.title}</Link>;
  const tab = (await searchParams).v === "pedidos" ? "pedidos" : "productos";
  const { data: itemRows } = await supabase
    .from("gift_items")
    .select("id, name, description, image, price, quantity, category, position, hidden")
    .eq("event_id", event.id)
    .order("position")
    .order("created_at");
  const { data, error } = await supabase
    .from("gift_orders")
    .select("id, buyer_name, message, buyer_email, status, total_cents, payment_method, created_at, paid_at, items")
    .eq("event_id", event.id)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("No se pudieron cargar los regalos", error.message);
    return (
      <div className="adm-card">
        <h2>No se pudo cargar la lista</h2>
        <p className="adm-err">Revisa que la base de datos tenga aplicadas las migraciones 025 y 026 e intenta de nuevo.</p>
        {back}
      </div>
    );
  }

  const orders = (data ?? []) as Order[];
  const paid = orders.filter((o) => o.status === "paid");
  const pending = orders.filter((o) => o.status === "pending");
  const sum = (os: Order[]) => os.reduce((n, o) => n + o.total_cents, 0) / 100;

  // Qué se ha regalado, por producto (solo pedidos pagados).
  const byItem = new Map<string, { qty: number; total: number }>();
  for (const o of paid) for (const i of o.items) {
    const cur = byItem.get(i.name) ?? { qty: 0, total: 0 };
    byItem.set(i.name, { qty: cur.qty + i.qty, total: cur.total + (i.qty * i.price_cents) / 100 });
  }

  const sold: Record<string, number> = {};
  for (const o of paid) for (const it of o.items as unknown as { id: string; qty: number }[]) sold[it.id] = (sold[it.id] ?? 0) + it.qty;
  const gifts = (itemRows ?? []) as GiftItem[];
  const tabLink = (v: string, label: string) => (
    <Link href={`/app/${event.id}/regalos?v=${v}`} className={`adm-btn${tab === v ? "" : " adm-ghost"}`} aria-current={tab === v ? "page" : undefined}>{label}</Link>
  );

  return (
    <>
      <header className="adm-head">
        <div>
          {back}
          <h1>Mesa de regalos</h1>
          <p className="adm-hint">Los pagos llegan a tu cuenta de Stripe, menos las tarifas de Stripe. Los pagos con OXXO y SPEI aparecen como pendientes hasta que se acreditan.</p>
        </div>
        <div className="adm-actions">
          {tabLink("productos", `Productos (${gifts.length})`)}
          {tabLink("pedidos", `Pedidos (${orders.length})`)}
          {tab === "pedidos" && <a className="adm-btn adm-ghost" href={`/app/${event.id}/regalos/export`}>Exportar CSV</a>}
        </div>
      </header>

      {tab === "productos" ? (
        <GiftProducts eventId={event.id} initial={gifts} sold={sold} />
      ) : (
        <>
      <div className="adm-stats">
        <div className="adm-card"><b>{money(sum(paid))}</b><span>Recibido</span><small>{paid.length} {paid.length === 1 ? "pedido pagado" : "pedidos pagados"}</small></div>
        <div className="adm-card"><b>{money(sum(pending))}</b><span>Pendiente de pago</span><small>{pending.length} {pending.length === 1 ? "pedido" : "pedidos"}</small></div>
      </div>

      {byItem.size > 0 && (
        <section className="adm-card">
          <h2>Por regalo</h2>
          <ul>
            {[...byItem.entries()].map(([name, v]) => <li key={name}>{name}: {v.qty} · {money(v.total)}</li>)}
          </ul>
        </section>
      )}

      <section className="adm-card">
        <h2>Pedidos</h2>
        {orders.length === 0 ? <p className="adm-hint">Aún no hay pedidos.</p> : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 14 }}>
            {orders.map((o) => (
              <li key={o.id} style={{ display: "grid", gap: 4, paddingBottom: 14, borderBottom: "1px solid var(--line)" }}>
                <div>
                  <b>{o.buyer_name || "Sin nombre"}</b>
                  {" · "}{money(o.total_cents / 100)}
                  {" · "}<span className={`adm-tag${o.status === "paid" ? " adm-yes" : o.status === "pending" ? "" : " adm-no"}`}>{STATUS[o.status] ?? o.status}</span>
                  {o.payment_method && <small> · {METHOD[o.payment_method] ?? o.payment_method}</small>}
                </div>
                <small>{o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</small>
                {o.message && <blockquote>{o.message}</blockquote>}
                <small className="adm-unseen">{o.paid_at ? `Pagado ${timeAgo(o.paid_at)}` : `Pedido ${timeAgo(o.created_at)}`}{o.buyer_email ? ` · ${o.buyer_email}` : ""}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
        </>
      )}
    </>
  );
}
