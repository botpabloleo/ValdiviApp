// Calcula las series de datos para los gráficos de la vista de analítica.
// Combina estadísticas reales de reportes y usuarios con métricas de uso simuladas.
import { reportDate, idDate, dayKey, MES, seeded, TIPOS } from './utils';

/** Agrupa reportes por semana (últimas `weeks` semanas) y por tipo. */
export function weeklyReports(reports, weeks = 16) {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (weeks * 7 - 1));
  const buckets = Array.from({ length: weeks }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i * 7);
    return { label: `${d.getDate()} ${MES[d.getMonth()]}`, total: 0, incendio: 0, inundacion: 0, transito: 0, otro: 0 };
  });
  for (const r of reports) {
    const d = reportDate(r);
    if (!d || d < start) continue;
    const idx = Math.min(weeks - 1, Math.floor((d - start) / (7 * 864e5)));
    const b = buckets[idx];
    b.total++;
    b[TIPOS[r.tipo] ? r.tipo : 'otro']++;
  }
  return buckets;
}

/** Reportes por día de los últimos `days` días. */
export function dailyReports(reports, days = 30) {
  const map = {};
  for (const r of reports) {
    const d = reportDate(r);
    if (d) map[dayKey(d)] = (map[dayKey(d)] || 0) + 1;
  }
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push({ label: `${d.getDate()} ${MES[d.getMonth()]}`, reportes: map[dayKey(d)] || 0 });
  }
  return out;
}

/** Reportes por mes (todo el historial). */
export function monthlyReports(reports) {
  const map = {};
  for (const r of reports) {
    const d = reportDate(r);
    if (!d) continue;
    const k = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
    map[k] = map[k] || { label: `${MES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, reportes: 0, validados: 0 };
    map[k].reportes++;
    if (r.estado === 'validado' || r.estado === 'cerrado') map[k].validados++;
  }
  return Object.keys(map).sort().map((k) => map[k]);
}

// Cuenta cuántos reportes hay por categoría, dejando los desconocidos en "otro"
export function byType(reports) {
  return Object.entries(TIPOS).map(([k, t]) => ({
    key: k,
    name: t.label,
    color: t.color,
    value: reports.filter((r) => (TIPOS[r.tipo] ? r.tipo : 'otro') === k).length,
  }));
}

/** Usuarios nuevos por mes según la fecha embebida en su ID. */
export function userSignups(users, months = 6) {
  const now = new Date();
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ y: d.getFullYear(), m: d.getMonth(), label: `${MES[d.getMonth()]}`, nuevos: 0 });
  }
  let seedUsers = 0;
  for (const u of users) {
    const d = idDate(u.id);
    // Los usuarios iniciales de prueba tienen ID fijo sin fecha, por eso se cuentan aparte
    if (!d) { seedUsers++; continue; }
    const b = out.find((o) => o.y === d.getFullYear() && o.m === d.getMonth());
    if (b) b.nuevos++;
  }
  return { series: out, seedUsers };
}

/* ------------------------------------------------------------------
   Series de DEMOSTRACIÓN (claramente marcadas en la UI).
   La app móvil todavía no registra sesiones, pantallas ni crashes,
   para eso se integraría Firebase Analytics / Crashlytics.
   Se escalan según el número real de usuarios para ser verosímiles.
------------------------------------------------------------------- */
export function demoEngagement(userCount) {
  // Semilla fija para que los gráficos de prueba no cambien en cada recarga
  const rnd = seeded(2026);
  const base = Math.max(18, userCount * 9);
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    // Simula un alza los fines de semana y una leve tendencia al alza en 30 días
    const dau = Math.round(base * (0.55 + rnd() * 0.35) * (weekend ? 1.25 : 1) * (1 + (29 - i) * 0.012));
    days.push({ label: `${d.getDate()} ${MES[d.getMonth()]}`, dau });
  }
  const mau = Math.round(base * 4.3);
  const avgDau = Math.round(days.reduce((a, b) => a + b.dau, 0) / days.length);
  return {
    days,
    mau,
    avgDau,
    stickiness: Math.round((avgDau / mau) * 100),
    sessionMin: 4.6,
    crashFree: 99.4,
    sources: [
      { name: 'Orgánico (tiendas)', value: 46, color: '#34d399' },
      { name: 'Redes sociales', value: 27, color: '#3d8bff' },
      { name: 'Campaña Bomberos', value: 18, color: '#ff6a3d' },
      { name: 'Referidos', value: 9, color: '#a78bfa' },
    ],
    screens: [
      { name: 'Mapa', value: 52 },
      { name: 'Reportar', value: 19 },
      { name: 'Eventos', value: 14 },
      { name: 'Ayuda', value: 10 },
      { name: 'Cuenta', value: 5 },
    ],
  };
}
