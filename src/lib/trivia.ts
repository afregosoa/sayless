import type { EventContent } from "./event-content";

/** Preguntas que cuentan: solo las completas (enunciado, respuesta correcta y al menos una incorrecta). */
export function triviaItems(c: EventContent) {
  const t = c.trivia;
  return t?.enabled ? t.items.filter((i) => i.q.trim() && i.correct.trim() && i.wrong.some((w) => w.trim())) : [];
}
