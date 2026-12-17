// Módulo de gestión y moderación de reportes ciudadanos en el panel web.
// Permite crear reportes oficiales, revisar evidencia en el drawer lateral, aplicar sanciones
// a cuentas maliciosas, restaurar reportes desmentidos y archivar emergencias expiradas (> 3h).

// Distancia en metros entre dos coordenadas GPS usando la fórmula de Haversine
function getDistMeters(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 999999;
  const R = 6371000;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

import { useMemo, useState } from 'react';
import {
  Siren, Check, Archive, RotateCcw, Trash2, MapPin, ThumbsUp, Clock, Image as ImageIcon, Search, Download, CircleCheck, Plus,
  Ghost, Camera, ShieldAlert, Crown
} from 'lucide-react';
import { PageHead, Badge, Drawer, Seg, Empty, useToast, Modal } from '../components/ui';
import { Chips, PhotoInput, LocationPicker, FormSection, Field } from '../components/forms';
import LiveMap from '../components/LiveMap';
import { mutate } from '../store';
import { TIPOS, tipoInfo, REPORT_ESTADOS, reportDate, fmtDateTime, timeAgo, isWebImage, downloadCSV, fmtDate, isReportRecent, isMasterAdmin } from '../utils';

// Estado inicial del modal. Un reporte ingresado desde el panel nace validado al tiro.
const EMPTY_REPORT = { tipo: 'inundacion', tipoOtro: '', desc: '', foto: null, point: null, estado: 'validado' };

// Modal para publicar una emergencia directo desde el backoffice (mismos campos que ReportScreen de la app)
function NewReportModal({ me, onClose }) {
  const toast = useToast();
  const [f, setF] = useState(EMPTY_REPORT);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const t = tipoInfo(f.tipo);

  // Valida los datos mínimos, guarda el reporte en appState y dispara notificación comunitaria si queda validado
  const submit = async (e) => {
    e.preventDefault();
    if (f.tipo === 'otro' && !f.tipoOtro.trim()) return setError('Escribe el tipo de riesgo.');
    if (!f.desc.trim()) return setError('Describe el riesgo antes de enviar.');
    if (!f.point) return setError('Falta seleccionar la ubicación en el mapa.');
    setError('');
    setSaving(true);
    try {
      const now = Date.now();
      const rep = {
        id: 'r' + now,
        tipo: f.tipo,
        tipoOtro: f.tipo === 'otro' ? f.tipoOtro.trim() : null,
        desc: f.desc.trim(),
        lat: f.point.lat,
        lng: f.point.lng,
        foto: f.foto || null,
        estado: f.estado,
        fecha: new Date(now).toISOString().split('T')[0],
        ts: now,
        confirmaciones: [],
        likes: [],
        dislikes: [],
        autor: me.nombre,
        userId: me.id,
        origen: 'backoffice',
      };
      await mutate((s) => {
        s.reports = [...s.reports, rep];
        if (f.estado === 'validado') {
          s.notifications = [{ id: 'n' + now, text: `¡Alerta! Nueva emergencia de ${(rep.tipoOtro || t.label).toLowerCase()} validada en el mapa.`, forAdmin: false }, ...s.notifications];
        }
        return s;
      }, { actor: me.nombre, action: 'Ingresó reporte desde el panel', target: `${rep.tipoOtro || t.label} · ${rep.desc.slice(0, 40)}` });
      toast('Reporte publicado en el mapa de la app');
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal wide icon={Siren} accent={t.color} title="Reportar un riesgo" subtitle="Sube evidencia de una inundación, incendio u otro riesgo urbano." onClose={onClose}
      footer={
        <>
          {error ? <div className="form-error" style={{ margin: 0, flex: 1 }}>{error}</div> : <div style={{ flex: 1 }} className="muted small">Los campos con mapa y descripción son obligatorios.</div>}
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar reporte</button>
          <button id="rep-new-submit" type="submit" form="rep-new-form" className="btn primary" disabled={saving}>
            <Check size={15} /> {saving ? 'Enviando…' : 'Enviar reporte'}
          </button>
        </>
      }>
      <form id="rep-new-form" onSubmit={submit}>
        <div className="form-layout-3col">
          <div className="grid">
            <FormSection n="1" title="Tipo de riesgo" desc="Selecciona la categoría que mejor describe la emergencia.">
              <Chips id="rep-new-tipo" value={f.tipo} onChange={(v) => set('tipo', v)}
                options={Object.entries(TIPOS).map(([k, x]) => ({ value: k, label: x.label, icon: x.icon, color: x.color }))} />
              {f.tipo === 'otro' && (
                <input id="rep-new-otro" className="input" autoFocus placeholder="Escribe el tipo de riesgo…" value={f.tipoOtro} onChange={(e) => set('tipoOtro', e.target.value)} />
              )}
            </FormSection>
          </div>

          <div className="grid">
            <FormSection n="2" title="Descripción y evidencia">
              <Field label="Descripción" htmlFor="rep-new-desc">
                <textarea id="rep-new-desc" className="textarea" style={{ minHeight: 90 }} placeholder="Describe lo que está ocurriendo" value={f.desc} onChange={(e) => set('desc', e.target.value)} />
              </Field>
              <Field label="Evidencia fotográfica" optional>
                <PhotoInput id="rep-new-foto" value={f.foto} onChange={(v) => set('foto', v)} label="Adjuntar foto" height={90} />
              </Field>
            </FormSection>
          </div>

          <div className="grid">
            <FormSection n="3" title="Ubicación" desc="Busca la calle, usa tu ubicación o haz clic en el mapa.">
              <LocationPicker value={f.point} onChange={(p) => set('point', p)} accent={t.color} height={200} />
            </FormSection>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// Hook con todas las acciones de moderación sobre reportes para reutilizarlo en Reports, Overview y MapView
export function useReportActions(me) {
  const toast = useToast();
  // Cambia el estado del reporte (validado, rechazado, cerrado o pendiente) y registra la acción en auditoría
  const setEstado = async (r, estado) => {
    const verbs = { validado: 'Validó reporte', rechazado: 'Rechazó reporte', cerrado: 'Cerró reporte', pendiente: 'Reabrió reporte' };
    try {
      await mutate(
        (s) => {
          s.reports = s.reports.map((x) => (x.id === r.id ? { ...x, estado } : x));
          if (estado === 'validado') s.notifications = [{ id: 'n' + Date.now(), text: `¡Alerta! Nueva emergencia de ${tipoInfo(r.tipo).label.toLowerCase()} validada en el mapa.`, forAdmin: false }, ...s.notifications];
          return s;
        },
        { actor: me.nombre, action: verbs[estado], target: `${tipoInfo(r.tipo).label} · ${r.desc?.slice(0, 40) || r.id}` }
      );
      toast({ validado: 'Reporte validado y visible en la app', rechazado: 'Reporte rechazado y oculto', cerrado: 'Emergencia cerrada', pendiente: 'Reporte devuelto a pendiente' }[estado]);
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };
  // Elimina el reporte de forma definitiva del arreglo compartido en Firestore
  const remove = async (r) => {
    try {
      await mutate((s) => { s.reports = s.reports.filter((x) => x.id !== r.id); return s; },
        { actor: me.nombre, action: 'Eliminó reporte', target: `${tipoInfo(r.tipo).label} · ${r.id}` });
      toast('Reporte eliminado');
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };
  // Oculta en silencio los reportes actuales y futuros de un usuario spam sin avisarle en su app
  const shadowbanUser = async (r) => {
    try {
      let isBlocked = false;
      await mutate(
        (s) => {
          const author = (s.users || []).find((u) => u.id === r.userId || (u.email && u.email === r.autorEmail));
          if (r.isOfficial || isMasterAdmin(author)) {
            isBlocked = true;
            return s; // Protegemos siempre la cuenta de administrador ante sanciones accidentales
          }
          s.reports = s.reports.map((x) => 
            x.id === r.id 
              ? { ...x, estado: 'rechazado', isShadowbanned: true, motivoDescarte: 'Contenido malicioso / troll' } 
              : (x.userId && x.userId === r.userId ? { ...x, isShadowbanned: true } : x)
          );
          if (r.userId) {
            s.users = s.users.map((u) => u.id === r.userId ? { ...u, shadowbanned: true, reputacion: 0 } : u);
          }
          return s;
        },
        { actor: me.nombre, action: 'Aplicó Shadowban al autor', target: `${tipoInfo(r.tipo).label} – ${r.id}` }
      );
      if (isBlocked) {
        toast('Acción bloqueada: Las cuentas de Administrador son inmunes a Shadowban y sanciones.', 'err');
      } else {
        toast('Usuario enviado a Shadowban. Sus reportes ahora son invisibles para la comunidad.');
      }
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // Suspende la cuenta del autor para bloquearle el formulario de reportes en la app móvil
  const suspendUser = async (r, reason) => {
    try {
      let isBlocked = false;
      await mutate(
        (s) => {
          const author = (s.users || []).find((u) => u.id === r.userId || (u.email && u.email === r.autorEmail));
          if (r.isOfficial || isMasterAdmin(author)) {
            isBlocked = true;
            return s; // Misma protección de inmunidad para cuentas administradoras
          }
          s.reports = s.reports.map((x) => x.id === r.id ? { ...x, estado: 'rechazado', motivoDescarte: reason || 'Sanción por reporte malicioso' } : x);
          if (r.userId) {
            s.users = s.users.map((u) => u.id === r.userId ? { ...u, estado: 'suspendido', revokeReason: reason || 'Sanción por reporte malicioso' } : u);
          }
          return s;
        },
        { actor: me.nombre, action: 'Suspendió usuario por spam', target: r.autor || r.userId || r.id }
      );
      if (isBlocked) {
        toast('Acción bloqueada: No se puede suspender una cuenta de Administrador.', 'err');
      } else {
        toast('Cuenta de usuario suspendida.');
      }
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // Devuelve a activo un reporte que quedó oculto automáticamente tras acumular 3 dislikes vecinales
  const restoreReport = async (r) => {
    try {
      await mutate(
        (s) => {
          s.reports = s.reports.map((x) => x.id === r.id ? { ...x, estado: 'validado', dislikes: [], likes: x.likes || [], restauradoAdmin: true } : x);
          s.notifications = [{ id: 'n' + Date.now(), text: `Reporte de ${tipoInfo(r.tipo).label.toLowerCase()} restaurado y validado oficialmente en el mapa.`, forAdmin: false }, ...s.notifications];
          return s;
        },
        { actor: me.nombre, action: 'Restauró reporte desmentido', target: `${tipoInfo(r.tipo).label} – ${r.id}` }
      );
      toast('Reporte restaurado a Activo en el mapa comunitario.');
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // Cierra en lote los reportes validados que ya superaron la ventana activa de 3 horas
  const archiveExpired = async () => {
    try {
      let count = 0;
      await mutate(
        (s) => {
          s.reports = (s.reports || []).map((x) => {
            if (x.estado === 'validado' && !isReportRecent(x)) {
              count++;
              return { ...x, estado: 'cerrado', motivoCierre: 'Expiración automática (> 3 horas)' };
            }
            return x;
          });
          return s;
        },
        { actor: me.nombre, action: 'Archivó reportes expirados (> 3h)', target: 'Módulo de Operaciones' }
      );
      toast(count > 0 ? `Se archivaron ${count} reporte(s) expirados` : 'No habían reportes expirados pendientes');
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  return { setEstado, remove, shadowbanUser, suspendUser, restoreReport, archiveExpired };
}

// Panel lateral con el detalle completo del reporte, evidencia fotográfica, mapa y botones de moderación
export function ReportDrawer({ r, onClose, actions }) {
  const [showTrollModal, setShowTrollModal] = useState(false);
  const t = tipoInfo(r.tipo);
  const est = REPORT_ESTADOS[r.estado] || REPORT_ESTADOS.pendiente;
  const Icon = t.icon;
  const d = reportDate(r);
  const { setEstado, remove } = actions;
  const confs = (r.likes || r.confirmaciones || []).length;
  // Verificamos si el autor es administrador oficial para mostrar la insignia de inmunidad en el encabezado
  const isProtectedAdminAuthor = Boolean(r.isOfficial || (r.autorEmail && (r.autorEmail.toLowerCase() === 'admin@valdivia.cl' || MASTER_ADMIN_EMAILS.includes(r.autorEmail.toLowerCase()))) || (r.userId && ['u_admin'].includes(r.userId)));

  // En el mapa previo forzamos estado validado para mostrar siempre el pin aunque esté cerrado o rechazado.
  // También distinguimos fotos web ya hidratadas, tokens cloudphoto pendientes y rutas locales antiguas,
  // y habilitamos el modal secundario para elegir entre shadowban o suspensión de cuenta.
  return (
    <Drawer
      title={r.tipo === 'otro' && r.tipoOtro ? r.tipoOtro : t.label}
      subtitle={`ID ${r.id} · ${fmtDateTime(d)}`}
      onClose={onClose}
      headExtra={
        <div style={{ marginBottom: 12 }}>
          <div className="rep-type" style={{ '--c': t.color, marginBottom: 8 }}>
            <div className="ic"><Icon size={20} /></div>
            {r.estado === 'validado' && !isReportRecent(r) ? (
                    <Badge color="var(--warning)">Expirado (&gt; 3h)</Badge>
                  ) : r.estado === 'validado' ? (
                    <Badge color="var(--success)">Activo (&lt; 3h)</Badge>
                  ) : (
                    <Badge color={est.color}>{est.label}</Badge>
                  )}
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {isProtectedAdminAuthor && (
              <span className="badge" style={{ backgroundColor: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)', gap: 4, display: 'inline-flex', alignItems: 'center', fontWeight: '700' }}>
                <Crown size={12} /> Reporte Oficial / Admin (Inmune)
              </span>
            )}
            {(r.photoSource === 'camera' || r.fotoSource === 'camera') && (
              <span className="badge" style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)', gap: 4, display: 'inline-flex', alignItems: 'center' }}>
                <Camera size={12} /> Cámara en vivo
              </span>
            )}
            {(r.photoSource === 'gallery' || r.fotoSource === 'gallery') && (
              <span className="badge" style={{ backgroundColor: 'rgba(107,114,128,0.12)', color: '#9ca3af', border: '1px solid rgba(107,114,128,0.3)', gap: 4, display: 'inline-flex', alignItems: 'center' }}>
                <ImageIcon size={12} /> Galería
              </span>
            )}
            {r.isShadowbanned && (
              <span className="badge" style={{ backgroundColor: 'rgba(239,68,68,0.12)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', gap: 4, display: 'inline-flex', alignItems: 'center' }}>
                <Ghost size={12} /> Shadowbanned (Invisible a vecinos)
              </span>
            )}
            {r.estado === 'desmentido' && (
              <span className="badge" style={{ backgroundColor: 'rgba(245,158,11,0.12)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.3)', gap: 4, display: 'inline-flex', alignItems: 'center' }}>
                ⚠️ Oculto por comunidad (3 votos falso)
              </span>
            )}
          </div>
        </div>
      }
      footer={
        <>
          <button className="btn danger sm" onClick={() => { if (confirm('¿Eliminar este reporte definitivamente?')) { remove(r); onClose(); } }}><Trash2 size={14} /></button>
          <button className="btn danger ghost sm" onClick={() => setShowTrollModal(true)} title="Sancionar usuario troll o spammer" style={{ marginLeft: 6 }}>
            <ShieldAlert size={14} /> Sancionar / Troll
          </button>
          <div style={{ flex: 1 }} />
          {r.estado === 'desmentido' && (
            <button className="btn success" onClick={() => { actions.restoreReport(r); onClose(); }}>
              <RotateCcw size={15} /> Restaurar a Activo
            </button>
          )}
          {r.estado === 'validado' && <button id="rep-close" className="btn success" onClick={() => setEstado(r, 'cerrado')}><Archive size={15} /> Cerrar emergencia</button>}
          {(r.estado === 'rechazado' || r.estado === 'cerrado') && <button className="btn" onClick={() => setEstado(r, 'validado')}><RotateCcw size={15} /> Reabrir</button>}
        </>
      }
    >
      <p style={{ fontSize: 15, lineHeight: 1.6 }}>{r.desc || <span className="muted">Sin descripción</span>}</p>

      <div className="grid g-2 mt" style={{ gap: 12 }}>
        <div className="need" style={{ marginTop: 0 }}><ThumbsUp size={16} style={{ color: 'var(--ember)' }} /><div><b>{confs}</b><div className="muted small">confirmaciones de vecinos</div></div></div>
        <div className="need" style={{ marginTop: 0 }}><Clock size={16} style={{ color: 'var(--river-2)' }} /><div><b>{timeAgo(d)}</b><div className="muted small">{fmtDate(d)}</div></div></div>
      </div>

      {r.resolvePhoto && r.estado === 'validado' && (
        <div className="note mt" style={{ '--c': 'var(--success)' }}>
          <CircleCheck size={16} />
          <span><b>Un ciudadano indicó que esta emergencia ya fue resuelta</b> y adjuntó evidencia. Revisa y cierra el reporte si corresponde.</span>
        </div>
      )}

      <div className="section-label">Ubicación</div>
      <LiveMap reports={[{ ...r, estado: ['cerrado', 'rechazado', 'desmentido', 'resuelto', 'archivado'].includes(r.estado) ? 'validado' : r.estado }]} height={220} toggles={false} zoom={16} center={[r.lat, r.lng]} />
      <div className="muted small mono" style={{ marginTop: 8 }}><MapPin size={11} /> {r.lat?.toFixed(5)}, {r.lng?.toFixed(5)}</div>

      <div className="section-label">Evidencia fotográfica</div>
      {r.foto ? (isWebImage(r.foto) ? <img className="photo" src={r.foto} alt="Foto del reporte" /> : (
        typeof r.foto === 'string' && r.foto.startsWith('cloudphoto:') ? (
          <div className="photo-missing"><ImageIcon size={20} /> Descargando fotografía desde la nube…</div>
        ) : (
          <div className="photo-missing"><ImageIcon size={20} /> Reporte histórico previo a la sincronización en la nube (la foto original quedó solo en el dispositivo).</div>
        )
      )) : <div className="photo-missing"><ImageIcon size={20} /> Sin fotografía adjunta.</div>}

      {r.resolvePhoto && (
        <>
          <div className="section-label">Evidencia de resolución</div>
          {isWebImage(r.resolvePhoto) ? <img className="photo" src={r.resolvePhoto} alt="Evidencia de resolución" /> : (
            typeof r.resolvePhoto === 'string' && r.resolvePhoto.startsWith('cloudphoto:') ? (
              <div className="photo-missing"><ImageIcon size={20} /> Descargando evidencia desde la nube…</div>
            ) : (
              <div className="photo-missing"><ImageIcon size={20} /> Evidencia histórica previa a la sincronización en la nube.</div>
            )
          )}
        </>
      )}
      {showTrollModal && (
        <Modal
          icon={ShieldAlert}
          accent="var(--danger)"
          title="Sancionar reporte malicioso / troll"
          subtitle={`Aplica una medida disciplinaria al autor del reporte ${r.id}`}
          onClose={() => setShowTrollModal(false)}
          footer={
            <button type="button" className="btn ghost" onClick={() => setShowTrollModal(false)}>
              Cancelar
            </button>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p className="small muted">
              Selecciona el tipo de penalización para neutralizar el comportamiento indebido sin generar escalamiento:
            </p>
            
            <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Ghost size={16} color="var(--danger)" />
                <b style={{ color: 'var(--text)' }}>Opción 1: Aplicar Shadowban (Fantasma - Recomendado)</b>
              </div>
              <p className="small muted" style={{ margin: '4px 0 10px 0' }}>
                Rechaza este reporte y marca al autor como shadowbanned. El usuario creerá que sigue publicando normalmente, pero ningún vecino ni bombero verá sus futuros reportes. Neutraliza al troll sin alertarlo.
              </p>
              <button 
                type="button" 
                className="btn danger sm"
                onClick={() => { actions.shadowbanUser(r); setShowTrollModal(false); onClose(); }}
              >
                <Ghost size={14} /> Aplicar Shadowban y Rechazar Reporte
              </button>
            </div>

            <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <ShieldAlert size={16} color="var(--ember)" />
                <b style={{ color: 'var(--text)' }}>Opción 2: Suspender Cuenta de Usuario</b>
              </div>
              <p className="small muted" style={{ margin: '4px 0 10px 0' }}>
                Cambia el estado de la cuenta a 'suspendido' y bloquea el formulario de reportar en la app móvil del usuario, mostrándole una advertencia formal.
              </p>
              <button 
                type="button" 
                className="btn warning sm"
                onClick={() => { actions.suspendUser(r, 'Emisión reiterada de reportes maliciosos / falsos'); setShowTrollModal(false); onClose(); }}
              >
                <ShieldAlert size={14} /> Suspender Cuenta y Rechazar Reporte
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Drawer>
  );
}

// Pantalla principal de reportes con pestañas por estado, ventana de 3 horas y exportación CSV
export default function Reports({ state, me, query }) {
  const { reports } = state;
  const [estado, setEstado] = useState('validado');
  const [tipo, setTipo] = useState('all');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState(null);
  const actions = useReportActions(me);

  const search = (q || query || '').toLowerCase();
  // Separa los validados en activos (< 3h) y expirados (> 3h) según isReportRecent, y ordena del más nuevo al más antiguo
  const list = useMemo(
    () =>
      reports
        .filter((r) => {
          if (estado === 'validado') return r.estado === 'validado' && isReportRecent(r);
          if (estado === 'expirado') return r.estado === 'validado' && !isReportRecent(r);
          if (estado !== 'all' && r.estado !== estado) return false;
          if (tipo !== 'all' && r.tipo !== tipo) return false;
          return true;
        })
        .filter((r) => !search || `${r.desc} ${r.tipoOtro || ''} ${tipoInfo(r.tipo).label}`.toLowerCase().includes(search))
        .sort((a, b) => (reportDate(b)?.getTime() || 0) - (reportDate(a)?.getTime() || 0)),
    [reports, estado, tipo, search]
  );
  const sel = reports.find((r) => r.id === selId);
  const n = (e) => reports.filter((r) => r.estado === e).length;
  const activeRecentCount = reports.filter((r) => r.estado === 'validado' && isReportRecent(r)).length;
  const expiredCount = reports.filter((r) => r.estado === 'validado' && !isReportRecent(r)).length;

  const [showAdd, setShowAdd] = useState(false);

  // Muestra las pestañas de filtro, botón de archivo en lote (> 3h), exportación CSV y grilla de tarjetas
  return (
    <div className="page">
      <PageHead eyebrow="Módulo 3 · Operaciones" icon={Siren} title="Reportes de" accent="emergencia"
        desc="Supervisa, cierra o modera los reportes enviados por la comunidad. Los reportes activos en el mapa corresponden a las últimas 3 horas para evitar saturación.">
        {expiredCount > 0 && (
          <button className="btn sm warning" onClick={actions.archiveExpired} style={{ marginRight: 10 }}>
            <Clock size={14} /> Archivar expirados ({expiredCount})
          </button>
        )}
        <button className="btn primary" onClick={() => setShowAdd(true)} style={{ marginRight: 12 }}><Plus size={16} /> Nuevo Reporte</button>
        <button className="btn" onClick={() => downloadCSV('reportes_valdiviapp.csv', reports.map((r) => ({
          id: r.id, tipo: tipoInfo(r.tipo).label, detalle: r.tipoOtro || '', descripcion: r.desc, estado: r.estado, fecha: fmtDate(reportDate(r)),
          lat: r.lat, lng: r.lng, confirmaciones: (r.likes || r.confirmaciones || []).length,
        })))}><Download size={15} /> Exportar CSV</button>
      </PageHead>

      <div className="row wrap between" style={{ marginBottom: 18 }}>
        <Seg id="rep-estado" value={estado} onChange={setEstado} options={[
          { value: 'validado', label: 'Activos (< 3h)', n: activeRecentCount },
          { value: 'expirado', label: 'Expirados (> 3h)', n: expiredCount },
          { value: 'desmentido', label: 'Desmentidos', n: n('desmentido') },
          { value: 'cerrado', label: 'Cerrados', n: n('cerrado') },
          { value: 'rechazado', label: 'Rechazados', n: n('rechazado') },
          { value: 'all', label: 'Todos', n: reports.length },
        ]} />
        <div className="row">
          <select id="rep-tipo" className="select" style={{ width: 190 }} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="all">Todos los tipos</option>
            {Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
          </select>
          <div className="search"><Search size={15} /><input id="rep-search" placeholder="Buscar en descripción…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="card"><Empty icon={CircleCheck} title="Sin reportes" text="No hay reportes con este filtro." /></div>
      ) : (
        <div className="rep-grid">
          {list.map((r, i) => {
            const t = tipoInfo(r.tipo);
            const est = REPORT_ESTADOS[r.estado] || REPORT_ESTADOS.pendiente;
            const Icon = t.icon;
            return (
              <article key={r.id} className="card rep-card" style={{ '--c': t.color, animationDelay: `${Math.min(i, 12) * 40}ms` }} onClick={() => setSelId(r.id)}>
                <div className="row between">
                  <div className="rep-type">
                    <div className="ic"><Icon size={19} /></div>
                    <div>
                      <b>{r.tipo === 'otro' && r.tipoOtro ? r.tipoOtro : t.label}</b>
                      <div className="muted small">{timeAgo(reportDate(r))}</div>
                    </div>
                  </div>
                  <Badge color={est.color}>{est.label}</Badge>
                </div>
                <p className="rep-desc">{r.desc}</p>
                <div className="row between">
                  <div className="rep-meta" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <span><ThumbsUp size={12} /> {(r.likes || r.confirmaciones || []).length}</span>
                    {(r.photoSource === 'camera' || r.fotoSource === 'camera') && (
                      <span style={{ color: 'var(--success)', display: 'inline-flex', alignItems: 'center', gap: 3 }}><Camera size={12} /> En vivo</span>
                    )}
                    {(r.photoSource === 'gallery' || r.fotoSource === 'gallery') && (
                      <span className="muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><ImageIcon size={12} /> Galería</span>
                    )}
                    {r.isShadowbanned && (
                      <span style={{ color: 'var(--danger)', display: 'inline-flex', alignItems: 'center', gap: 3 }}><Ghost size={12} /> Shadowban</span>
                    )}
                    {r.resolvePhoto && r.estado === 'validado' && <span style={{ color: 'var(--success)' }}><CircleCheck size={12} /> Marcado resuelto</span>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {sel && <ReportDrawer r={sel} onClose={() => setSelId(null)} actions={actions} />}

      {showAdd && <NewReportModal me={me} onClose={() => setShowAdd(false)} />}
    </div>
  );
}

// Vista de mapa operativo a pantalla completa con barra lateral de emergencias activas (< 3h)
export function MapView({ state, me }) {
  const { reports, grifos, events } = state;
  const [selId, setSelId] = useState(null);
  const actions = useReportActions(me);
  const active = reports.filter((r) => r.estado === 'validado' && isReportRecent(r));
  const sel = reports.find((r) => r.id === selId);

  return (
    <div className="page">
      <PageHead eyebrow="Módulo 3 · Operaciones" icon={MapPin} title="Mapa" accent="operativo"
        desc="Vista táctica de Valdivia: emergencias activas, eventos preventivos y red de grifos. Haz clic en un marcador para gestionarlo." />
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1fr) 340px' }}>
        <div className="card" style={{ padding: 10 }}>
          <LiveMap reports={reports} grifos={grifos} events={events} height="calc(100vh - 290px)" onSelectReport={(r) => setSelId(r.id)}
            defaultLayers={{ reportes: true, grifos: true, eventos: true }} />
        </div>
        <div className="card" style={{ maxHeight: 'calc(100vh - 270px)', overflowY: 'auto' }}>
          <div className="card-title" style={{ marginBottom: 12 }}><Siren size={16} /> Emergencias en curso <span className="muted">({active.length})</span></div>
          {active.length === 0 && <div className="muted small">No hay emergencias activas.</div>}
          {active.map((r) => {
            const t = tipoInfo(r.tipo);
            const Icon = t.icon;
            return (
              <button key={r.id} className="need" style={{ width: '100%', textAlign: 'left', '--c': t.color }} onClick={() => setSelId(r.id)}>
                <div className="rep-type" style={{ '--c': t.color }}><div className="ic" style={{ width: 34, height: 34 }}><Icon size={16} /></div></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: 'block' }}>{r.tipo === 'otro' && r.tipoOtro ? r.tipoOtro : t.label}</b>
                  <span className="muted small" style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.desc}</span>
                </div>
                <Badge color={REPORT_ESTADOS[r.estado].color} dot>Activo</Badge>
              </button>
            );
          })}
        </div>
      </div>
      {sel && <ReportDrawer r={sel} onClose={() => setSelId(null)} actions={actions} />}
    </div>
  );
}
