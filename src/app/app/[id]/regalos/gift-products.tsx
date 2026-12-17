"use client";

import Image from "next/image";
import { useMemo, useRef, useState, useTransition } from "react";
import { prepareImage } from "@/lib/client-image";
import { mediaUrl } from "@/lib/event-content";
import { money, type GiftItem } from "@/lib/gifts";
import { bulkUpdateGifts, createGifts, deleteGifts, reorderGifts, saveGift, uploadGiftImage } from "./actions";

type Draft = { key: string; name: string; price: string; quantity: string; category: string; image: string | null; state: "uploading" | "ready" | "error"; error?: string };
type Form = { id?: string; name: string; description: string; price: string; quantity: string; category: string; image: string | null; hidden: boolean };

const blank = (): Form => ({ name: "", description: "", price: "500", quantity: "1", category: "", image: null, hidden: false });
const toForm = (g: GiftItem): Form => ({ id: g.id, name: g.name, description: g.description, price: String(g.price), quantity: String(g.quantity), category: g.category, image: g.image, hidden: g.hidden });
const num = (s: string) => Math.round(Number(String(s).replace(/[^0-9.]/g, "")) || 0);
const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "");
// "cena-romantica_01.jpg" -> "Cena romantica 01"
const nameFromFile = (f: string) => { const t = f.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

function Thumb({ path, size = 48 }: { path: string | null; size?: number }) {
  return path
    ? <Image src={mediaUrl(path)} alt="" width={size} height={size} className="gf-thumb" style={{ width: size, height: size }} unoptimized />
    : <span className="gf-thumb gf-thumb-empty" style={{ width: size, height: size }} aria-hidden="true" />;
}

// Administración del catálogo: lista con búsqueda, edición por regalo, acciones en grupo y carga en lote (fotos o lista pegada).
export function GiftProducts({ eventId, initial, sold }: { eventId: string; initial: GiftItem[]; sold: Record<string, number> }) {
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<Form | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(() => [...new Set(items.map((i) => i.category).filter(Boolean))].sort(), [items]);
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const filtered = items.filter((i) => (!cat || i.category === cat) && (!query.trim() || norm(i.name).includes(norm(query.trim()))));
  const canReorder = !query.trim() && !cat;
  const say = (ok: boolean, text: string) => setMsg({ ok, text });
  const run = (fn: () => Promise<void>) => start(() => { void fn(); });

  // ── Un regalo ──
  async function uploadInto(file: File) {
    const data = new FormData();
    data.append("file", await prepareImage(file, 1200));
    return uploadGiftImage(eventId, data);
  }
  function saveForm(f: Form) {
    run(async () => {
      const res = await saveGift(eventId, { id: f.id, name: f.name, description: f.description, price: num(f.price), quantity: num(f.quantity), category: f.category, image: f.image, hidden: f.hidden });
      if (!res.ok) return say(false, res.error);
      setItems((cur) => f.id ? cur.map((i) => i.id === f.id ? res.item : i) : [...cur, res.item]);
      setEditing(null);
      say(true, "Regalo guardado.");
    });
  }
  function duplicate(g: GiftItem) {
    run(async () => {
      const res = await saveGift(eventId, { name: `${g.name} (copia)`.slice(0, 80), description: g.description, price: g.price, quantity: g.quantity, category: g.category, image: g.image, hidden: g.hidden });
      if (!res.ok) return say(false, res.error);
      setItems((cur) => [...cur, res.item]);
      say(true, "Regalo duplicado.");
    });
  }
  function remove(ids: string[]) {
    if (!window.confirm(ids.length === 1 ? "¿Borrar este regalo?" : `¿Borrar ${ids.length} regalos?`)) return;
    run(async () => {
      const res = await deleteGifts(eventId, ids);
      if (!res.ok) return say(false, res.error);
      setItems((cur) => cur.filter((i) => !ids.includes(i.id)));
      setSelected(new Set());
      setEditing(null);
    });
  }
  function bulk(patch: { hidden?: boolean; category?: string; price?: number; quantity?: number }) {
    const ids = [...selected];
    run(async () => {
      const res = await bulkUpdateGifts(eventId, ids, patch);
      if (!res.ok) return say(false, res.error);
      setItems((cur) => cur.map((i) => ids.includes(i.id) ? { ...i, ...patch } : i));
      say(true, `Actualizados ${ids.length} regalos.`);
    });
  }
  function move(id: string, d: -1 | 1) {
    const i = items.findIndex((x) => x.id === id);
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
    run(async () => { const res = await reorderGifts(eventId, next.map((x) => x.id)); if (!res.ok) say(false, res.error); });
  }
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const askBulk = (label: string, fn: (v: string) => void) => { const v = window.prompt(label); if (v !== null) fn(v); };

  // ── Carga en lote ──
  async function addPhotos(files: File[]) {
    setMsg(null);
    // Cada foto va a una fila nueva, o a una fila sin foto con el mismo nombre (por ejemplo, de la lista pegada).
    const next = drafts.map((d) => ({ ...d }));
    const jobs: { file: File; key: string }[] = [];
    for (const f of files) {
      const match = next.find((d) => !d.image && d.state !== "uploading" && !jobs.some((j) => j.key === d.key) && slug(d.name) === slug(f.name));
      if (match) { match.state = "uploading"; jobs.push({ file: f, key: match.key }); }
      else {
        const key = crypto.randomUUID();
        next.push({ key, name: nameFromFile(f.name), price: "", quantity: "1", category: "", image: null, state: "uploading" });
        jobs.push({ file: f, key });
      }
    }
    setDrafts(next);
    // 3 subidas a la vez para no saturar la conexión.
    const queue = [...jobs];
    await Promise.all([0, 1, 2].map(async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const res = await uploadInto(job.file).catch(() => ({ ok: false as const, error: "No se pudo subir." }));
        setDrafts((cur) => cur.map((d) => d.key === job.key ? (res.ok ? { ...d, image: res.path, state: "ready" } : { ...d, state: "error", error: res.error }) : d));
      }
    }));
  }
  function parsePasted() {
    const rows = pasted.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
      const [name = "", price = "", quantity = "", category = ""] = line.split(sep).map((c) => c.trim());
      return { key: crypto.randomUUID(), name: name.slice(0, 80), price: String(num(price) || ""), quantity: String(num(quantity) || 1), category: category.slice(0, 40), image: null, state: "ready" as const };
    });
    setDrafts((cur) => [...cur, ...rows]);
    setPasted(""); setPasting(false);
  }
  const patchDraft = (key: string, p: Partial<Draft>) => setDrafts((cur) => cur.map((d) => d.key === key ? { ...d, ...p } : d));
  function createDrafts() {
    const rows = drafts.filter((d) => d.state !== "error");
    run(async () => {
      const res = await createGifts(eventId, rows.map((d) => ({ name: d.name, description: "", price: num(d.price), quantity: num(d.quantity) || 1, category: d.category, image: d.image })));
      if (!res.ok) return say(false, res.error);
      setItems((cur) => [...cur, ...res.items]);
      setDrafts([]);
      say(true, `Se crearon ${res.items.length} regalos.`);
    });
  }
  const busyUploading = drafts.some((d) => d.state === "uploading");

  return (
    <div className="gf">
      <div className="gf-bar">
        <button type="button" className="adm-btn" onClick={() => setEditing(blank())}>+ Nuevo regalo</button>
        <button type="button" className="adm-btn adm-ghost" onClick={() => fileRef.current?.click()}>Cargar fotos</button>
        <button type="button" className="adm-btn adm-ghost" onClick={() => setPasting((p) => !p)}>Pegar lista</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) void addPhotos(fs); }} />
      </div>

      {msg && <p className={msg.ok ? "adm-ok" : "adm-err"} role="status">{msg.text}</p>}

      {pasting && (
        <div className="adm-card">
          <p className="adm-hint">Una línea por regalo: <b>nombre; precio; cantidad; categoría</b> (puedes pegarlas desde una hoja de cálculo). Después puedes cargar las fotos: se asocian por el nombre del archivo.</p>
          <textarea rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={"Cena romántica; 1800; 2; Cenas\nDía de playa; 900; 4; Aventura"} />
          <div><button type="button" className="adm-btn" disabled={!pasted.trim()} onClick={parsePasted}>Agregar a la tabla</button></div>
        </div>
      )}

      {drafts.length > 0 && (
        <div className="adm-card gf-drafts">
          <h2>Por crear ({drafts.length})</h2>
          <p className="adm-hint">Completa el precio y lo que falte. Nada se crea hasta que pulses «Crear».</p>
          <div className="gf-draft-head">
            <button type="button" className="adm-link" onClick={() => askBulk("Categoría para todas las filas:", (v) => setDrafts((c) => c.map((d) => ({ ...d, category: v.trim().slice(0, 40) }))))}>Misma categoría para todas</button>
            <button type="button" className="adm-link" onClick={() => askBulk("Precio para las filas sin precio (MXN):", (v) => setDrafts((c) => c.map((d) => d.price ? d : { ...d, price: String(num(v) || "") })))}>Precio a las que no tienen</button>
          </div>
          {drafts.map((d) => (
            <div key={d.key} className={`gf-draft${d.state === "error" ? " gf-draft-err" : ""}`}>
              <Thumb path={d.image} />
              <input aria-label="Nombre" value={d.name} maxLength={80} onChange={(e) => patchDraft(d.key, { name: e.target.value })} placeholder="Nombre" />
              <input aria-label="Precio" inputMode="numeric" value={d.price} onChange={(e) => patchDraft(d.key, { price: e.target.value })} placeholder="Precio" className="gf-narrow" />
              <input aria-label="Cantidad" inputMode="numeric" value={d.quantity} onChange={(e) => patchDraft(d.key, { quantity: e.target.value })} placeholder="Cant." className="gf-narrow" />
              <input aria-label="Categoría" list="gf-cats" value={d.category} maxLength={40} onChange={(e) => patchDraft(d.key, { category: e.target.value })} placeholder="Categoría" />
              <span className="gf-state">{d.state === "uploading" ? "Subiendo…" : d.state === "error" ? d.error : ""}</span>
              <button type="button" aria-label="Quitar fila" onClick={() => setDrafts((c) => c.filter((x) => x.key !== d.key))}>✕</button>
            </div>
          ))}
          <div className="gf-draft-foot">
            <button type="button" className="adm-btn" disabled={pending || busyUploading || !drafts.some((d) => d.state !== "error")} onClick={createDrafts}>
              {busyUploading ? "Subiendo fotos…" : `Crear ${drafts.filter((d) => d.state !== "error").length} regalos`}
            </button>
            <button type="button" className="adm-btn adm-ghost" onClick={() => setDrafts([])}>Descartar</button>
          </div>
        </div>
      )}

      {editing && (
        <GiftForm key={editing.id ?? "nuevo"} form={editing} cats={categories} pending={pending}
          upload={uploadInto} onCancel={() => setEditing(null)} onSave={saveForm}
          onDelete={editing.id ? () => remove([editing.id!]) : undefined} />
      )}

      <datalist id="gf-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>

      <div className="gf-tools">
        <input type="search" aria-label="Buscar regalo" placeholder="Buscar regalo" value={query} onChange={(e) => setQuery(e.target.value)} />
        {categories.length > 0 && (
          <select className="adm-select" aria-label="Categoría" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas las categorías</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <label className="gf-all"><input type="checkbox" checked={filtered.length > 0 && filtered.every((i) => selected.has(i.id))}
          onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((i) => i.id)) : new Set())} /> Seleccionar todos</label>
      </div>

      {selected.size > 0 && (
        <div className="gf-bulk" role="group" aria-label="Acciones en grupo">
          <b>{selected.size} seleccionados</b>
          <button type="button" className="adm-link" disabled={pending} onClick={() => bulk({ hidden: true })}>Ocultar</button>
          <button type="button" className="adm-link" disabled={pending} onClick={() => bulk({ hidden: false })}>Mostrar</button>
          <button type="button" className="adm-link" disabled={pending} onClick={() => askBulk("Categoría (vacío para quitarla):", (v) => bulk({ category: v.trim().slice(0, 40) }))}>Categoría…</button>
          <button type="button" className="adm-link" disabled={pending} onClick={() => askBulk("Precio (MXN):", (v) => num(v) >= 10 && bulk({ price: num(v) }))}>Precio…</button>
          <button type="button" className="adm-link" disabled={pending} onClick={() => askBulk("Cantidad disponible:", (v) => num(v) >= 1 && bulk({ quantity: num(v) }))}>Cantidad…</button>
          <button type="button" className="adm-link adm-danger" disabled={pending} onClick={() => remove([...selected])}>Borrar</button>
        </div>
      )}

      {items.length === 0 && drafts.length === 0 ? (
        <p className="adm-hint">Aún no hay regalos. Pulsa «+ Nuevo regalo», o «Cargar fotos» para crear varios de una vez.</p>
      ) : (
        <ul className="gf-list">
          {filtered.map((g, idx) => (
            <li key={g.id} className={g.hidden ? "gf-hidden" : undefined}>
              <input type="checkbox" aria-label={`Seleccionar ${g.name}`} checked={selected.has(g.id)} onChange={() => toggle(g.id)} />
              <Thumb path={g.image} />
              <div className="gf-main">
                <b>{g.name}</b>
                <small>{money(g.price)} · {g.category || "Sin categoría"} · {sold[g.id] ?? 0} de {g.quantity} regalados{g.hidden ? " · Oculto" : ""}</small>
              </div>
              <div className="gf-actions">
                {canReorder && <>
                  <button type="button" aria-label="Subir" disabled={pending || idx === 0} onClick={() => move(g.id, -1)}>↑</button>
                  <button type="button" aria-label="Bajar" disabled={pending || idx === filtered.length - 1} onClick={() => move(g.id, 1)}>↓</button>
                </>}
                <button type="button" className="adm-link" onClick={() => setEditing(toForm(g))}>Editar</button>
                <button type="button" className="adm-link" disabled={pending} onClick={() => duplicate(g)}>Duplicar</button>
              </div>
            </li>
          ))}
          {filtered.length === 0 && <li><span className="adm-hint">Ningún regalo coincide.</span></li>}
        </ul>
      )}
    </div>
  );
}

function GiftForm({ form, cats, pending, upload, onCancel, onSave, onDelete }: {
  form: Form; cats: string[]; pending: boolean; upload: (f: File) => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  onCancel: () => void; onSave: (f: Form) => void; onDelete?: () => void;
}) {
  const [f, setF] = useState(form);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<Form>) => setF((c) => ({ ...c, ...p }));
  const invalid = !f.name.trim() || num(f.price) < 10 || num(f.quantity) < 1;
  return (
    <div className="adm-card gf-form">
      <h2>{f.id ? "Editar regalo" : "Nuevo regalo"}</h2>
      <label>Nombre<input value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="Cena romántica" autoFocus /></label>
      <label>Descripción (opcional)<textarea rows={2} maxLength={300} value={f.description} onChange={(e) => set({ description: e.target.value })} /></label>
      <div className="adm-grid">
        <label>Precio (MXN)<input inputMode="numeric" value={f.price} onChange={(e) => set({ price: e.target.value })} /></label>
        <label>Cantidad disponible<input inputMode="numeric" value={f.quantity} onChange={(e) => set({ quantity: e.target.value })} /></label>
        <label>Categoría<input list="gf-cats" value={f.category} maxLength={40} onChange={(e) => set({ category: e.target.value })} placeholder={cats[0] ?? "Cenas"} /></label>
      </div>
      <div className="gf-photo">
        <Thumb path={f.image} size={96} />
        <div>
          <label className="adm-btn adm-ghost ed-file">
            {busy ? "Subiendo…" : f.image ? "Cambiar foto" : "Subir foto"}
            <input type="file" accept="image/*" hidden disabled={busy} onChange={async (e) => {
              const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
              setBusy(true); setErr(null);
              const res = await upload(file).catch(() => ({ ok: false as const, error: "No se pudo subir." }));
              setBusy(false);
              if (res.ok) set({ image: res.path }); else setErr(res.error);
            }} />
          </label>
          {f.image && <button type="button" className="adm-link adm-danger" onClick={() => set({ image: null })}>Quitar</button>}
          {err && <small className="adm-err">{err}</small>}
        </div>
      </div>
      <label className="gf-check"><input type="checkbox" checked={f.hidden} onChange={(e) => set({ hidden: e.target.checked })} /> Ocultar (no se muestra a los invitados)</label>
      <div className="gf-draft-foot">
        <button type="button" className="adm-btn" disabled={pending || busy || invalid} onClick={() => onSave(f)}>Guardar</button>
        <button type="button" className="adm-btn adm-ghost" onClick={onCancel}>Cancelar</button>
        {onDelete && <button type="button" className="adm-link adm-danger" onClick={onDelete}>Borrar</button>}
      </div>
    </div>
  );
}
