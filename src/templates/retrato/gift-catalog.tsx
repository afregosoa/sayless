"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createGiftCheckout, getGiftAvailability } from "@/app/gift-actions";
import { MAX_LINE_QTY, money } from "@/lib/gifts";

type Item = { id: string; name: string; description: string; price: number; quantity: number; image: string | null; category: string };

// El carrito se recuerda en este navegador (si el invitado cancela el pago o recarga, no lo pierde).
const listeners = new Set<() => void>();
const cartKey = (slug: string) => `sayless-cart:${slug}`;
const readRaw = (slug: string) => { try { return localStorage.getItem(cartKey(slug)) ?? ""; } catch { return ""; } };
function writeCart(slug: string, cart: Record<string, number>) {
  try {
    if (Object.keys(cart).length) localStorage.setItem(cartKey(slug), JSON.stringify(cart));
    else localStorage.removeItem(cartKey(slug));
  } catch { /* sin almacenamiento: el carrito vive solo mientras la página está abierta */ }
  listeners.forEach((l) => l());
}
function useCart(slug: string) {
  const raw = useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => readRaw(slug), () => "");
  const cart = useMemo<Record<string, number>>(() => { try { return raw ? (JSON.parse(raw) as Record<string, number>) : {}; } catch { return {}; } }, [raw]);
  return [cart, (next: Record<string, number>) => writeCart(slug, next)] as const;
}

function Banner({ slug }: { slug: string }) {
  const status = useSearchParams().get("regalo");
  useEffect(() => { if (status === "ok") writeCart(slug, {}); }, [status, slug]);
  if (status === "ok") return <p className="rt-gift-banner" role="status">¡Gracias por tu regalo! Si pagaste con OXXO o SPEI, lo confirmaremos en cuanto se acredite el pago.</p>;
  if (status === "cancelado") return <p className="rt-gift-banner" role="status">El pago se canceló. Tu carrito sigue aquí por si quieres intentarlo de nuevo.</p>;
  return null;
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M6 6l1 14h10l1-14" /><path d="M10 11v6M14 11v6" />
    </svg>
  );
}

// Catálogo de experiencias: el invitado agrega al carrito y paga con Stripe (tarjeta, OXXO o SPEI).
export function GiftCatalog({ items, slug, code, live }: { items: Item[]; slug: string; code?: string; live: boolean }) {
  const [cart, setCart] = useCart(slug);
  const [stock, setStock] = useState<Record<string, number> | null>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cat, setCat] = useState("");
  const [query, setQuery] = useState("");
  const [flash, setFlash] = useState<string | null>(null); // "Agregado ✓" en la barra
  const [cartSeen, setCartSeen] = useState(false); // el resumen ya está a la vista: la barra sobra
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartEl = useRef<HTMLDivElement | null>(null);
  const cartRef = (el: HTMLDivElement | null) => {
    cartEl.current = el;
  };

  // Filtros: por categoría (si hay al menos dos) y búsqueda por nombre (si el catálogo es largo).
  const categories = useMemo(() => [...new Set(items.map((i) => i.category.trim()).filter(Boolean))], [items]);
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const shown = items.filter((i) => (!cat || i.category.trim() === cat) && (!query.trim() || norm(i.name + " " + i.description).includes(norm(query.trim()))));

  // Unidades que aún quedan de cada regalo (se consulta al abrir, así no depende de la copia en caché de la página).
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    void getGiftAvailability(slug).then((s) => { if (!cancelled) setStock(s); });
    return () => { cancelled = true; };
  }, [slug, live]);

  const left = (it: Item) => stock?.[it.id] ?? it.quantity;
  const lines = items.filter((it) => (cart[it.id] ?? 0) > 0).map((it) => ({ it, qty: Math.min(cart[it.id], left(it), MAX_LINE_QTY) })).filter((l) => l.qty > 0);
  const total = lines.reduce((n, l) => n + l.it.price * l.qty, 0);

  // La barra fija se oculta cuando el resumen del carrito ya se ve en pantalla.
  const hasLines = lines.length > 0;
  useEffect(() => {
    const el = cartEl.current;
    if (!hasLines || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setCartSeen(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [hasLines]);
  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  const goToCart = () => cartEl.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });

  const set = (it: Item, qty: number) => {
    setError(null);
    if (qty > (cart[it.id] ?? 0)) {
      setFlash(it.name);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(null), 1800);
    }
    const next = { ...cart };
    if (qty <= 0) delete next[it.id]; else next[it.id] = Math.min(qty, left(it), MAX_LINE_QTY);
    setCart(next);
  };

  async function pay() {
    if (!live || !lines.length || busy) return;
    setBusy(true);
    setError(null);
    const res = await createGiftCheckout({ slug, code, lines: lines.map((l) => ({ id: l.it.id, qty: l.qty })), name, message });
    if (res.ok) { window.location.assign(res.url); return; }
    setError(res.error);
    setBusy(false);
    void getGiftAvailability(slug).then(setStock);
  }

  return (
    <div className="rt-gifts">
      <Banner slug={slug} />
      {(categories.length > 1 || items.length > 8) && (
        <div className="rt-gift-filters">
          {categories.length > 1 && (
            <div className="rt-gift-chips" role="group" aria-label="Categorías">
              <button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>Todos</button>
              {categories.map((c) => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}
            </div>
          )}
          {items.length > 8 && <input type="search" className="rt-gift-search" placeholder="Buscar un regalo" aria-label="Buscar un regalo" value={query} onChange={(e) => setQuery(e.target.value)} />}
        </div>
      )}
      {shown.length === 0 && <p className="rt-gift-none">No encontramos regalos con ese filtro.</p>}
      <ul className="rt-gift-grid">
        {shown.map((it) => {
          const rest = left(it);
          const inCart = cart[it.id] ?? 0;
          return (
            <li key={it.id} className="rt-gift">
              {it.image && <Image src={it.image} alt="" width={480} height={320} sizes="(max-width: 700px) 90vw, 320px" className="rt-gift-img" />}
              <h3>{it.name}</h3>
              {it.description && <p className="rt-gift-desc">{it.description}</p>}
              <p className="rt-gift-price">{money(it.price)}{it.quantity > 1 && rest > 0 && <small> · quedan {rest}</small>}</p>
              {rest <= 0 ? <p className="rt-gift-out">Agotado</p> : inCart > 0 ? (
                <div className="rt-gift-qty" role="group" aria-label={`Cantidad de ${it.name}`}>
                  <button type="button" aria-label="Quitar uno" onClick={() => set(it, inCart - 1)}>−</button>
                  <output>{inCart}</output>
                  <button type="button" aria-label="Agregar uno" disabled={inCart >= rest} onClick={() => set(it, inCart + 1)}>+</button>
                </div>
              ) : (
                <button type="button" className="rt-gift-add" onClick={() => set(it, 1)}>Agregar</button>
              )}
            </li>
          );
        })}
      </ul>

      {lines.length > 0 && (
        <div className="rt-cart" ref={cartRef} id="tu-regalo">
          <p className="rt-label">Tu regalo</p>
          <ul>
            {lines.map((l) => (
              <li key={l.it.id} className="rt-cart-line">
                <span className="rt-cart-name">{l.it.name}</span>
                <div className="rt-gift-qty rt-cart-qty" role="group" aria-label={`Cantidad de ${l.it.name}`}>
                  {l.qty === 1
                    ? <button type="button" aria-label={`Quitar ${l.it.name} del carrito`} onClick={() => set(l.it, 0)}><TrashIcon /></button>
                    : <button type="button" aria-label="Quitar uno" onClick={() => set(l.it, l.qty - 1)}>−</button>}
                  <output>{l.qty}</output>
                  <button type="button" aria-label="Agregar uno" disabled={l.qty >= Math.min(left(l.it), MAX_LINE_QTY)} onClick={() => set(l.it, l.qty + 1)}>+</button>
                </div>
                <span className="rt-cart-sum">{money(l.it.price * l.qty)}</span>
                <button type="button" className="rt-cart-del" aria-label={`Quitar ${l.it.name} del carrito`} onClick={() => set(l.it, 0)}>✕</button>
              </li>
            ))}
          </ul>
          <p className="rt-cart-total"><span>Total</span><span>{money(total)}</span></p>
          <label className="rt-cart-field">Tu nombre
            <input type="text" maxLength={80} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} placeholder="Para que sepamos quién nos regaló" />
          </label>
          <label className="rt-cart-field">Un mensaje (opcional)
            <textarea rows={3} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          {error && <p className="rt-cart-err" role="alert">{error}</p>}
          <button type="button" className="rt-gift-pay" disabled={!live || busy} onClick={pay}>
            {busy ? "Abriendo el pago…" : `Pagar ${money(total)}`}
          </button>
          <p className="rt-cart-note">{live ? "Pagas de forma segura con tarjeta, OXXO o transferencia SPEI." : "Vista de muestra: el pago está desactivado."}</p>
        </div>
      )}

      {hasLines && !cartSeen && (
        <div className={`rt-cartbar${flash ? " is-flash" : ""}`} role="region" aria-label="Tu regalo">
          <span className="rt-cartbar-info" aria-live="polite">
            {flash ? <>✓ Agregado: {flash}</> : <>{lines.reduce((n, l) => n + l.qty, 0)} {lines.reduce((n, l) => n + l.qty, 0) === 1 ? "regalo" : "regalos"} · <b>{money(total)}</b></>}
          </span>
          <button type="button" className="rt-cartbar-go" onClick={goToCart}>Ir a pagar</button>
        </div>
      )}
    </div>
  );
}
