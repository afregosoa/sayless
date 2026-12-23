"use client";

import { useEffect } from "react";

// Al ir a la mesa de regalos se recuerda en qué parte de la invitación estaba el invitado; al volver (con "Volver a la invitación"
// o con el botón de retroceder del navegador) la invitación se abre ahí mismo, sin repetir la pantalla de entrada.
// Se guarda solo en esta pestaña (sessionStorage) y vale 1 hora.
const MAX_AGE_MS = 60 * 60 * 1000;

export function ReturnPosition({ slug }: { slug: string }) {
  useEffect(() => {
    const key = `sayless-return:${slug}`;
    const giftsHref = new RegExp(`^/${slug}/regalos(\\?|#|$)`);

    const onClick = (e: MouseEvent) => {
      const href = (e.target as Element | null)?.closest?.("a[href]")?.getAttribute("href") ?? "";
      if (!giftsHref.test(href)) return;
      try { sessionStorage.setItem(key, JSON.stringify({ y: window.scrollY, t: Date.now() })); } catch { /* sin almacenamiento: se abre arriba */ }
    };
    document.addEventListener("click", onClick, true);

    const timers: ReturnType<typeof setTimeout>[] = [];
    let raf = 0;
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        sessionStorage.removeItem(key);
        const { y, t } = JSON.parse(raw) as { y?: unknown; t?: unknown };
        if (typeof y === "number" && typeof t === "number" && Date.now() - t < MAX_AGE_MS) {
          window.dispatchEvent(new Event("sayless:return")); // la pantalla de entrada ya no hace falta
          const go = () => window.scrollTo(0, y);
          raf = requestAnimationFrame(go);
          // La página aún está acomodando imágenes y tipografías: se vuelve a colocar un par de veces.
          for (const ms of [150, 500, 1200]) timers.push(setTimeout(go, ms));
        }
      }
    } catch { /* ver nota arriba */ }

    return () => {
      document.removeEventListener("click", onClick, true);
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
    };
  }, [slug]);
  return null;
}
