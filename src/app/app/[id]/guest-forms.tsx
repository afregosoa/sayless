"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { DEFAULT_TEMPLATES, fillTemplate, TEMPLATE_VARS } from "@/lib/reminders";
import { addGuest, importGuests, saveInviteMessage, type FormState } from "./actions";

function Status({ state }: { state: FormState }) {
  if (state.error) return <p className="adm-err" role="alert">{state.error}</p>;
  if (state.ok) return <p className="adm-ok" role="status">{state.ok}</p>;
  return null;
}

export function AddGuestForm({ eventId }: { eventId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addGuest, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);

  return (
    <form ref={ref} action={action} className="adm-card">
      <h2>Agregar invitado</h2>
      <input type="hidden" name="eventId" value={eventId} />
      <div className="adm-grid">
        <label>Título de la invitación (opcional)
          <input name="name" maxLength={100} placeholder="Familia Pérez" />
          <small className="adm-hint">Así aparece en tu lista y en el saludo. Si lo dejas vacío, se usan los nombres de los invitados.</small>
        </label>
        <label>Teléfono (opcional)<input name="phone" inputMode="tel" maxLength={30} placeholder="+52 312 123 4567" /></label>
      </div>
      <label>Invitados
        <textarea name="names" rows={2} maxLength={800} required placeholder="Ana, Luis, Sofía, Mateo" />
        <small className="adm-hint">Todas las personas de la invitación, separadas por coma (o una por línea). Uno solo o varios: los pases son tantos como nombres, hasta 10.</small>
      </label>
      <Status state={state} />
      <button className="adm-btn" disabled={pending}>{pending ? "Guardando…" : "Agregar"}</button>
    </form>
  );
}

export function InviteMessageForm({ eventId, initial, eventTitle, deadlineLabel }: { eventId: string; initial: string; eventTitle: string; deadlineLabel: string | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveInviteMessage, {});
  const [text, setText] = useState(initial);
  const shown = text.trim() || DEFAULT_TEMPLATES.por_invitar;

  return (
    <form action={action} className="adm-card">
      <h2>Mensaje de WhatsApp</h2>
      <input type="hidden" name="eventId" value={eventId} />
      <label>Mensaje con el que envías la invitación
        <textarea name="invite" rows={4} maxLength={600} value={text} placeholder={DEFAULT_TEMPLATES.por_invitar} onChange={(e) => setText(e.target.value)} />
      </label>
      <p className="adm-hint">
        Variables: {TEMPLATE_VARS.map((v) => <code key={v}>{v} </code>)}. <code>{"{enlace}"}</code> es el enlace personal de cada invitado.
        Vacío = el mensaje de siempre.
      </p>
      <p className="adm-hint"><b>Así se verá:</b> {fillTemplate(shown, { nombre: "Ana", evento: eventTitle, enlace: "https://…/tu-enlace", limite: deadlineLabel })}</p>
      <Status state={state} />
      <div className="gf-draft-foot">
        <button className="adm-btn" disabled={pending}>{pending ? "Guardando…" : "Guardar mensaje"}</button>
        {text && <button type="button" className="adm-link" onClick={() => setText("")}>Usar el mensaje de siempre</button>}
      </div>
    </form>
  );
}

export function ImportForm({ eventId }: { eventId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(importGuests, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);

  const textRef = useRef<HTMLTextAreaElement>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file && textRef.current) textRef.current.value = await file.text();
  }

  return (
    <form ref={ref} action={action} className="adm-card">
      <h2>Importar lista (CSV)</h2>
      <input type="hidden" name="eventId" value={eventId} />
      <p className="adm-hint">Una fila por invitación: <code>título, pases, teléfono, invitados</code>. El teléfono y los invitados son opcionales; el encabezado se omite solo. Si pones los invitados (nombres separados por <code>;</code>), los pases salen de cuántos sean y los nombres quedan fijos.</p>
      <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} />
      <textarea ref={textRef} name="csv" rows={5} placeholder={"Familia Pérez, 4, +523121234567\nAna y Luis, , +523121234567, Ana López; Luis Pérez"} required />
      <Status state={state} />
      <button className="adm-btn" disabled={pending}>{pending ? "Importando…" : "Importar"}</button>
    </form>
  );
}
