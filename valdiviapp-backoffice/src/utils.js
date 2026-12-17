// Utilidades compartidas del panel web: catálogos de tipos y estados,
// detección de administradores principales, formateo de fechas y exportación CSV.
import { Flame, Waves, TrafficCone, CircleHelp } from 'lucide-react';

/* ---------- Tipos de reporte ---------- */
export const TIPOS = {
  incendio: { label: 'Incendio', color: 'var(--danger)', icon: Flame },
  inundacion: { label: 'Inundación', color: 'var(--river)', icon: Waves },
  transito: { label: 'Corte de tránsito', color: 'var(--warning)', icon: TrafficCone },
  otro: { label: 'Otro', color: 'var(--violet)', icon: CircleHelp },
};
export const tipoInfo = (t) => TIPOS[t] || TIPOS.otro;

/* ---------- Estados ---------- */
// Estados posibles de un reporte ciudadano, incluyendo "desmentido" cuando suma 3 dislikes
export const REPORT_ESTADOS = {
  pendiente: { label: 'Pendiente', color: 'var(--warning)' },
  validado: { label: 'Validado', color: 'var(--success)' },
  rechazado: { label: 'Rechazado', color: 'var(--danger)' },
  cerrado: { label: 'Cerrado', color: 'var(--text-3)' },
  desmentido: { label: 'Desmentido (Comunidad)', color: '#f59e0b' },
};
// Tanto "aprobado" como "validado" muestran Activo para compatibilidad entre app móvil y panel
export const USER_ESTADOS = {
  aprobado: { label: 'Activo', color: 'var(--success)' },
  validado: { label: 'Activo', color: 'var(--success)' },
  pendiente: { label: 'Pendiente', color: 'var(--warning)' },
  revocado: { label: 'Suspendido', color: 'var(--danger)' },
  suspendido: { label: 'Suspendido (Spam)', color: '#ef4444' },
};
// Los tres roles del sistema: admin, bombero_validado y ciudadano
export const ROLES = {
  admin: { label: 'Administrador', color: 'var(--ember)' },
  bombero_validado: { label: 'Bombero validado', color: 'var(--river)' },
  ciudadano: { label: 'Ciudadano', color: 'var(--text-3)' },
};

// Correos e IDs fijos del administrador principal para que nunca pierda acceso por error
export const MASTER_ADMIN_EMAILS = (import.meta.env.VITE_ADMIN_EMAILS || 'admin@valdivia.cl').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
export const MASTER_ADMIN_IDS = ['u_admin'];

// Comprueba si el usuario es administrador principal para darle acceso completo y protegerlo de bloqueos
export function isMasterAdmin(u) {
  if (!u) return false;
  const emailLower = typeof u.email === 'string' ? u.email.trim().toLowerCase() : '';
  return Boolean(
    u.role === 'admin' ||
    u.isMaster === true ||
    u.isSuperAdmin === true ||
    MASTER_ADMIN_IDS.includes(u.id) ||
    MASTER_ADMIN_EMAILS.includes(emailLower)
  );
}
export const GRIFO_ESTADOS = {
  operativo: { label: 'Operativo', color: 'var(--success)' },
  mantencion: { label: 'En mantención', color: 'var(--warning)' },
  'fuera de servicio': { label: 'Fuera de servicio', color: 'var(--danger)' },
};
export const NEED_ESTADOS = {
  abierta: { label: 'Abierta', color: 'var(--warning)' },
  'en proceso': { label: 'En proceso', color: 'var(--river)' },
  cubierta: { label: 'Cubierta', color: 'var(--success)' },
};

/* ---------- Fechas ---------- */
// Ventana de 3 horas en que un reporte sigue activo antes de archivarse solo.
// Mantenemos ONE_HOUR_MS apuntando a 3 horas como alias para no romper imports antiguos.
export const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
export const ONE_HOUR_MS = THREE_HOURS_MS;

// Indica si el reporte sigue dentro de su ventana activa (3 horas por defecto)
export function isReportRecent(r, maxAgeMs = THREE_HOURS_MS) {
  const d = reportDate(r);
  if (!d) return false;
  return (Date.now() - d.getTime()) < maxAgeMs;
}

// Convierte los distintos formatos de fecha/timestamp que llegan desde la app móvil a Date
export function reportDate(r) {
  if (!r) return null;
  if (typeof r.ts === 'number') return new Date(r.ts);
  if (r.fecha) return new Date(r.fecha + 'T12:00:00');
  if (typeof r.ts === 'string') {
    if (r.ts.includes('T')) return new Date(r.ts);
    return new Date(r.ts + 'T12:00:00');
  }
  return null;
}

/** Los IDs creados por la app son "u" + Date.now(): de ahí sale la fecha de registro. */
export function idDate(id) {
  const m = String(id || '').match(/(\d{13})/);
  return m ? new Date(Number(m[1])) : null;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const MES = MESES;

// Formateadores simples de fecha y tiempo relativo en español para las tablas y tarjetas
export function fmtDate(d) {
  if (!d || isNaN(d)) return '—';
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
}
export function fmtDateTime(d) {
  if (!d || isNaN(d)) return '—';
  return `${fmtDate(d)} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function timeAgo(d) {
  if (!d || isNaN(d)) return '—';
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 0) return 'programado';
  if (s < 60) return 'hace instantes';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const dd = Math.round(h / 24);
  if (dd < 30) return `hace ${dd} d`;
  const mo = Math.round(dd / 30);
  if (mo < 12) return `hace ${mo} mes${mo > 1 ? 'es' : ''}`;
  return `hace ${Math.round(mo / 12)} año(s)`;
}
export const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* ---------- Varios ---------- */
export function initials(name = '') {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?'
  );
}

const AVATAR_GRADS = [
  'linear-gradient(135deg,#059669,#10b981)',
  'linear-gradient(135deg,#0284c7,#0ea5e9)',
  'linear-gradient(135deg,#34d399,#0ea5a4)',
  'linear-gradient(135deg,#a78bfa,#6366f1)',
  'linear-gradient(135deg,#fbbf24,#f97316)',
  'linear-gradient(135deg,#f472b6,#a855f7)',
];
// Asigna siempre el mismo gradiente de avatar a partir del texto semilla
export function avatarGrad(seed = '') {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_GRADS[h % AVATAR_GRADS.length];
}

/** Solo URLs que un navegador puede mostrar (las rutas file:// viven en el teléfono). */
export const isWebImage = (u) => typeof u === 'string' && /^(https?:|data:image)/.test(u);

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** Generador pseudoaleatorio determinista (para series de demostración estables). */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Exporta un arreglo de objetos a CSV y lo descarga. */
export function downloadCSV(filename, rows) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  // Agregamos BOM UTF-8 (\ufeff) para que Excel abra bien tildes y eñes
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
