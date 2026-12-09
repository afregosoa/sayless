import { getCurrentUser } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { supabaseUser } from "@/lib/supabase/server";

// /regalos/export → una fila por pedido de la mesa de regalos.
export async function GET(_req: Request, ctx: RouteContext<"/app/[id]/regalos/export">) {
  if (!(await getCurrentUser())) return new Response("No autorizado", { status: 401 });
  const { id } = await ctx.params;

  // RLS: si el evento no es del usuario, la consulta no devuelve filas.
  const { data, error } = await (await supabaseUser())
    .from("gift_orders")
    .select("buyer_name, buyer_email, message, status, total_cents, payment_method, items, created_at, paid_at")
    .eq("event_id", id)
    .order("created_at", { ascending: false });
  if (error || !data) return new Response("Error al exportar", { status: 500 });

  const estado: Record<string, string> = { pending: "Pendiente", paid: "Pagado", failed: "Falló", expired: "Expirado" };
  const metodo: Record<string, string> = { card: "Tarjeta", oxxo: "OXXO", customer_balance: "SPEI" };
  const rows = [
    ["Nombre", "Correo", "Regalos", "Total (MXN)", "Estado", "Método", "Mensaje", "Pedido", "Pagado"],
    ...data.map((o) => [
      o.buyer_name, o.buyer_email,
      (o.items as { name: string; qty: number }[]).map((i) => `${i.qty} x ${i.name}`).join("; "),
      o.total_cents / 100, estado[o.status] ?? o.status, o.payment_method ? (metodo[o.payment_method] ?? o.payment_method) : "",
      o.message, o.created_at, o.paid_at,
    ]),
  ];
  return new Response("﻿" + toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="regalos.csv"',
      "Cache-Control": "no-store",
    },
  });
}
