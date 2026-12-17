// Configura e inicializa Firebase para el panel web de administración.
// Se conecta al mismo proyecto de la app móvil para compartir datos en tiempo real.
import { initializeApp } from 'firebase/app';
import { initializeFirestore } from 'firebase/firestore';
import { initializeAuth, browserSessionPersistence, signOut } from 'firebase/auth';

// Misma configuración que la app móvil (proyecto valdiviapp-c90ba).
// El backoffice lee y escribe el MISMO documento que usa la app,
// por lo que cualquier cambio se refleja en ambos lados.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = initializeApp(firebaseConfig);

// ignoreUndefinedProperties evita errores si algún campo opcional viene vacío
export const db = initializeFirestore(app, { ignoreUndefinedProperties: true });

// Usamos persistencia de sesión para que el acceso admin se cierre al cerrar la pestaña
export const auth = initializeAuth(app, {
  persistence: browserSessionPersistence,
});
// Mensajes de error y correos de Firebase Auth en español
auth.languageCode = 'es';

// Cierra la sesión activa del administrador en Firebase Auth
export const logout = async () => {
  try {
    await signOut(auth);
  } catch (err) {
    console.error('Error logging out:', err);
  }
};
