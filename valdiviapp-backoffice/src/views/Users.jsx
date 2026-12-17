/*
 * Vista de gestión de usuarios del backoffice (Módulo 1).
 * Permite revisar cuentas, aprobar registros, validar credenciales de Bomberos (TIB),
 * aplicar suspensiones o shadowban y revisar la reputación vecinal en Firestore.
 */

// Busca la última señal de actividad del usuario usando lastLogin, reportes o fecha del ID
function getUserLastActive(u, reports = []) {
  if (u.lastLogin) return new Date(u.lastLogin);
  const uReps = (reports || []).filter((r) => r && (r.userId === u.id || (r.likes || []).includes(u.id) || (r.confirmaciones || []).includes(u.id)) && r.ts);
  if (uReps.length > 0) {
    const sorted = [...uReps].sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());
    if (sorted[0]?.ts) return new Date(sorted[0].ts);
  }
  const d = idDate(u.id);
  if (d) return d;
  return null;
}

// Oculta parte del RUT para proteger datos sensibles hasta que el operador decida revelarlo
function maskRut(rut) {
  if (!rut) return '—';
  const clean = rut.replace(/[^0-9kK]/g, '');
  if (clean.length < 5) return '***';
  return clean.slice(0, 2) + '.' + clean.slice(2, 5) + '.***-*';
}

import { useMemo, useState } from 'react';
import {
  Users as UsersIcon, UserCheck, UserX, ShieldCheck, ShieldOff, Trash2, Download, Search, Award, Mail, Phone,
  CalendarDays, Clock, Pencil, Save, RotateCcw, Image as ImageIcon, ScrollText, Crown, Flame, Ghost,
} from 'lucide-react';
import { PageHead, Badge, Kpi, Drawer, ReasonModal, Seg, Empty, useToast } from '../components/ui';
import { mutate } from '../store';
import { isMasterAdmin, ROLES, USER_ESTADOS, idDate, fmtDate, fmtDateTime, timeAgo, initials, avatarGrad, isWebImage, downloadCSV, tipoInfo } from '../utils';

export default function UsersView({ state, me, query }) {
  const toast = useToast();
  const { users, reports = [], bomberoReqs, auditLog } = state;
  const [tab, setTab] = useState('todos');
  const [role, setRole] = useState('all');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState(null);
  const [reqId, setReqId] = useState(null);
  const [ask, setAsk] = useState(null); // { kind, user }
  const [unmaskedRuts, setUnmaskedRuts] = useState({});

  // Solo mostramos como pendientes las solicitudes de cuentas que siguen siendo ciudadano
  const pendingReqs = bomberoReqs.filter((r) => users.find((u) => u.id === r.userId)?.role === 'ciudadano');
  const isActive = (u) => u.estado === 'aprobado' || u.estado === 'validado' || u.role === 'admin';

  // Combinamos el filtro local de la tabla con la búsqueda global del header
  const search = (q || query || '').toLowerCase();
  const list = useMemo(
    () =>
      users
        .filter((u) => {
          if (tab === 'activos' && !isActive(u)) return false;
          if (tab === 'pendientes' && u.estado !== 'pendiente') return false;
          if (tab === 'suspendidos' && u.estado !== 'revocado' && u.estado !== 'suspendido' && !u.shadowbanned) return false;
          if (role !== 'all' && u.role !== role) return false;
          if (search && !`${u.nombre} ${u.email}`.toLowerCase().includes(search)) return false;
          return true;
        })
        .sort((a, b) => (idDate(b.id)?.getTime() || 0) - (idDate(a.id)?.getTime() || 0)),
    [users, tab, role, search]
  );

  const sel = users.find((u) => u.id === selId);
  const req = bomberoReqs.find((r) => r.userId === reqId);

  // Wrapper común para aplicar cambios al estado compartido, auditarlos y mostrar feedback
  async function act(fn, audit, msg) {
    try {
      await mutate(fn, { actor: me.nombre, ...audit });
      toast(msg);
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  }
  const setUser = (id, patch) => (s) => {
    s.users = s.users.map((u) => (u.id === id ? { ...u, ...patch } : u));
    return s;
  };
  // Encola una notificación dirigida al usuario para que la vea en la app móvil
  const notifyUser = (s, id, text) => {
    s.notifications = [{ id: 'n' + Date.now(), text, targetUser: id }, ...s.notifications];
  };

  const approve = (u) => act(setUser(u.id, { estado: 'aprobado' }), { action: 'Aprobó cuenta', target: u.nombre, targetId: u.id }, 'Cuenta aprobada');
  const reactivate = (u) =>
    act((s) => { setUser(u.id, { estado: 'aprobado', revokeReason: null })(s); notifyUser(s, u.id, 'Tu cuenta ha sido reactivada por la administración.'); return s; },
      { action: 'Reactivó cuenta', target: u.nombre, targetId: u.id }, 'Cuenta reactivada');
  // El administrador raíz es inmune a suspensiones, degradaciones, shadowban y borrado
  const suspend = (u, reason) => {
    if (isMasterAdmin(u)) {
      toast('Acción denegada: La cuenta de Administrador es permanente e inmune a suspensiones.', 'err');
      return;
    }
    return act(setUser(u.id, { estado: 'revocado', revokeReason: reason }), { action: `Suspendió cuenta (${reason})`, target: u.nombre, targetId: u.id }, 'Cuenta suspendida');
  };

  // El shadowban oculta sus reportes al resto de vecinos y ajusta la reputación sin avisarle
  const toggleShadowban = (u, val) => {
    if (isMasterAdmin(u)) {
      toast('Acción denegada: El Administrador del Sistema cuenta con inmunidad absoluta contra Shadowban.', 'err');
      return;
    }
    return act((s) => {
      s.users = s.users.map((x) => x.id === u.id ? { ...x, shadowbanned: val, reputacion: val ? 0 : 50 } : x);
      s.reports = (s.reports || []).map((r) => r.userId === u.id ? { ...r, isShadowbanned: val } : r);
      return s;
    }, { action: val ? 'Aplicó Shadowban' : 'Removió Shadowban', target: u.nombre, targetId: u.id },
    val ? 'Usuario puesto en Shadowban (Modo fantasma activado)' : 'Shadowban desactivado');
  };

  // Al aprobar la credencial TIB cambiamos el rol a bombero_validado y notificamos en la app
  const promote = (u) =>
    act((s) => { setUser(u.id, { role: 'bombero_validado' })(s); notifyUser(s, u.id, '¡Tu credencial fue verificada! Ahora eres Bombero Validado.'); return s; },
      { action: 'Validó bombero', target: u.nombre, targetId: u.id }, 'Ascendido a Bombero Validado');

  // La degradación a ciudadano también exige motivo y notifica al usuario en la app
  const demote = (u, reason) => {
    if (isMasterAdmin(u)) {
      toast('Acción denegada: La cuenta de Administrador no puede ser degradada.', 'err');
      return;
    }
    return act((s) => { setUser(u.id, { role: 'ciudadano' })(s); notifyUser(s, u.id, `Tus privilegios tácticos de Bombero han sido revocados por la administración. Motivo: ${reason}`); return s; },
      { action: `Revocó rol bombero (${reason})`, target: u.nombre, targetId: u.id }, 'Privilegios de bombero revocados');
  };

  // Si se rechaza la solicitud se saca de la cola y se envía el motivo al ciudadano
  const rejectReq = (u, reason) =>
    act((s) => { s.bomberoReqs = s.bomberoReqs.filter((r) => r.userId !== u.id); notifyUser(s, u.id, `Tu solicitud de validación como bombero fue rechazada. Motivo: ${reason}`); return s; },
      { action: `Rechazó solicitud de bombero (${reason})`, target: u.nombre, targetId: u.id }, 'Solicitud rechazada');

  // Borra la cuenta y cualquier solicitud de bombero asociada, protegiendo al admin raíz
  const remove = (u) => {
    if (isMasterAdmin(u)) {
      toast('Acción bloqueada: La cuenta de Administrador Principal es inborrable.', 'err');
      return;
    }
    return act((s) => { s.users = s.users.filter((x) => x.id !== u.id); s.bomberoReqs = s.bomberoReqs.filter((r) => r.userId !== u.id); return s; },
      { action: 'Eliminó cuenta', target: u.nombre, targetId: u.id }, 'Cuenta eliminada');
  };

  // Exporta el padrón completo de usuarios a CSV con fechas formateadas
  const exportCsv = () =>
    downloadCSV('usuarios_valdiviapp.csv', users.map((u) => ({
      id: u.id, nombre: u.nombre, email: u.email, telefono: u.telefono || '', rol: ROLES[u.role]?.label || u.role,
      estado: USER_ESTADOS[u.estado]?.label || u.estado, registro: fmtDate(idDate(u.id)), ultimo_acceso: u.lastLogin ? fmtDateTime(new Date(u.lastLogin)) : '',
    })));

  const counts = {
    todos: users.length,
    activos: users.filter(isActive).length,
    pendientes: users.filter((u) => u.estado === 'pendiente').length,
    suspendidos: users.filter((u) => u.estado === 'revocado' || u.estado === 'suspendido' || u.shadowbanned).length,
  };

  return (
    <div className="page">
      <PageHead eyebrow="Módulo 1 · CRM y Autenticación" icon={UsersIcon} title="Gestión de" accent="usuarios"
        desc="Perfiles, estado de cuenta, roles y actividad de la comunidad ValdiviApp. Los cambios se aplican al instante en la app móvil.">
        <button id="users-export" className="btn" onClick={exportCsv}><Download size={15} /> Exportar CSV</button>
      </PageHead>

      <div className="grid g-4">
        <Kpi icon={UsersIcon} label="Total de cuentas" value={users.length} accent="#3d8bff" />
        <Kpi icon={UserCheck} label="Cuentas activas" value={counts.activos} accent="#34d399" delay={60} />
        <Kpi icon={Flame} label="Bomberos validados" value={users.filter((u) => u.role === 'bombero_validado').length} accent="#ff6a3d" delay={120}
          foot={pendingReqs.length ? <span className="trend-up" style={{ color: 'var(--warning)' }}>{pendingReqs.length} solicitud(es) pendiente(s)</span> : 'sin solicitudes pendientes'} />
        <Kpi icon={UserX} label="Suspendidas" value={counts.suspendidos} accent="#fb5a6e" delay={180} />
      </div>

      {pendingReqs.length > 0 && (
        // Bloque destacado arriba de la tabla cuando hay credenciales de bomberos por revisar
        <div className="card mt" style={{ borderColor: 'rgba(255,106,61,0.35)' }}>
          <div className="card-head" style={{ marginBottom: 12 }}>
            <div>
              <div className="card-title"><Award size={17} style={{ color: 'var(--ember)' }} /> Solicitudes de validación de bombero</div>
              <div className="card-sub">Ciudadanos que adjuntaron su credencial TIB desde la app</div>
            </div>
          </div>
          <div className="grid g-3">
            {pendingReqs.map((r) => {
              const u = users.find((x) => x.id === r.userId);
              return (
                <div key={r.userId} className="need" style={{ marginTop: 0, padding: 14 }}>
                  <div className="avatar" style={{ '--av': avatarGrad(u.nombre) }}>{initials(r.nombre || u.nombre)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ display: 'block', color: 'var(--text)' }}>{r.nombre || u.nombre}</b>
                    <span className="muted small">{r.compania || 'Sin compañía'} · {r.cargo || 'Voluntario'}</span>
                  </div>
                  <button className="btn sm primary" onClick={() => setReqId(r.userId)}>Revisar</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card flush mt">
        <div className="row wrap between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)' }}>
          <Seg id="users-tabs" value={tab} onChange={setTab} options={[
            { value: 'todos', label: 'Todos', n: counts.todos },
            { value: 'activos', label: 'Activos', n: counts.activos },
            { value: 'pendientes', label: 'Pendientes', n: counts.pendientes },
            { value: 'suspendidos', label: 'Suspendidos', n: counts.suspendidos },
          ]} />
          <div className="row">
            <select id="users-role" className="select" style={{ width: 190 }} value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="all">Todos los roles</option>
              {Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
            </select>
            <div className="search">
              <Search size={15} />
              <input id="users-search" placeholder="Buscar por nombre o correo…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
        </div>

        {list.length === 0 ? (
          <Empty icon={UsersIcon} title="Sin resultados" text="No hay usuarios que coincidan con el filtro." />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Usuario</th><th>Rol</th><th>Estado</th><th>Reputación Vecinal</th><th>Registro</th><th>Último acceso</th><th style={{ textAlign: 'right' }}>Acciones</th></tr>
              </thead>
              <tbody>
                {list.map((u, i) => {
                  const est = USER_ESTADOS[u.estado] || { label: u.estado, color: '#888' };
                  const rl = ROLES[u.role] || { label: u.role, color: '#888' };

                  // Calculamos la confiabilidad vecinal cruzando votos en sus reportes y validaciones aportadas
                  const userReports = (reports || []).filter(r => r && (r.userId === u.id || (r.autor && r.autor === u.nombre) || (u.role === 'admin' && r.origen === 'backoffice')));
                  const totalLikes = userReports.reduce((acc, r) => acc + (Array.isArray(r?.likes) ? r.likes.length : 0), 0);
                  const totalDislikes = userReports.reduce((acc, r) => acc + (Array.isArray(r?.dislikes) ? r.dislikes.length : 0), 0);
                  const votedConfirmations = (reports || []).filter(r => (r.likes || []).includes(u.id) || (r.confirmaciones || []).includes(u.id)).length;
                  const abuseCount = Array.isArray(u.reportedBy) ? u.reportedBy.length : 0;
                  const totalVotes = totalLikes + totalDislikes;
                  const repPct = totalVotes > 0 ? Math.round((totalLikes / totalVotes) * 100) : 100;
                  const repBadgeColor = totalVotes === 0 ? (votedConfirmations > 0 ? '#38bdf8' : '#64748b') : (repPct >= 75 ? '#10b981' : repPct >= 50 ? '#f59e0b' : '#ef4444');

                  return (
                    <tr key={u.id} className="clickable" style={{ animationDelay: `${i * 25}ms` }} onClick={() => setSelId(u.id)}>
                      <td>
                        <div className="user-cell">
                          <div className="avatar" style={{ '--av': avatarGrad(u.nombre) }}>{initials(u.nombre)}</div>
                          <div>
                            <b>{u.nombre}</b> {u.id === me.id && <span className="muted small">(tú)</span>}
                            <div className="muted small" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>{u.email}</span>
                              {u.emailVerified ? (
                                <span style={{ color: '#10b981', fontSize: 10, fontWeight: '700' }} title="Correo verificado en el sistema">✓ Verificado</span>
                              ) : (
                                <span style={{ color: '#94a3b8', fontSize: 10 }} title="Correo pendiente de verificación">Sin verificar</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {isMasterAdmin(u) ? (
                          <Badge color="#f59e0b" dot={false}>
                            <Crown size={12} style={{ marginRight: 4 }} /> Admin Supremo
                          </Badge>
                        ) : (
                          <Badge color={rl.color} dot={false}>{u.role === 'admin' && <Crown size={11} />}{rl.label}</Badge>
                        )}
                      </td>
                      <td>
                        {isMasterAdmin(u) ? (
                          <Badge color="#10b981">Inmune</Badge>
                        ) : (
                          <Badge color={est.color}>{est.label}</Badge>
                        )}
                      </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {isMasterAdmin(u) ? (
                            <span 
                              className="badge" 
                              style={{ 
                                '--c': '#f59e0b',
                                fontSize: 10.5,
                                fontWeight: '800',
                                padding: '2px 7px',
                                backgroundColor: 'rgba(245, 158, 11, 0.12)',
                                color: '#f59e0b',
                                border: '1px solid rgba(245, 158, 11, 0.35)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4
                              }}
                            >
                              <Crown size={11} /> Inmune · 100% Confiable
                            </span>
                          ) : (
                            <span 
                              className="badge" 
                              style={{ 
                                '--c': repBadgeColor,
                                fontSize: 10.5,
                                fontWeight: '700',
                                padding: '2px 7px'
                              }}
                            >
                              {totalVotes > 0 ? `${repPct}% Confiable` : 'Sin votos'}
                            </span>
                          )}
                          {u.shadowbanned && (
                            <span 
                              className="badge" 
                              style={{ '--c': '#ef4444', fontSize: 10, fontWeight: 'bold', padding: '2px 6px', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                              title="Usuario en modo shadowban"
                            >
                              <Ghost size={10} /> Shadowban
                            </span>
                          )}
                          {abuseCount > 0 && (
                            <span 
                              className="badge" 
                              style={{ '--c': '#ef4444', fontSize: 10, fontWeight: 'bold', padding: '2px 6px' }}
                              title={`${abuseCount} denuncias por mal uso`}
                            >
                              ⚠️ {abuseCount}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                          <span style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: 2, fontWeight: '700' }} title="Confirmaciones recibidas en sus reportes">
                            👍 {totalLikes} recibidos
                          </span>
                          <span style={{ color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 2, fontWeight: '700' }} title="Reportes vecinales que este usuario ha confirmado">
                            🤝 {votedConfirmations} validados
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--text-2)' }}>
                            • {userReports.length} {userReports.length === 1 ? 'rep.' : 'reps.'}
                          </span>
                        </div>
                      </div>
                    </td>
                      <td className="dim">{idDate(u.id) ? fmtDate(idDate(u.id)) : <span className="muted">Cuenta inicial</span>}</td>
                      <td className="dim">
                        {(() => {
                          // Cuando no existe lastLogin mostramos la fecha estimada desde su actividad en reportes
                          const act = getUserLastActive(u, reports);
                          return act ? (
                            <span title={fmtDateTime(act)}>
                              {timeAgo(act)}
                              {!u.lastLogin ? ' (actividad)' : ''}
                            </span>
                          ) : (
                            <span className="muted">Cuenta inicial</span>
                          );
                        })()}
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                          {u.estado === 'pendiente' && <button className="btn sm success" onClick={() => approve(u)}><UserCheck size={13} /> Aprobar</button>}
                          <button className="btn sm" onClick={() => setSelId(u.id)}>Ver perfil</button>
                        </div>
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
        <UserDrawer
          u={sel} me={me} reports={reports} log={auditLog.filter((l) => l.targetId === sel.id)} hasReq={!!bomberoReqs.find((r) => r.userId === sel.id)}
          onClose={() => setSelId(null)}
          onApprove={() => approve(sel)} onReactivate={() => reactivate(sel)}
          onSuspend={() => setAsk({ kind: 'suspend', user: sel })}
          onToggleShadowban={(val) => toggleShadowban(sel, val)} onPromote={() => promote(sel)}
          onDemote={() => setAsk({ kind: 'demote', user: sel })} onDelete={() => { if (confirm(`¿Eliminar definitivamente la cuenta de ${sel.nombre}?`)) { remove(sel); setSelId(null); } }}
          onViewReq={() => setReqId(sel.id)}
          onSave={(patch) => act(setUser(sel.id, patch), { action: 'Editó perfil', target: sel.nombre, targetId: sel.id }, 'Perfil actualizado')}
        />
      )}

      {req && (
        // Panel lateral para revisar la credencial TIB y aprobar o rechazar la validación
        <Drawer title="Solicitud de bombero" subtitle="Verificación de credencial TIB" onClose={() => setReqId(null)}
          footer={(() => {
            const u = users.find((x) => x.id === req.userId);
            if (!u) return null;
            return u.role === 'ciudadano' ? (
              <>
                <button className="btn danger" onClick={() => setAsk({ kind: 'rejectReq', user: u })}><UserX size={15} /> Rechazar</button>
                <button id="req-approve" className="btn primary" onClick={() => { promote(u); setReqId(null); }}><ShieldCheck size={15} /> Validar como bombero</button>
              </>
            ) : <Badge color="#34d399">Solicitud ya aprobada</Badge>;
          })()}>
          <dl className="kv">
            <dt>Nombre</dt><dd>{req.nombre}</dd>
            <dt>RUT</dt>
            <dd className="mono" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>{unmaskedRuts[req.id] ? req.rut : maskRut(req.rut)}</span>
              {!unmaskedRuts[req.id] ? (
                // Revelar el RUT completo queda registrado en la bitácora por cumplimiento legal
                <button 
                  type="button"
                  className="btn ghost sm" 
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => {
                    setUnmaskedRuts(prev => ({ ...prev, [req.id]: true }));
                    act((s) => s, { action: 'Visualizó RUT completo (Dato Sensible)', target: `${req.nombre} (${req.rut})` }, 'Acceso a RUT completo registrado en auditoría (Ley 19.628 / 21.719).');
                  }}
                  title="Acceso auditado a dato sensible"
                >
                  👁️ Revelar (Auditado)
                </button>
              ) : (
                <span className="badge" style={{ '--c': '#fbbf24', fontSize: 10 }}>Auditado</span>
              )}
            </dd>
            <dt>Compañía</dt><dd>{req.compania}</dd>
            <dt>Cargo</dt><dd>{req.cargo || '—'}</dd>
            <dt>Cuenta</dt><dd>{users.find((x) => x.id === req.userId)?.email}</dd>
          </dl>
          <div className="section-label">Credencial adjunta</div>
          {isWebImage(req.foto) ? <img className="photo" src={req.foto} alt="Credencial TIB" /> : (
            typeof req.foto === 'string' && req.foto.startsWith('cloudphoto:') ? (
              <div className="photo-missing"><ImageIcon size={20} /> Descargando credencial desde la nube…</div>
            ) : (
              <div className="photo-missing"><ImageIcon size={20} /> Solicitud histórica previa a la sincronización en la nube.</div>
            )
          )}
        </Drawer>
      )}

      {ask?.kind === 'suspend' && (
        // Modales de motivo obligatorio para acciones disciplinarias o rechazo de solicitud
        <ReasonModal title={`Suspender a ${ask.user.nombre}`} label="Motivo de la suspensión (lo verá el usuario)" confirmText="Suspender cuenta"
          onClose={() => setAsk(null)} onConfirm={(r) => { suspend(ask.user, r); setAsk(null); }} />
      )}
      {ask?.kind === 'demote' && (
        <ReasonModal title="Revocar rol de bombero" label="Motivo (se notificará al usuario)" confirmText="Revocar privilegios"
          onClose={() => setAsk(null)} onConfirm={(r) => { demote(ask.user, r); setAsk(null); }} />
      )}
      {ask?.kind === 'rejectReq' && (
        <ReasonModal title="Rechazar solicitud" label="Motivo del rechazo (se notificará al usuario)" confirmText="Rechazar solicitud"
          onClose={() => setAsk(null)} onConfirm={(r) => { rejectReq(ask.user, r); setAsk(null); setReqId(null); }} />
      )}
    </div>
  );
}

// Panel lateral con la ficha completa del usuario, edición básica, reputación y bitácora
function UserDrawer({ u, me, reports = [], log, hasReq, onClose, onApprove, onReactivate, onSuspend, onPromote, onDemote, onDelete, onViewReq, onSave, onToggleShadowban }) {
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ nombre: u.nombre, telefono: u.telefono || '', emailVerified: !!u.emailVerified });
  const est = USER_ESTADOS[u.estado] || { label: u.estado, color: '#888' };
  const rl = ROLES[u.role] || { label: u.role, color: '#888' };
  const self = u.id === me.id;
  const isMaster = isMasterAdmin(u);

  // La cuenta maestra y la propia sesión del operador no muestran acciones destructivas en el pie
  return (
    <Drawer
      title={u.nombre}
      subtitle={u.email}
      onClose={onClose}
      headExtra={<div className="avatar lg" style={{ '--av': avatarGrad(u.nombre), marginBottom: 14 }}>{initials(u.nombre)}</div>}
      footer={isMaster ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#f59e0b', fontSize: 12.5, fontWeight: '700' }}>
            <Crown size={16} /> Superadministrador Raíz (Cuenta Inmune)
          </div>
          <span className="badge" style={{ backgroundColor: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.35)', fontWeight: '800', fontSize: 11 }}>
            PERMANENTE
          </span>
        </div>
      ) : !self && (
        <>
          <button className="btn danger sm" onClick={onDelete}><Trash2 size={14} /> Eliminar</button>
          <div style={{ flex: 1 }} />
          {u.estado === 'pendiente' && <button className="btn success sm" onClick={onApprove}><UserCheck size={14} /> Aprobar</button>}
          {u.estado === 'revocado'
            ? <button className="btn success sm" onClick={onReactivate}><RotateCcw size={14} /> Reactivar</button>
            : u.role !== 'admin' && <button className="btn danger sm" onClick={onSuspend}><UserX size={14} /> Suspender</button>}
          {u.role === 'ciudadano' && <button className="btn primary sm" onClick={onPromote}><ShieldCheck size={14} /> Hacer bombero</button>}
          {u.role === 'bombero_validado' && <button className="btn sm" onClick={onDemote}><ShieldOff size={14} /> Quitar rol bombero</button>}
          {u.role !== 'admin' && (
            <button 
              className={`btn sm ${u.shadowbanned ? 'warning' : 'ghost'}`} 
              onClick={() => onToggleShadowban(!u.shadowbanned)}
              title="Modo fantasma: el usuario cree que publica pero nadie más ve sus reportes"
              style={{ marginLeft: 6, color: u.shadowbanned ? undefined : 'var(--danger)' }}
            >
              <Ghost size={14} /> {u.shadowbanned ? 'Quitar Shadowban' : 'Aplicar Shadowban'}
            </button>
          )}
        </>
      )}
    >
      <div className="row wrap" style={{ gap: 8 }}>
        <Badge color={isMaster ? '#f59e0b' : rl.color} dot={false}>
          {isMaster && <Crown size={11} style={{ marginRight: 3 }} />}
          {isMaster ? 'Admin Supremo' : rl.label}
        </Badge>
        <Badge color={isMaster ? '#10b981' : est.color}>{isMaster ? 'Inmune · Activo' : est.label}</Badge>
        <Badge color={u.emailVerified ? '#34d399' : '#6b7387'} dot={false}><Mail size={11} /> {u.emailVerified ? 'Correo verificado' : 'Correo sin verificar'}</Badge>
        {u.shadowbanned && (
          <Badge color="#ef4444" dot={false}><Ghost size={11} /> Shadowbanned</Badge>
        )}
      </div>

      {isMaster && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 14px',
          borderRadius: 10,
          background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(234, 88, 12, 0.08))',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          margin: '12px 0'
        }}>
          <Crown size={24} color="#f59e0b" style={{ flexShrink: 0 }} />
          <div>
            <div style={{ fontWeight: '800', fontSize: 13, color: '#f59e0b', display: 'flex', alignItems: 'center', gap: 6 }}>
              Superadministrador del Sistema
              <span style={{ fontSize: 9.5, background: '#f59e0b', color: '#000', padding: '1px 5px', borderRadius: 4, fontWeight: '900' }}>INMUNE</span>
            </div>
            <p className="small muted" style={{ margin: '3px 0 0 0', lineHeight: 1.4, color: 'var(--text)' }}>
              Esta cuenta es la autoridad raíz de ValdiviApp: es <b>inborrable</b>, <b>inbaneable</b>, permanente e inmune a sanciones o Shadowban.
            </p>
          </div>
        </div>
      )}

      {u.estado === 'revocado' && u.revokeReason && (
        <div className="note mt" style={{ '--c': 'var(--danger)' }}><UserX size={16} /><span><b>Motivo de suspensión:</b> {u.revokeReason}</span></div>
      )}

      <div className="row between">
        <div className="section-label">Datos de perfil</div>
        {!edit ? (
          <button className="btn sm ghost" onClick={() => setEdit(true)}><Pencil size={13} /> Editar</button>
        ) : (
          <button className="btn sm primary" onClick={() => { onSave({ nombre: form.nombre.trim() || u.nombre, telefono: form.telefono.trim(), emailVerified: form.emailVerified }); setEdit(false); }}>
            <Save size={13} /> Guardar
          </button>
        )}
      </div>

      {edit ? (
        <div className="grid" style={{ gap: 14 }}>
          <div className="field"><label htmlFor="ed-nombre">Nombre</label><input id="ed-nombre" className="input" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></div>
          <div className="field"><label htmlFor="ed-tel">Teléfono</label><input id="ed-tel" className="input" placeholder="+56 9 …" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} /></div>
          <label className="row small" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={form.emailVerified} onChange={(e) => setForm({ ...form, emailVerified: e.target.checked })} /> Correo verificado
          </label>
        </div>
      ) : (
        <dl className="kv">
          <dt>ID de usuario</dt><dd className="mono">{u.id}</dd>
          <dt><Mail size={12} /> Correo</dt><dd>{u.email}</dd>
          <dt><Phone size={12} /> Teléfono</dt><dd>{u.telefono || <span className="muted">No registrado</span>}</dd>
          <dt><CalendarDays size={12} /> Registro</dt><dd>{idDate(u.id) ? fmtDateTime(idDate(u.id)) : <span className="muted">Cuenta inicial del sistema</span>}</dd>
          <dt><Clock size={12} /> Último acceso</dt>
          <dd>
            {(() => {
              const act = getUserLastActive(u, reports);
              return act ? (
                <span>
                  {fmtDateTime(act)} <span className="muted">({timeAgo(act)})</span>
                  {!u.lastLogin && (
                    <span className="badge" style={{ fontSize: 10, marginLeft: 6, '--c': '#64748b' }}>
                      Por actividad
                    </span>
                  )}
                </span>
              ) : (
                <span className="muted">Sin registro</span>
              );
            })()}
          </dd>
        </dl>
      )}

      {hasReq && (
        <>
          <div className="section-label">Validación de bombero</div>
          <button className="btn sm" onClick={onViewReq}><Award size={14} /> Ver solicitud y credencial TIB</button>
        </>
      )}

      {/* Resumen de reputación vecinal y aportes comunitarios del usuario */}
        <div className="section-label" style={{ marginTop: 16 }}>Índice de Reputación y Participación</div>
        {(() => {
          const uReps = (reports || []).filter(r => r && (r.userId === u.id || (r.autor && r.autor === u.nombre) || (u.role === 'admin' && r.origen === 'backoffice')));
          const uLikes = uReps.reduce((a, r) => a + (Array.isArray(r?.likes) ? r.likes.length : 0), 0);
          const uDislikes = uReps.reduce((a, r) => a + (Array.isArray(r?.dislikes) ? r.dislikes.length : 0), 0);
          const uVotedLikes = (reports || []).filter(r => (r.likes || []).includes(u.id) || (r.confirmaciones || []).includes(u.id)).length;
          const uTotal = uLikes + uDislikes;
          const uPct = uTotal > 0 ? Math.round((uLikes / uTotal) * 100) : 100;
          const uColor = uTotal === 0 ? (uVotedLikes > 0 ? 'var(--river)' : 'var(--text-2)') : (uPct >= 75 ? 'var(--success)' : uPct >= 50 ? 'var(--warning)' : 'var(--danger)');
          const uAbuse = Array.isArray(u.reportedBy) ? u.reportedBy.length : 0;

          return (
            <div style={{
              background: 'linear-gradient(180deg, var(--surface-2), var(--surface))',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: 16,
              marginBottom: 16,
              boxShadow: 'var(--shadow)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: '800', color: uColor }}>
                    {uTotal > 0 ? `${uPct}% Confiabilidad Vecinal` : (uVotedLikes > 0 ? `🤝 Colaborador Activo (${uVotedLikes} validados)` : 'Usuario sin calificaciones aún')}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginTop: 2 }}>
                    {uTotal > 0 ? 'Basado en la validación comunitaria de sus reportes' : (uVotedLikes > 0 ? 'Participa activamente validando y confirmando incidentes en la ciudad' : 'Aún no cuenta con reportes calificados por vecinos')}
                  </div>
                </div>
                {uAbuse > 0 && (
                  <span className="badge" style={{ '--c': 'var(--danger)', fontWeight: 'bold' }}>
                    ⚠️ {uAbuse} {uAbuse === 1 ? 'denuncia' : 'denuncias'}
                  </span>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, textAlign: 'center' }}>
                <div style={{
                  background: 'color-mix(in srgb, var(--success) 10%, var(--bg-2))',
                  border: '1px solid color-mix(in srgb, var(--success) 28%, transparent)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 6px'
                }}>
                  <div style={{ fontSize: 17, fontWeight: '800', color: 'var(--success)' }}>👍 {uLikes}</div>
                  <div style={{ fontSize: 11, fontWeight: '600', color: 'var(--text-2)', marginTop: 3 }}>Likes recibidos</div>
                </div>
                <div style={{
                  background: 'color-mix(in srgb, var(--river) 10%, var(--bg-2))',
                  border: '1px solid color-mix(in srgb, var(--river) 28%, transparent)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 6px'
                }}>
                  <div style={{ fontSize: 17, fontWeight: '800', color: 'var(--river)' }}>🤝 {uVotedLikes}</div>
                  <div style={{ fontSize: 11, fontWeight: '600', color: 'var(--text-2)', marginTop: 3 }}>Votos aportados</div>
                </div>
                <div style={{
                  background: 'color-mix(in srgb, var(--river-2) 10%, var(--bg-2))',
                  border: '1px solid color-mix(in srgb, var(--river-2) 28%, transparent)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 6px'
                }}>
                  <div style={{ fontSize: 17, fontWeight: '800', color: 'var(--river-2)' }}>📋 {uReps.length}</div>
                  <div style={{ fontSize: 11, fontWeight: '600', color: 'var(--text-2)', marginTop: 3 }}>Reportes creados</div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Cruzamos denuncias directas al perfil con reportes suyos desmentidos por la comunidad */}
        {(() => {
          const uReps = (reports || []).filter((r) => r && r.userId === u.id);
          const denunciasList = Array.isArray(u.denuncias) && u.denuncias.length > 0
            ? u.denuncias
            : (Array.isArray(u.reportedBy) && u.reportedBy.length > 0
                ? u.reportedBy.map((item) => typeof item === 'object' ? item : ({
                    byName: 'Vecino de la comunidad',
                    reason: 'Denuncia por reporte falso o mal uso de la plataforma',
                    date: null
                  }))
                : []);
          const disputedReports = uReps.filter((r) => Array.isArray(r.dislikes) && r.dislikes.length > 0);
          const totalAbuseEntries = denunciasList.length + disputedReports.length;

          return (
            <div style={{ marginTop: 18, marginBottom: 16 }}>
              <div className="section-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span>Detalle de denuncias ({totalAbuseEntries})</span>
                {totalAbuseEntries > 0 && (
                  <span className="badge" style={{ '--c': 'var(--danger)', fontSize: 10.5, fontWeight: '700' }}>
                    ⚠️ {totalAbuseEntries} alerta(s)
                  </span>
                )}
              </div>

              {totalAbuseEntries === 0 ? (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '11px 14px',
                  background: 'color-mix(in srgb, var(--success) 8%, var(--surface))',
                  border: '1px solid color-mix(in srgb, var(--success) 24%, transparent)',
                  borderRadius: 'var(--radius)',
                  color: 'var(--success)',
                  fontSize: 12.5,
                  fontWeight: '600'
                }}>
                  <ShieldCheck size={18} />
                  <span>Cuenta limpia: Este usuario no registra denuncias ni reportes desmentidos.</span>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {denunciasList.map((d, idx) => (
                    <div
                      key={idx}
                      style={{
                        background: 'color-mix(in srgb, var(--danger) 7%, var(--surface))',
                        border: '1px solid color-mix(in srgb, var(--danger) 24%, transparent)',
                        borderRadius: 'var(--radius)',
                        padding: '12px 14px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 13, fontWeight: '800', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          ⚠️ {d.reason || 'Denuncia vecinal por mal uso'}
                        </span>
                        {d.date && (
                          <span style={{ fontSize: 11, color: 'var(--text-2)' }}>
                            {fmtDateTime(new Date(d.date))}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.4 }}>
                        <b>Denunciante:</b> {d.byName || 'Vecino de la comunidad'}
                        {d.reportId && (
                          <span> · <b>Publicación:</b> #{String(d.reportId).slice(-4)} {d.reportTipo ? '(' + d.reportTipo + ')' : ''}</span>
                        )}
                      </div>
                    </div>
                  ))}

                  {disputedReports.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        background: 'color-mix(in srgb, var(--warning) 7%, var(--surface))',
                        border: '1px solid color-mix(in srgb, var(--warning) 24%, transparent)',
                        borderRadius: 'var(--radius)',
                        padding: '12px 14px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 12.5, fontWeight: '700', color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          👎 Publicación desmentida por vecinos
                        </span>
                        <span className="badge" style={{ '--c': '#ef4444', fontSize: 10, fontWeight: '800' }}>
                          {r.dislikes.length} voto(s) de falso
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                        <b>Reporte #{String(r.id).slice(-4)}:</b> {r.desc || (tipoInfo(r.tipo)?.label || r.tipo)} · {fmtDateTime(new Date(r.ts))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}


        <div className="section-label">Historial de actividad administrativa</div>
      {log.length === 0 ? <div className="muted small">Sin acciones registradas sobre esta cuenta.</div> : (
        <div className="feed">
          {log.slice(0, 12).map((l) => (
            <div className="feed-item" key={l.id}>
              <div className="feed-icon" style={{ '--c': '#a78bfa' }}><ScrollText size={14} /></div>
              <div><div className="feed-text">{l.action}</div><div className="feed-meta">{l.actor} · {fmtDateTime(new Date(l.ts))}</div></div>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}
