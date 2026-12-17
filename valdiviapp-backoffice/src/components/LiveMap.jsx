// Mapa operativo en tiempo real para el resumen y la vista de seguimiento del backoffice.
// Muestra emergencias activas, los grifos de Valdivia y eventos comunitarios sobre OpenStreetMap,
// con cálculo automático del grifo operativo más cercano cuando se selecciona un incendio.

import { useMemo, useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, CircleMarker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Siren, Droplets, CalendarDays, ZoomIn, ZoomOut, Clock
} from 'lucide-react';
import { tipoInfo, REPORT_ESTADOS, GRIFO_ESTADOS, reportDate, fmtDate, isReportRecent } from '../utils';

// Centro geográfico por defecto sobre Valdivia
const VALDIVIA = [-39.8255, -73.2380];

// Iconos SVG en línea para dibujar marcadores nítidos en divIcon sin depender de imágenes externas
const TIPO_SVG = {
  incendio: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>`,
  inundacion: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/></svg>`,
  transito: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m10.065 12.493-6.18 1.318a.934.934 0 0 1-1.108-.702l-.537-2.15a1.07 1.07 0 0 1 .691-1.265l13.504-4.44"/><path d="m13.56 11.747 4.332-.924"/><path d="m16 21-3.105-6.21"/><path d="M16.485 5.94a2 2 0 0 1 1.455-2.425l1.09-.272a1 1 0 0 1 1.212.727l1.515 6.06a1 1 0 0 1-.727 1.213l-1.09.272a2 2 0 0 1-2.425-1.455z"/><path d="m6.158 8.633 1.114 4.456"/><path d="m8 21 3.105-6.21"/></svg>`,
  otro: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/></svg>`,
};

// Caché de iconos Leaflet por combinación visual para no recrear instancias DOM en cada render
const iconCache = {};

// Genera un marcador personalizado en estilo "track" (ficha compacta) o "vector" (radar con pulso)
function createRichPin({ idCode, label, color, tipo, isSelected, isPending, visualStyle }) {
  const key = `${idCode}_${color}_${tipo}_${isSelected}_${isPending}_${visualStyle}`;
  if (iconCache[key]) return iconCache[key];

  const svg = TIPO_SVG[tipo] || TIPO_SVG.otro;

  if (visualStyle === 'track') {
    const badgeBg = isSelected ? '#5b5fc7' : isPending ? '#ef4444' : '#18181b';
    iconCache[key] = L.divIcon({
      className: 'custom-leaflet-pin',
      html: `
        <div class="track-pin-wrap ${isSelected ? 'selected' : ''}" style="--pin-c:${color}">
          <div class="track-pin-tag" style="background:${badgeBg}">${idCode}</div>
          <div class="track-pin-node">
            <span class="track-pin-icon">${svg}</span>
          </div>
          ${isSelected || isPending ? '<div class="track-pin-pulse"></div>' : ''}
        </div>
      `,
      iconSize: [64, 54],
      iconAnchor: [32, 36],
    });
  } else {
    const ringColor = isSelected ? '#7cd957' : color;
    iconCache[key] = L.divIcon({
      className: 'custom-leaflet-pin',
      html: `
        <div class="server-pin-wrap ${isSelected ? 'selected' : ''} ${isPending ? 'pending' : ''}" style="--pin-c:${ringColor}; --icon-c:${color}">
          ${isSelected ? '<div class="server-radar-outer"></div><div class="server-radar-mid"></div>' : ''}
          ${!isSelected && isPending ? '<div class="server-radar-soft"></div>' : ''}
          <div class="server-pin-circle">
            <span class="server-pin-svg">${svg}</span>
          </div>
          <div class="server-pin-label">${label}</div>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });
  }

  return iconCache[key];
}

// Banderilla roja para marcar el grifo de apoyo en el mapa al seleccionar un incendio
const flagDestIcon = L.divIcon({
  className: 'custom-leaflet-pin',
  html: `
    <div class="dest-flag-pin">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="#ef4444" stroke="#b91c1c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
        <line x1="4" x2="4" y1="22" y2="15"/>
      </svg>
    </div>
  `,
  iconSize: [24, 24],
  iconAnchor: [6, 22],
});

// Reemplaza los botones nativos de Leaflet y centra la cámara cuando se elige un reporte desde la lista
function MapZoomControls({ centerTarget }) {
  const map = useMap();

  // Asegurar que Leaflet recalcule el tamaño correctamente al montar o redimensionar
  useEffect(() => {
    const timers = [50, 200, 320, 600].map((t) => setTimeout(() => map.invalidateSize(), t));
    return () => timers.forEach(clearTimeout);
  }, [map]);

  useEffect(() => {
    if (centerTarget && centerTarget.lat && centerTarget.lng) {
      map.flyTo([centerTarget.lat, centerTarget.lng], Math.max(map.getZoom(), 14), { duration: 0.6 });
    }
  }, [centerTarget, map]);

  return (
    <div className="map-zoom-pill">
      <button type="button" onClick={() => map.zoomIn()} title="Acercar mapa" aria-label="Acercar">
        <ZoomIn size={15} />
      </button>
      <button type="button" onClick={() => map.zoomOut()} title="Alejar mapa" aria-label="Alejar">
        <ZoomOut size={15} />
      </button>
    </div>
  );
}

// Fórmula de Haversine para medir distancia en línea recta (metros) entre dos coordenadas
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

/**
 * Mapa principal del panel: filtra reportes visibles, calcula rutas a grifos y gestiona las capas activas.
 */
export default function LiveMap({
  reports = [],
  grifos = [],
  events = [],
  height = 420,
  toggles = true,
  defaultLayers = { reportes: true, grifos: false, eventos: true },
  onSelectReport,
  selectedReportId,
  visualStyle: initialStyle = 'vector',
  zoom = 13,
  center = VALDIVIA,
}) {
  const [layers, setLayers] = useState(defaultLayers);
  const [visualStyle] = useState(initialStyle);
  const [clickedReportId, setClickedReportId] = useState(null);
  const [onlyRecent, setOnlyRecent] = useState(true);

  // Enciende o apaga cada capa y limpia la selección si se oculta la capa de reportes
  const flip = (k) =>
    setLayers((l) => {
      const next = { ...l, [k]: !l[k] };
      if (k === 'reportes' && !next.reportes) {
        setClickedReportId(null);
      }
      return next;
    });

  // Filtra reportes con ubicación válida que no estén cerrados ni archivados.
  // Si toggles está activo (modo operativo) oculta reportes comunitarios con 3 o más dislikes
  // y restringe a las últimas 3 horas cuando onlyRecent está encendido.
  const visibleReports = useMemo(
    () => reports.filter((r) => {
      if (r.estado === 'rechazado' || r.estado === 'cerrado' || r.estado === 'desmentido' || r.estado === 'resuelto' || r.estado === 'archivado' || !r.lat || !r.lng) return false;
      if (toggles && Array.isArray(r.dislikes) && r.dislikes.length >= 3 && !r.isOfficial && r.origen !== 'backoffice') return false;
      if (onlyRecent && !isReportRecent(r)) return false;
      return true;
    }),
    [reports, onlyRecent, toggles]
  );

  // Reporte presionado explícitamente en el mapa
  const clickedReport = useMemo(
    () => (layers.reportes && clickedReportId ? visibleReports.find((r) => r.id === clickedReportId) || null : null),
    [layers.reportes, visibleReports, clickedReportId]
  );

  const activeSelId = clickedReportId || selectedReportId || null;
  const selectedReport = useMemo(
    () => (layers.reportes && activeSelId ? visibleReports.find((r) => r.id === activeSelId) || null : null),
    [layers.reportes, visibleReports, activeSelId]
  );

  // Busca el grifo operativo más cercano (descarta los fuera de servicio) solo al hacer clic en un incendio
  const nearestHydrant = useMemo(() => {
    if (!layers.reportes || !clickedReport || clickedReport.tipo !== 'incendio' || !grifos.length) return null;
    let best = null;
    let bestDist = Infinity;
    for (const g of grifos) {
      if (!g.lat || !g.lng || g.estado === 'fuera de servicio') continue;
      const d = getDistMeters(clickedReport.lat, clickedReport.lng, g.lat, g.lng);
      if (d < bestDist) {
        bestDist = d;
        best = { ...g, dist: d };
      }
    }
    return best;
  }, [layers.reportes, clickedReport, grifos]);

  const handleSelect = (r) => {
    setClickedReportId((prev) => (prev === r.id ? prev : r.id));
    if (onSelectReport) onSelectReport(r);
  };

  // Toma los últimos 4 dígitos del ID para armar una etiqueta corta en los pines estilo track
  const shortCode = (id = '') => {
    const digits = String(id).replace(/\D/g, '');
    return digits ? digits.slice(-4).padStart(4, '8') : '8399';
  };

  const coordLabel = (r) => {
    if (!r?.id) return 'Reporte';
    return `Reporte #${shortCode(r.id)}`;
  };

  return (
    <div className={`map-box style-${visualStyle}`} style={{ height }}>
      <MapContainer center={center} zoom={zoom} style={{ height: '100%', width: '100%' }} scrollWheelZoom zoomControl={false}>
        {/* Tiles 100% libres de OpenStreetMap (no requieren API Key) */}
        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapZoomControls centerTarget={selectedReportId ? selectedReport : null} />

        {/* Línea de ruta y banderita: solo al presionar un reporte de categoría incendio y con la capa de reportes activa */}
        {layers.reportes && clickedReport && clickedReport.tipo === 'incendio' && nearestHydrant && (
          <>
            <Polyline
              positions={[
                [clickedReport.lat, clickedReport.lng],
                [nearestHydrant.lat, nearestHydrant.lng],
              ]}
              pathOptions={{
                color: visualStyle === 'track' ? '#18181b' : '#ef4444',
                weight: 2.5,
                opacity: 0.85,
                dashArray: '6 6',
              }}
            />
            <Marker position={[nearestHydrant.lat, nearestHydrant.lng]} icon={flagDestIcon}>
              <Popup>
                <b>Grifo de apoyo #{nearestHydrant.id.replace('g_', '')}</b>
                <div className="muted small">{nearestHydrant.ubicacion}</div>
                <div style={{ marginTop: 4, fontWeight: 700, color: '#10b981' }}>
                  A {nearestHydrant.dist} m del incendio
                </div>
              </Popup>
            </Marker>
          </>
        )}

        {layers.grifos && // Verde si está operativo, ámbar si está en mantención
          grifos.map((g) => {
            const est = GRIFO_ESTADOS[g.estado] || GRIFO_ESTADOS.operativo;
            const c = g.estado === 'mantencion' ? '#f59e0b' : '#10b981';
            return (
              <CircleMarker
                key={g.id}
                center={[g.lat, g.lng]}
                radius={4.5}
                pathOptions={{ color: '#fff', fillColor: c, fillOpacity: 0.9, weight: 1.5 }}
              >
                <Popup>
                  <b>Grifo {g.id.replace('g_', '#')}</b>
                  <div className="muted small">{g.ubicacion}</div>
                  <div style={{ marginTop: 6 }}>
                    {est.label} · {g.modelo} · Ø{g.diam_grifo} mm
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}

        {layers.eventos && // Eventos comunitarios con coordenadas válidas
          events
            .filter((e) => e.lat && e.lng)
            .map((e) => (
              <CircleMarker
                key={e.id}
                center={[e.lat, e.lng]}
                radius={8}
                pathOptions={{
                  color: '#6366f1',
                  fillColor: '#818cf8',
                  fillOpacity: 0.35,
                  weight: 2,
                }}
              >
                <Popup>
                  <b>{e.titulo}</b>
                  <div className="muted small">
                    {e.lugar} · {e.fecha}
                  </div>
                </Popup>
              </CircleMarker>
            ))}

        {layers.reportes && // Pines de reportes visibles según los filtros y la capa activa
          visibleReports.map((r) => {
            const t = tipoInfo(r.tipo);
            const isSel = selectedReport?.id === r.id;
            const isPend = r.estado === 'pendiente';
            const pinColor =
              r.tipo === 'incendio'
                ? '#f43f5e'
                : r.tipo === 'inundacion'
                ? '#0ea5e9'
                : r.tipo === 'transito'
                ? '#f59e0b'
                : '#10b981';

            return (
              <Marker
                key={r.id}
                position={[r.lat, r.lng]}
                icon={createRichPin({
                  idCode: shortCode(r.id),
                  label: coordLabel(r),
                  color: pinColor,
                  tipo: r.tipo,
                  isSelected: isSel,
                  isPending: isPend,
                  visualStyle,
                })}
                eventHandlers={{
                  click: () => handleSelect(r),
                }}
              >
                <Popup>
                  <b style={{ color: pinColor }}>{r.tipo === 'otro' && r.tipoOtro ? r.tipoOtro : t.label}</b>
                  <div style={{ margin: '4px 0' }}>{r.desc}</div>
                  <div className="muted small">
                    {REPORT_ESTADOS[r.estado]?.label} · {fmtDate(reportDate(r))} · {(r.confirmaciones || []).length} confirmaciones
                  </div>
                </Popup>
              </Marker>
            );
          })}
      </MapContainer>

      {/* Controles de capas del mapa */}
      {toggles && (
        <div className="map-tools">
          <button
            type="button"
            className={`chip-toggle ${onlyRecent ? 'on' : ''}`}
            style={{ '--c': '#f59e0b' }}
            onClick={() => setOnlyRecent(!onlyRecent)}
            title={onlyRecent ? 'Mostrando sólo emergencias activas de la últimas 3 horas (< 3h). Clic para ver todo el historial.' : 'Mostrando todo el historial. Clic para ver sólo emergencias de la última hora.'}
          >
            <Clock size={13} /> {onlyRecent ? 'Activas (< 3h)' : 'Todo el historial'}
          </button>
          <button
            type="button"
            className={`chip-toggle ${layers.reportes ? 'on' : ''}`}
            style={{ '--c': '#f43f5e' }}
            onClick={() => flip('reportes')}
          >
            <Siren size={13} /> Reportes ({visibleReports.length})
          </button>
          <button
            type="button"
            className={`chip-toggle ${layers.grifos ? 'on' : ''}`}
            style={{ '--c': '#10b981' }}
            onClick={() => flip('grifos')}
          >
            <Droplets size={13} /> Grifos ({grifos.length})
          </button>
          <button
            type="button"
            className={`chip-toggle ${layers.eventos ? 'on' : ''}`}
            style={{ '--c': '#6366f1' }}
            onClick={() => flip('eventos')}
          >
            <CalendarDays size={13} /> Eventos
          </button>
        </div>
      )}
    </div>
  );
}
