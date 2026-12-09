export type GiftItem = {
  id: string; name: string; description: string; image: string | null; price: number; quantity: number;
  category: string; position: number; hidden: boolean;
};
/** Lo que ve el invitado (ya sin los ocultos y con la foto como dirección completa). */
export type PublicGift = Omit<GiftItem, "position" | "hidden">;

export const MAX_LINE_QTY = 50;
export const MAX_CART_LINES = 20;
/** OXXO tiene un monto máximo por pago: arriba de esto solo se ofrece tarjeta y SPEI. */
export const OXXO_MAX_PESOS = 10_000;

export const money = (pesos: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 }).format(pesos);

export type GiftResult = { ok: true; url: string } | { ok: false; error: string };
