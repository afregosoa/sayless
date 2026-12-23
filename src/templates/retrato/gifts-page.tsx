import Link from "next/link";
import { Suspense } from "react";
import { mediaUrl, themeCss } from "@/lib/event-content";
import type { GiftItem } from "@/lib/gifts";
import { flatTitle } from "../shared";
import type { TemplateProps } from "../types";
import "../reset.css";
import "./retrato.css";
import { retratoFonts } from "./fonts";
import { GiftCatalog } from "./gift-catalog";

// Mesa de regalos: una página propia (/<evento>/regalos) a la que lleva el enlace de la invitación.
// Usa el estilo de Retrato con los colores del evento, sea cual sea la plantilla de la invitación.
export function GiftsPage({ event, items: raw, code }: Pick<TemplateProps, "event" | "code"> & { items: GiftItem[] }) {
  const c = event.content;
  const items = raw.map((g) => ({ id: g.id, name: g.name, description: g.description, price: g.price, quantity: g.quantity, category: g.category, image: g.image ? mediaUrl(g.image) : null }));
  const css = themeCss(event.theme);
  return (
    <>
      {css && <style>{css}</style>}
      <div className={`tpl t-retrato ${retratoFonts}`} style={{ minHeight: "100svh" }}>
        <main className="rt-sec rt-gifts-page">
          <div className="rt-wrap">
            <p className="rt-eyebrow">{flatTitle(event)}</p>
            <h1 className="rt-gifts-title">Mesa de regalos</h1>
            {c.gifts?.body && <p className="rt-text rt-story">{c.gifts.body}</p>}
            <Suspense fallback={null}>
              <GiftCatalog slug={event.slug} code={code} live={!event.demo} items={items} />
            </Suspense>
            <p className="rt-gifts-back"><Link className="rt-link" scroll={false} href={code ? `/${event.slug}/${code}` : `/${event.slug}`}>← Volver a la invitación</Link></p>
          </div>
        </main>
      </div>
    </>
  );
}
