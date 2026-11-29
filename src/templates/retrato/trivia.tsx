"use client";

import { useState, useSyncExternalStore } from "react";
import { submitTrivia } from "@/app/actions";

type Item = { q: string; correct: string; wrong: string[]; note: string };

// Las opciones no cambian entre cargas (así el servidor y el navegador coinciden): la correcta se coloca en una
// posición que depende del número de pregunta, para que no sea siempre la primera.
function optionsFor(item: Item, index: number) {
  const wrong = item.wrong.map((w) => w.trim()).filter(Boolean);
  const all = [...wrong];
  all.splice((index * 2 + 1) % (all.length + 1), 0, item.correct.trim());
  return { all, correctAt: all.indexOf(item.correct.trim()) };
}

type Result = { score: number; total: number };

// Sin enlace personal no hay a quién asignarle el resultado: se recuerda en este navegador para que no se repita.
const subscribe = () => () => {};
function useLocalResult(key: string | null): Result | null {
  const raw = useSyncExternalStore(subscribe, () => { try { return key ? localStorage.getItem(key) : null; } catch { return null; } }, () => null);
  try { return raw ? (JSON.parse(raw) as Result) : null; } catch { return null; }
}

// Trivia: una pregunta a la vez, con la respuesta correcta al instante, una anécdota y una puntuación al final.
// Solo se juega una vez por invitado: con su enlace personal el resultado se guarda en el servidor (y le llega a los novios).
export function Trivia({ items, subtitle, slug, code, played, save }: { items: Item[]; subtitle: string; slug: string; code?: string; played?: Result | null; save: boolean }) {
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [saved, setSaved] = useState<Result | null>(null);
  const localKey = save && !code ? `sayless-trivia:${slug}` : null;
  const local = useLocalResult(localKey);
  const before = played ?? local ?? saved;

  const done = i >= items.length;
  const item = items[i];
  const { all, correctAt } = item ? optionsFor(item, i) : { all: [] as string[], correctAt: -1 };

  function choose(k: number) {
    if (picked !== null) return;
    setPicked(k);
    if (k === correctAt) setScore((s) => s + 1);
  }
  async function next() {
    const all2 = [...answers, all[picked ?? 0]];
    setAnswers(all2);
    setPicked(null);
    setI(i + 1);
    if (i < items.length - 1 || !save) return;
    // Última pregunta: se guarda el resultado. El servidor manda si ya había uno (por ejemplo, jugó en otro dispositivo).
    if (code) { const r = await submitTrivia(slug, code, all2); if (r) setSaved(r); }
    else { try { localStorage.setItem(`sayless-trivia:${slug}`, JSON.stringify({ score, total: items.length })); } catch { /* sin almacenamiento: no se puede recordar */ } }
  }

  return (
    <div className="rt-trivia">
      {subtitle && <p className="rt-trivia-sub">{subtitle}</p>}
      {before && !(done && !saved) ? (
        <div className="rt-trivia-result">
          <p className="rt-label">{done ? "Tu resultado" : "Ya jugaste"}</p>
          <p className="rt-trivia-score">{before.score}<small> / {before.total}</small></p>
          {save && <p className="rt-trivia-note">{done ? "Los novios ya recibieron tu resultado." : "Solo se puede jugar una vez."}</p>}
        </div>
      ) : done ? (
        <div className="rt-trivia-result">
          <p className="rt-label">Tu resultado</p>
          <p className="rt-trivia-score">{score}<small> / {items.length}</small></p>
          {!save && <button type="button" className="rt-trivia-next rt-trivia-ghost" onClick={() => { setI(0); setScore(0); setPicked(null); setAnswers([]); }}>Volver a jugar</button>}
        </div>
      ) : (
        <>
          <div className="rt-trivia-dots" aria-hidden="true">
            {items.map((_, k) => <i key={k} className={k < i ? "done" : k === i ? "on" : undefined} />)}
          </div>
          <p className="rt-trivia-q" id="rt-trivia-q"><span className="rt-sr">Pregunta {i + 1} de {items.length}: </span>{item.q}</p>
          <div className="rt-trivia-ans" role="group" aria-labelledby="rt-trivia-q">
            {all.map((o, k) => (
              <button key={k} type="button" disabled={picked !== null}
                className={picked === null ? undefined : k === correctAt ? "ok" : k === picked ? "ko" : undefined}
                onClick={() => choose(k)}>{o}</button>
            ))}
          </div>
          <p className="rt-trivia-note" aria-live="polite">{picked !== null ? item.note : ""}</p>
          {picked !== null && (
            <button type="button" className="rt-trivia-next" onClick={next}>
              {i < items.length - 1 ? "Siguiente" : "Ver resultado"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
