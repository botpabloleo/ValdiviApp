// Capa de datos del panel web. Sincroniza el estado compartido con la app móvil
// desde Firestore (appState/valdiviapp), resuelve fotos guardadas en cloudPhotos,
// normaliza datos antiguos y ejecuta las escrituras dentro de transacciones.
import { useEffect, useState } from 'react';
import { doc, getDoc, onSnapshot, runTransaction } from 'firebase/firestore';
import { auth, db } from './firebase';
import { isMasterAdmin, MASTER_ADMIN_EMAILS, MASTER_ADMIN_IDS } from './utils';

// La app móvil guarda todo su estado en un único documento: appState/valdiviapp
const STATE_REF = doc(db, 'appState', 'valdiviapp');

// Como un documento en Firestore pesa máximo 1 MB, las fotos no se guardan directo acá.
// Se suben a la colección cloudPhotos (partidas en trozos de 750 KB si hace falta)
// y en el estado solo queda una referencia tipo "cloudphoto:<id>".
const CLOUD_PREFIX = 'cloudphoto:';
const MAX_CHUNK_CHARS = 750000;
// Cachés en memoria para no volver a bajar ni re-subir fotos ya procesadas en esta sesión
const photoMemoryCache = new Map();
const uploadedPhotoIds = new Set();

// Genera un ID determinista muestreando la cadena base64 para reutilizar fotos repetidas
function computePhotoId(dataUrl) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const len = dataUrl.length;
  const step = Math.max(1, Math.floor(len / 4096));
  for (let i = 0; i < len; i += step) {
    const c = dataUrl.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `ph_${h1.toString(36)}_${h2.toString(36)}_${len.toString(36)}`;
}

// Cambia un token "cloudphoto:<id>" por su dataUrl real, uniendo trozos si fue partida
async function resolveCloudPhotoToken(val) {
  if (!val || typeof val !== 'string' || !val.startsWith(CLOUD_PREFIX)) return val;
  if (photoMemoryCache.has(val)) return photoMemoryCache.get(val);
  const photoId = val.slice(CLOUD_PREFIX.length);
  try {
    const snap = await getDoc(doc(db, 'cloudPhotos', photoId));
    if (!snap.exists()) return null;
    const data = snap.data();
    let fullDataUrl = data.dataUrl || '';
    if (!fullDataUrl && data.chunkData) {
      const count = Number(data.chunkCount) || 1;
      const parts = [data.chunkData];
      if (count > 1) {
        const rest = await Promise.all(
          Array.from({ length: count - 1 }, (_, k) => getDoc(doc(db, 'cloudPhotos', `${photoId}__${k + 1}`)))
        );
        for (const s of rest) {
          if (s.exists() && s.data().chunkData) parts.push(s.data().chunkData);
        }
      }
      fullDataUrl = parts.join('');
    }
    if (fullDataUrl) {
      photoMemoryCache.set(val, fullDataUrl);
      uploadedPhotoIds.add(photoId);
      return fullDataUrl;
    }
  } catch (e) {
    console.warn('Aviso descargando cloudPhoto:', e.message);
  }
  return val;
}

// Hidrata las imágenes referenciadas en reportes, eventos, solicitudes de bomberos y buzón
async function hydrateCloudPhotos(state) {
  if (!state || typeof state !== 'object') return state;
  const reports = Array.isArray(state.reports)
    ? await Promise.all(
        state.reports.map(async (r) => {
          const foto = await resolveCloudPhotoToken(r.foto);
          const resolvePhoto = await resolveCloudPhotoToken(r.resolvePhoto);
          if (foto === r.foto && resolvePhoto === r.resolvePhoto) return r;
          return { ...r, foto, resolvePhoto };
        })
      )
    : state.reports;

  const events = Array.isArray(state.events)
    ? await Promise.all(
        state.events.map(async (ev) => {
          const imagen = await resolveCloudPhotoToken(ev.imagen);
          const folleto = await resolveCloudPhotoToken(ev.folleto);
          if (imagen === ev.imagen && folleto === ev.folleto) return ev;
          return { ...ev, imagen, folleto };
        })
      )
    : state.events;

  const bomberoReqs = Array.isArray(state.bomberoReqs)
    ? await Promise.all(
        state.bomberoReqs.map(async (req) => {
          const foto = await resolveCloudPhotoToken(req.foto);
          if (foto === req.foto) return req;
          return { ...req, foto };
        })
      )
    : state.bomberoReqs;

  const suggestions = Array.isArray(state.suggestions)
    ? await Promise.all(
        state.suggestions.map(async (sug) => {
          const capturaUrl = await resolveCloudPhotoToken(sug.capturaUrl);
          if (capturaUrl === sug.capturaUrl) return sug;
          return { ...sug, capturaUrl };
        })
      )
    : state.suggestions;

  return { ...state, reports, events, bomberoReqs, suggestions };
}

// Antes de guardar appState/valdiviapp, saca cualquier imagen data:image/ hacia cloudPhotos
// dentro de la misma transacción para mantener liviano el documento principal.
function offloadDataUrlsInTransaction(next, tx) {
  const ownerUid = auth?.currentUser?.uid || '';
  const now = Date.now();

  const offloadField = (val) => {
    if (!val || typeof val !== 'string' || !val.startsWith('data:image/')) return val;
    const photoId = computePhotoId(val);
    const refToken = CLOUD_PREFIX + photoId;
    photoMemoryCache.set(refToken, val);
    if (!uploadedPhotoIds.has(photoId)) {
      if (val.length <= MAX_CHUNK_CHARS) {
        tx.set(doc(db, 'cloudPhotos', photoId), {
          id: photoId,
          dataUrl: val,
          mimeType: 'image/jpeg',
          ownerUid,
          createdAt: now,
        });
      } else {
        const chunks = [];
        for (let i = 0; i < val.length; i += MAX_CHUNK_CHARS) {
          chunks.push(val.slice(i, i + MAX_CHUNK_CHARS));
        }
        tx.set(doc(db, 'cloudPhotos', photoId), {
          id: photoId,
          chunkData: chunks[0],
          chunkIndex: 0,
          chunkCount: chunks.length,
          mimeType: 'image/jpeg',
          ownerUid,
          createdAt: now,
        });
        for (let idx = 1; idx < chunks.length; idx++) {
          tx.set(doc(db, 'cloudPhotos', `${photoId}__${idx}`), {
            id: `${photoId}__${idx}`,
            chunkData: chunks[idx],
            chunkIndex: idx,
            chunkCount: chunks.length,
            ownerUid,
            createdAt: now,
          });
        }
      }
      uploadedPhotoIds.add(photoId);
    }
    return refToken;
  };

  if (Array.isArray(next.reports)) {
    next.reports = next.reports.map((r) => {
      const out = { ...r };
      if (r.foto !== undefined) out.foto = offloadField(r.foto);
      if (r.resolvePhoto !== undefined) out.resolvePhoto = offloadField(r.resolvePhoto);
      return out;
    });
  }
  if (Array.isArray(next.events)) {
    next.events = next.events.map((ev) => {
      const out = { ...ev };
      if (ev.imagen !== undefined) out.imagen = offloadField(ev.imagen);
      if (ev.folleto !== undefined) out.folleto = offloadField(ev.folleto);
      return out;
    });
  }
  if (Array.isArray(next.bomberoReqs)) {
    next.bomberoReqs = next.bomberoReqs.map((req) => {
      const out = { ...req };
      if (req.foto !== undefined) out.foto = offloadField(req.foto);
      return out;
    });
  }
  if (Array.isArray(next.suggestions)) {
    next.suggestions = next.suggestions.map((sug) => {
      const out = { ...sug };
      if (sug.capturaUrl !== undefined) out.capturaUrl = offloadField(sug.capturaUrl);
      return out;
    });
  }
}

// Firestore rechaza valores undefined dentro de objetos, así que los limpiamos antes de escribir
function stripUndefinedDeep(val) {
  if (Array.isArray(val)) {
    return val.map((item) => (item === undefined ? null : stripUndefinedDeep(item)));
  }
  if (val && typeof val === 'object') {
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

// Tabla para reparar tildes y eñes mal codificadas de cargas antiguas o seeds
const MOJIBAKE_MAP = {
  '\u00c3\u00a1': 'á', '\u00c3\u00a9': 'é', '\u00c3\u00ad': 'í', '\u00c3\u00b3': 'ó', '\u00c3\u00ba': 'ú',
  '\u00c3\u0081': 'Á', '\u00c3\u0089': 'É', '\u00c3\u008d': 'Í', '\u00c3\u0093': 'Ó', '\u00c3\u009a': 'Ú',
  '\u00c3\u2030': 'É', '\u00c3\u201c': 'Ó', '\u00c3\u0161': 'Ú',
  '\u00c3\u00b1': 'ñ', '\u00c3\u0091': 'Ñ', '\u00c3\u2018': 'Ñ',
  '\u00c3\u00bc': 'ü', '\u00c3\u0153': 'Ü',
  '\u00c2\u00b0': '°', '\u00c2\u00ba': 'º', '\u00c2\u00aa': 'ª', '\u00c2\u00a1': '¡', '\u00c2\u00bf': '¿',
};
const MOJIBAKE_REGEX = new RegExp(Object.keys(MOJIBAKE_MAP).join('|'), 'g');
// Bandera simple para no lanzar dos limpiezas de eventos vencidos al mismo tiempo
let isPruningWebEvents = false;

/**
 * Calcula el timestamp local exacto en que termina un evento comunitario.
 * - Usa `fechaFin` (YYYY-MM-DD) si está definida, si no, usa `fecha`.
 * - Si tiene `horaFin` o rango en `horario` ("HH:MM - HH:MM"), vence en ese minuto (:59.999).
 * - Si no definió hora de término, vence al finalizar ese día (23:59:59.999).
 */
export function getEventEndTimestamp(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const rawEnd = ev.fechaFin && /^\d{4}-\d{2}-\d{2}/.test(String(ev.fechaFin).trim())
    ? String(ev.fechaFin).trim().slice(0, 10)
    : '';
  const dateMatches = String(rawEnd || ev.fecha || '').match(/\d{4}-\d{2}-\d{2}/g);
  if (!dateMatches || dateMatches.length === 0) return null;

  const endDateIso = dateMatches[dateMatches.length - 1];
  const startMatches = String(ev.fecha || '').match(/\d{4}-\d{2}-\d{2}/);
  const startDateIso = startMatches ? startMatches[0] : endDateIso;

  const [y, m, d] = endDateIso.split('-').map(Number);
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
    // Si la hora de fin es menor a la de inicio el mismo día (ej. 22:00 - 02:00), cierra al día siguiente
    if (endDateIso === startDateIso && endTotal < startTotal) {
      extraDays = 1;
    }
  }

  const dt = new Date(y, m - 1, d + extraDays, endH, endM, 59, 999);
  const ts = dt.getTime();
  return Number.isNaN(ts) ? null : ts;
}

// Un evento se considera vencido en cuanto pasa su fecha y hora de término
export function isEventExpired(ev, nowMs = Date.now()) {
  const endTs = getEventEndTimestamp(ev);
  return endTs !== null && nowMs > endTs;
}

// Borra de Firestore los eventos cuya fecha y hora de término ya pasaron
async function pruneExpiredEventsInFirestore() {
  if (isPruningWebEvents || !auth?.currentUser) return;
  isPruningWebEvents = true;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(STATE_REF);
      if (!snap.exists()) return;
      const cur = snap.data() || {};
      if (!Array.isArray(cur.events)) return;
      const active = cur.events.filter((ev) => !isEventExpired(ev));
      if (active.length < cur.events.length) {
        tx.set(STATE_REF, stripUndefinedDeep({ ...cur, events: active }));
      }
    });
  } catch (e) {
    console.warn('Aviso limpiando eventos finalizados:', e.message);
  } finally {
    isPruningWebEvents = false;
  }
}

// Recorre strings, arreglos y objetos para corregir caracteres mal codificados
export function fixMojibake(val) {
  if (typeof val === 'string') {
    if (!val.includes('\u00c3') && !val.includes('\u00c2')) return val;
    return val.replace(MOJIBAKE_REGEX, (m) => MOJIBAKE_MAP[m] || m);
  }
  if (Array.isArray(val)) {
    return val.map(fixMojibake);
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val)) {
      out[k] = fixMojibake(val[k]);
    }
    return out;
  }
  return val;
}

// Normaliza el documento compartido al leerlo o antes de mutarlo:
// asegura administradores raíz, unifica likes/confirmaciones, oculta reportes con 3+ dislikes
// y filtra eventos que ya terminaron.
function normalize(s) {
  const cleaned = fixMojibake(s || {});
  const rawUsers = Array.isArray(cleaned.users) ? cleaned.users : [];
  const adminIds = new Set(MASTER_ADMIN_IDS);

  // Inmunidad y auto-recuperación de Superadmin:
  const normalizedUsers = rawUsers.map((u) => {
    if (isMasterAdmin(u)) {
      adminIds.add(u.id);
      return {
        ...u,
        role: 'admin',
        estado: 'aprobado',
        shadowbanned: false,
        reputacion: Math.max(Number(u.reputacion) || 0, 100),
        revokeReason: null,
        isMaster: true,
      };
    }
    return u;
  });

  // Garantizar que la cuenta raíz siempre esté presente
  const hasRootAdmin = normalizedUsers.some((u) => u.email === 'admin@valdivia.cl' || u.id === 'u_admin');
  if (!hasRootAdmin) {
    normalizedUsers.unshift({
      id: 'u_admin',
      nombre: 'Administrador (Tú)',
      email: 'admin@valdivia.cl',
      role: 'admin',
      estado: 'aprobado',
      shadowbanned: false,
      reputacion: 100,
      isMaster: true,
      emailVerified: true,
    });
    adminIds.add('u_admin');
  }

  const rawReports = Array.isArray(cleaned.reports) ? cleaned.reports : [];
  const normalizedReports = rawReports.map((r) => {
    const confs = r.confirmaciones && r.confirmaciones.length > 0
      ? r.confirmaciones
      : (r.likes || []);
    const isAdminReport = adminIds.has(r.userId) || r.isOfficial || (typeof r.autorEmail === 'string' && MASTER_ADMIN_EMAILS.includes(r.autorEmail.toLowerCase()));
    const rawDislikes = Array.isArray(r.dislikes) ? r.dislikes : [];
    // Regla comunitaria: 3 o más dislikes pasan un reporte ciudadano validado a "desmentido",
    // pero nunca ocultan reportes oficiales de administradores ni los creados desde el backoffice.
    const autoHidden = rawDislikes.length >= 3 && r.estado === 'validado' && !isAdminReport && r.origen !== 'backoffice';
    return {
      ...r,
      estado: autoHidden ? 'desmentido' : r.estado,
      likes: confs,
      confirmaciones: confs,
      dislikes: rawDislikes,
      isShadowbanned: isAdminReport ? false : Boolean(r.isShadowbanned),
    };
  });

  const rawEvents = Array.isArray(cleaned.events) ? cleaned.events : [];
  const normalizedEvents = rawEvents.filter((ev) => !isEventExpired(ev));

  return {
    users: normalizedUsers,
    reports: normalizedReports,
    grifos: [],
    events: normalizedEvents,
    aid: [],
    notifications: [],
    bomberoReqs: [],
    auditLog: [],
    suggestions: [],
    ...cleaned,
    users: normalizedUsers,
    reports: normalizedReports,
    events: normalizedEvents,
  };
}

// Suscripción usada por App.jsx: limpia eventos vencidos si aparecen e hidrata las fotos
export function subscribeState(onData, onError) {
  return onSnapshot(STATE_REF, async (snap) => {
    if (snap.exists()) {
      const raw = snap.data();
      if (Array.isArray(raw?.events) && raw.events.some((ev) => isEventExpired(ev))) {
        pruneExpiredEventsInFirestore();
      }
      const normalized = normalize(raw);
      const hydrated = await hydrateCloudPhotos(normalized);
      onData(hydrated);
    } else {
      onData(normalize({}));
    }
  }, onError);
}

/** Suscripción en tiempo real al estado compartido con la app móvil. */
export function useAppState() {
  const [state, setState] = useState(null);
  const [status, setStatus] = useState('connecting'); // connecting | live | error
  const [error, setError] = useState(null);
  const [lastSync, setLastSync] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const unsub = onSnapshot(
      STATE_REF,
      async (snap) => {
        if (snap.exists()) {
          const normalized = normalize(snap.data());
          setState((prev) => prev || normalized);
          setStatus('live');
          setLastSync(new Date());
          const hydrated = await hydrateCloudPhotos(normalized);
          if (!cancelled) {
            setState(hydrated);
            setLastSync(new Date());
          }
        } else {
          setState(normalize({}));
          setStatus('live');
          setError('El documento appState/valdiviapp aún no existe. Abre la app móvil una vez para crearlo.');
        }
      },
      (err) => {
        setStatus('error');
        setError(err.message);
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  return { state, status, error, lastSync };
}

/**
 * Modifica el estado de forma atómica (transacción): lee la última versión
 * del documento, aplica `fn` y guarda. Así no se pisan cambios hechos
 * simultáneamente desde la app móvil.
 */
export async function mutate(fn, audit) {
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(STATE_REF);
    const current = normalize(snap.exists() ? snap.data() : {});
    const next = fn(structuredClone(current)) || current;

    // Protección de los administradores dentro de la transacción:
    // 1. Si algún admin fue eliminado en 'next.users', se reincorpora de inmediato
    const currentAdmins = (current.users || []).filter(isMasterAdmin);
    const nextAdmins = (next.users || []).filter(isMasterAdmin);
    for (const curAdm of currentAdmins) {
      if (!nextAdmins.some((a) => a.id === curAdm.id || a.email === curAdm.email)) {
        next.users = [curAdm, ...(next.users || [])];
      }
    }

    // 2. Evita que a un admin le bajen el rol, lo suspendan o lo oculten
    const safeAdminIds = new Set(MASTER_ADMIN_IDS);
    next.users = (next.users || []).map((u) => {
      if (isMasterAdmin(u)) {
        safeAdminIds.add(u.id);
        return {
          ...u,
          role: 'admin',
          estado: 'aprobado',
          shadowbanned: false,
          reputacion: Math.max(Number(u.reputacion) || 0, 100),
          revokeReason: null,
          isMaster: true,
        };
      }
      return u;
    });

    // 3. Ningún reporte de administrador puede quedar como shadowbanned
    next.reports = (next.reports || []).map((r) => {
      const isAdminReport = safeAdminIds.has(r.userId) || r.isOfficial || (typeof r.autorEmail === 'string' && MASTER_ADMIN_EMAILS.includes(r.autorEmail.toLowerCase()));
      if (isAdminReport && r.isShadowbanned) {
        return { ...r, isShadowbanned: false };
      }
      return r;
    });

    if (audit) {
      // Mantiene solo los últimos 300 registros para no inflar el documento compartido
      next.auditLog = [
        { id: 'log_' + Date.now(), ts: Date.now(), ...audit },
        ...(next.auditLog || []),
      ].slice(0, 300);
    }
    offloadDataUrlsInTransaction(next, tx);
    tx.set(STATE_REF, stripUndefinedDeep(next));
  });
}

/** Registrar evento formal en bitácora de auditoría */
export async function logAuditAction(actor, action, target, details = {}) {
  await mutate((s) => s, {
    actor,
    action,
    target,
    detalles: details,
    createdAt: new Date().toISOString()
  });
}

/** Actualizar estado o respuesta de una sugerencia vecinal con validación de reglas y SLA */
export async function updateSuggestion(id, updates, actor = 'Administrador') {
  await mutate((s) => {
    let targetSug = null;
    const nowIso = new Date().toISOString();

    s.suggestions = (s.suggestions || []).map((sug) => {
      if (sug.id === id) {
        // Regla de integridad de máquina de estados: 'atendido' NO vuelve a 'pendiente'
        if (sug.estado === 'atendido' && updates.estado === 'pendiente') {
          throw new Error("Transición rechazada: Un ticket atendido no puede volver a 'Pendiente'.");
        }

        const isFirstResponse = updates.respuestaAdmin && (!sug.respuestaAdmin || sug.respuestaAdmin.trim() === '');
        const updated = {
          ...sug,
          ...updates,
          updatedAt: nowIso,
          respondedBy: updates.respuestaAdmin ? actor : (sug.respondedBy || actor),
        };
        // Solo la primera respuesta fija respondedAt para medir el tiempo de atención
        if (isFirstResponse || (updates.respuestaAdmin && !sug.respondedAt)) {
          updated.respondedAt = nowIso;
        }
        targetSug = updated;
        return updated;
      }
      return sug;
    });

    // Enviar notificación al ciudadano solo si está identificado
    if (targetSug && !targetSug.anonimo && (targetSug.userId || targetSug.autorEmail)) {
      let notifText = '';
      if (updates.respuestaAdmin) {
        notifText = `El equipo respondió a tu aporte "${targetSug.titulo}": ${updates.respuestaAdmin}`;
      } else if (updates.estado === 'descartado') {
        notifText = `Tu ticket "${targetSug.titulo}" fue archivado. Motivo: ${updates.motivoDescarte || 'Revisado por equipo'}`;
      } else if (updates.estado === 'atendido') {
        notifText = `¡Tu ticket "${targetSug.titulo}" ha sido resuelto y atendido por el equipo!`;
      } else if (updates.estado === 'en_revision') {
        notifText = `Tu ticket "${targetSug.titulo}" está en revisión activa por el equipo.`;
      }

      if (notifText) {
        s.notifications = [
          {
            id: 'n_sug_' + Date.now(),
            text: notifText,
            targetUser: targetSug.userId || null,
            targetEmail: targetSug.autorEmail || null,
            suggestionId: targetSug.id,
            tipo: 'buzon_respuesta',
            ts: nowIso,
            forAdmin: false
          },
          ...(s.notifications || [])
        ].slice(0, 150);
      }
    }

    return s;
  }, {
    actor,
    action: `Actualizó ticket buzon (${updates.estado || 'respuesta'})`,
    target: id,
    detalles: { nuevoEstado: updates.estado, tieneRespuesta: !!updates.respuestaAdmin, motivoDescarte: updates.motivoDescarte || null }
  });
}

/** Eliminar una sugerencia con registro de auditoría */
export async function deleteSuggestion(id, actor = 'Administrador') {
  await mutate((s) => {
    s.suggestions = (s.suggestions || []).filter((sug) => sug.id !== id);
    return s;
  }, { actor, action: 'Eliminó ticket del buzón', target: id });
}
