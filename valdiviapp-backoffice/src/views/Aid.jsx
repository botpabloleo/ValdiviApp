// Vista de gestión de solicitudes de ayuda y acopio para familias afectadas.
// Lee y modifica el arreglo aid en Firestore para que cada necesidad nueva
// o marcada como cubierta se refleje de inmediato en la app móvil.

import { useState, useMemo } from 'react';
import {
  HandHeart, Check, X, Search, PackageOpen, Download, User, Info, Building2,
  Package, ThumbsUp, CircleCheck, Heart, CircleHelp, Plus, Trash2, Users, Phone, Shirt
} from 'lucide-react';
import { PageHead, Badge, Drawer, ReasonModal, Modal, Empty, Seg, Kpi, useToast } from '../components/ui';
import { Chips, FormSection, Field } from '../components/forms';
import { mutate } from '../store';
import { NEED_ESTADOS, pct } from '../utils';

// Igual que ManageAidScreen de la app
const GENEROS = ['Hombre', 'Mujer', 'Niño', 'Niña', 'N/A'];
const SUGERENCIAS = ['Chaqueta', 'Pantalón', 'Polera', 'Polerón', 'Zapatos', 'Zapatillas', 'Ropa interior', 'Calcetines', 'Frazadas', 'Sábanas', 'Pañales', 'Leche infantil', 'Alimentos no perecibles', 'Útiles de aseo', 'Útiles escolares', 'Colchón'];
const newItem = () => ({ id: 'tmp' + Date.now() + Math.random().toString(36).slice(2, 6), tipo: '', talla: '', genero: 'Hombre', cantidad: '1' });

// Modal para crear o ampliar una solicitud agrupando prendas e insumos por familia
function AidFormModal({ me, aid, preset, onClose }) {
  const toast = useToast();
  const [familia, setFamilia] = useState(preset?.familia || '');
  const [contacto, setContacto] = useState(preset?.contacto || '');
  const [items, setItems] = useState([newItem()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Comparamos sin distinguir mayúsculas para detectar si la familia ya existe y evitar duplicados
  const existente = aid.find((f) => f.familia.trim().toLowerCase() === familia.trim().toLowerCase());
  const upd = (id, k, v) => setItems((p) => p.map((n) => (n.id === id ? { ...n, [k]: v } : n)));

  // Valida los campos, guarda los artículos en Firestore y genera aviso para los usuarios de la app
  const submit = async (e) => {
    e.preventDefault();
    if (!familia.trim() || !contacto.trim()) return setError('Completa el nombre de familia y el contacto.');
    const validas = items.filter((n) => n.tipo.trim() && String(n.cantidad).trim() && Number(n.cantidad) > 0);
    if (validas.length === 0) return setError('Debes agregar al menos una prenda o insumo con su tipo y cantidad.');
    setError('');
    setSaving(true);
    const stamp = Date.now();
    const payload = validas.map((n, i) => ({
      id: 'n' + stamp + i,
      tipo: n.tipo.trim(),
      talla: n.talla.trim() || 'N/A',
      genero: n.genero,
      cantidad: String(n.cantidad).trim(),
      estado: 'abierta',
    }));
    try {
      await mutate((s) => {
        const ex = s.aid.find((f) => f.familia.trim().toLowerCase() === familia.trim().toLowerCase());
        // Si la familia ya estaba creada, conservamos su contacto original si tiene y sumamos los nuevos ítems
        if (ex) {
          s.aid = s.aid.map((f) => (f.id === ex.id ? { ...f, contacto: f.contacto || contacto.trim(), necesidades: [...(f.necesidades || []), ...payload] } : f));
        } else {
          s.aid = [...s.aid, { id: 'a' + stamp, familia: familia.trim(), contacto: contacto.trim(), necesidades: payload }];
        }
        s.notifications = [{ id: 'n' + stamp, text: `Nueva solicitud de ayuda: ${familia.trim()} necesita ${payload.length} artículo(s).`, forAdmin: false }, ...s.notifications];
        return s;
      }, { actor: me.nombre, action: existente ? 'Añadió artículos a familia' : 'Publicó solicitud de ayuda', target: `${familia.trim()} · ${payload.length} artículo(s)` });
      toast(existente ? `Se añadieron ${payload.length} artículo(s) a ${familia.trim()}` : 'Solicitud de ayuda publicada en la app');
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  // El formulario usa datalist nativo para sugerir artículos comunes y reutilizar nombres de familias
  return (
    <Modal wide icon={HandHeart} accent="var(--river)" title="Gestionar solicitud de ayuda"
      subtitle="Crea una solicitud agrupando todas las prendas o insumos que necesite una familia." onClose={onClose}
      footer={
        <>
          {error ? <div className="form-error" style={{ margin: 0, flex: 1 }}>{error}</div> : <div className="muted small" style={{ flex: 1 }}>{items.length} artículo(s) en esta solicitud</div>}
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button id="aid-form-submit" type="submit" form="aid-form" className="btn primary" disabled={saving}>
            <Check size={15} /> {saving ? 'Publicando…' : existente ? 'Añadir a la familia' : 'Publicar solicitud de ayuda'}
          </button>
        </>
      }>
      <form id="aid-form" onSubmit={submit}>
        <datalist id="aid-sugerencias">{SUGERENCIAS.map((s) => <option key={s} value={s} />)}</datalist>
        <datalist id="aid-familias">{aid.map((f) => <option key={f.id} value={f.familia} />)}</datalist>

        <div className="form-layout-2col">
          <div className="grid">
            <FormSection n="1" title="Datos de la familia">
              <div className="form-grid">
                <Field label="Familia o beneficiario" htmlFor="aid-familia"
                  hint={existente ? `✔ Familia ya registrada: los artículos se añadirán a sus ${existente.necesidades?.length || 0} solicitudes actuales.` : aid.length ? 'Escribe un nombre nuevo o elige una familia existente para añadirle artículos.' : null}>
                  <div className="search" style={{ width: '100%' }}>
                    <Users size={15} />
                    <input id="aid-familia" list="aid-familias" autoFocus={!preset} placeholder="Ej: Familia Rodríguez (Incendio Las Ánimas)" value={familia} onChange={(e) => setFamilia(e.target.value)} />
                  </div>
                </Field>
                <Field label="Dónde donar (contacto o dirección)" htmlFor="aid-contacto">
                  <div className="search" style={{ width: '100%' }}>
                    <Phone size={15} />
                    <input id="aid-contacto" placeholder="Ej: Sede vecinal X / +56 9 1234 5678" value={contacto} onChange={(e) => setContacto(e.target.value)} />
                  </div>
                </Field>
              </div>
            </FormSection>
          </div>

          <div className="grid">
            <FormSection n="2" title="Prendas / insumos solicitados" desc="Añade un artículo por cada integrante o necesidad distinta (tipo, talla, género y cantidad).">
              {items.map((it, i) => (
                <div key={it.id} className="item-card">
                  <div className="item-card-head">
                    <b><Shirt size={12} /> Ítem {i + 1}</b>
                    {items.length > 1 && (
                      <button type="button" className="btn icon ghost sm" title="Quitar artículo" onClick={() => setItems((p) => p.filter((n) => n.id !== it.id))}>
                        <Trash2 size={15} style={{ color: 'var(--danger)' }} />
                      </button>
                    )}
                  </div>
                  <div className="form-grid g3">
                    <Field label="Tipo" htmlFor={`aid-tipo-${i}`} style={{ gridColumn: 'span 1' }}>
                      <input id={`aid-tipo-${i}`} list="aid-sugerencias" className="input" placeholder="Ej: Chaqueta" value={it.tipo} onChange={(e) => upd(it.id, 'tipo', e.target.value)} />
                    </Field>
                    <Field label="Talla" htmlFor={`aid-talla-${i}`} optional>
                      <input id={`aid-talla-${i}`} className="input" placeholder="Ej: M, 40, 8 años" value={it.talla} onChange={(e) => upd(it.id, 'talla', e.target.value)} />
                    </Field>
                    <Field label="Cantidad" htmlFor={`aid-cant-${i}`}>
                      <input id={`aid-cant-${i}`} type="number" min="1" className="input" placeholder="Ej: 2" value={it.cantidad} onChange={(e) => upd(it.id, 'cantidad', e.target.value)} />
                    </Field>
                  </div>
                  <Field label="Género">
                    <Chips value={it.genero} onChange={(v) => upd(it.id, 'genero', v)} options={GENEROS.map((g) => ({ value: g, label: g, color: 'var(--river)' }))} />
                  </Field>
                </div>
              ))}
              <button id="aid-add-item" type="button" className="add-dashed" onClick={() => setItems((p) => [...p, newItem()])}>
                <Plus size={15} /> Añadir otro artículo
              </button>
            </FormSection>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export default function Aid({ state, me, query }) {
  const toast = useToast();
  const { aid, users } = state;
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('todas');
  const [selId, setSelId] = useState(null);

  // Aplanamos las necesidades de todas las familias para sacar las métricas globales de cobertura
  const needs = aid.flatMap(f => f.necesidades?.map(n => ({ ...n, famId: f.id, famName: f.familia, contacto: f.contacto })) || []);
  const cubiertas = needs.filter(n => n.estado === 'cubierta').length;
  const total = needs.length;
  const metrics = {
    familias: aid.length,
    needs: total,
    cubiertas,
    pendientes: total - cubiertas,
    pct: pct(cubiertas, total)
  };

  // Filtra por texto y separa familias con artículos pendientes de las ya completadas
  const search = (q || query || '').toLowerCase();
  const list = useMemo(() => {
    return aid.filter(f => {
      if (search && !f.familia.toLowerCase().includes(search) && !(f.contacto || '').toLowerCase().includes(search)) return false;
      const fNeeds = f.necesidades || [];
      const hasAbiertas = fNeeds.some(n => n.estado !== 'cubierta');
      if (tab === 'abiertas' && !hasAbiertas) return false;
      if (tab === 'cubiertas' && hasAbiertas) return false;
      return true;
    });
  }, [aid, search, tab]);

  const sel = aid.find(f => f.id === selId);

  // Marca un artículo específico como cubierto y deja registro en la bitácora de auditoría
  const cubrir = async (f, n) => {
    try {
      await mutate(s => {
        const fam = s.aid.find(x => x.id === f.id);
        if (fam) {
          const need = fam.necesidades.find(x => x.id === n.id);
          if (need) need.estado = 'cubierta';
        }
        return s;
      }, { actor: me.nombre, action: 'Marcó artículo como cubierto', target: `${n.tipo} para ${f.familia}` });
      toast('Artículo marcado como cubierto');
    } catch (e) { toast(e.message, 'err'); }
  };

  // Permite reabrir un artículo si se marcó por error o si aún falta reunir la cantidad
  const reabrir = async (f, n) => {
    try {
      await mutate(s => {
        const fam = s.aid.find(x => x.id === f.id);
        if (fam) {
          const need = fam.necesidades.find(x => x.id === n.id);
          if (need) need.estado = 'abierta';
        }
        return s;
      }, { actor: me.nombre, action: 'Reabrió necesidad', target: `${n.tipo} para ${f.familia}` });
      toast('Artículo reabierto');
    } catch (e) { toast(e.message, 'err'); }
  };

  const [form, setForm] = useState(null); // null o { preset } al añadir artículos a una familia existente

  // Elimina la ficha completa de la familia junto con todas sus necesidades
  const removeFamily = async (f) => {
    try {
      await mutate((s) => { s.aid = s.aid.filter((x) => x.id !== f.id); return s; },
        { actor: me.nombre, action: 'Eliminó solicitud de ayuda', target: f.familia });
      toast('Solicitud eliminada');
      setSelId(null);
    } catch (e) { toast(e.message, 'err'); }
  };

  // Quita un ítem puntual sin afectar el resto de la solicitud de la familia
  const removeNeed = async (f, n) => {
    try {
      await mutate((s) => {
        s.aid = s.aid.map((x) => (x.id === f.id ? { ...x, necesidades: (x.necesidades || []).filter((y) => y.id !== n.id) } : x));
        return s;
      }, { actor: me.nombre, action: 'Quitó artículo', target: `${n.tipo} de ${f.familia}` });
      toast('Artículo quitado');
    } catch (e) { toast(e.message, 'err'); }
  };

  // La vista muestra KPIs de cobertura, tabla filtrable por familia y un panel lateral para gestionar ítems
  return (
    <div className="page">
      <PageHead eyebrow="Módulo 4 · Acopio" icon={HandHeart} title="Gestión de" accent="ayuda"
        desc="Coordina la recolección de artículos para familias afectadas.">
        <button id="aid-new" className="btn primary" onClick={() => setForm({})}><Plus size={16} /> Nueva solicitud de ayuda</button>
      </PageHead>

      <div className="grid g-4">
        <Kpi icon={Building2} label="Familias afectadas" value={metrics.familias} accent="#ff6a3d" delay={0} />
        <Kpi icon={PackageOpen} label="Artículos solicitados" value={metrics.needs} accent="#a78bfa" delay={60} />
        <Kpi icon={CircleCheck} label="Artículos cubiertos" value={metrics.cubiertas} accent="#34d399" delay={120} foot={`${metrics.pendientes} pendientes`} />
        <Kpi icon={Heart} label="Tasa de cobertura" value={metrics.pct} suffix="%" accent="#3d8bff" delay={180} />
      </div>

      <div className="card flush mt">
        <div className="row wrap between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)' }}>
          <Seg id="aid-tabs" value={tab} onChange={setTab} options={[
            { value: 'todas', label: 'Todas las familias', n: aid.length },
            { value: 'abiertas', label: 'Con necesidades' },
            { value: 'cubiertas', label: '100% cubiertas' }
          ]} />
          <div className="search">
            <Search size={15} />
            <input placeholder="Buscar familia…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>

        {list.length === 0 ? (
          <Empty icon={Package} title="No hay registros" text="No hay campañas de acopio con los filtros actuales." />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Familia</th><th>Punto de contacto</th><th>Necesidades</th><th>Progreso</th></tr></thead>
              <tbody>
                {list.map(f => {
                  const ns = f.necesidades || [];
                  const cub = ns.filter(n => n.estado === 'cubierta').length;
                  const p = pct(cub, ns.length);
                  return (
                    <tr key={f.id} className="clickable" onClick={() => setSelId(f.id)}>
                      <td><b>{f.familia}</b></td>
                      <td className="dim">{f.contacto || '—'}</td>
                      <td>{ns.length} artículo(s)</td>
                      <td style={{ minWidth: 160 }}>
                        <div className="row between small" style={{ marginBottom: 4 }}>
                          <span>{cub} / {ns.length} cubiertos</span>
                          <b>{p}%</b>
                        </div>
                        <div className="bar"><span style={{ width: `${p}%`, '--fill': p === 100 ? 'var(--success)' : 'var(--grad-river)' }} /></div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {sel && (
        <Drawer title={sel.familia} subtitle={sel.contacto} onClose={() => setSelId(null)}
          footer={
            <>
              <button className="btn sm danger" onClick={() => { if (confirm(`¿Eliminar la solicitud de ${sel.familia}?`)) removeFamily(sel); }}><Trash2 size={14} /> Eliminar</button>
              <div style={{ flex: 1 }} />
              <button id="aid-add-to-family" className="btn primary" onClick={() => { setForm({ preset: sel }); setSelId(null); }}><Plus size={15} /> Añadir artículos</button>
            </>
          }>
          <div className="section-label">Artículos solicitados</div>
          {(!sel.necesidades || sel.necesidades.length === 0) && <div className="muted small">No hay artículos específicos.</div>}
          
          <div className="grid">
            {(sel.necesidades || []).map(n => {
              const est = NEED_ESTADOS[n.estado] || NEED_ESTADOS.abierta;
              return (
                <div key={n.id} className="need" style={{ padding: 14 }}>
                  <div className="q">{n.cantidad}x</div>
                  <div style={{ flex: 1 }}>
                    <b style={{ display: 'block' }}>{n.tipo}</b>
                    <span className="muted small">{n.genero} · Talla {n.talla}</span>
                  </div>
                  <Badge color={est.color} dot={false}>{est.label}</Badge>
                  {n.estado !== 'cubierta' ? (
                    <button className="btn sm success" onClick={() => cubrir(sel, n)}><Check size={14} /> Cubrir</button>
                  ) : (
                    <button className="btn sm" onClick={() => reabrir(sel, n)}>Reabrir</button>
                  )}
                  <button className="btn sm icon ghost" title="Quitar artículo" onClick={() => { if (confirm(`¿Quitar "${n.tipo}"?`)) removeNeed(sel, n); }}><X size={14} /></button>
                </div>
              );
            })}
          </div>
          
          {sel.recibidas > 0 && (
            <div className="note mt" style={{ '--c': 'var(--ember)' }}>
              <Heart size={16} />
              <span>Esta familia ha recibido <b>{sel.recibidas} compromisos de donación</b> general desde la app móvil. Contactar para coordinar entrega.</span>
            </div>
          )}
        </Drawer>
      )}

      {form && <AidFormModal me={me} aid={aid} preset={form.preset} onClose={() => setForm(null)} />}
    </div>
  );
}
