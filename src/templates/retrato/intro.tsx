"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PREVIEW_INTRO } from "@/lib/preview-message";

// Pantalla de entrada: el monograma aparece enfocándose, después la frase y el botón. Al tocarlo empieza la música
// (los navegadores solo la dejan reproducir tras un toque del invitado), un destello disuelve la pantalla y la
// portada aparece. Mientras está visible no se puede desplazar la página.
// ¿Conviene NO reproducir el video? Con "reducir movimiento" o con ahorro de datos se deja solo la imagen de respaldo.
const REDUCE = "(prefers-reduced-motion: reduce)";
function useSkipVideo() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(REDUCE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(REDUCE).matches || !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
    () => false,
  );
}

// ¿El fondo de la invitación es oscuro? El monograma es una imagen oscura sobre transparente: en ese caso se invierte a claro.
function useDarkPaper() {
  return useSyncExternalStore(
    () => () => {},
    () => {
      const hex = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
      const m = /^#([0-9a-f]{6})$/i.exec(hex);
      if (!m) return false;
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
    },
    () => false,
  );
}

export function Intro({ monogram, monogramX, names, phrase, button, hasMusic, preview, video, poster }: {
  monogram?: string | null; /** Ajuste óptico horizontal del monograma, en % de su ancho (+ derecha, − izquierda). */ monogramX?: number; names: string; phrase: string; button: string; hasMusic: boolean;
  /** Video de fondo (MP4 corto, sin sonido, en bucle) y su imagen de respaldo. */
  video?: string | null; poster?: string | null;
  /** En la vista previa del editor no estorba: empieza cerrado y se reproduce cuando el editor lo pide ("Probar la entrada"). */
  preview?: boolean;
}) {
  const [phase, setPhase] = useState<"idle" | "opening" | "open">(preview ? "open" : "idle");
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState(0);
  const skipVideo = useSkipVideo();
  const dark = useDarkPaper();
  const hasVideo = !!video || !!poster;
  const videoEl = useRef<HTMLVideoElement>(null);

  // Con el "modo de bajo consumo" de iPhone (y a veces con ahorro de batería) el navegador no arranca solo el video, aunque
  // no tenga sonido: se queda en la imagen de respaldo. Sí lo deja reproducir cuando el invitado toca la pantalla, así que
  // se intenta al cargar y de nuevo en el primer toque (cualquier toque, no solo el del botón).
  // Si el video no se puede reproducir (error de carga, el navegador lo bloquea o no arranca en 6 s), la entrada se muestra sobre
  // fondo blanco, sin video ni imagen de respaldo.
  const [failed, setFailed] = useState(false);
  const playing = useRef(false);
  const playVideo = () => { videoEl.current?.play().catch((e: unknown) => { if ((e as { name?: string } | null)?.name !== "AbortError") setFailed(true); }); };
  useEffect(playVideo, [run, skipVideo, video]);
  useEffect(() => {
    if (!video || skipVideo) return;
    const t = setTimeout(() => { if (!playing.current) setFailed(true); }, 6000);
    return () => clearTimeout(t);
  }, [run, video, skipVideo]);
  const fallback = !!video && (skipVideo || failed);
  // Sin video, la entrada usa la imagen de respaldo si la hay; sin imagen, queda sobre fondo blanco.
  const plain = fallback && !poster;

  useEffect(() => {
    if (phase !== "idle") return;
    const t = setTimeout(() => setReady(true), 4200); // el botón se activa cuando ya apareció
    return () => clearTimeout(t);
  }, [phase, run]);

  useEffect(() => {
    if (!preview) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if ((e.data as { type?: string } | null)?.type !== PREVIEW_INTRO) return;
      window.scrollTo(0, 0);
      document.querySelector(".t-retrato")?.classList.add("rt-intro-wait");
      setReady(false);
      setFailed(false);
      playing.current = false;
      setPhase("idle");
      setRun((n) => n + 1);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [preview]);

  // Al volver de la mesa de regalos la invitación se abre donde se quedó: no se repite la entrada.
  useEffect(() => {
    const onReturn = () => {
      document.querySelector(".t-retrato.rt-intro-wait")?.classList.remove("rt-intro-wait");
      setPhase("open");
    };
    window.addEventListener("sayless:return", onReturn);
    return () => window.removeEventListener("sayless:return", onReturn);
  }, []);

  useEffect(() => {
    if (phase === "open") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [phase]);

  // La portada espera a que el intro se retire: así sus textos entran con su animación cuando ya se ven.
  const release = () => document.querySelector(".t-retrato.rt-intro-wait")?.classList.remove("rt-intro-wait");

  function openIt() {
    if (phase !== "idle") return;
    playVideo();
    if (hasMusic) window.dispatchEvent(new Event("sayless:play"));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      release();
      return setPhase("open");
    }
    setPhase("opening");
    setTimeout(release, 900);
    setTimeout(() => setPhase("open"), 2000);
  }

  if (phase === "open") return null;

  return (
    <div className={`rt-intro${plain ? " no-video" : hasVideo ? " has-video" : ""}${dark && !fallback ? " is-dark" : ""}`} key={run} data-phase={phase} onPointerDown={playVideo} style={poster ? { backgroundImage: `url(${poster})` } : undefined} role="dialog" aria-modal="true" aria-label="Abrir invitación">
      <noscript><style>{".rt-intro{display:none!important}.rt-intro-wait .rt-top,.rt-intro-wait .rt-names span,.rt-intro-wait .rt-date,.rt-intro-wait .rt-place,.rt-intro-wait .rt-hero .rt-btn,.rt-intro-wait .rt-scroll,.rt-intro-wait .mp-toggle{opacity:1!important}"}</style></noscript>
      {video && !fallback && (
        <video ref={videoEl} className="rt-intro-video" src={video} poster={poster ?? undefined} autoPlay muted loop playsInline preload="auto" aria-hidden="true"
          onPlaying={() => { playing.current = true; }} onError={() => setFailed(true)} />
      )}
      {hasVideo && !plain && <span className="rt-intro-shade" aria-hidden="true" />}
      <div className="rt-intro-in">
        {monogram
          // eslint-disable-next-line @next/next/no-img-element
          // El color (blanco sobre video) va en el contenedor y la animación en la imagen: Safari dibuja mal una imagen
          // que anima su "filter" y a la vez tiene otro "filter" fijo, y la deja como un recuadro vacío.
          ? <span key={fallback ? "sin-video" : "video"} className="rt-intro-monowrap" style={monogramX ? { translate: `${monogramX}% 0` } : undefined}><img className="rt-intro-mono" src={monogram} alt={names} /></span>
          : <p className="rt-intro-mono rt-intro-names">{names}</p>}
        {phrase && <p className="rt-intro-phrase">{phrase}</p>}
        <button type="button" className="rt-intro-btn" disabled={!ready} onClick={openIt}>{button}</button>
      </div>
      <span className="rt-intro-flash" aria-hidden="true" />
    </div>
  );
}
