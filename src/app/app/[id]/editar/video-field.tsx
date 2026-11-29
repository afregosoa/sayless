"use client";

import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { prepareImage } from "@/lib/client-image";
import { VIDEO_BUCKET, videoUrl, mediaUrl } from "@/lib/event-content";
import { MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS } from "@/lib/video-limits";
import { uploadEventImage } from "./media-actions";
import { createVideoUpload } from "./video-actions";

// Lee el video en el navegador: duración y un cuadro de muestra (será la imagen de respaldo del intro).
function inspect(file: File): Promise<{ duration: number; frame: Blob | null }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const done = (fn: () => void) => { URL.revokeObjectURL(url); fn(); };
    v.onerror = () => done(() => reject(new Error("No pudimos leer ese video. Usa un MP4.")));
    v.onloadedmetadata = () => { v.currentTime = Math.min(0.1, v.duration / 2); };
    v.onseeked = () => {
      const scale = Math.min(1, 1280 / v.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => done(() => resolve({ duration: v.duration, frame: blob })), "image/webp", 0.85);
    };
    v.src = url;
  });
}

// Video de fondo del intro: se sube directo a Storage con un permiso de un solo uso (no pasa por el servidor).
export function VideoField({ eventId, video, poster, onChange }: {
  eventId: string; video?: string; poster?: string; onChange: (patch: { video?: string; poster?: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File) {
    setError(null);
    if (file.type !== "video/mp4") return setError("El video debe ser un MP4.");
    if (file.size > MAX_VIDEO_BYTES) return setError(`El video pesa más de ${MAX_VIDEO_BYTES / 1024 / 1024} MB. Comprímelo (720p, sin audio) e intenta de nuevo.`);
    setBusy(true);
    try {
      setStatus("Revisando el video…");
      const { duration, frame } = await inspect(file);
      if (duration > MAX_VIDEO_SECONDS) return setError(`El video dura ${Math.round(duration)} s. Recórtalo a ${MAX_VIDEO_SECONDS} s o menos.`);

      setStatus("Subiendo el video…");
      const ticket = await createVideoUpload(eventId);
      if (!ticket.ok) return setError(ticket.error);
      const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } }).storage;
      const { error: upError } = await storage.from(VIDEO_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: "video/mp4", cacheControl: "31536000" });
      if (upError) return setError("No se pudo subir el video. Revisa tu conexión e intenta de nuevo.");

      // Imagen de respaldo: el primer cuadro del video.
      let posterPath: string | undefined;
      if (frame) {
        setStatus("Guardando la imagen de respaldo…");
        const data = new FormData();
        data.append("file", await prepareImage(new File([frame], "poster.webp", { type: "image/webp" })));
        const res = await uploadEventImage(eventId, data);
        if (res.ok) posterPath = res.path;
      }
      onChange({ video: ticket.path, poster: posterPath });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir el video. Intenta de nuevo.");
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  return (
    <div className="ed-photo">
      {video
        ? <video className="ed-thumb" src={videoUrl(video)} poster={poster ? mediaUrl(poster) : undefined} muted loop playsInline controls preload="metadata" />
        : <div className="ed-thumb ed-thumb-empty">Sin video</div>}
      <div className="ed-photo-actions">
        <label className="adm-btn adm-ghost ed-file">
          {busy ? (status || "Subiendo…") : video ? "Cambiar video" : "Subir video"}
          <input type="file" accept="video/mp4" hidden disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
        </label>
        {video && <button type="button" className="adm-link adm-danger" onClick={() => onChange({ video: undefined, poster: undefined })}>Quitar</button>}
        <small className="adm-hint">MP4, de {MAX_VIDEO_SECONDS} s o menos y hasta {MAX_VIDEO_BYTES / 1024 / 1024} MB. Sin sonido.</small>
        {error && <small className="adm-err" role="alert">{error}</small>}
      </div>
    </div>
  );
}
