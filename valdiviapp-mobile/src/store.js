/**
 * Manejo del estado global de la app (reportes, eventos, usuarios, grifos y ayuda).
 * Sincroniza los datos entre Firestore (documento appState/valdiviapp) y AsyncStorage
 * para que la app siga funcionando aunque se corte internet en terreno.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { auth, db } from "./firebase";
import { doc, getDoc, setDoc, onSnapshot } from "firebase/firestore";
import { seedState } from "./data/seed";
import { offloadStatePhotosToCloud, hydrateStatePhotosFromCloud } from "./services/cloudPhoto";

const KEY = "valdiviapp-state";
const SESSION_KEY = "valdiviapp-session";
let isPruningExpiredEvents = false;

/**
 * Calcula el timestamp local exacto en que termina un evento comunitario.
 * Usa fechaFin si viene definida (o fecha en caso contrario) y si no hay hora
 * de cierre explícita asume que vence al final del día (23:59:59.999).
 */
export function getEventEndTimestamp(ev) {
  if (!ev || typeof ev !== "object") return null;
  const rawEnd = ev.fechaFin && /^\d{4}-\d{2}-\d{2}/.test(String(ev.fechaFin).trim())
    ? String(ev.fechaFin).trim().slice(0, 10)
    : "";
  const dateMatches = String(rawEnd || ev.fecha || "").match(/\d{4}-\d{2}-\d{2}/g);
  if (!dateMatches || dateMatches.length === 0) return null;

  const endDateIso = dateMatches[dateMatches.length - 1];
  const startMatches = String(ev.fecha || "").match(/\d{4}-\d{2}-\d{2}/);
  const startDateIso = startMatches ? startMatches[0] : endDateIso;

  const [y, m, d] = endDateIso.split("-").map(Number);
  if (!y || !m || !d) return null;

  let endH = 23;
  let endM = 59;
  let extraDays = 0;

  const explicitHoraFin = ev.horaFin && String(ev.horaFin).trim().match(/^(\d{1,2}):(\d{2})/);
  const rangeMatch = !explicitHoraFin && ev.horario
    ? String(ev.horario).match(/(\d{1,2}):(\d{2})\s*(?:-|a|al|hasta)\s*(\d{1,2}):(\d{2})/i)
    : null;

  if (explicitHoraFin) {
    endH = Number(explicitHoraFin[1]);
    endM = Number(explicitHoraFin[2]);
  } else if (rangeMatch) {
    const startTotal = Number(rangeMatch[1]) * 60 + Number(rangeMatch[2]);
    const endTotal = Number(rangeMatch[3]) * 60 + Number(rangeMatch[4]);
    endH = Number(rangeMatch[3]);
    endM = Number(rangeMatch[4]);
    // Si el rango cruza la medianoche (ej. 22:00 a 02:00), sumamos un día al término
    if (endDateIso === startDateIso && endTotal < startTotal) {
      extraDays = 1;
    }
  }

  const dt = new Date(y, m - 1, d + extraDays, endH, endM, 59, 999);
  const ts = dt.getTime();
  return Number.isNaN(ts) ? null : ts;
}

// Revisa si un evento ya cumplió su fecha y hora de término para ocultarlo y borrarlo
export function isEventExpired(ev, nowMs = Date.now()) {
  const endTs = getEventEndTimestamp(ev);
  return endTs !== null && nowMs > endTs;
}

// Cuando migrateState filtra eventos vencidos, guardamos el estado limpio una sola vez
// para que desaparezcan también de Firestore y no queden pegados en el backoffice
async function pruneExpiredEventsIfNeeded(rawEventsCount, migratedState) {
  const nextCount = Array.isArray(migratedState?.events) ? migratedState.events.length : 0;
  if (isPruningExpiredEvents || nextCount >= rawEventsCount) return;
  isPruningExpiredEvents = true;
  try {
    await saveState(migratedState);
  } catch (e) {
    console.log("Aviso limpiando eventos vencidos:", e.message);
  } finally {
    isPruningExpiredEvents = false;
  }
}

// ============================================================
// Estrategia hibrida:
//   1. Al arrancar, intenta leer de Firestore (nube)
//   2. Si no hay conexion, lee de AsyncStorage (cache local)
//   3. Cada saveState() escribe en AsyncStorage y, si hay sesión activa, en Firestore
//   4. subscribeToState() escucha cambios en tiempo real
// ============================================================

// Carga inicial: intentamos leer Firestore primero y si falla caemos al caché local.
// Si tampoco hay nada guardado (primer uso), cargamos los datos semilla.
export async function loadState() {
  try {
    const docRef = doc(db, "appState", "valdiviapp");
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const state = snap.data();
      const rawEventsCount = Array.isArray(state.events) ? state.events.length : 0;
      const migrated = migrateState({ ...state });
      await AsyncStorage.setItem(KEY, JSON.stringify(migrated));
      pruneExpiredEventsIfNeeded(rawEventsCount, migrated);
      return await hydrateStatePhotosFromCloud(migrated);
    }
  } catch (e) {
    console.log("Firestore no disponible, usando cache local:", e.message);
  }

  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const migrated = migrateState(JSON.parse(raw));
      return await hydrateStatePhotosFromCloud(migrated);
    }
  } catch (e) {}

  await saveState(seedState);
  return seedState;
}

// Normaliza datos antiguos y aplica reglas de negocio al leer el estado:
// asegura cuentas admin maestras, archiva reportes tras 3 horas y limpia eventos vencidos
function migrateState(state) {
  if (!state.users) state.users = seedState.users;
  if (!Array.isArray(state.aid)) state.aid = [];
  if (!state.grifos) state.grifos = seedState.grifos;
  if (!state.notifications) state.notifications = seedState.notifications;
  if (!state.bomberoReqs) state.bomberoReqs = seedState.bomberoReqs;
  if (!Array.isArray(state.suggestions)) state.suggestions = seedState.suggestions || [];

  // Cuentas administradoras fijas para que nadie pierda acceso al panel ni sea shadowbaneado
  const ADMIN_EMAILS = (process.env.EXPO_PUBLIC_ADMIN_EMAILS || 'admin@valdivia.cl').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  const ADMIN_IDS = ['u_admin'];

  const adminIds = new Set(ADMIN_IDS);
  state.users = (state.users || []).map((u) => {
    const isMaster = u.role === "admin" || ADMIN_EMAILS.includes(u.email?.toLowerCase()) || ADMIN_IDS.includes(u.id) || u.isMaster;
    if (isMaster) {
      adminIds.add(u.id);
      return {
        ...u,
        role: "admin",
        estado: "aprobado",
        shadowbanned: false,
        reputacion: Math.max(Number(u.reputacion) || 0, 100),
        revokeReason: null,
        isMaster: true,
      };
    }
    return u;
  });

  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
  const now = Date.now();
  if (Array.isArray(state.reports)) {
    state.reports = state.reports.map((r) => {
      let updated = { ...r };
      // Auto-archivo después de 3 horas si estaba validado o pendiente
      const t = typeof r.ts === 'number' ? r.ts : new Date(r.ts || (r.fecha ? r.fecha + 'T12:00:00' : 0)).getTime();
      const isPast3Hours = t && !isNaN(t) && (now - t > THREE_HOURS_MS);
      if (isPast3Hours && (updated.estado === "validado" || updated.estado === "pendiente")) {
        updated.estado = "archivado";
        updated.motivoCierre = "Archivado automático (> 3 horas)";
      }
      if (adminIds.has(updated.userId) || updated.isOfficial || (updated.autorEmail && ADMIN_EMAILS.includes(updated.autorEmail.toLowerCase()))) {
        updated.isShadowbanned = false;
      }
      return updated;
    });
  }

  // Limpieza automática de eventos vencidos al cargar o recibir cambios
  if (Array.isArray(state.events)) {
    state.events = state.events.filter((ev) => !isEventExpired(ev, now));
  } else {
    state.events = [];
  }

  // Compatibilidad con registros viejos de ayuda que traían los campos sueltos en vez del arreglo necesidades
  state.aid = state.aid.map((a) => {
    if (!a.necesidades) {
      return {
        id: a.id,
        familia: a.familia,
        contacto: a.contacto || "",
        necesidades: [{ id: a.id + "_n1", tipo: a.tipo, talla: a.talla, genero: a.genero, cantidad: a.cantidad, estado: a.estado || "abierta" }],
      };
    }
    return a;
  });
  return state;
}

// Firestore rechaza objetos con propiedades undefined, así que las limpiamos antes de guardar
function stripUndefinedDeep(val) {
  if (Array.isArray(val)) {
    return val.map((item) => (item === undefined ? null : stripUndefinedDeep(item)));
  }
  if (val && typeof val === "object") {
    const out = {};
    for (const k of Object.keys(val)) {
      if (val[k] !== undefined) {
        out[k] = stripUndefinedDeep(val[k]);
      }
    }
    return out;
  }
  return val;
}

// Guarda el estado primero en caché local y luego en Firestore, sacando las fotos pesadas a cloudPhotos
export async function saveState(state) {
  // Asegurar sesión en Firebase Auth para que Firestore permita la escritura (sincronizar siempre con backoffice)
  if (!auth?.currentUser) {
    try {
      const { signInAnonymously } = await import("firebase/auth");
      await signInAnonymously(auth);
    } catch (authErr) {
      console.log("Aviso auth anónimo fallback:", authErr.message);
    }
  }

  const cloudState = stripUndefinedDeep(await offloadStatePhotosToCloud(state));

  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(cloudState));
  } catch (e) {}

  try {
    const docRef = doc(db, "appState", "valdiviapp");
    await setDoc(docRef, cloudState);
  } catch (e) {
    console.log("Error guardando en Firestore:", e.message);
  }
}

// Escucha en tiempo real los cambios de appState/valdiviapp para reflejar lo que edita el backoffice o vecinos
export function subscribeToState(callback) {
  try {
    const docRef = doc(db, "appState", "valdiviapp");
    return onSnapshot(docRef, async (snap) => {
      if (snap.exists()) {
        const raw = snap.data();
        const rawEventsCount = Array.isArray(raw.events) ? raw.events.length : 0;
        const migrated = migrateState({ ...raw });
        pruneExpiredEventsIfNeeded(rawEventsCount, migrated);
        const hydrated = await hydrateStatePhotosFromCloud(migrated);
        callback(hydrated);
      }
    });
  } catch (e) {
    console.log("Error suscribiendo a Firestore:", e.message);
    return () => {};
  }
}

// Lee y guarda localmente el id del usuario logueado para recordar la sesión al reabrir la app
export async function loadSession() {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw).userId : null;
  } catch (e) {
    return null;
  }
}

export async function saveSession(userId) {
  try {
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ userId }));
  } catch (e) {}
}
