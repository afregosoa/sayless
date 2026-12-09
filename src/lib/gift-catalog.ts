import "server-only";
import type { GiftItem } from "./gifts";
import { supabaseAdmin } from "./supabase-server";

type Row = { id: string; name: string; description: string; image: string | null; price: number; quantity: number; category: string; position: number; hidden: boolean };
const COLUMNS = "id, name, description, image, price, quantity, category, position, hidden";

/** Regalos visibles de un evento (lo que ve el invitado y lo que se puede comprar), en su orden. */
export async function loadGiftItems(eventId: string): Promise<GiftItem[]> {
  try {
    const { data, error } = await supabaseAdmin().from("gift_items").select(COLUMNS).eq("event_id", eventId).eq("hidden", false).order("position").order("created_at");
    if (error) return [];
    return (data ?? []) as Row[];
  } catch {
    return [];
  }
}

/** ¿El evento tiene al menos un regalo visible? Decide si el botón de la invitación lleva a la mesa de regalos. */
export async function hasGiftCatalog(eventId: string): Promise<boolean> {
  try {
    const { count, error } = await supabaseAdmin().from("gift_items").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("hidden", false);
    return !error && (count ?? 0) > 0;
  } catch {
    return false;
  }
}
