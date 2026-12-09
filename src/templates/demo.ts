// Evento de muestra para el catálogo de plantillas (/plantillas/<id>): datos de ejemplo, sin base de datos.
import { buildCalendarData } from "@/lib/calendar";
import { contentSchema } from "@/lib/event-content";
import type { Guest } from "@/lib/rsvp-schema";
import type { PublicEvent } from "@/lib/events";
import { TEMPLATES, type TemplateId } from "./catalog";

const DATE = "2027-06-12";

const content = contentSchema.parse({
  hero: { title: "Ana & Luis", date_label: "12 de junio de 2027", subtitle: "Colima, México", image_alt: "Ana y Luis" },
  story: {
    enabled: true, title: "Nuestra historia de amor",
    body: "Nos conocimos hace seis años en una tarde de lluvia, en una librería de Colima. Un libro, dos manos que lo buscaban al mismo tiempo y una conversación que no quisimos terminar.\n\nDesde entonces hemos compartido viajes, sueños y mucha risa. Hoy queremos celebrar con las personas que más queremos el comienzo de nuestra vida juntos.",
  },
  welcome: {
    enabled: true, eyebrow: "Nos casamos", heading: "Celebra con", heading_script: "nosotros",
    body: "Con mucha alegría queremos invitarte a compartir el día en que unimos nuestras vidas. Tu presencia hará ese día aún más especial.",
    quote: "El amor no consiste en mirarse el uno al otro, sino en mirar juntos en la misma dirección.",
  },
  countdown: { enabled: true, date_label: "Sábado 12 de junio de 2027" },
  venues: {
    enabled: true, eyebrow: "Sábado 12 de junio de 2027",
    items: [
      { label: "Ceremonia", name: "Parroquia de San Felipe", time: "5:00 PM", address: "Centro, Colima, Col.", map_query: "Catedral Colima" },
      { label: "Recepción", name: "Jardín Los Cedros", time: "7:00 PM", address: "Camino Real 120, Colima, Col.", map_query: "Jardin Colima" },
    ],
  },
  schedule: {
    enabled: true,
    items: [
      { time: "5:00 PM", label: "Ceremonia" }, { time: "7:00 PM", label: "Recepción y cóctel" }, { time: "8:30 PM", label: "Cena" },
      { time: "9:30 PM", label: "Primer baile" }, { time: "10:00 PM", label: "Fiesta" },
    ],
  },
  dress_code: { enabled: true, label: "Formal", body: "Te recomendamos calzado cómodo: la recepción es en jardín.", quote: "", reserved: [{ name: "Blanco", color: "#FFFFFF" }, { name: "Marfil", color: "#F1EBDD" }] },
  gifts: { enabled: true, body: "Tenerte cerca es nuestro mejor regalo. Si deseas tener un detalle con nosotros, aquí está nuestra mesa de regalos.", button_label: "Ver mesa de regalos", url: "https://example.com" },
  lodging: { enabled: true, items: [{ name: "Hotel Centro Histórico", address: "A 10 minutos del jardín" }, { name: "Posada del Volcán", address: "A 15 minutos del jardín" }] },
  trivia: {
    enabled: true, title: "¿Cuánto nos conoces?",
    items: [
      { q: "¿Dónde nos conocimos?", correct: "En una fiesta de amigos", wrong: ["En la universidad", "En el trabajo"], note: "Fue en la fiesta de un amigo en común. Ella llegó tarde." },
      { q: "¿Quién dio el primer paso?", correct: "Ella", wrong: ["Él", "Los dos a la vez"], note: "Ella mandó el primer mensaje. Él tardó tres días en contestar." },
      { q: "¿A dónde fue nuestro primer viaje?", correct: "Oaxaca", wrong: ["Cancún", "Mazatlán"], note: "Oaxaca, con mezcal y mucha lluvia." },
      { q: "¿Cómo fue la propuesta?", correct: "En casa, con cena", wrong: ["En la playa", "En un concierto"], note: "En casa, con la cena quemada. Dijo que sí igual." },
    ],
  },
  faq: {
    enabled: true,
    items: [
      { q: "¿Puedo llevar acompañante?", a: "Tu invitación indica los pases asignados. Por espacio, solo podemos recibir a las personas incluidas en ella." },
      { q: "¿Pueden ir niños?", a: "Sí, serán bienvenidos." },
      { q: "¿Hasta cuándo puedo confirmar?", a: "Hasta el 10 de mayo de 2027." },
    ],
  },
  footer: { monogram: "A | L", line: "12 · 06 · 2027 · Colima" },
  rsvp: { ask_diet: true },
});

export const demoGuest: Guest = {
  name: "Familia Pérez", passes: 3, attending: null, confirmedCount: null, message: null, trivia: null,
  members: [
    { id: "d1", name: "Ana Pérez", attending: null, diet: [], allergies: null },
    { id: "d2", name: "Luis Pérez", attending: null, diet: [], allergies: null },
    { id: "d3", name: null, attending: null, diet: [], allergies: null },
  ],
};

export function demoEvent(id: TemplateId): PublicEvent {
  const t = TEMPLATES[id];
  return {
    id: `demo-${id}`, slug: `demo-${id}`, title: "Ana & Luis", status: "published", locale: "es", template: id,
    content, theme: t.theme,
    countdownTarget: Date.UTC(2027, 5, 12, 23, 0, 0), // fija: Next no permite Date.now() al pre-renderizar
    deadlineLabel: "10 de mayo",
    calendar: null,
    demo: {
      hero: `/templates/demo-hero-${id}.svg`,
      gallery: [1, 2, 3, 4].map((n) => `/templates/demo-photo-${n}.svg`),
      venue: "/templates/demo-photo-3.svg", // foto de fondo de muestra para las tarjetas de lugares
      gifts: "/templates/demo-regalos.svg", // foto de fondo de muestra para la mesa de regalos
    },
  };
}
// (el contenido se exporta para que el catálogo pueda mostrar los mismos textos)
export const demoContent = content;
export const demoCalendarFor = (id: string) => buildCalendarData({ id, title: "Boda Ana & Luis", eventDate: DATE, midnightUtc: Date.UTC(2027, 5, 12, 6), content });
