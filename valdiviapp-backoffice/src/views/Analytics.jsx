// Vista de analítica e indicadores del panel administrativo.
// Combina métricas reales calculadas desde Firestore (reportes y usuarios) con
// series simuladas de retención y sesiones generadas en analytics.js.

import { useMemo } from 'react';
import {
  BarChart, Bar, LineChart, Line, AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell,
} from 'recharts';
import { ChartColumn, Target, ThumbsUp, Timer, Smartphone, Gauge, Bug, Activity, UserPlus, Users, Info, Database, MousePointerClick } from 'lucide-react';
import { PageHead, Kpi, ChartTip, SimBadge } from '../components/ui';
import { monthlyReports, dailyReports, userSignups, demoEngagement, byType } from '../analytics';
import { pct, ROLES, downloadCSV } from '../utils';

// Estilo base reutilizado en los ejes X e Y de los gráficos de Recharts
const axis = { fill: '#6b7387', fontSize: 11 };

export default function Analytics({ state }) {
  const { reports, users } = state;

  // Contamos validados junto con cerrados porque todo caso cerrado pasó antes por validación
  const r = useMemo(() => {
    const total = reports.length;
    const validados = reports.filter((x) => x.estado === 'validado' || x.estado === 'cerrado').length;
    const cerrados = reports.filter((x) => x.estado === 'cerrado').length;
    const rechazados = reports.filter((x) => x.estado === 'rechazado').length;
    const revisados = validados + rechazados;
    const confs = reports.reduce((a, x) => a + (x.confirmaciones || []).length, 0);
    const conFoto = reports.filter((x) => x.foto).length;
    return { total, validados, cerrados, rechazados, revisados, confs, conFoto };
  }, [reports]);

  // Series temporales y agrupaciones: solo demoEngagement usa datos simulados
  const monthly = useMemo(() => monthlyReports(reports), [reports]);
  const daily = useMemo(() => dailyReports(reports, 30), [reports]);
  const signups = useMemo(() => userSignups(users, 6), [users]);
  const types = useMemo(() => byType(reports), [reports]);
  const demo = useMemo(() => demoEngagement(users.length), [users.length]);

  // Arma los segmentos del gráfico de torta según los roles definidos en utils
  const roleData = Object.entries(ROLES).map(([k, v]) => ({ name: v.label, value: users.filter((u) => u.role === k).length, color: v.color }));

  // Etapas del embudo para ver qué proporción de reportes llega a resolverse
  const funnel = [
    { label: 'Reportes recibidos', v: r.total, fill: 'linear-gradient(90deg,#ff6a3d,#ff9a5a)' },
    { label: 'Revisados', v: r.revisados, fill: 'linear-gradient(90deg,#fbbf24,#fcd34d)' },
    { label: 'Validados', v: r.validados, fill: 'linear-gradient(90deg,#3d8bff,#5ec8ff)' },
    { label: 'Resueltos / cerrados', v: r.cerrados, fill: 'linear-gradient(90deg,#34d399,#6ee7b7)' },
  ];

  // Arriba se muestran KPIs y gráficos reales desde Firestore, y abajo las métricas simuladas de la app
  return (
    <div className="page">
      <PageHead eyebrow="Módulo 2 · Analítica de negocio" icon={ChartColumn} title="Métricas y" accent="rendimiento"
        desc="Indicadores calculados en tiempo real a partir de la base de datos." />

      <div className="row" style={{ marginBottom: 14 }}>
        <Database size={15} style={{ color: 'var(--success)' }} />
        <b>Operación y conversión</b>
        <span className="badge" style={{ '--c': '#34d399', textTransform: 'none' }}><span className="dot" />Datos reales · Firestore</span>
      </div>

      <div className="grid g-4">
        <Kpi icon={Target} label="Tasa de validación" value={pct(r.validados, r.revisados)} suffix="%" accent="#3d8bff" foot={`${r.validados} validados de ${r.revisados} revisados`} />
        <Kpi icon={ThumbsUp} label="Confirmaciones comunitarias" value={r.confs} accent="#ff6a3d" delay={60} foot={`${(r.confs / Math.max(1, r.total)).toFixed(1)} promedio por reporte`} />
        <Kpi icon={Activity} label="Reportes por usuario" value={(r.total / Math.max(1, users.length)).toFixed(1)} accent="#a78bfa" delay={120} foot={`${r.total} reportes · ${users.length} usuarios`} />
        <Kpi icon={MousePointerClick} label="Reportes con evidencia" value={pct(r.conFoto, r.total)} suffix="%" accent="#34d399" delay={180} foot="incluyen fotografía" />
      </div>

      <div className="grid g-main mt">
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Reportes por mes</div>
              <div className="card-sub">Recibidos vs. validados (histórico completo)</div>
            </div>
          </div>
          <div style={{ height: 260 }}>
            <ResponsiveContainer>
              <BarChart data={monthly} margin={{ left: -20, right: 6, top: 6 }} barGap={4}>
                <defs>
                  <linearGradient id="bRec" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff9a5a" /><stop offset="100%" stopColor="#ff6a3d" stopOpacity={0.6} /></linearGradient>
                  <linearGradient id="bVal" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5ec8ff" /><stop offset="100%" stopColor="#3d8bff" stopOpacity={0.6} /></linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                <Bar dataKey="reportes" name="Recibidos" fill="url(#bRec)" radius={[6, 6, 0, 0]} maxBarSize={34} />
                <Bar dataKey="validados" name="Validados" fill="url(#bVal)" radius={[6, 6, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Embudo de conversión</div>
              <div className="card-sub">Del reporte ciudadano a la emergencia resuelta</div>
            </div>
          </div>
          <div className="funnel">
            {funnel.map((f, i) => (
              <div className="funnel-step" key={f.label}>
                <span className="dim">{f.label}</span>
                <div className="bar"><span style={{ width: `${Math.max(3, pct(f.v, r.total))}%`, '--fill': f.fill, animationDelay: `${i * 120}ms` }} /></div>
                <b style={{ textAlign: 'right' }}>{f.v} <span className="muted small">{pct(f.v, r.total)}%</span></b>
              </div>
            ))}
          </div>
          <div className="section-label">Por tipo de emergencia</div>
          {types.map((t) => (
            <div key={t.key} className="row" style={{ marginBottom: 8, fontSize: 13 }}>
              <span style={{ width: 120 }} className="dim">{t.name}</span>
              <div className="bar" style={{ flex: 1 }}><span style={{ width: `${pct(t.value, r.total)}%`, '--fill': t.color }} /></div>
              <b style={{ width: 30, textAlign: 'right' }}>{t.value}</b>
            </div>
          ))}
        </div>
      </div>

      <div className="grid g-3 mt">
        <div className="card">
          <div className="card-head"><div><div className="card-title">Actividad diaria</div><div className="card-sub">Reportes en los últimos 30 días</div></div></div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer>
              <AreaChart data={daily} margin={{ left: -26, right: 4, top: 6 }}>
                <defs><linearGradient id="gDaily" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff6a3d" stopOpacity={0.5} /><stop offset="100%" stopColor="#ff6a3d" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval={6} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} />
                <Area type="monotone" dataKey="reportes" name="Reportes" stroke="#ff6a3d" strokeWidth={2} fill="url(#gDaily)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title"><UserPlus size={16} /> Adquisición de usuarios</div><div className="card-sub">Registros nuevos por mes</div></div></div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer>
              <BarChart data={signups.series} margin={{ left: -26, right: 4, top: 6 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                <Bar dataKey="nuevos" name="Nuevos usuarios" fill="#3d8bff" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {signups.seedUsers > 0 && <div className="muted small">+ {signups.seedUsers} cuenta(s) inicial(es) del sistema</div>}
        </div>

        <div className="card">
          <div className="card-head"><div><div className="card-title"><Users size={16} /> Usuarios por rol</div><div className="card-sub">Composición de la comunidad</div></div></div>
          <div className="row" style={{ gap: 16 }}>
            <div style={{ width: 140, height: 140, position: 'relative' }}>
              <ResponsiveContainer>
                <PieChart><Pie data={roleData} dataKey="value" innerRadius={44} outerRadius={64} paddingAngle={3} stroke="none">{roleData.map((d) => <Cell key={d.name} fill={d.color} />)}</Pie></PieChart>
              </ResponsiveContainer>
              <div className="donut-center"><div><b style={{ fontSize: 20 }}>{users.length}</b><span>Usuarios</span></div></div>
            </div>
            <div className="legend-list" style={{ flex: 1 }}>
              {roleData.map((d) => <div className="li" key={d.name} style={{ '--c': d.color }}><i />{d.name}<b>{d.value}</b></div>)}
            </div>
          </div>
        </div>
      </div>

      {/* Métricas de retención y sesiones simuladas en demoEngagement mientras no haya telemetría móvil */}
      <div className="row mt-lg" style={{ marginBottom: 14 }}>
        <Smartphone size={15} style={{ color: 'var(--violet)' }} />
        <b>Retención y rendimiento de la app</b>
      </div>


      <div className="grid g-4">
        <Kpi icon={Activity} label="Usuarios activos diarios (DAU)" value={demo.avgDau} accent="#a78bfa" foot="promedio 30 días" />
        <Kpi icon={Users} label="Usuarios activos mensuales (MAU)" value={demo.mau} accent="#a78bfa" delay={60} foot={`Fidelidad DAU/MAU: ${demo.stickiness}%`} />
        <Kpi icon={Timer} label="Tiempo promedio de sesión" value={demo.sessionMin} suffix="min" accent="#a78bfa" delay={120} />
        <Kpi icon={Bug} label="Sesiones sin fallos" value={demo.crashFree} suffix="%" accent="#a78bfa" delay={180} foot="Estabilidad de la app" />
      </div>

      <div className="grid g-3 mt">
        <div className="card">
          <div className="card-head"><div><div className="card-title"><Gauge size={16} /> DAU · últimos 30 días</div></div></div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer>
              <LineChart data={demo.days} margin={{ left: -20, right: 6, top: 6 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval={6} />
                <YAxis tick={axis} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} />
                <Line type="monotone" dataKey="dau" name="DAU" stroke="#a78bfa" strokeWidth={2.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Fuentes de adquisición</div></div></div>
          <div className="row" style={{ gap: 16 }}>
            <div style={{ width: 130, height: 130 }}>
              <ResponsiveContainer>
                <PieChart><Pie data={demo.sources} dataKey="value" innerRadius={40} outerRadius={60} paddingAngle={3} stroke="none">{demo.sources.map((d) => <Cell key={d.name} fill={d.color} />)}</Pie></PieChart>
              </ResponsiveContainer>
            </div>
            <div className="legend-list" style={{ flex: 1 }}>
              {demo.sources.map((d) => <div className="li" key={d.name} style={{ '--c': d.color }}><i />{d.name}<b>{d.value}%</b></div>)}
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><div className="card-title">Pantallas más visitadas</div></div></div>
          {demo.screens.map((s, i) => (
            <div key={s.name} className="row" style={{ marginBottom: 11, fontSize: 13 }}>
              <span style={{ width: 80 }} className="dim">{s.name}</span>
              <div className="bar" style={{ flex: 1 }}><span style={{ width: `${s.value}%`, '--fill': 'linear-gradient(90deg,#6366f1,#a78bfa)', animationDelay: `${i * 80}ms` }} /></div>
              <b style={{ width: 40, textAlign: 'right' }}>{s.value}%</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
