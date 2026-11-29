// Catálogo de plantillas: solo datos (sin componentes), para poder usarlo también en el navegador (selector del editor).
// Cada plantilla es un diseño completo sobre los mismos datos de la invitación; el cliente puede cambiar sus colores.
import type { EventType } from "@/lib/event-starter";
import type { EventTheme } from "@/lib/event-content";

export const TEMPLATE_IDS = ["editorial", "sobre", "jardin", "moderno", "retrato"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export type TemplateInfo = {
  id: TemplateId;
  name: string;
  tagline: string;
  eventTypes: EventType[];
  /** Colores y detalles iniciales; el cliente los puede cambiar en el editor. */
  theme: EventTheme;
  /** Cómo es, en pocas palabras (se muestra en el catálogo). */
  traits: string[];
};

const palette = (light: Record<string, string>): EventTheme => ({ light });

export const TEMPLATES: Record<TemplateId, TemplateInfo> = {
  editorial: {
    id: "editorial",
    name: "Editorial",
    tagline: "Sobria y elegante, con la silueta de los volcanes de Colima",
    eventTypes: ["boda", "xv", "bautizo", "cumpleanos", "otro"],
    traits: ["Una sola columna", "Tipografía clásica", "Verde olivo"],
    theme: {
      hero_art: "volcanes-colima",
      ...palette(
        { paper: "#ECEBE4", ink: "#22241F", muted: "#62655B", accent: "#55623F", line: "#CBCBBF", card: "#E3E2D9" },
      ),
    },
  },
  sobre: {
    id: "sobre",
    name: "Sobre y sello",
    tagline: "Un sobre que se abre con un sello de lacre y revela la invitación",
    eventTypes: ["boda"],
    traits: ["Animación de sobre", "Dorado y rosa", "Caligrafía romántica"],
    theme: palette(
      { paper: "#F6EFE6", ink: "#3B2C2C", muted: "#8A766D", accent: "#A9824A", line: "#E2D3C1", card: "#FBF6EF" },
    ),
  },
  jardin: {
    id: "jardin",
    name: "Jardín",
    tagline: "Arcos, ramas y hojas en verde salvia: una boda al aire libre",
    eventTypes: ["boda"],
    traits: ["Ilustración botánica", "Fotos en arco", "Verde salvia"],
    theme: palette(
      { paper: "#F3F0E8", ink: "#2B3A2E", muted: "#6B7A6C", accent: "#5E8A68", line: "#D5D9CB", card: "#E9EDE1" },
    ),
  },
  moderno: {
    id: "moderno",
    name: "Moderno",
    tagline: "Tipografía grande, mucho contraste y un toque de color vivo",
    eventTypes: ["boda"],
    traits: ["Portada a pantalla completa", "Secciones numeradas", "Naranja vivo"],
    theme: palette(
      { paper: "#FAFAF7", ink: "#111111", muted: "#6A6A66", accent: "#FF4F1F", line: "#DADAD4", card: "#F0F0EA" },
    ),
  },
  retrato: {
    id: "retrato",
    name: "Retrato",
    tagline: "La foto de los novios a pantalla completa, con sus nombres encimados",
    eventTypes: ["boda"],
    traits: ["Portada con foto", "Nombres grandes encimados", "Marrón y crema suave"],
    theme: palette(
      { paper: "#785D47", ink: "#EFE3D8", muted: "#CFBDAE", accent: "#B49493", line: "#937D6C", card: "#816854" },
    ),
  },
};

export const isTemplateId = (v: unknown): v is TemplateId => typeof v === "string" && (TEMPLATE_IDS as readonly string[]).includes(v);

/** Plantillas disponibles para un tipo de evento (las de "otro" tipo no se ofrecen para bodas y viceversa). */
export function templatesFor(type: EventType): TemplateInfo[] {
  return TEMPLATE_IDS.map((id) => TEMPLATES[id]).filter((t) => t.eventTypes.includes(type));
}
