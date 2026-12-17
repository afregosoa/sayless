import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getPublicEvent } from "@/lib/events";
import { loadGiftItems } from "@/lib/gift-catalog";
import { GUEST_CODE } from "@/templates/shared";
import { GiftsPage } from "@/templates/retrato/gifts-page";

// /<slug>/regalos -> la mesa de regalos del evento (catálogo con carrito y pago). Solo eventos publicados con regalos.
export async function generateMetadata({ params }: PageProps<"/[slug]/regalos">): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPublicEvent(slug);
  return {
    title: { absolute: event ? `Mesa de regalos · ${event.title}` : "Mesa de regalos" },
    robots: { index: false, follow: false },
  };
}

export default function Page(props: PageProps<"/[slug]/regalos">) {
  return (
    <Suspense fallback={null}>
      <Content params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: { params: PageProps<"/[slug]/regalos">["params"]; searchParams: PageProps<"/[slug]/regalos">["searchParams"] }) {
  const { slug } = await params;
  const i = (await searchParams).i;
  const code = typeof i === "string" && GUEST_CODE.test(i) ? i : undefined; // código del invitado, para volver a su invitación
  const event = await getPublicEvent(slug);
  if (!event) notFound();
  const items = await loadGiftItems(event.id);
  if (items.length === 0 || event.content.gifts?.mode === "external") notFound();
  return <GiftsPage event={event} items={items} code={code} />;
}
