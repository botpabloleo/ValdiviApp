/**
 * Configuración e inicialización de Firebase para la app móvil.
 * Conecta ValdiviApp con el mismo proyecto de Firestore y Auth que usa el backoffice web,
 * guardando la sesión del usuario en AsyncStorage para que no tenga que loguearse cada vez.
 */
import { initializeApp } from 'firebase/app';
import { initializeAuth, getReactNativePersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

export const app = initializeApp(firebaseConfig);

// Usamos initializeAuth con AsyncStorage porque en React Native el SDK web no persiste solo
export const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage),
});
auth.languageCode = 'es';

// Firestore (base de datos en la nube)
export const db = getFirestore(app);
