"use client";

import { useActionState, useEffect, useRef } from "react";
import { addGuest, importGuests, type FormState } from "./actions";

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
      <p className="adm-hint">Una fila por invitado: <code>nombre, pases, teléfono</code>. El teléfono es opcional y el encabezado se omite solo.</p>
      <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} />
      <textarea ref={textRef} name="csv" rows={5} placeholder={"Familia Pérez, 4, +523121234567\nAna y Luis, 2"} required />
      <Status state={state} />
      <button className="adm-btn" disabled={pending}>{pending ? "Importando…" : "Importar"}</button>
    </form>
  );
}
