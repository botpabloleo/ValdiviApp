// Componente raíz del panel web (backoffice).
// Controla la navegación entre la portada pública, el acceso /admin
// y las vistas internas sincronizadas en tiempo real con Firestore.
import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';
import { subscribeState } from './store';
import { ToastProvider, Loader } from './components/ui';
import Layout from './components/Layout';
import Login from './views/Login';
import Landing from './views/Landing';
import Overview, { TrackView } from './views/Overview';
import Users from './views/Users';
import Analytics from './views/Analytics';
import Reports from './views/Reports';
import Events from './views/Events';
import Hydrants from './views/Hydrants';
import Aid from './views/Aid';
import Audit from './views/Audit';
import Suggestions from './views/Suggestions';

// Mapa de secciones internas del panel, navegamos por estado local en vez de usar URLs
const VIEWS = {
  overview: Overview,
  track: TrackView,
  users: Users,
  analytics: Analytics,
  reports: Reports,
  suggestions: Suggestions,
  events: Events,
  hydrants: Hydrants,
  aid: Aid,
  audit: Audit
};

export default function App() {
  // undefined mientras Firebase confirma si hay sesión abierta
  const [user, setUser] = useState(undefined);
  // null mientras llega la primera lectura de Firestore
  const [appState, setAppState] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState('overview');
  // La portada pública vive en "/" y el login de administración se abre por "/admin" o "/login"
  const [showAdminLogin, setShowAdminLogin] = useState(() => {
    const p = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    return p === '/admin' || p === '/login';
  });

  // Escucha el botón atrás/adelante del navegador para sincronizar la ruta /admin
  useEffect(() => {
    const onPop = () => {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '');
      setShowAdminLogin(p === '/admin' || p === '/login');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Vuelve desde el login administrativo a la portada pública
  const closeAdminLogin = () => {
    window.history.pushState({}, '', '/');
    setShowAdminLogin(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // 1. Suscripción al estado de sesión en Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, u => {
      setUser(u);
    });
    return unsub;
  }, []);

  // 2. Suscripción al estado global en Firestore, solo cuando hay sesión activa
  useEffect(() => {
    if (!user) {
      setAppState(null);
      return;
    }
    
    // Nos suscribimos al documento único compartido con la app móvil
    const unsub = subscribeState(
      (data) => {
        setAppState(data);
        setError(null);
      },
      (err) => {
        console.error("Data sync error:", err);
        setError("Error de sincronización o permisos insuficientes.");
      }
    );
    
    return unsub;
  }, [user]);

  // Pantalla de espera mientras Firebase revisa la sesión
  if (user === undefined) return <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Loader /></div>;
  
  // Portada pública editorial o Login administrativo (/admin)
  if (!user) {
    return showAdminLogin ? (
      <Login onBack={closeAdminLogin} />
    ) : (
      <Landing />
    );
  }

  // Espera la primera carga de Firestore o muestra aviso si fallaron los permisos
  if (!appState) {
    return (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20 }}>
        {error ? (
          <div className="card" style={{ maxWidth: 400, textAlign: 'center', borderColor: 'var(--ember)' }}>
            <div style={{ color: 'var(--ember)', marginBottom: 10 }}>Acceso Denegado</div>
            <p className="dim mb">{error}</p>
            <p className="small dim">Para acceder al Centro de Mando, tu cuenta debe estar registrada como administrador.</p>
            <button className="btn mt" onClick={() => auth.signOut()}>Volver</button>
          </div>
        ) : (
          <>
            <Loader size={30} />
            <div className="dim">Sincronizando estado global...</div>
          </>
        )}
      </div>
    );
  }

  // Busca al usuario conectado dentro del arreglo compartido para obtener su rol real
  const me = (appState.users || []).find(u => u.id === user.uid) || { id: user.uid, email: user.email, role: 'viewer', nombre: user.displayName || 'Admin' };

  const CurrentView = VIEWS[view] || Overview;

  return (
    <ToastProvider>
      <Layout
        me={me}
        view={view}
        setView={setView}
        suggestions={appState.suggestions || []}
        reports={appState.reports || []}
      >
        <CurrentView key={view} state={appState} me={me} go={setView} />
      </Layout>
    </ToastProvider>
  );
}
