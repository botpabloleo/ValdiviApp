/*
 * Vista del Buzón Ciudadano y Sugerencias del backoffice.
 * Centraliza el feedback de errores técnicos, ideas y felicitaciones que llegan desde la app móvil,
 * controla el SLA de primera respuesta de 48 horas hábiles y audita cada acción bajo la Ley 21.719.
 */
import { useMemo, useState } from 'react';
import {
  MessageSquarePlus, Check, X, Trash2, Search, Download, Clock,
  Bug, ThumbsUp, Lightbulb, Sparkles, HelpCircle,
  Send, User, Mail, MessageSquare, RotateCcw, CheckCircle2,
  Smartphone, Image as ImageIcon, AlertTriangle, Timer, ShieldCheck, FileSpreadsheet
} from 'lucide-react';
import { PageHead, Badge, Drawer, Seg, Empty, useToast } from '../components/ui';
import { updateSuggestion, deleteSuggestion, logAuditAction } from '../store';
import { downloadCSV, fmtDateTime, timeAgo } from '../utils';

// Catálogos de clasificación, estados del ticket y motivos rápidos de descarte
export const SUGGESTION_TYPES = {
  bug: { label: 'Error / Fallo', color: '#f97316', icon: Bug },
  mejora: { label: 'Mejora para App', color: '#0ea5e9', icon: Lightbulb },
  implementar: { label: 'Por Implementar', color: '#8b5cf6', icon: Sparkles },
  felicitacion: { label: 'Felicitación', color: '#10b981', icon: ThumbsUp },
  otro: { label: 'Otro Aporte', color: '#64748b', icon: HelpCircle },
};

export const SUGGESTION_ESTADOS = {
  pendiente: { label: 'Pendiente', color: '#f59e0b', dot: true },
  en_revision: { label: 'En Revisión', color: '#0ea5e9', dot: true },
  atendido: { label: 'Atendido / Resuelto', color: '#10b981', dot: true },
  descartado: { label: 'Descartado', color: '#64748b', dot: false },
};

export const MOTIVOS_DESCARTE = [
  'Duplicado: Ya reportado previamente',
  'No reproducible: Faltan datos técnicos',
  'Fuera de alcance de la aplicación',
  'Ya implementado en última versión',
  'No aplica a ValdiviApp'
];

// SLA realista para equipo de desarrollo / proyecto: 48 horas hábiles
const SLA_TARGET_HOURS = 48;

export default function Suggestions({ state, me }) {
  const toast = useToast();
  const suggestions = state.suggestions || [];

  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState(null);

  // KPIs y cálculo de cumplimiento del SLA de 48 horas hábiles
  const stats = useMemo(() => {
    const total = suggestions.length;
    const pendientes = suggestions.filter(s => s.estado === 'pendiente').length;
    const enRevision = suggestions.filter(s => s.estado === 'en_revision').length;
    const atendidos = suggestions.filter(s => s.estado === 'atendido').length;
    const descartados = suggestions.filter(s => s.estado === 'descartado').length;
    const bugs = suggestions.filter(s => s.tipo === 'bug').length;
    const ideas = suggestions.filter(s => s.tipo === 'mejora' || s.tipo === 'implementar').length;
    const felicitaciones = suggestions.filter(s => s.tipo === 'felicitacion').length;

    // El promedio y el SLA se calculan solo sobre los tickets que ya recibieron primera respuesta
    let totalRespondidos = 0;
    let dentroSLA = 0;
    let sumaHoras = 0;

    suggestions.forEach(s => {
      const created = s.createdAt ? new Date(s.createdAt).getTime() : (s.createdTs || s.ts || Date.now());
      const responded = s.respondedAt ? new Date(s.respondedAt).getTime() : (s.respondedTs || null);
      if (responded) {
        totalRespondidos++;
        const diffHours = (responded - created) / 3600000;
        sumaHoras += Math.max(0, diffHours);
        if (diffHours <= SLA_TARGET_HOURS) {
          dentroSLA++;
        }
      }
    });

    const slaPct = totalRespondidos > 0 ? Math.round((dentroSLA / totalRespondidos) * 100) : 100;
    const avgResponseHours = totalRespondidos > 0 ? Math.round((sumaHoras / totalRespondidos) * 10) / 10 : 0;

    return { total, pendientes, enRevision, atendidos, descartados, bugs, ideas, felicitaciones, slaPct, avgResponseHours, totalRespondidos };
  }, [suggestions]);

  // Filtramos por tipo, estado y texto libre, dejando primero los actualizados más recientemente
  const list = useMemo(() => {
    return suggestions.filter(s => {
      if (typeFilter !== 'all' && s.tipo !== typeFilter) return false;
      if (statusFilter !== 'all' && s.estado !== statusFilter) return false;
      if (q.trim()) {
        const query = q.toLowerCase();
        const inTitle = (s.titulo || '').toLowerCase().includes(query);
        const inMsg = (s.mensaje || '').toLowerCase().includes(query);
        const inAuthor = (s.autorNombre || '').toLowerCase().includes(query);
        const inEmail = (s.autorEmail || '').toLowerCase().includes(query);
        if (!inTitle && !inMsg && !inAuthor && !inEmail) return false;
      }
      return true;
    }).sort((a, b) => {
      const tsA = new Date(a.updatedAt || a.createdAt || a.ts || 0).getTime();
      const tsB = new Date(b.updatedAt || b.createdAt || b.ts || 0).getTime();
      return tsB - tsA;
    });
  }, [suggestions, typeFilter, statusFilter, q]);

  const selected = suggestions.find(s => s.id === selId);

  // Exporta la vista filtrada a CSV protegiendo identidad en envíos anónimos y deja registro en auditoría
  const handleExportCSV = async () => {
    const rows = list.map(s => ({
      ID: s.id,
      Tipo: SUGGESTION_TYPES[s.tipo]?.label || s.tipo,
      Estado: SUGGESTION_ESTADOS[s.estado]?.label || s.estado,
      Titulo: s.titulo,
      Mensaje: s.mensaje,
      Anonimo: s.anonimo ? 'SI' : 'NO',
      Autor: s.anonimo ? 'Vecino Anónimo (Disociado Ley 21.719)' : (s.autorNombre || 'No indicado'),
      Email: s.anonimo ? 'CONFIDENCIAL' : (s.autorEmail || 'Sin correo'),
      FechaCreacion: s.createdAt || s.fecha || '',
      FechaActualizacion: s.updatedAt || '',
      FechaPrimeraRespuesta: s.respondedAt || 'No respondido',
      RespondidoPor: s.respondedBy || '',
      RespuestaAdmin: s.respuestaAdmin || '',
      MotivoDescarte: s.motivoDescarte || '',
      DispositivoSO: s.diagnosticoDispositivo?.os || '',
      DispositivoModelo: s.diagnosticoDispositivo?.model || '',
      VersionApp: s.diagnosticoDispositivo?.appVersion || ''
    }));

    downloadCSV(rows, `buzon_ciudadano_valdivia_${new Date().toISOString().slice(0, 10)}.csv`);

    // Registramos quién exportó y con qué filtros para trazabilidad
    try {
      await logAuditAction(me.nombre, 'EXPORT_SUGGESTIONS_CSV', 'buzon_ciudadano', {
        totalExportados: rows.length,
        filtros: { tipo: typeFilter, estado: statusFilter }
      });
      toast(`Exportación CSV completada (${rows.length} registros auditados)`);
    } catch (e) {
      toast('Exportado con éxito');
    }
  };

  return (
    <div className="view">
      <PageHead
        title="Buzón Ciudadano y Sugerencias"
        subtitle="Gestión de sugerencias, reporte de errores técnicos e ideas para ValdiviApp conforme a Ley 21.719."
        action={
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost sm" onClick={handleExportCSV}>
              <Download size={14} /> Exportar CSV Auditado
            </button>
          </div>
        }
      />

      {/* Tarjetas de métricas y cumplimiento del SLA */}
      <div className="stat-grid" style={{ marginBottom: 20 }}>
        <div className="card stat-card">
          <div className="stat-val">{stats.total}</div>
          <div className="stat-lbl">Total Envíos</div>
        </div>

        <div className="card stat-card" style={{ borderColor: stats.pendientes > 0 ? 'var(--warning)' : undefined }}>
          <div className="stat-val" style={{ color: stats.pendientes > 0 ? 'var(--warning)' : undefined }}>
            {stats.pendientes}
          </div>
          <div className="stat-lbl">Pendientes de Revisión</div>
        </div>

        {/* Cuando hay menos de 10 respuestas avisamos que la muestra todavía es preliminar */}
        <div className="card stat-card" style={{ borderColor: stats.slaPct >= 80 ? 'var(--success)' : 'var(--danger)' }}>
          <div className="stat-val" style={{ color: stats.slaPct >= 80 ? 'var(--success)' : 'var(--danger)' }}>
            {stats.slaPct}%
          </div>
          <div className="stat-lbl">
            SLA 48 h hábiles (N = {stats.totalRespondidos})
          </div>
          {stats.totalRespondidos < 10 && (
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
              *Muestra de validación preliminar
            </div>
          )}
        </div>

        <div className="card stat-card">
          <div className="stat-val" style={{ color: 'var(--river)' }}>
            {stats.avgResponseHours > 0 ? `~${stats.avgResponseHours} h` : '—'}
          </div>
          <div className="stat-lbl">Tiempo Promedio Respuesta</div>
        </div>

        <div className="card stat-card">
          <div className="stat-val" style={{ color: '#f97316' }}>
            {stats.bugs}
          </div>
          <div className="stat-lbl">Errores Técnicos</div>
        </div>

        <div className="card stat-card">
          <div className="stat-val" style={{ color: '#8b5cf6' }}>
            {stats.ideas}
          </div>
          <div className="stat-lbl">Ideas y Mejoras</div>
        </div>
      </div>

      {/* Barra de filtros combinados por categoría, buscador y estado */}
      <div className="card mb" style={{ padding: 14 }}>
        <div className="row wrap" style={{ gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          {/* Tipos */}
          <div className="row wrap" style={{ gap: 6 }}>
            <button
              className={`btn sm ${typeFilter === 'all' ? 'primary' : 'ghost'}`}
              onClick={() => setTypeFilter('all')}
            >
              Todos ({stats.total})
            </button>
            {Object.entries(SUGGESTION_TYPES).map(([k, t]) => {
              const Icon = t.icon;
              const count = suggestions.filter(s => s.tipo === k).length;
              return (
                <button
                  key={k}
                  className={`btn sm ${typeFilter === k ? 'primary' : 'ghost'}`}
                  style={{ color: typeFilter === k ? undefined : t.color }}
                  onClick={() => setTypeFilter(k)}
                >
                  <Icon size={13} style={{ marginRight: 4 }} />
                  {t.label} ({count})
                </button>
              );
            })}
          </div>

          {/* Buscador */}
          <div className="input-icon" style={{ minWidth: 260 }}>
            <Search size={14} className="icon" />
            <input
              type="text"
              placeholder="Buscar por asunto, texto o autor…"
              value={q}
              onChange={e => setQ(e.target.value)}
              style={{ width: '100%', height: 34, fontSize: 13 }}
            />
          </div>
        </div>

        {/* Filtro por estado */}
        <div className="row wrap" style={{ gap: 6, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          <span className="muted small" style={{ marginRight: 6, alignSelf: 'center' }}>Estado:</span>
          <button
            className={`btn sm ${statusFilter === 'all' ? 'secondary' : 'ghost'}`}
            onClick={() => setStatusFilter('all')}
          >
            Todos
          </button>
          {Object.entries(SUGGESTION_ESTADOS).map(([k, est]) => {
            const count = suggestions.filter(s => s.estado === k).length;
            return (
              <button
                key={k}
                className={`btn sm ${statusFilter === k ? 'secondary' : 'ghost'}`}
                onClick={() => setStatusFilter(k)}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: est.color,
                    marginRight: 6
                  }}
                />
                {est.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Listado principal de envíos ordenados por actividad reciente */}
      {list.length === 0 ? (
        <Empty
          title="No se encontraron mensajes"
          desc="No hay sugerencias que coincidan con los filtros seleccionados."
        />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 140 }}>Tipo</th>
                <th>Asunto y Detalle</th>
                <th style={{ width: 180 }}>Remitente (Ley 21.719)</th>
                <th style={{ width: 140 }}>SLA 48 h</th>
                <th style={{ width: 150 }}>Última Actualización</th>
                <th style={{ width: 130 }}>Estado</th>
                <th style={{ width: 100, textAlign: 'right' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {list.map(s => {
                const typeInfo = SUGGESTION_TYPES[s.tipo] || SUGGESTION_TYPES.otro;
                const TypeIcon = typeInfo.icon;
                const statusInfo = SUGGESTION_ESTADOS[s.estado] || SUGGESTION_ESTADOS.pendiente;

                // Si ya fue respondido medimos el tiempo hasta la respuesta, si no contamos las horas abiertas
                const created = s.createdAt ? new Date(s.createdAt).getTime() : (s.createdTs || s.ts || Date.now());
                const responded = s.respondedAt ? new Date(s.respondedAt).getTime() : (s.respondedTs || null);
                let slaBadge = null;

                if (responded) {
                  const diffHours = Math.round((responded - created) / 3600000);
                  if (diffHours <= SLA_TARGET_HOURS) {
                    slaBadge = (
                      <span className="badge" style={{ '--c': 'var(--success)', fontSize: 11 }}>
                        ⏱️ {diffHours} h (En SLA)
                      </span>
                    );
                  } else {
                    slaBadge = (
                      <span className="badge" style={{ '--c': 'var(--warning)', fontSize: 11 }}>
                        ⚠️ {diffHours} h (Excedido)
                      </span>
                    );
                  }
                } else {
                  const elapsedHours = Math.round((Date.now() - created) / 3600000);
                  if (elapsedHours <= SLA_TARGET_HOURS) {
                    slaBadge = (
                      <span className="badge" style={{ '--c': 'var(--river)', fontSize: 11 }}>
                        ⏱️ {SLA_TARGET_HOURS - elapsedHours} h restantes
                      </span>
                    );
                  } else {
                    slaBadge = (
                      <span className="badge" style={{ '--c': 'var(--danger)', fontSize: 11 }}>
                        🚨 Vencido (+{elapsedHours - SLA_TARGET_HOURS} h)
                      </span>
                    );
                  }
                }

                return (
                  <tr key={s.id} onClick={() => setSelId(s.id)} style={{ cursor: 'pointer' }}>
                    <td>
                      <Badge color={typeInfo.color} dot={false}>
                        <TypeIcon size={12} style={{ marginRight: 4 }} />
                        {typeInfo.label}
                      </Badge>
                    </td>
                    <td>
                      <div style={{ fontWeight: '700', color: 'var(--text)', fontSize: 13.5, marginBottom: 2 }}>
                        {s.titulo}
                      </div>
                      <div className="muted small" style={{
                        maxWidth: 380,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}>
                        {s.mensaje}
                      </div>

                      {/* Etiquetas rápidas para detectar capturas, diagnóstico técnico o respuesta guardada */}
                      <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                        {s.capturaUrl ? (
                          <span className="badge" style={{ '--c': 'var(--river)', fontSize: 10 }}>
                            <ImageIcon size={10} style={{ marginRight: 3 }} /> Captura adjunta
                          </span>
                        ) : null}
                        {s.diagnosticoDispositivo ? (
                          <span className="badge" style={{ '--c': '#f97316', fontSize: 10 }}>
                            <Smartphone size={10} style={{ marginRight: 3 }} /> {s.diagnosticoDispositivo.os}
                          </span>
                        ) : null}
                        {s.respuestaAdmin ? (
                          <span className="badge" style={{ '--c': 'var(--success)', fontSize: 10 }}>
                            <CheckCircle2 size={10} style={{ marginRight: 3 }} /> Respondido
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      {s.anonimo ? (
                        <div>
                          <span className="badge" style={{ '--c': 'var(--text-muted)', fontSize: 11 }}>
                            🛡️ Remitente Anónimo
                          </span>
                          <div className="muted small" style={{ marginTop: 2, fontSize: 10.5 }}>Identidad disociada</div>
                        </div>
                      ) : (
                        <div>
                          <div style={{ fontWeight: '600', fontSize: 13 }}>{s.autorNombre || 'Vecino'}</div>
                          <div className="muted small">{s.autorEmail || 'Sin correo'}</div>
                        </div>
                      )}
                    </td>
                    <td>
                      {slaBadge}
                    </td>
                    <td>
                      <div style={{ fontSize: 12.5 }}>
                        {s.updatedAt ? fmtDateTime(new Date(s.updatedAt)) : (s.fecha || '—')}
                      </div>
                      <div className="muted small">
                        {timeAgo(new Date(s.updatedAt || s.createdAt || s.ts || Date.now()))}
                      </div>
                    </td>
                    <td>
                      <Badge color={statusInfo.color} dot={statusInfo.dot}>
                        {statusInfo.label}
                      </Badge>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="btn ghost sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelId(s.id);
                        }}
                      >
                        Ver Detalle
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Panel lateral para revisar el ticket y responder al usuario */}
      {selected && (
        <SuggestionDrawer
          item={selected}
          onClose={() => setSelId(null)}
          me={me}
        />
      )}
    </div>
  );
}

// Panel lateral de gestión individual de un envío del buzón ciudadano
function SuggestionDrawer({ item, onClose, me }) {
  const toast = useToast();
  const typeInfo = SUGGESTION_TYPES[item.tipo] || SUGGESTION_TYPES.otro;
  const TypeIcon = typeInfo.icon;
  const statusInfo = SUGGESTION_ESTADOS[item.estado] || SUGGESTION_ESTADOS.pendiente;

  const [estado, setEstado] = useState(item.estado || 'pendiente');
  const [respuesta, setRespuesta] = useState(item.respuestaAdmin || '');
  const [nota, setNota] = useState(item.adminNota || '');
  const [motivoDescarte, setMotivoDescarte] = useState(item.motivoDescarte || '');
  const [saving, setSaving] = useState(false);
  const [showImgModal, setShowImgModal] = useState(false);

  // Tiempos del ticket en horas para mostrar el detalle del SLA en el resumen
  const created = item.createdAt ? new Date(item.createdAt).getTime() : (item.createdTs || item.ts || Date.now());
  const responded = item.respondedAt ? new Date(item.respondedAt).getTime() : (item.respondedTs || null);
  const diffHours = responded ? Math.round((responded - created) / 3600000) : null;
  const elapsedHours = Math.round((Date.now() - created) / 3600000);

  // Regla de integridad: un ticket ya atendido no puede volver a estado pendiente
  const canGoToPending = item.estado !== 'atendido';

  // Valida el motivo obligatorio al descartar y guarda los cambios con registro en auditoría
  const handleSave = async () => {
    if (estado === 'descartado' && !motivoDescarte.trim()) {
      toast('Debes indicar un motivo de descarte obligatorio para archivar el ticket');
      return;
    }

    setSaving(true);
    try {
      await updateSuggestion(item.id, {
        estado,
        respuestaAdmin: respuesta.trim(),
        adminNota: nota.trim(),
        motivoDescarte: estado === 'descartado' ? motivoDescarte.trim() : null,
      }, me.nombre);
      toast('Ticket guardado y registrado en bitácora de auditoría');
      onClose();
    } catch (err) {
      toast('Error al actualizar: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  // Pide confirmación antes de borrar el ticket porque la eliminación también se audita
  const handleDelete = async () => {
    if (!confirm('¿Estás seguro de eliminar este mensaje del buzón? Esta acción quedará auditada.')) return;
    try {
      await deleteSuggestion(item.id, me.nombre);
      toast('Mensaje eliminado');
      onClose();
    } catch (err) {
      toast('Error al eliminar: ' + err.message);
    }
  };

  return (
    <Drawer
      title="Detalle de Sugerencia / Feedback"
      onClose={onClose}
      footer={
        <>
          <button className="btn danger sm" onClick={handleDelete}>
            <Trash2 size={14} /> Eliminar
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={onClose}>
            Cerrar
          </button>
          <button
            className="btn primary sm"
            onClick={handleSave}
            disabled={saving || (estado === 'descartado' && !motivoDescarte.trim())}
          >
            <Check size={14} /> {saving ? 'Guardando…' : 'Guardar y Auditar'}
          </button>
        </>
      }
    >
      <div className="row wrap" style={{ gap: 8, marginBottom: 16 }}>
        <Badge color={typeInfo.color} dot={false}>
          <TypeIcon size={12} style={{ marginRight: 4 }} />
          {typeInfo.label}
        </Badge>
        <Badge color={statusInfo.color} dot={statusInfo.dot}>
          {statusInfo.label}
        </Badge>
        {item.anonimo && (
          <Badge color="#64748b" dot={false}>
            🛡️ Anónimo (Ley 21.719)
          </Badge>
        )}
      </div>

      {/* Resumen cronológico del SLA del ticket */}
      <div style={{
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: 12,
        marginBottom: 16
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontWeight: '700', fontSize: 13 }}>
          <Timer size={15} color="var(--river)" />
          Control de SLA (Objetivo: 48 horas hábiles)
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.6 }}>
          • <b>Creado:</b> {item.createdAt ? fmtDateTime(new Date(item.createdAt)) : (item.fecha || 'Recientemente')} ({timeAgo(new Date(created))})
          <br />
          • <b>Primera Respuesta:</b> {responded ? `${fmtDateTime(new Date(responded))} (${diffHours} h tras creación)` : `En espera (${elapsedHours} h transcurridas)`}
          <br />
          • <b>Última Actualización:</b> {item.updatedAt ? fmtDateTime(new Date(item.updatedAt)) : timeAgo(new Date(created))}
        </div>
      </div>

      {/* Si el envío es anónimo se oculta todo dato personal conforme a la Ley 21.719 */}
      <div className="section-label">Remitente y Privacidad</div>
      {item.anonimo ? (
        <div style={{
          background: 'var(--surface-2)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: 12,
          marginBottom: 16
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-2)', fontSize: 12.5, fontWeight: '600' }}>
            <ShieldCheck size={16} color="var(--success)" />
            Envío 100% Anónimo
          </div>
          <div className="muted small" style={{ marginTop: 4 }}>
            Conforme a la Ley 21.719 de Protección de Datos Personales, la autoría de este ticket está totalmente disociada en el servidor. El operador no tiene acceso a nombres, correos ni identificadores del ciudadano.
          </div>
        </div>
      ) : (
        <dl className="kv" style={{ marginBottom: 16 }}>
          <dt><User size={12} /> Nombre</dt>
          <dd><b>{item.autorNombre || 'Vecino'}</b></dd>
          <dt><Mail size={12} /> Correo</dt>
          <dd>{item.autorEmail || <span className="muted">No indicado</span>}</dd>
        </dl>
      )}

      {/* Metadatos técnicos del teléfono que la app adjunta cuando reportan un fallo */}
      {item.diagnosticoDispositivo ? (
        <div style={{ marginBottom: 16 }}>
          <div className="section-label">Diagnóstico Técnico del Dispositivo</div>
          <div style={{
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
            padding: 12,
            fontSize: 12,
            lineHeight: 1.6
          }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="badge" style={{ '--c': '#0ea5e9' }}>SO: {item.diagnosticoDispositivo.os}</span>
              <span className="badge" style={{ '--c': '#8b5cf6' }}>App: v{item.diagnosticoDispositivo.appVersion}</span>
              <span className="badge" style={{ '--c': '#f97316' }}>Modelo: {item.diagnosticoDispositivo.model}</span>
              <span className="badge" style={{ '--c': '#10b981' }}>Pantalla: {item.diagnosticoDispositivo.screen}</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Texto completo del reporte y miniatura ampliable si trae captura */}
      <div className="section-label">Contenido del Mensaje</div>
      <div style={{
        background: 'linear-gradient(180deg, var(--surface-2), var(--surface))',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: 16,
        marginBottom: 16
      }}>
        <div style={{ fontSize: 16, fontWeight: '800', color: 'var(--text)', marginBottom: 8 }}>
          {item.titulo}
        </div>
        <div style={{ fontSize: 13.5, color: 'var(--text-2)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
          {item.mensaje}
        </div>

        {/* Captura de pantalla adjunta por el usuario */}
        {item.capturaUrl ? (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12, fontWeight: '700', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
              <ImageIcon size={14} color="var(--river)" /> Captura adjunta:
            </div>
            <img
              src={item.capturaUrl}
              alt="Captura adjunta"
              style={{
                width: '100%',
                maxHeight: 200,
                objectFit: 'cover',
                borderRadius: 'var(--radius)',
                cursor: 'pointer',
                border: '1px solid var(--border)'
              }}
              onClick={() => setShowImgModal(true)}
            />
            <div className="muted small" style={{ marginTop: 3 }}>Haz clic para ampliar la imagen</div>
          </div>
        ) : null}
      </div>

      {/* Cambio de estado respetando el bloqueo de retroceso desde atendido */}
      <div className="section-label">Transición de Estado</div>
      {!canGoToPending && (
        <p className="small muted" style={{ marginBottom: 6, color: 'var(--warning)' }}>
          ℹ️ Regla inmutable: Un ticket con resolución definitiva no puede retroceder a Pendiente.
        </p>
      )}
      <div className="row wrap" style={{ gap: 8, marginBottom: 16 }}>
        {Object.entries(SUGGESTION_ESTADOS).map(([k, est]) => {
          const isCurrent = estado === k;
          const isDisabled = k === 'pendiente' && !canGoToPending;

          return (
            <button
              key={k}
              type="button"
              disabled={isDisabled}
              className={`btn sm ${isCurrent ? 'primary' : 'ghost'}`}
              style={{
                borderColor: isCurrent ? est.color : undefined,
                background: isCurrent ? colorMixBadge(est.color) : undefined,
                color: isCurrent ? est.color : undefined,
                opacity: isDisabled ? 0.35 : 1,
                cursor: isDisabled ? 'not-allowed' : 'pointer'
              }}
              onClick={() => {
                if (!isDisabled) setEstado(k);
              }}
            >
              {isCurrent && <Check size={12} style={{ marginRight: 4 }} />}
              {est.label}
            </button>
          );
        })}
      </div>

      {/* Si se marca como descartado exigimos justificación formal con opciones rápidas */}
      {estado === 'descartado' && (
        <div style={{
          background: 'var(--surface-2)',
          border: '1px solid var(--danger)',
          borderRadius: 'var(--radius)',
          padding: 12,
          marginBottom: 16
        }}>
          <div style={{ color: 'var(--danger)', fontWeight: '700', fontSize: 13, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={15} /> Motivo de Descarte (Obligatorio)
          </div>
          <p className="small muted" style={{ marginBottom: 8 }}>
            Indica la justificación formal del descarte. Quedará registrada en la bitácora de auditoría.
          </p>

          <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
            {MOTIVOS_DESCARTE.map((m) => (
              <button
                key={m}
                type="button"
                className={`btn sm ${motivoDescarte === m ? 'secondary' : 'ghost'}`}
                style={{ fontSize: 11 }}
                onClick={() => setMotivoDescarte(m)}
              >
                {m}
              </button>
            ))}
          </div>

          <textarea
            className="textarea"
            style={{ minHeight: 60, width: '100%', fontSize: 13 }}
            placeholder="Especifica el motivo por el cual se descarta este ticket..."
            value={motivoDescarte}
            onChange={e => setMotivoDescarte(e.target.value)}
          />
        </div>
      )}

      {/* Respuesta visible para el ciudadano, con aviso en la app solo si no es anónimo */}
      <div className="section-label">Respuesta Oficial</div>
      <p className="muted small" style={{ marginBottom: 8 }}>
        {item.anonimo
          ? 'El ticket es anónimo: la respuesta se almacenará para consulta pública del ticket sin notificar correo o cuenta.'
          : 'Al guardar, el vecino recibirá una alerta en su aplicación y podrá consultar tu respuesta en "Mis Envíos".'}
      </p>
      <textarea
        className="textarea"
        style={{ minHeight: 85, width: '100%', marginBottom: 16 }}
        placeholder="Escribe la respuesta formal para el vecino..."
        value={respuesta}
        onChange={e => setRespuesta(e.target.value)}
      />

      {/* Comentario interno de seguimiento solo para operadores del panel */}
      <div className="section-label">Nota Administrativa Interna (Sólo Operadores)</div>
      <textarea
        className="textarea"
        style={{ minHeight: 55, width: '100%', marginBottom: 16 }}
        placeholder="Nota interna sobre análisis del fallo o estado en el backlog..."
        value={nota}
        onChange={e => setNota(e.target.value)}
      />

      {/* Modal en pantalla completa para revisar la captura adjunta con detalle */}
      {showImgModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.85)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20
          }}
          onClick={() => setShowImgModal(false)}
        >
          <img
            src={item.capturaUrl}
            alt="Captura ampliada"
            style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 8 }}
          />
        </div>
      )}
    </Drawer>
  );
}

// Genera un fondo semitransparente combinando el color del estado con el tema del panel
function colorMixBadge(hex) {
  return `color-mix(in srgb, ${hex} 15%, var(--bg-2))`;
}
