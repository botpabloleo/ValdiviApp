// Módulo de eventos comunitarios y operativos del panel web.
// Acá los administradores revisan propuestas enviadas por vecinos, publican eventos
// oficiales con ubicación y folleto, y filtran automáticamente los que ya vencieron.
import { useState, useMemo } from 'react';
import { CalendarDays, CalendarPlus, Check, X, Search, Trash2, MapPin, Plus, Clock, Pencil, Tag, FileImage } from 'lucide-react';
import { PageHead, Badge, Drawer, Seg, Empty, useToast, Modal } from '../components/ui';
import { Chips, PhotoInput, LocationPicker, FormSection, Field } from '../components/forms';
import { mutate, isEventExpired } from '../store';
import LiveMap from '../components/LiveMap';
import { MES, isWebImage } from '../utils';

// Mismas categorías que PublishEventScreen de la app, junto a sus colores y degradados para tarjetas
const CATS = ['Cultura', 'Emergencias', 'Salud', 'Deportes', 'Comunidad'];
const CAT_COLORS = {
  Cultura: 'var(--violet)',
  Emergencias: 'var(--danger)',
  Salud: 'var(--river)',
  Deportes: 'var(--warning)',
  Comunidad: 'var(--ember)',
};
const CAT_GRAD = {
  Salud: 'var(--grad-river)',
  Emergencias: 'linear-gradient(135deg,#e11d48,#fb5a6e)',
  Cultura: 'linear-gradient(135deg,#6d28d9,#a78bfa)',
  Deportes: 'linear-gradient(135deg,#d97706,#fbbf24)',
  Comunidad: 'var(--grad-ember)',
};

// Fecha y hora actual para precargar el formulario de creación
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nowHHMM = () => new Date().toTimeString().slice(0, 5);

// Adapta un evento guardado al formato del formulario, separando "HH:MM - HH:MM" en dos inputs
function fromEvent(e) {
  const [ini, fin] = (e.horario || '').split(' - ');
  const fIni = /^\d{4}-\d{2}-\d{2}/.test(e.fecha || '') ? e.fecha.slice(0, 10) : todayISO();
  const fFin = /^\d{4}-\d{2}-\d{2}/.test(e.fechaFin || '') && e.fechaFin.slice(0, 10) !== fIni
    ? e.fechaFin.slice(0, 10)
    : '';
  return {
    titulo: e.titulo || '',
    fecha: fIni,
    fechaFin: fFin,
    horaInicio: ini?.trim() || '10:00',
    horaFin: fin?.trim() || '',
    lugar: e.lugar || '',
    cat: e.cat || 'Cultura',
    desc: e.desc === 'Sin descripción.' ? '' : e.desc || '',
    imagen: e.imagen || null,
    folleto: e.folleto || null,
    point: e.lat && e.lng ? { lat: e.lat, lng: e.lng } : null,
  };
}

// Muestra una sola fecha o el rango "inicio al fin" cuando el evento dura varios días
function formatEventDateLabel(e) {
  if (!e?.fecha) return '';
  if (e.fechaFin && e.fechaFin !== e.fecha) return `${e.fecha} al ${e.fechaFin}`;
  return e.fecha;
}

// Modal para crear o editar un evento. Comparte los mismos campos que la app móvil.
function EventFormModal({ me, editing, onClose }) {
  const toast = useToast();
  const [f, setF] = useState(() =>
    editing ? fromEvent(editing) : { titulo: '', fecha: todayISO(), fechaFin: '', horaInicio: nowHHMM(), horaFin: '', lugar: '', cat: 'Cultura', desc: '', imagen: null, folleto: null, point: null }
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  // Valida que fecha/hora de término sean coherentes y no estén en el pasado antes de guardar en Firestore.
  // Los eventos creados por admin se aprueban al instante y envían notificación a la comunidad.
  const submit = async (e) => {
    e.preventDefault();
    if (!f.titulo.trim()) return setError('Ingresa un título para el evento.');
    const endDateStr = f.fechaFin || f.fecha;
    if (endDateStr < f.fecha) return setError('La fecha de término no puede ser anterior a la fecha de inicio.');
    if (endDateStr === f.fecha && f.horaFin && f.horaFin <= f.horaInicio) {
      return setError('La hora de término debe ser posterior a la de inicio.');
    }
    const payload = {
      titulo: f.titulo.trim(),
      fecha: f.fecha,
      fechaFin: f.fechaFin && f.fechaFin !== f.fecha ? f.fechaFin : '',
      horario: f.horaFin ? `${f.horaInicio} - ${f.horaFin}` : f.horaInicio,
      lugar: f.lugar.trim(),
      cat: f.cat,
      desc: f.desc.trim() || 'Sin descripción.',
      imagen: f.imagen || '',
      folleto: f.folleto || '',
      lat: f.point ? f.point.lat : null,
      lng: f.point ? f.point.lng : null,
    };
    if (isEventExpired(payload)) {
      return setError('La fecha u hora de término del evento ya pasó.');
    }
    setError('');
    setSaving(true);
    try {
      if (editing) {
        await mutate((s) => {
          s.events = s.events.map((x) => (x.id === editing.id ? { ...x, ...payload } : x));
          return s;
        }, { actor: me.nombre, action: 'Editó evento', target: payload.titulo });
        toast('Cambios guardados');
      } else {
        const id = 'e' + Date.now();
        await mutate((s) => {
          s.events = [...s.events, { id, estado: 'aprobado', ...payload, autor: me.nombre }];
          s.notifications = [{ id: 'n' + Date.now(), text: `Nuevo evento: ${payload.titulo} (${payload.fecha})`, forAdmin: false }, ...s.notifications];
          return s;
        }, { actor: me.nombre, action: 'Publicó evento', target: payload.titulo });
        toast('Evento publicado en la app');
      }
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal wide icon={CalendarPlus} accent={CAT_COLORS[f.cat]}
      title={editing ? 'Editando evento' : 'Publicar evento u operativo'}
      subtitle={editing ? 'Modifica los datos y presiona Guardar cambios.' : 'Difunde actividades y operativos hacia la comunidad.'}
      onClose={onClose}
      footer={
        <>
          {error ? <div className="form-error" style={{ margin: 0, flex: 1 }}>{error}</div> : <div style={{ flex: 1 }} />}
          <button type="button" className="btn ghost" onClick={onClose}>{editing ? 'Cancelar edición' : 'Cancelar'}</button>
          <button id="ev-form-submit" type="submit" form="ev-form" className="btn primary" disabled={saving}>
            <Check size={15} /> {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Publicar evento'}
          </button>
        </>
      }>
      <form id="ev-form" onSubmit={submit}>
        <div className="form-layout-3col">
          <div className="grid">
            <FormSection n="1" title="Datos del evento">
              <Field label="Título del evento" htmlFor="ev-titulo">
                <input id="ev-titulo" className="input" autoFocus placeholder="Ej: Feria de Emprendedores" value={f.titulo} onChange={(e) => set('titulo', e.target.value)} />
              </Field>
              <div className="form-grid g2">
                <Field label="Fecha inicio" htmlFor="ev-fecha">
                  <input id="ev-fecha" type="date" className="input" value={f.fecha} onChange={(e) => set('fecha', e.target.value)} />
                </Field>
                <Field label="Hora inicio" htmlFor="ev-hini">
                  <input id="ev-hini" type="time" className="input" value={f.horaInicio} onChange={(e) => set('horaInicio', e.target.value)} />
                </Field>
                <Field label="Fecha término" htmlFor="ev-fechafin" optional>
                  <div className="row" style={{ gap: 6 }}>
                    <input id="ev-fechafin" type="date" min={f.fecha} className="input" value={f.fechaFin} onChange={(e) => set('fechaFin', e.target.value)} />
                    {f.fechaFin && <button type="button" className="btn icon ghost sm" title="Mismo día" onClick={() => set('fechaFin', '')}><X size={14} /></button>}
                  </div>
                </Field>
                <Field label="Hora término" htmlFor="ev-hfin" optional>
                  <div className="row" style={{ gap: 6 }}>
                    <input id="ev-hfin" type="time" className="input" value={f.horaFin} onChange={(e) => set('horaFin', e.target.value)} />
                    {f.horaFin && <button type="button" className="btn icon ghost sm" title="Fin del día (23:59)" onClick={() => set('horaFin', '')}><X size={14} /></button>}
                  </div>
                </Field>
              </div>
              <div className="muted small" style={{ marginTop: -4 }}>
                El evento se elimina automáticamente apenas pasa su fecha y hora de término.
              </div>
              <Field label="Categoría">
                <Chips id="ev-cat" value={f.cat} onChange={(v) => set('cat', v)} options={CATS.map((c) => ({ value: c, label: c, color: CAT_COLORS[c] }))} />
              </Field>
              <Field label="Descripción" htmlFor="ev-desc">
                <textarea id="ev-desc" className="textarea" style={{ minHeight: 90 }} placeholder="Detalle breve del evento" value={f.desc} onChange={(e) => set('desc', e.target.value)} />
              </Field>
            </FormSection>
          </div>

          <div className="grid">
            <FormSection n="2" title="Lugar y mapa" desc="La dirección se completa sola; puedes editarla.">
              <Field label="Lugar (dirección)" htmlFor="ev-lugar">
                <input id="ev-lugar" className="input" placeholder="Ej: Sede Vecinal, Plaza…" value={f.lugar} onChange={(e) => set('lugar', e.target.value)} />
              </Field>
              <LocationPicker
                value={f.point}
                onChange={(p) => set('point', p)}
                onAddress={(a) => setF((p) => (p.lugar.trim() ? p : { ...p, lugar: a }))}
                accent={CAT_COLORS[f.cat]}
                height={200}
              />
            </FormSection>
          </div>

          <div className="grid">
            <FormSection n="3" title="Imágenes" desc="El banner se muestra en la tarjeta; el folleto es extra.">
              <Field label="Banner principal">
                <PhotoInput id="ev-banner" value={f.imagen} onChange={(v) => set('imagen', v)} label="Subir banner" height={100} />
              </Field>
              <Field label="Folleto extra" optional>
                <PhotoInput id="ev-folleto" value={f.folleto} onChange={(v) => set('folleto', v)} label="Añadir folleto" height={100} />
              </Field>
            </FormSection>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// Pantalla principal para moderar propuestas vecinales y gestionar eventos publicados
export default function Events({ state, me, query }) {
  const toast = useToast();
  const { events } = state;
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('aprobado');
  const [selId, setSelId] = useState(null);
  const [form, setForm] = useState(null); // null o { editing: evento } cuando el modal está abierto

  const search = (q || query || '').toLowerCase();
  // Descarta eventos vencidos (isEventExpired) igual que la limpieza automática y ordena por fecha próxima
  const list = useMemo(() => {
    return events.filter(e => {
      if (isEventExpired(e)) return false;
      if (search && !`${e.titulo} ${e.lugar} ${e.desc}`.toLowerCase().includes(search)) return false;
      const est = e.estado || 'aprobado';
      if (tab !== 'todos' && est !== tab) return false;
      return true;
    }).sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
  }, [events, search, tab]);

  const sel = events.find(e => e.id === selId);

  // Cambia el estado del evento (aprobado, rechazado o pendiente) dentro de una transacción
  const act = async (e, estado, verb) => {
    try {
      await mutate(s => {
        const ev = s.events.find(x => x.id === e.id);
        if (ev) ev.estado = estado;
        return s;
      }, { actor: me.nombre, action: `${verb} evento`, target: e.titulo });
      toast(`Evento ${estado}`);
      if (selId === e.id && estado !== tab && tab !== 'todos') setSelId(null);
    } catch (err) { toast(err.message, 'err'); }
  };

  // Borra definitivamente el evento del documento compartido en Firestore
  const remove = async (e) => {
    try {
      await mutate(s => {
        s.events = s.events.filter(x => x.id !== e.id);
        return s;
      }, { actor: me.nombre, action: 'Eliminó evento', target: e.titulo });
      toast('Evento eliminado');
      setSelId(null);
    } catch (err) { toast(err.message, 'err'); }
  };

  const pend = events.filter(e => e.estado === 'pendiente').length;
  // Extrae día y mes abreviado para la etiqueta de calendario en la esquina de cada tarjeta
  const dateParts = (fecha = '') => {
    const [, m, d] = fecha.slice(0, 10).split('-');
    return { d: d || '—', m: m ? MES[parseInt(m, 10) - 1] : '' };
  };

  // Renderiza las pestañas (Publicados, Propuestas, Todos), la grilla de tarjetas con accesos rápidos
  // de aprobación/rechazo, el drawer lateral con mapa y folleto, y el modal de creación/edición
  return (
    <div className="page">
      <PageHead eyebrow="Módulo 3 · Operaciones" icon={CalendarDays} title="Eventos y" accent="comunidad"
        desc="Modera y gestiona eventos propuestos por la comunidad (ferias, simulacros, operativos).">
        <button id="ev-new" className="btn primary" onClick={() => setForm({})}><Plus size={16} /> Publicar evento</button>
      </PageHead>

      <div className="card flush">
        <div className="row wrap between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)' }}>
          <Seg id="ev-tabs" value={tab} onChange={setTab} options={[
            { value: 'aprobado', label: 'Publicados', n: events.filter(e => (e.estado || 'aprobado') === 'aprobado').length },
            { value: 'pendiente', label: 'Propuestas', n: pend },
            { value: 'todos', label: 'Todos', n: events.length }
          ]} />
          <div className="search">
            <Search size={15} />
            <input placeholder="Buscar evento…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>

        {list.length === 0 ? (
          <Empty icon={CalendarDays} title="No hay eventos" text="No se encontraron eventos." />
        ) : (
          <div className="grid g-3" style={{ padding: 18 }}>
            {list.map((e, i) => {
              const dp = dateParts(e.fecha);
              // Renderiza las pestañas (Publicados, Propuestas, Todos), la grilla de tarjetas con accesos rápidos
  // de aprobación/rechazo, el drawer lateral con mapa y folleto, y el modal de creación/edición
  return (
                <div key={e.id} className="card ev-card clickable" style={{ animationDelay: `${i * 30}ms` }} onClick={() => setSelId(e.id)}>
                  <div className="ev-banner" style={{ '--ev': CAT_GRAD[e.cat] || 'var(--grad-ember)' }}>
                    {isWebImage(e.imagen) && <img src={e.imagen} alt="Banner del evento" />}
                    <div className="date"><b>{dp.d}</b><span>{dp.m}</span></div>
                    {e.estado === 'pendiente' && <Badge color="#fbbf24" style={{ position: 'absolute', top: 10, right: 10 }}>Propuesta</Badge>}
                  </div>
                  <div className="ev-body">
                    <div style={{ flex: 1 }}>
                      <h3 style={{ fontSize: 16, fontWeight: 800 }}>{e.titulo}</h3>
                      <div className="muted small" style={{ marginTop: 6 }}><MapPin size={11} /> {e.lugar || 'Lugar por confirmar'}</div>
                      <div className="muted small" style={{ marginTop: 2 }}><Clock size={11} /> {e.fechaFin && e.fechaFin !== e.fecha ? `Hasta ${e.fechaFin} · ` : ''}{e.horario || '23:59'}</div>
                    </div>
                    {e.estado === 'pendiente' && (
                      <div className="row mt" style={{ gap: 8 }} onClick={ev => ev.stopPropagation()}>
                        <button className="btn sm danger icon" onClick={() => act(e, 'rechazado', 'Rechazó')}><X size={15} /></button>
                        <button className="btn sm success" style={{ flex: 1 }} onClick={() => act(e, 'aprobado', 'Aprobó')}><Check size={15} /> Aprobar</button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {sel && (
        <Drawer title={sel.titulo} subtitle={`${formatEventDateLabel(sel)} · ${sel.horario || ''}`} onClose={() => setSelId(null)}
          footer={
            <>
              <button className="btn sm danger" onClick={() => { if (confirm('¿Eliminar este evento?')) remove(sel); }}><Trash2 size={14} /> Eliminar</button>
              <button id="ev-edit" className="btn sm" onClick={() => { setForm({ editing: sel }); setSelId(null); }}><Pencil size={14} /> Editar</button>
              <div style={{ flex: 1 }} />
              {sel.estado === 'pendiente' ? (
                <>
                  <button className="btn danger" onClick={() => act(sel, 'rechazado', 'Rechazó')}><X size={15} /> Rechazar</button>
                  <button className="btn success" onClick={() => act(sel, 'aprobado', 'Aprobó')}><Check size={15} /> Aprobar y publicar</button>
                </>
              ) : sel.estado === 'rechazado' ? (
                <button className="btn" onClick={() => act(sel, 'pendiente', 'Reabrió')}>Restaurar a pendiente</button>
              ) : (
                <button className="btn danger" onClick={() => act(sel, 'rechazado', 'Ocultó')}><X size={15} /> Ocultar</button>
              )}
            </>
          }
        >
          {isWebImage(sel.imagen) && <img src={sel.imagen} alt="Banner del evento" style={{ width: '100%', height: 160, objectFit: 'cover', borderRadius: 12, marginBottom: 18 }} />}
          <p style={{ fontSize: 14, lineHeight: 1.6 }}>{sel.desc}</p>

          <dl className="kv mt-lg">
            <dt><Tag size={12} /> Categoría</dt><dd><Badge color={CAT_COLORS[sel.cat] || 'var(--ember)'}>{sel.cat || '—'}</Badge></dd>
            <dt><CalendarDays size={12} /> Fecha</dt><dd>{formatEventDateLabel(sel)}</dd>
            <dt><Clock size={12} /> Horario</dt><dd>{sel.horario || '—'}</dd>
            <dt><MapPin size={12} /> Lugar</dt><dd>{sel.lugar || '—'}</dd>
          </dl>

          {sel.lat && sel.lng ? (
            <>
              <div className="section-label">Ubicación</div>
              <LiveMap events={[sel]} center={[sel.lat, sel.lng]} zoom={15} height={200} toggles={false} defaultLayers={{ eventos: true }} />
            </>
          ) : (
            <div className="muted small mt">Sin coordenadas geográficas.</div>
          )}

          {sel.folleto && (
            <>
              <div className="section-label"><FileImage size={12} /> Folleto</div>
              {isWebImage(sel.folleto) ? <img className="photo" src={sel.folleto} alt="Folleto del evento" /> : <div className="photo-missing">Folleto guardado en el dispositivo de origen.</div>}
            </>
          )}
        </Drawer>
      )}

      {form && <EventFormModal me={me} editing={form.editing} onClose={() => setForm(null)} />}
    </div>
  );
}
