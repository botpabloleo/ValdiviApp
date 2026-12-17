// Controles de formulario reutilizables para el backoffice: selector de chips,
// subida de fotos con compresión en el navegador y selector de punto en mapa de Valdivia.
// Mantienen las mismas reglas que la app móvil para que los datos en Firestore sean compatibles.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Search, X, LocateFixed, MapPin, ImagePlus, Trash2, Loader2, Expand, Shrink } from 'lucide-react';

// Coordenadas céntricas de Valdivia usadas como punto inicial si aún no hay marcador
export const VALDIVIA = { lat: -39.8142, lng: -73.2459 };

/* ---------- Chips (selector tipo "pill" igual que en la app) ---------- */
// Acepta strings simples o objetos { value, label, icon, color } para pintar cada categoría
export function Chips({ options, value, onChange, id }) {
  return (
    <div className="chips" id={id} role="radiogroup">
      {options.map((o) => {
        const opt = typeof o === 'string' ? { value: o, label: o } : o;
        const Icon = opt.icon;
        const on = value === opt.value;
        return (
          <button
            type="button"
            key={opt.value}
            role="radio"
            aria-checked={on}
            className={`chip ${on ? 'on' : ''}`}
            style={opt.color ? { '--c': opt.color } : undefined}
            onClick={() => onChange(opt.value)}
          >
            {Icon && <Icon size={14} />}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Fotos: se comprimen en el navegador ----------
   Se guardan como data-URL JPEG (aprox. 40 a 90 KB) dentro del mismo documento
   de Firestore que usa la app, así la foto también se ve en el teléfono. */
// Rechaza archivos sobre 20 MB, escala el lado mayor a 900px y rellena fondo blanco por si viene PNG con transparencia
export function compressImage(file, maxSide = 900, quality = 0.62) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('El archivo no es una imagen'));
    if (file.size && file.size > 20 * 1024 * 1024) return reject(new Error('La imagen no debe superar los 20 MB'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen inválida'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Zona de subida con soporte para arrastrar y soltar, vista previa y cambio rápido de imagen
export function PhotoInput({ id, value, onChange, label = 'Subir foto', hint = 'JPG, PNG o WebP (máx. 20 MB) · arrastra o haz clic', height = 150 }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState('');

  const handle = async (file) => {
    if (!file) return;
    setErr('');
    setBusy(true);
    try {
      onChange(await compressImage(file));
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  if (value) {
    return (
      <div className="photo-prev" style={{ height }}>
        <img src={value} alt="Vista previa" />
        <div className="photo-prev-actions">
          <button type="button" className="btn sm" onClick={() => ref.current?.click()}><ImagePlus size={14} /> Cambiar</button>
          <button type="button" className="btn sm danger icon" title="Quitar foto" onClick={() => onChange(null)}><Trash2 size={14} /></button>
        </div>
        <input ref={ref} id={id} type="file" accept="image/*" hidden onChange={(e) => handle(e.target.files?.[0])} />
      </div>
    );
  }

  return (
    <>
      <label
        htmlFor={id}
        className={`dropzone ${drag ? 'drag' : ''}`}
        style={{ height }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files?.[0]); }}
      >
        {busy ? <Loader2 size={22} className="spin" /> : <ImagePlus size={22} />}
        <b>{busy ? 'Procesando…' : label}</b>
        <span>{hint}</span>
      </label>
      <input ref={ref} id={id} type="file" accept="image/*" hidden onChange={(e) => handle(e.target.files?.[0])} />
      {err && <div className="form-error">{err}</div>}
    </>
  );
}

/* ---------- Selector de ubicación (mapa + buscador + GPS) ---------- */
const pickIcon = L.divIcon({
  className: '',
  html: '<div class="pick-pin"><span></span></div>',
  iconSize: [30, 40],
  iconAnchor: [15, 38],
});

// Escucha clics sobre el mapa de Leaflet para mover el marcador al punto elegido
function ClickHandler({ onPick }) {
  useMapEvents({ click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

// Centra la cámara cuando llega un resultado del buscador o del GPS del navegador
function MapController({ target }) {
  const map = useMap();
  useEffect(() => {
    // El modal entra con animación: recalculamos tamaño cuando termina.
    const t = setTimeout(() => map.invalidateSize(), 380);
    return () => clearTimeout(t);
  }, [map]);
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
  }, [target, map]);
  return null;
}

// Convierte latitud y longitud en una dirección corta usando Nominatim en español
export async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&accept-language=es&zoom=18&lat=${lat}&lon=${lng}`);
    const d = await r.json();
    if (!d?.address) return d?.display_name?.split(', ').slice(0, 3).join(', ') || null;
    const a = d.address;
    const calle = [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(' ');
    return [calle || a.amenity || a.building, a.suburb || a.neighbourhood, a.city || a.town || 'Valdivia'].filter(Boolean).join(', ');
  } catch {
    return null;
  }
}

function FullscreenUpdater({ fullscreen }) {
  const map = useMap();
  useEffect(() => {
    // Tiramos varios invalidateSize porque la transición CSS puede engañar a Leaflet
    const times = [0, 50, 150, 350];
    const timers = times.map(ms => setTimeout(() => map.invalidateSize(), ms));
    return () => timers.forEach(clearTimeout);
  }, [fullscreen, map]);
  return null;
}

// Picker completo de ubicación: clic o arrastre en mapa, buscador acotado a Valdivia y botón de GPS.
// También permite abrir el mapa en pantalla completa usando un portal para no quedar apretado dentro de modales.
export function LocationPicker({ value, onChange, onAddress, height = 300, accent = 'var(--ember)', radius }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [target, setTarget] = useState(null);
  const [addr, setAddr] = useState('');
  const [gpsErr, setGpsErr] = useState('');

  // Buscamos con debounce de 600 ms y viewbox fijo en Valdivia para evitar resultados de otras comunas
  useEffect(() => {
    if (q.trim().length < 3) { setResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&accept-language=es&limit=6&countrycodes=cl&viewbox=-73.42,-39.70,-73.10,-39.95&bounded=1&q=${encodeURIComponent(q)}`
        );
        setResults(await r.json());
      } catch {
        setResults([]);
      }
      setSearching(false);
    }, 600);
    return () => clearTimeout(t);
  }, [q]);

  // Espera 350 ms tras mover el pin para no saturar Nominatim mientras se arrastra
  useEffect(() => {
    if (!value) { setAddr(''); return; }
    let alive = true;
    setAddr('Obteniendo dirección…');
    const t = setTimeout(async () => {
      const a = await reverseGeocode(value.lat, value.lng);
      if (!alive) return;
      setAddr(a || 'Ubicación marcada');
      if (a) onAddress?.(a);
    }, 350);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.lat, value?.lng]);

  const pick = (p, fly = false) => {
    onChange(p);
    if (fly) setTarget(p);
  };

  const locate = () => {
    if (!navigator.geolocation) { setGpsErr('Tu navegador no permite geolocalización.'); return; }
    setGpsErr('');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { pick({ lat: pos.coords.latitude, lng: pos.coords.longitude }, true); setLocating(false); },
      () => { setGpsErr('No se pudo obtener tu ubicación. Revisa los permisos del navegador.'); setLocating(false); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const center = value || VALDIVIA;
  const [fullscreen, setFullscreen] = useState(false);

  // Mantiene el mismo JSX del mapa para reutilizarlo en vista normal o en pantalla completa
  const mapContent = (
    <>
      <MapContainer center={[center.lat, center.lng]} zoom={value ? 16 : 14} style={{ height: '100%', width: '100%' }} scrollWheelZoom zoomControl={false}>
        <FullscreenUpdater fullscreen={fullscreen} />
        <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <ClickHandler onPick={(p) => pick(p)} />
        <MapController target={target} />
        {value && (
          <Marker
            position={[value.lat, value.lng]}
            icon={pickIcon}
            draggable
            eventHandlers={{ dragend: (e) => { const ll = e.target.getLatLng(); pick({ lat: ll.lat, lng: ll.lng }); } }}
          />
        )}
      </MapContainer>

      <div className="loc-search">
        <div className="loc-search-box">
          {searching ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
          <input
            placeholder="Buscar calle en Valdivia…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          />
          {q && <button type="button" onClick={() => { setQ(''); setResults([]); }} aria-label="Limpiar"><X size={15} /></button>}
        </div>
        {results.length > 0 && (
          <div className="loc-results">
            {results.map((r) => (
              <button type="button" key={r.place_id} onClick={() => { pick({ lat: +r.lat, lng: +r.lon }, true); setQ(''); setResults([]); }}>
                <MapPin size={15} />
                <span>{r.display_name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <button type="button" className="loc-fab loc-fs-btn" onClick={() => setFullscreen(!fullscreen)} title={fullscreen ? "Reducir mapa" : "Ampliar mapa"}>
        {fullscreen ? <Shrink size={19} /> : <Expand size={19} />}
      </button>

      <button type="button" className="loc-fab" onClick={locate} disabled={locating} title="Usar mi ubicación actual">
        {locating ? <Loader2 size={19} className="spin" /> : <LocateFixed size={19} />}
      </button>

      {!value && <div className="loc-tip"><MapPin size={14} /> Haz clic en el mapa para marcar el punto</div>}
    </>
  );

  return (
    <div className="loc-picker" style={{ '--c': accent }}>
      {fullscreen ? (
        createPortal(
          <div className="loc-map fullscreen" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', zIndex: 99999 }}>
            {mapContent}
          </div>,
          document.body
        )
      ) : (
        <div className="loc-map" style={{ height }}>
          {mapContent}
        </div>
      )}

      <div className={`loc-status ${value ? 'ok' : ''}`}>
        <MapPin size={14} />
        {value ? (
          <span><b>{addr}</b><em className="mono">{value.lat.toFixed(5)}, {value.lng.toFixed(5)}</em></span>
        ) : (
          <span>Sin ubicación marcada{radius ? ` · ${radius}` : ''}</span>
        )}
        {value && <button type="button" className="btn ghost sm" onClick={() => onChange(null)}>Quitar</button>}
      </div>
      {gpsErr && <div className="form-error">{gpsErr}</div>}
    </div>
  );
}

/* ---------- Bloques de formulario ---------- */
// Agrupa campos relacionados bajo un paso numerado y una breve descripción
export function FormSection({ n, title, desc, children }) {
  return (
    <section className="form-sec">
      <div className="form-sec-head">
        {n && <span className="form-sec-n">{n}</span>}
        <div>
          <h4>{title}</h4>
          {desc && <p>{desc}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

// Envuelve cada input con su etiqueta, marca de opcional y texto de ayuda
export function Field({ label, htmlFor, hint, optional, children, style }) {
  return (
    <div className="field" style={style}>
      {label && (
        <label htmlFor={htmlFor}>
          {label} {optional && <span className="opt">(opcional)</span>}
        </label>
      )}
      {children}
      {hint && <span className="form-hint">{hint}</span>}
    </div>
  );
}
