// Cascarón principal del backoffice web: barra lateral adaptable, cabecera móvil,
// cambio de tema claro/oscuro, cierre automático por inactividad y sincronización de grifos.
// Envuelve todas las vistas administrativas que ve el operador después de iniciar sesión.

import { useState, useEffect } from 'react';
import {
  LogOut, Home, MessageSquarePlus, Users, BarChart3, AlertTriangle,
  CalendarDays, Droplets, HandHeart, Bell, Map, PanelLeftClose, PanelLeftOpen, Sun, Moon, Menu, X
} from 'lucide-react';
import { logout } from '../firebase';

export default function Layout({ children, me, view, setView, suggestions = [], reports = [] }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Bloquear scroll de fondo cuando el menú móvil está abierto
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  // Cerrar menú móvil con tecla Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectView = (id) => {
    setView(id);
    setMobileOpen(false);
  };
  // Recordamos el tema elegido en localStorage para mantenerlo al recargar
  const [lightMode, setLightMode] = useState(() => {
    const saved = localStorage.getItem('valdiviapp-theme');
    if (saved) return saved === 'light';
    return document.documentElement.classList.contains('theme-light');
  });

  useEffect(() => {
    document.documentElement.classList.toggle('theme-light', lightMode);
    localStorage.setItem('valdiviapp-theme', lightMode ? 'light' : 'dark');
  }, [lightMode]);

  const toggleTheme = () => setLightMode(prev => !prev);

  // Cierre de sesión automático tras 15 minutos sin actividad de mouse, teclado o pantalla táctil
  useEffect(() => {
    let timeout;
    const INACTIVITY_LIMIT = 15 * 60 * 1000; // 15 minutos en milisegundos

    const resetTimer = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        alert('Sesión cerrada por inactividad (15 minutos). Medida de seguridad obligatoria para operadores y administradores.');
        logout();
      }, INACTIVITY_LIMIT);
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach(e => window.addEventListener(e, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(timeout);
      events.forEach(e => window.removeEventListener(e, resetTimer));
    };
  }, []);

  // Al entrar al panel verificamos que Firestore tenga los 989 grifos reales de Valdivia
  // y reparamos textos con codificación dañada (mojibake) en reportes o grifos si aparece alguno
  useEffect(() => {
    import('../store').then(({ mutate, fixMojibake }) => {
      import('../demoData').then(({ PREMIUM_STATE }) => {
        mutate(s => {
          const hasDirtyGrifos = (s.grifos || []).some(g => /[ÃÂ]/.test(g.ubicacion || '') || /[ÃÂ]/.test(g.nombre || ''));
          const hasDirtyReports = (s.reports || []).some(r => /[ÃÂ]/.test(r.ubicacion || '') || /[ÃÂ]/.test(r.titulo || '') || /[ÃÂ]/.test(r.descripcion || ''));
          if (!s.grifos || s.grifos.length !== 989) {
            console.log("Inyectando 989 grifos reales a Firebase...");
            const newState = fixMojibake({ ...s, ...PREMIUM_STATE, grifos: PREMIUM_STATE.grifos });
            // Enlazamos el usuario admin de la base al UID real que inició sesión
            const adminUser = newState.users?.find(u => u.role === 'admin');
            if (adminUser) adminUser.id = me.id;
            return newState;
          }
          if (hasDirtyGrifos || hasDirtyReports) {
            console.log("Normalizando tildes y eñes en direcciones de Firebase...");
            return fixMojibake({ ...s, grifos: PREMIUM_STATE.grifos });
          }
          return s;
        });
      });
    });
  }, [me.id]);

  // En tablets contraemos el menú lateral por defecto, en pantallas chicas (<= 900px) se usa el cajón móvil completo
  useEffect(() => {
    const check = () => {
      if (window.innerWidth < 1024 && window.innerWidth > 900) setCollapsed(true);
      else setCollapsed(false);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Contamos las sugerencias pendientes para mostrar la insignia naranja en el menú
  const pendingSuggestions = (suggestions || []).filter(s => s.estado === 'pendiente').length;
  const ticketBadgeCount = pendingSuggestions;

  // Estructura de navegación lateral agrupada por áreas del backoffice
  const menu = [
    { sep: 'NAVEGACIÓN PRINCIPAL' },
    { id: 'overview', icon: Home, label: 'Panel Principal' },
    { id: 'track', icon: Map, label: 'Mapa en Vivo', trackTag: true },
    { id: 'reports', icon: AlertTriangle, label: 'Reportes' },
    { id: 'hydrants', icon: Droplets, label: 'Red de Grifos' },
    { id: 'users', icon: Users, label: 'Gestión de Usuarios' },
    { sep: 'GESTIÓN Y COMUNIDAD' },
    { id: 'events', icon: CalendarDays, label: 'Eventos' },
    { id: 'aid', icon: HandHeart, label: 'Acopio y Ayuda' },
    { id: 'analytics', icon: BarChart3, label: 'Estadísticas' },
    { sep: 'NOTIFICACIONES' },
    { id: 'suggestions', icon: MessageSquarePlus, label: 'Buzón Ciudadano', orangeBadge: ticketBadgeCount },
    { id: 'audit', icon: Bell, label: 'Alertas y Bitácora' }
  ];

  const currentItem = menu.find((m) => m.id === view);
  const currentViewLabel = currentItem?.label || 'Panel';

  return (
    <div className={`shell ${collapsed && !mobileOpen ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-nav-open' : ''}`}>
      {/* Fondo oscuro detrás del cajón de navegación en móviles */}
      {mobileOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Barra superior exclusiva para móviles */}
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={() => setMobileOpen(true)}
          aria-label="Abrir menú de navegación"
        >
          <Menu size={22} />
          {ticketBadgeCount > 0 && (
            <span className="mobile-badge-dot" />
          )}
        </button>

        <div className="mobile-brand" onClick={() => handleSelectView('overview')}>
          <img
            src="/logo.png"
            alt="ValdiviApp"
            className="mobile-logo"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <div className="mobile-brand-names">
            <span className="mobile-app-name">Valdivi<b>App</b></span>
            <span className="mobile-view-tag">{currentViewLabel}</span>
          </div>
        </div>

        <div className="mobile-topbar-actions">
          <button
            type="button"
            className="mobile-action-btn"
            onClick={toggleTheme}
            aria-label={lightMode ? 'Modo oscuro' : 'Modo claro'}
            title={lightMode ? 'Modo oscuro' : 'Modo claro'}
          >
            {lightMode ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <div className="mobile-user-pill" title={me.nombre || 'Administrador'}>
            <span className="mobile-user-dot" />
            <span className="mobile-user-init">{(me.nombre || me.email || 'A').charAt(0).toUpperCase()}</span>
          </div>
        </div>
      </header>

      <aside className={`sidebar ${mobileOpen ? 'is-mobile-open' : ''}`}>
        {/* Cabecera móvil con botón cerrar */}
        <div className="mobile-sidebar-header">
          <div className="mobile-sidebar-brand">
            <img
              src="/logo.png"
              alt="ValdiviApp"
              style={{ width: 26, height: 26, borderRadius: 7 }}
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <span>Valdivi<b>App</b> Central</span>
          </div>
          <button
            type="button"
            className="mobile-sidebar-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Cerrar menú lateral"
          >
            <X size={19} />
          </button>
        </div>

        {/* Tarjeta superior con el perfil y el rol del usuario conectado */}
        <div className="sidebar-profile-top">
          <div className="profile-avatar-ring">
            <img
              src="/logo.png"
              alt={me.nombre || 'Admin'}
              className="profile-avatar-img"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <button
              type="button"
              className="profile-avatar-badge"
              onClick={toggleTheme}
              title={lightMode ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
            >
              {lightMode ? <Moon size={11} /> : <Sun size={11} />}
            </button>
          </div>
          <div className="profile-meta">
            <div className="profile-name-row">
              <span className="online-dot" />
              <b>{(me.nombre || me.email || 'Administrador').replace(/\s*\(Tú\)/i, '')}</b>
            </div>
            <div className="profile-role-sub">
              {me.role === 'admin' ? 'ADMINISTRADOR · VALDIVIAPP' : 'OPERADOR CENTRAL'}
            </div>
          </div>
        </div>

        <nav className="nav-group">
          {menu.map((m, i) => {
            if (m.sep) {
              return (
                <div key={i} className="nav-separator-wrap">
                  <div className="nav-label">{m.sep}</div>
                  <div className="nav-sep-line" />
                </div>
              );
            }
            const active = view === m.id;
            return (
              <button
                key={m.id}
                className={`nav-item ${active ? 'active' : ''} ${m.trackTag && active ? 'has-track-pill' : ''}`}
                onClick={() => handleSelectView(m.id)}
                title={collapsed ? m.label : undefined}
              >
                <m.icon size={17} strokeWidth={active ? 2.3 : 1.9} />
                <span className="nav-item-text">{m.label}</span>

                {m.trackTag && active && (
                  <span className="track-floating-tag">EN VIVO</span>
                )}

                {m.orangeBadge > 0 && (
                  <span className="nav-orange-pill">{m.orangeBadge}</span>
                )}

                {m.badge > 0 && (
                  <span className="nav-soft-pill">{m.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <button
            type="button"
            className="sidebar-help-btn"
            onClick={toggleTheme}
            title={collapsed ? (lightMode ? 'Modo oscuro' : 'Modo claro') : undefined}
          >
            {lightMode ? <Moon size={17} /> : <Sun size={17} />}
            <span className="sidebar-btn-text">{lightMode ? 'Modo oscuro' : 'Modo claro'}</span>
          </button>

          <button
            type="button"
            className="sidebar-help-btn collapse-toggle-desktop"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
          >
            <div className={`collapse-icon-anim ${collapsed ? 'is-collapsed' : ''}`}>
              <PanelLeftClose size={17} />
            </div>
            <span className="sidebar-btn-text">{collapsed ? 'Expandir' : 'Vista compacta'}</span>
          </button>

          <button
            type="button"
            className="sidebar-help-btn logout-link"
            onClick={logout}
            title={collapsed ? 'Cerrar sesión' : undefined}
          >
            <LogOut size={17} />
            <span className="sidebar-btn-text">Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="content">
          {children}
        </div>
      </main>
    </div>
  );
}
