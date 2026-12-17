// Vista principal del backoffice (Dashboard) y modo seguimiento en mapa (TrackView).
// Acá juntamos el mapa en vivo de Valdivia, los gráficos semanales de reportes,
// la ficha técnica del punto seleccionado y el carrusel inferior de tarjetas activas.
import { useMemo, useRef, useState, useEffect } from 'react';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceDot
} from 'recharts';
import {
  Clock, Database, Check, Search, Flag, User, ArrowRight, Eye, MapPin
} from 'lucide-react';
import { ChartTip } from '../components/ui';
import LiveMap from '../components/LiveMap';
import { ReportDrawer, useReportActions } from './Reports';
import { weeklyReports, byType } from '../analytics';
import { pct, timeAgo, tipoInfo, reportDate, isReportRecent } from '../utils';

// Distancia en metros entre dos coordenadas GPS usando la fórmula de Haversine.
// Sirve para ubicar el grifo más cercano a un reporte de incendio.
function getDistMeters(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 999999;
  const R = 6371000;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// Toma los últimos 4 dígitos del ID del reporte para mostrar un código corto en las tarjetas
function shortCode(id = '') {
  const digits = String(id).replace(/\D/g, '');
  return digits ? digits.slice(-4).padStart(4, '8') : '8399';
}

// Carrusel horizontal inferior con los reportes activos y su línea de tiempo.
// Permite filtrar entre todos o solo validados, alternar últimas 3h vs historial y buscar por texto.
export function TrackBottomDock({
  reports = [],
  grifos = [],
  events = [],
  selectedId,
  onSelect,
  onOpenDrawer,
  floating = false,
}) {
  const [filter, setFilter] = useState('all'); // 'all' o 'ontime' (solo reportes validados)
  const [q, setQ] = useState('');
  const [onlyRecent, setOnlyRecent] = useState(true);

  // Dejamos fuera los rechazados y cerrados, y por defecto mostramos solo la ventana activa de 3 horas
  const activeList = useMemo(() => {
    const base = reports.filter((r) => r.estado !== 'rechazado' && r.estado !== 'cerrado');
    return base.filter((r) => {
      if (onlyRecent && !isReportRecent(r)) return false;
      if (filter === 'ontime' && r.estado !== 'validado') return false;
      if (q.trim()) {
        const s = q.toLowerCase();
        const label = tipoInfo(r.tipo).label.toLowerCase();
        if (
          !String(r.desc || '').toLowerCase().includes(s) &&
          !String(r.autor || '').toLowerCase().includes(s) &&
          !label.includes(s) &&
          !shortCode(r.id).includes(s)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [reports, filter, q, onlyRecent]);

  return (
    <div className={`track-dock ${floating ? 'is-floating' : ''}`}>
      {/* Barra superior con contador de reportes, filtros rápidos y buscador */}
      <div className="track-dock-bar">
        <div className="track-dock-left">
          {/* Pestaña del conteo total de reportes no rechazados */}
          <div className="track-seg-group">
            <button
              type="button"
              className="active"
            >
              <span>Reportes</span>
              <b>{reports.filter((r) => r.estado !== 'rechazado').length}</b>
            </button>
          </div>

          {/* Filtros entre todos los reportes visibles y los ya validados */}
          <div className="track-filter-pills">
            <button
              type="button"
              className={filter === 'all' ? 'active' : ''}
              onClick={() => setFilter('all')}
            >
              Todos
            </button>
            <button
              type="button"
              className={filter === 'ontime' ? 'active' : ''}
              onClick={() => setFilter('ontime')}
            >
              Validados
            </button>
          </div>

          <button
            type="button"
            className={`btn sm ${onlyRecent ? 'warning' : 'ghost'}`}
            style={{ borderRadius: 8, padding: '5px 10px', fontSize: 11 }}
            onClick={() => setOnlyRecent(!onlyRecent)}
            title="Alternar entre emergencias de las últimas 3 horas y todo el historial"
          >
            <Clock size={12} /> {onlyRecent ? 'En curso (< 3h)' : 'Historial'}
          </button>
        </div>

        <div className="track-dock-search">
          <Search size={14} />
          <input
            type="text"
            placeholder="Buscar reportes, sectores o responsables…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {/* Carrusel horizontal de tarjetas desplegables sincronizadas con el mapa */}
      <div className="track-cards-scroll">
        {activeList.map((r) => {
          const isSelected = selectedId === r.id;
          const t = tipoInfo(r.tipo);
          const code = shortCode(r.id);
          const d = reportDate(r);

          // Si es incendio, buscamos el grifo operativo más cercano para mostrarlo como apoyo hídrico
          let nearG = null;
          let minD = 999999;
          if (r.tipo === 'incendio') {
            for (const g of grifos) {
              if (!g.lat || !g.lng || g.estado === 'fuera de servicio') continue;
              const dist = getDistMeters(r.lat, r.lng, g.lat, g.lng);
              if (dist < minD) {
                minD = dist;
                nearG = g;
              }
            }
          }

          return (
            <div
              key={r.id}
              className={`track-unit-card ${isSelected ? 'expanded' : ''}`}
              onClick={() => onSelect && onSelect(r)}
            >
              {/* Columna izquierda de la tarjeta con el resumen del reporte y ubicación */}
              <div className="track-unit-summary">
                <div className="track-unit-head">
                  <div className="track-unit-avatar" style={{ background: t.color }}>
                    {(r.autor || t.label).charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="track-unit-code">{code}</div>
                    <div className="track-unit-status ontime">
                      ACTIVO · EN TIEMPO
                    </div>
                  </div>
                </div>

                <div className="track-unit-Point">
                  <Flag size={13} fill="#5b5fc7" stroke="#5b5fc7" className="flag-ic" />
                  <div>
                    <b>{r.tipo === 'otro' && r.tipoOtro ? r.tipoOtro : t.label}</b>
                    <span>{r.desc ? r.desc.slice(0, 28) : 'Sector Urbano Valdivia'}</span>
                  </div>
                </div>

                {r.tipo === 'incendio' && nearG ? (
                  <div className="track-unit-Point">
                    <Flag size={13} fill="#ef4444" stroke="#ef4444" className="flag-ic" />
                    <div>
                      <b>{`Grifo #${nearG.id.replace('g_', '')}`}</b>
                      <span>{`${nearG.ubicacion?.slice(0, 26)} (${minD}m)`}</span>
                    </div>
                  </div>
                ) : (
                  <div className="track-unit-Point">
                    <Flag size={13} fill="#0ea5e9" stroke="#0ea5e9" className="flag-ic" />
                    <div>
                      <b>Coordenadas GPS</b>
                      <span>{r.lat && r.lng ? `${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}` : 'Valdivia Urbano'}</span>
                    </div>
                  </div>
                )}

                <div className="track-unit-meta-row">
                  <User size={13} />
                  <span>{r.autor || 'Vecino Verificado'}</span>
                </div>

                <div className="track-unit-meta-row time">
                  <Clock size={12} />
                  <span>{d ? timeAgo(d).toUpperCase() : 'EN LÍNEA'}</span>
                </div>
              </div>

              {/* Panel derecho que se despliega al seleccionar la tarjeta para ver etapas y abrir la ficha */}
              {isSelected && (
                <div className="track-unit-timeline">
                  <div className="track-timeline-head">
                    <span>Central de Mando · ValdiviApp</span>
                    {onOpenDrawer && (
                      <button
                        type="button"
                        className="track-open-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDrawer(r);
                        }}
                      >
                        Abrir ficha <ArrowRight size={11} />
                      </button>
                    )}
                  </div>

                  <div className="track-timeline-row">
                    <div>
                      <b>Reporte #{code}</b>
                      <span>Recepción georreferenciada</span>
                    </div>
                    <time>{d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '10:55am'}</time>
                    <em className="st-delivered">Recibido</em>
                  </div>

                  <div className="track-timeline-row active-step">
                    <div>
                      <b>{r.tipo === 'otro' && r.tipoOtro ? r.tipoOtro : t.label}</b>
                      <span>{(r.likes || r.confirmaciones || []).length} confirmaciones vecinales</span>
                    </div>
                    <time>Ahora</time>
                    <em className="st-progress">En Curso</em>
                  </div>

                  {r.tipo === 'incendio' && nearG && (
                    <div className="track-timeline-row">
                      <div>
                        <b>Apoyo Hídrico #{nearG.id.replace('g_', '')}</b>
                        <span>Diámetro Ø{nearG?.diam_grifo || 100} mm</span>
                      </div>
                      <time>{minD < 9999 ? `${minD}m` : '—'}</time>
                      <em className="st-queue">Operativo</em>
                    </div>
                  )}

                  <div className="track-timeline-row">
                    <div>
                      <b>Cierre y Auditoría</b>
                      <span>Registro en bitácora oficial</span>
                    </div>
                    <time>—</time>
                    <em className="st-queue">En cola</em>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Vista dedicada de seguimiento en mapa completo con el dock inferior y el drawer de detalle
export function TrackView({ state, me }) {
  const { reports = [], grifos = [], events = [] } = state;
  const visibleReports = useMemo(
    () => reports.filter((r) => r.estado !== 'rechazado' && r.estado !== 'cerrado' && r.lat && r.lng && isReportRecent(r)),
    [reports]
  );
  const [selId, setSelId] = useState(() => visibleReports[0]?.id || null);
  const [drawerReport, setDrawerReport] = useState(null);
  const actions = useReportActions(me);

  const selected = visibleReports.find((r) => r.id === selId) || visibleReports[0] || null;

  return (
    <div className="page">
      <div className="server-map-wrapper" style={{ marginBottom: 18 }}>
        <LiveMap
          reports={reports}
          grifos={grifos}
          events={events}
          height="calc(100vh - 350px)"
          visualStyle="track"
          selectedReportId={selected?.id}
          onSelectReport={(r) => setSelId(r.id)}
          defaultLayers={{ reportes: true, grifos: false, eventos: true }}
        />
      </div>

      <TrackBottomDock
        reports={reports}
        grifos={grifos}
        events={events}
        selectedId={selected?.id}
        onSelect={(r) => setSelId(r.id)}
        onOpenDrawer={(r) => setDrawerReport(r)}
      />

      {drawerReport && (
        <ReportDrawer
          r={reports.find((x) => x.id === drawerReport.id) || drawerReport}
          onClose={() => setDrawerReport(null)}
          actions={actions}
        />
      )}
    </div>
  );
}

// Vista principal del panel administrativo: combina mapa interactivo, gráficos semanales,
// contador de emergencias activas, ficha técnica de verificación y el dock inferior de reportes.
export default function Overview({ state, me, go }) {
  const mapRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const { reports = [], grifos = [], aid = [], events = [] } = state;
  const actions = useReportActions(me);

  // Solo mostramos en el mapa reportes activos de las últimas 3 horas con coordenadas válidas
  const visibleReports = useMemo(
    () => reports.filter((r) => r.estado !== 'rechazado' && r.estado !== 'cerrado' && r.lat && r.lng && isReportRecent(r)),
    [reports]
  );

  const [selectedId, setSelectedId] = useState(() => visibleReports[0]?.id || null);
  const [drawerReport, setDrawerReport] = useState(null);

  // Escucha cambios de pantalla completa para ajustar la altura del mapa
  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Métricas resumen para los contadores del encabezado, tarjeta KPI y red de grifos
  const m = useMemo(() => {
    const activos = reports.filter((r) => r.estado === 'validado' && isReportRecent(r)).length;
    const needs = aid.flatMap((f) => f.necesidades || []);
    const abiertas = needs.filter((n) => n.estado !== 'cubierta').length;
    const operativos = grifos.filter((g) => (g.estado || 'operativo') === 'operativo').length;
    const mantencion = grifos.length - operativos;
    const eventosPend = events.filter((e) => e.estado === 'pendiente').length;
    return { activos, needs, abiertas, operativos, mantencion, eventosPend };
  }, [reports, grifos, aid, events]);

  // Serie de las últimas 12 semanas y semana pico para destacarla en el gráfico de área
  const weekly = useMemo(() => {
    const w = weeklyReports(reports, 12);
    return w.map((item) => ({
      ...item,
      total: (item.incendio || 0) + (item.inundacion || 0) + (item.transito || 0) + (item.otro || 0),
    }));
  }, [reports]);

  const types = useMemo(() => byType(reports), [reports]);

  const peakPoint = useMemo(() => {
    if (!weekly.length) return null;
    return weekly.reduce((best, cur) => (cur.total >= best.total ? cur : best), weekly[0]);
  }, [weekly]);

  const selectedReport = useMemo(
    () => visibleReports.find((r) => r.id === selectedId) || visibleReports[0] || reports[0] || null,
    [visibleReports, reports, selectedId]
  );

  // Grifo más cercano al reporte seleccionado para la ficha técnica y respaldo de sector
  const nearestHydrant = useMemo(() => {
    if (!selectedReport || !grifos.length) return grifos[0] || null;
    let best = grifos[0];
    let minD = 999999;
    for (const g of grifos) {
      const d = getDistMeters(selectedReport.lat, selectedReport.lng, g.lat, g.lng);
      if (d < minD) {
        minD = d;
        best = { ...g, dist: d };
      }
    }
    return best;
  }, [selectedReport, grifos]);

  // Formatea contadores a dos dígitos para la tarjeta KPI (ej. 04)
  const fmt2 = (n) => String(n).padStart(2, '0');

  const reportCode = selectedReport ? shortCode(selectedReport.id) : '8399';

  // Si el reporte no trae texto de sector, usamos la calle del grifo más cercano como referencia
  const reportSector = useMemo(() => {
    if (!selectedReport) return 'Sector Urbano Valdivia';
    if (selectedReport.sector) return selectedReport.sector;
    if (selectedReport.ubicacion) return selectedReport.ubicacion;
    if (nearestHydrant?.ubicacion) return nearestHydrant.ubicacion;
    return 'Sector Centro · Valdivia';
  }, [selectedReport, nearestHydrant]);

  // Banderas para la tabla de verificación técnica del reporte seleccionado
  const hasPhoto = Boolean(selectedReport?.foto);
  const isValidated = selectedReport?.estado === 'validado';
  const hasConfirmations = ((selectedReport?.likes?.length || selectedReport?.confirmaciones?.length || 0) > 0);
  const isSpam = Boolean(selectedReport?.isShadowbanned);

  return (
    <div className="page server-dashboard-page">
      {/* Encabezado principal con resumen en vivo de grifos y emergencias activas */}
      <div className="server-header-row">
        <div>
          <div className="server-title-line">
            <h1 className="server-main-title">Emergencias y Red Activa - Valdivia</h1>
            <span className="server-green-pill">
              {grifos.length} Grifos · {m.activos} Activas
            </span>
          </div>
          <p className="server-subtitle">
            Geolocalización en tiempo real de reportes ciudadanos, red de grifos y operativos en curso
          </p>
        </div>
      </div>

      {/* Grilla principal: mapa y gráficos a la izquierda, KPI y ficha de control a la derecha */}
      <div className="server-main-grid">
        {/* Columna izquierda: mapa en vivo arriba y dos gráficos semanales abajo */}
        <div className="server-left-col">
          <div className="server-map-wrapper" ref={mapRef}>
            <LiveMap
              reports={reports}
              grifos={grifos}
              events={events}
              height={isFullscreen ? 'calc(100vh - 40px)' : 430}
              visualStyle="vector"
              selectedReportId={selectedReport?.id}
              onSelectReport={(r) => setSelectedId(r.id)}
              onValidateReport={(r) => actions.setEstado(r, 'validado')}
              defaultLayers={{ reportes: true, grifos: false, eventos: true }}
            />
          </div>

          {/* Gráficos semanales de volumen total y desglose por tipo de emergencia */}
          <div className="server-charts-row">
            {/* Curva de área con el total de reportes por semana */}
            <div className="card server-chart-card">
              <div className="server-chart-head">
                <h4>Rendimiento Semanal</h4>
                <button type="button" className="server-mini-pill" onClick={() => go('analytics')}>
                  Reportes recibidos ▾
                </button>
              </div>
              <div style={{ height: 175 }}>
                <ResponsiveContainer>
                  <AreaChart data={weekly} margin={{ left: -24, right: 10, top: 18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="perfGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f97316" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="#f97316" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#eef2f6" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10.5 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 10.5 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTip labelFmt={(l) => `Semana ${l}`} />} />
                    <Area
                      type="monotone"
                      dataKey="total"
                      name="Total reportes"
                      stroke="#ea580c"
                      strokeWidth={2.5}
                      fill="url(#perfGrad)"
                    />
                    {peakPoint && (
                      <ReferenceDot
                        x={peakPoint.label}
                        y={peakPoint.total}
                        r={5}
                        fill="#ea580c"
                        stroke="#fff"
                        strokeWidth={2}
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Áreas apiladas por categoría para ver cómo cambia cada tipo en el tiempo */}
            <div className="card server-chart-card">
              <div className="server-chart-head">
                <h4>Distribución Temporal</h4>
                <div className="server-chart-legend">
                  {types.map((t) => (
                    <span key={t.key}>
                      <i style={{ background: t.color }} />
                      {t.name}
                    </span>
                  ))}
                </div>
              </div>
              <div style={{ height: 175 }}>
                <ResponsiveContainer>
                  <AreaChart data={weekly} margin={{ left: -24, right: 10, top: 14, bottom: 0 }}>
                    <defs>
                      {types.map((t) => (
                        <linearGradient key={t.key} id={`srv-${t.key}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={t.color} stopOpacity={0.45} />
                          <stop offset="100%" stopColor={t.color} stopOpacity={0.05} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid stroke="#eef2f6" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10.5 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 10.5 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTip labelFmt={(l) => `Semana ${l}`} />} />
                    {types.map((t) => (
                      <Area
                        key={t.key}
                        type="monotone"
                        dataKey={t.key}
                        name={t.name}
                        stackId="1"
                        stroke={t.color}
                        strokeWidth={2}
                        fill={`url(#srv-${t.key})`}
                      />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>

        {/* Columna derecha: contador de emergencias activas y ficha técnica del reporte seleccionado */}
        <div className="server-right-col">
          {/* Tarjeta KPI con acceso directo al módulo de reportes */}
          <div className="pastel-stat-card mint" onClick={() => go('reports')} title="Ver reportes activos">
            <div className="pastel-stat-ic">
              <Database size={20} />
            </div>
            <div className="pastel-stat-label">Emergencias Activas</div>
            <div className="pastel-stat-num">{fmt2(m.activos)}</div>
          </div>

          {/* Ficha de detalle técnico y matriz de verificaciones del reporte activo */}
          <div className="card server-detail-card">
            <div className="server-detail-eyebrow">
              {selectedReport
                ? `Punto Activo · ${tipoInfo(selectedReport.tipo).label}`
                : 'Nodo Central Valdivia'}
            </div>
            <div className="server-detail-ip">Reporte #{reportCode}</div>
            <div className="server-detail-location">
              <MapPin size={13} style={{ flexShrink: 0, color: 'var(--ember)' }} />
              <span>{reportSector}</span>
            </div>

            {/* Matriz rápida de chequeos automáticos y comunitarios sobre el reporte */}
            <table className="server-check-table">
              <thead>
                <tr>
                  <th>Servicio / Control</th>
                  <th>Sinc.</th>
                  <th>Activo</th>
                  <th>Verif.</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>geolocalizacion.gps</td>
                  <td className="ck-ok">✓</td>
                  <td className="ck-ok">✓</td>
                  <td className="ck-ok">✓</td>
                </tr>
                <tr>
                  <td>red.grifos.cercanos</td>
                  <td className="ck-ok">✓</td>
                  <td className="ck-ok">✓</td>
                  <td className="ck-ok">✓</td>
                </tr>
                <tr>
                  <td>confirmacion.vecinal</td>
                  <td className="ck-ok">✓</td>
                  <td className={hasConfirmations ? 'ck-ok' : 'ck-no'}>{hasConfirmations ? '✓' : '✕'}</td>
                  <td className={hasConfirmations ? 'ck-ok' : 'ck-no'}>{hasConfirmations ? '✓' : '✕'}</td>
                </tr>
                <tr>
                  <td>evidencia.fotografica</td>
                  <td className={hasPhoto ? 'ck-ok' : 'ck-no'}>{hasPhoto ? '✓' : '✕'}</td>
                  <td className={hasPhoto ? 'ck-ok' : 'ck-no'}>{hasPhoto ? '✓' : '✕'}</td>
                  <td className={hasPhoto ? 'ck-ok' : 'ck-no'}>{hasPhoto ? '✓' : '✕'}</td>
                </tr>
                <tr>
                  <td>validacion.central</td>
                  <td className="ck-ok">✓</td>
                  <td className={isValidated ? 'ck-ok' : 'ck-no'}>{isValidated ? '✓' : '✕'}</td>
                  <td className={isValidated ? 'ck-ok' : 'ck-no'}>{isValidated ? '✓' : '✕'}</td>
                </tr>
                <tr>
                  <td>despacho.operativo</td>
                  <td className={isValidated ? 'ck-ok' : 'ck-no'}>{isValidated ? '✓' : '✕'}</td>
                  <td className={isValidated ? 'ck-ok' : 'ck-no'}>{isValidated ? '✓' : '✕'}</td>
                  <td className={!isSpam && isValidated ? 'ck-ok' : 'ck-no'}>{!isSpam && isValidated ? '✓' : '✕'}</td>
                </tr>
              </tbody>
            </table>

            {/* Metadatos clave del reporte y estado de la red de grifos */}
            <dl className="server-meta-kv">
              <dt>ID Reporte</dt>
              <dd>#{selectedReport ? shortCode(selectedReport.id) : '8399'} ({selectedReport?.estado || 'activo'})</dd>

              <dt>Grifo Apoyo</dt>
              <dd>
                {nearestHydrant
                  ? `#${nearestHydrant.id.replace('g_', '')} (${nearestHydrant.dist || 85}m)`
                  : 'Red Operativa'}
              </dd>

              <dt>Sector / Calle</dt>
              <dd>{nearestHydrant?.ubicacion || 'Valdivia Urbano'}</dd>

              <dt>Reportado por</dt>
              <dd>{selectedReport?.autor || 'Comunidad ValdiviApp'}</dd>

              <dt>Red Hídrica</dt>
              <dd>{pct(m.operativos, grifos.length)}% operativa ({m.operativos} grifos)</dd>
            </dl>

            {selectedReport && (
              <div className="server-detail-actions">
                <button
                  type="button"
                  className="btn sm"
                  style={{ flex: 1 }}
                  onClick={() => setDrawerReport(selectedReport)}
                >
                  <Eye size={14} /> Ver ficha
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Carrusel inferior con las tarjetas desplegables de reportes en curso */}
      <div className="mt">
        <TrackBottomDock
          reports={reports}
          grifos={grifos}
          events={events}
          selectedId={selectedReport?.id}
          onSelect={(r) => setSelectedId(r.id)}
          onOpenDrawer={(r) => setDrawerReport(r)}
        />
      </div>

      {drawerReport && (
        <ReportDrawer
          r={reports.find((x) => x.id === drawerReport.id) || drawerReport}
          onClose={() => setDrawerReport(null)}
          actions={actions}
        />
      )}
    </div>
  );
}
