// Componentes visuales base compartidos en todo el backoffice: notificaciones toast,
// tarjetas KPI con contador animado, modales, cajones laterales y ayudas para gráficos.
// Evita repetir estilos y comportamiento de portales/teclado en cada vista administrativa.

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleCheck, CircleX, X, Info } from 'lucide-react';

/* ---------- Notificaciones toast ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

// Provee la función push vía contexto y descarta cada aviso automáticamente a los 3,2 segundos
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((msg, type = 'ok') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.type === 'ok' ? <CircleCheck size={18} /> : <CircleX size={18} />}
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Insignias ---------- */
export function Badge({ color, children, dot = true, className = '' }) {
  return (
    <span className={`badge ${className}`} style={{ '--c': color }}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

// Avisa cuando una métrica del panel usa datos de demostración mientras no haya Firebase Analytics conectado
export function SimBadge() {
  return (
    <span className="badge sim" title="La app aún no registra este dato; se muestra una serie de demostración.">
      <Info size={11} /> Demo · requiere Firebase Analytics
    </span>
  );
}

/* ---------- Cabecera de página ---------- */
export function PageHead({ eyebrow, icon: Icon, title, accent, desc, subtitle, action, children }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && (
          <div className="eyebrow">
            {Icon && <Icon size={13} />} {eyebrow}
          </div>
        )}
        <h1 className="page-title">
          {title} {accent && <span className="grad">{accent}</span>}
        </h1>
        {(desc || subtitle) && <p className="page-desc">{desc || subtitle}</p>}
      </div>
      {(children || action) && <div className="row wrap">{children || action}</div>}
    </div>
  );
}

/* ---------- Contador animado ---------- */
// Anima cifras numéricas desde 0 con curva cúbica de desaceleración y formato chileno (es-CL)
export function Counter({ value, duration = 900 }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf;
    const start = performance.now();
    const from = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setN(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{n.toLocaleString('es-CL')}</>;
}

/* ---------- Tarjeta KPI ---------- */
export function Kpi({ icon: Icon, label, value, suffix, accent = 'var(--ember)', foot, delay = 0 }) {
  return (
    <div className="card kpi" style={{ '--accent': accent, animationDelay: `${delay}ms` }}>
      <div className="kpi-icon">
        <Icon size={19} />
      </div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">
        {typeof value === 'number' ? <Counter value={value} /> : value}
        {suffix && <small>{suffix}</small>}
      </div>
      {foot && <div className="kpi-foot">{foot}</div>}
    </div>
  );
}

/* ---------- Panel lateral y modales ---------- */
// Hook compartido para cerrar cualquier modal o drawer al presionar Escape
function useEsc(onClose) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

// Panel lateral montado en document.body mediante portal para evitar recortes por overflow del layout
export function Drawer({ title, subtitle, onClose, children, footer, headExtra }) {
  useEsc(onClose);
  return createPortal(
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={typeof title === 'string' ? title : 'Detalle'}>
        <div className="drawer-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            {headExtra}
            <h2 style={{ fontSize: 20, fontWeight: 800, wordBreak: 'break-word' }}>{title}</h2>
            {subtitle && <div className="muted small" style={{ marginTop: 4 }}>{subtitle}</div>}
          </div>
          <button className="btn icon ghost" onClick={onClose} aria-label="Cerrar" id="drawer-close" style={{ flexShrink: 0 }}>
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </>,
    document.body
  );
}

// Diálogo modal centrado, detiene la propagación del clic interno para no cerrarse al interactuar con el contenido
export function Modal({ title, subtitle, icon: Icon, accent, onClose, children, footer, wide = false }) {
  useEsc(onClose);
  return createPortal(
    <div className="overlay modal-overlay" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title} style={accent ? { '--accent': accent } : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="row" style={{ gap: 12, minWidth: 0 }}>
            {Icon && <div className="modal-ic"><Icon size={20} /></div>}
            <div style={{ minWidth: 0 }}>
              <h3 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h3>
              {subtitle && <div className="muted small" style={{ marginTop: 2 }}>{subtitle}</div>}
            </div>
          </div>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

// Exige escribir un motivo antes de confirmar acciones sensibles (rechazos, suspensiones o cierres) para dejar respaldo
export function ReasonModal({ title, label, confirmText, onConfirm, onClose, danger = true }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <div className="field">
        <label htmlFor="reason-input">{label}</label>
        <textarea
          id="reason-input"
          className="textarea"
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Escribe el motivo…"
        />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button className="btn ghost" onClick={onClose}>Cancelar</button>
        <button
          id="reason-confirm"
          className={`btn ${danger ? 'danger' : 'primary'}`}
          disabled={!reason.trim()}
          onClick={() => onConfirm(reason.trim())}
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
}

/* ---------- Selector segmentado ---------- */
export function Seg({ value, onChange, options, id }) {
  return (
    <div className="seg" id={id}>
      {options.map((o) => (
        <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.icon && <o.icon size={13} />}
          {o.label}
          {o.n !== undefined && <span className="n">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}

// Estado vacío genérico para listas o tablas sin resultados
export function Empty({ icon: Icon, title, text, desc }) {
  return (
    <div className="empty">
      {Icon && <Icon size={42} />}
      <b>{title}</b>
      {text || desc}
    </div>
  );
}

/* ---------- Tooltip para gráficos ---------- */
// Tooltip personalizado compatible con Recharts para respetar la paleta del backoffice
export function ChartTip({ active, payload, label, labelFmt }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tip">
      <b>{labelFmt ? labelFmt(label) : label}</b>
      {payload.map((p) => (
        <div className="r" key={p.dataKey} style={{ '--c': p.color || p.payload?.color }}>
          <i /> {p.name}: <strong>{p.value}</strong>
        </div>
      ))}
    </div>
  );
}

// Spinner circular simple para estados de carga puntuales
export function Loader({ size = 24, className = '' }) {
  return (
    <div className={`loader ${className}`} style={{ width: size, height: size, border: '2px solid var(--border)', borderTopColor: 'var(--ember)', borderRadius: '50%', animation: 'spin 1s linear infinite' }}>
      <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
