/**
 * Servicio para comprimir fotos en el cliente y guardarlas en la colección cloudPhotos de Firestore.
 * Como el documento compartido appState/valdiviapp tiene límite de 1 MB, acá sacamos los base64
 * pesados a documentos aparte (en trozos de 750 KB si hace falta) y dejamos solo un token liviano.
 */
import React, { useRef, useEffect } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "../firebase";

const CLOUD_PREFIX = "cloudphoto:";
const MAX_CHUNK_CHARS = 750000;
// Límite de 20 MB al elegir fotos desde galería o cámara para evitar que se caiga la app por memoria
export const MAX_IMAGE_MB = 20;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;

export function isAssetOverMaxSize(asset) {
  return Boolean(asset && asset.fileSize && asset.fileSize > MAX_IMAGE_BYTES);
}

// Caché en memoria compartida para evitar descargas repetidas durante la sesión
const photoMemoryCache = new Map();
const uploadedPhotoIds = new Set();

// Cola de promesas para el compresor WebView (<canvas>)
let resizerWebViewRef = null;
let resizerReady = false;
let reqSeq = 0;
const pendingResizes = new Map();

// HTML mínimo que corre dentro de un WebView oculto para redimensionar imágenes usando canvas
const RESIZER_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head><body>
<script>
window.__bufs = {};
window.beginResizeBuf = function(reqId) {
  window.__bufs[reqId] = [];
};
window.appendResizeBuf = function(reqId, part) {
  if (!window.__bufs[reqId]) window.__bufs[reqId] = [];
  window.__bufs[reqId].push(part);
};
window.runResizeBuf = function(reqId, maxSide, quality) {
  var joined = (window.__bufs[reqId] || []).join('');
  delete window.__bufs[reqId];
  window.resizeBase64Image(reqId, joined, maxSide, quality);
};
window.resizeBase64Image = function(reqId, dataUrl, maxSide, quality) {
  try {
    var img = new Image();
    img.onload = function() {
      try {
        var w = img.width || 800;
        var h = img.height || 600;
        var renderPass = function(targetSide, q) {
          var scale = Math.min(1, targetSide / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale));
          var ch = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          return canvas.toDataURL('image/jpeg', q);
        };
        var out = renderPass(maxSide, quality);
        if (out && out.length > 700000) {
          out = renderPass(Math.min(720, maxSide), Math.min(0.5, quality));
        }
        window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: true, dataUrl: out }));
      } catch (err) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: false, error: String(err) }));
      }
    };
    img.onerror = function() {
      window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: false, error: 'img_load_error' }));
    };
    img.src = dataUrl;
  } catch (e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: false, error: String(e) }));
  }
};
window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
</script>
</body></html>`;

/**
 * Componente invisible montado en App.js que hace de compresor usando un WebView con canvas,
 * igual que el backoffice web, sin tener que instalar otro módulo nativo de manipulación de imágenes.
 */
export function CloudPhotoResizer() {
  const ref = useRef(null);

  useEffect(() => {
    resizerWebViewRef = ref.current;
    return () => {
      resizerWebViewRef = null;
      resizerReady = false;
    };
  }, []);

  const onMessage = (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === "ready") {
        resizerReady = true;
        resizerWebViewRef = ref.current;
        return;
      }
      if (msg.reqId && pendingResizes.has(msg.reqId)) {
        const { resolve } = pendingResizes.get(msg.reqId);
        pendingResizes.delete(msg.reqId);
        resolve(msg.ok && msg.dataUrl ? msg.dataUrl : null);
      }
    } catch (e) {}
  };

  return (
    <View pointerEvents="none" style={{ width: 0, height: 0, opacity: 0, position: "absolute", overflow: "hidden" }}>
      <WebView
        ref={ref}
        originWhitelist={["*"]}
        source={{ html: RESIZER_HTML }}
        javaScriptEnabled
        onMessage={onMessage}
        onLoadEnd={() => {
          resizerReady = true;
          resizerWebViewRef = ref.current;
        }}
      />
    </View>
  );
}

// Espera a que el WebView oculto termine de cargar antes de mandarle una imagen a comprimir
async function waitForResizerReady(maxWaitMs = 4000) {
  const start = Date.now();
  while ((!resizerWebViewRef || !resizerReady) && Date.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 80));
  }
  return Boolean(resizerWebViewRef && resizerReady);
}

/**
 * Redimensiona un dataUrl (hasta 20 MB en PNG o JPEG) a un máximo de 900px con calidad 0.65.
 * Si el base64 es muy largo para pasarlo de una sola vez al WebView, lo manda en partes de 450 KB.
 */
export async function compressDataUrl(rawDataUrl, maxSide = 900, quality = 0.65) {
  if (!rawDataUrl || !rawDataUrl.startsWith("data:image/")) return rawDataUrl;
  const ready = await waitForResizerReady(4000);
  if (!ready || !resizerWebViewRef) return rawDataUrl;

  const reqId = "rz_" + (++reqSeq) + "_" + Date.now();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingResizes.has(reqId)) {
        pendingResizes.delete(reqId);
        resolve(rawDataUrl);
      }
    }, 15000);

    pendingResizes.set(reqId, {
      resolve: (resized) => {
        clearTimeout(timer);
        resolve(resized || rawDataUrl);
      },
    });

    try {
      const BRIDGE_SLICE = 450000;
      if (rawDataUrl.length <= BRIDGE_SLICE) {
        const safeJson = JSON.stringify(rawDataUrl);
        resizerWebViewRef.injectJavaScript(
          `window.resizeBase64Image(${JSON.stringify(reqId)}, ${safeJson}, ${maxSide}, ${quality}); true;`
        );
      } else {
        const reqJson = JSON.stringify(reqId);
        resizerWebViewRef.injectJavaScript(`window.beginResizeBuf(${reqJson}); true;`);
        for (let offset = 0; offset < rawDataUrl.length; offset += BRIDGE_SLICE) {
          const part = rawDataUrl.slice(offset, offset + BRIDGE_SLICE);
          resizerWebViewRef.injectJavaScript(
            `window.appendResizeBuf(${reqJson}, ${JSON.stringify(part)}); true;`
          );
        }
        resizerWebViewRef.injectJavaScript(
          `window.runResizeBuf(${reqJson}, ${maxSide}, ${quality}); true;`
        );
      }
    } catch (e) {
      clearTimeout(timer);
      pendingResizes.delete(reqId);
      resolve(rawDataUrl);
    }
  });
}

/**
 * Convierte un asset devuelto por expo-image-picker (con base64: true)
 * en un dataUrl JPEG comprimido listo para sincronizarse en la nube.
 */
export async function assetToCloudDataUrl(asset) {
  if (!asset) return null;
  if (asset.base64) {
    const mime = asset.mimeType && asset.mimeType.startsWith("image/") ? asset.mimeType : "image/jpeg";
    const rawDataUrl = `data:${mime};base64,${asset.base64}`;
    return await compressDataUrl(rawDataUrl, 900, 0.65);
  }
  return asset.uri || null;
}

/** Hash determinista FNV-1a (doble semilla) para evitar subir dos veces la misma foto */
export function computePhotoId(dataUrl) {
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

// Si la sesión aún es anónima o no inició, nos autenticamos anónimamente para poder escribir en cloudPhotos
async function ensureAuthForPhotoUpload() {
  if (!auth?.currentUser) {
    try {
      const { signInAnonymously } = await import("firebase/auth");
      await signInAnonymously(auth);
    } catch (e) {}
  }
}

/**
 * Sube un dataUrl a cloudPhotos/{photoId} en Firestore y devuelve el token "cloudphoto:ph_...".
 * Si por algún motivo supera los 750 KB, lo parte en varios documentos para respetar el límite de 1 MB de Firestore.
 */
export async function uploadDataUrlToCloud(dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return dataUrl;
  if (dataUrl.startsWith(CLOUD_PREFIX)) return dataUrl;
  if (!dataUrl.startsWith("data:image/")) return dataUrl;

  const compressed = dataUrl.length > 140000 ? await compressDataUrl(dataUrl, 900, 0.65) : dataUrl;
  const photoId = computePhotoId(compressed);
  const refToken = CLOUD_PREFIX + photoId;

  photoMemoryCache.set(refToken, compressed);
  if (uploadedPhotoIds.has(photoId)) {
    return refToken;
  }

  // Si la foto ya existe en Firestore con ese mismo hash, no la volvemos a subir
  await ensureAuthForPhotoUpload();
  const existingSnap = await getDoc(doc(db, "cloudPhotos", photoId));
  if (existingSnap.exists()) {
    uploadedPhotoIds.add(photoId);
    return refToken;
  }
  const ownerUid = auth?.currentUser?.uid || "";
  const now = Date.now();

  if (compressed.length <= MAX_CHUNK_CHARS) {
    await setDoc(doc(db, "cloudPhotos", photoId), {
      id: photoId,
      dataUrl: compressed,
      mimeType: "image/jpeg",
      ownerUid,
      createdAt: now,
    });
  } else {
    const chunks = [];
    for (let i = 0; i < compressed.length; i += MAX_CHUNK_CHARS) {
      chunks.push(compressed.slice(i, i + MAX_CHUNK_CHARS));
    }
    await setDoc(doc(db, "cloudPhotos", photoId), {
      id: photoId,
      chunkData: chunks[0],
      chunkIndex: 0,
      chunkCount: chunks.length,
      mimeType: "image/jpeg",
      ownerUid,
      createdAt: now,
    });
    for (let idx = 1; idx < chunks.length; idx++) {
      await setDoc(doc(db, "cloudPhotos", `${photoId}__${idx}`), {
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
  return refToken;
}

/**
 * Descarga (o recupera de caché) un token "cloudphoto:ph_..." desde /cloudPhotos.
 */
export async function resolveCloudPhotoToken(val) {
  if (!val || typeof val !== "string" || !val.startsWith(CLOUD_PREFIX)) return val;
  if (photoMemoryCache.has(val)) return photoMemoryCache.get(val);

  const photoId = val.slice(CLOUD_PREFIX.length);
  try {
    const snap = await getDoc(doc(db, "cloudPhotos", photoId));
    if (!snap.exists()) return null;
    const data = snap.data();
    let fullDataUrl = data.dataUrl || "";
    if (!fullDataUrl && data.chunkData) {
      const count = Number(data.chunkCount) || 1;
      const parts = [data.chunkData];
      if (count > 1) {
        const restSnaps = await Promise.all(
          Array.from({ length: count - 1 }, (_, k) => getDoc(doc(db, "cloudPhotos", `${photoId}__${k + 1}`)))
        );
        for (const s of restSnaps) {
          if (s.exists() && s.data().chunkData) parts.push(s.data().chunkData);
        }
      }
      fullDataUrl = parts.join("");
    }
    if (fullDataUrl) {
      photoMemoryCache.set(val, fullDataUrl);
      uploadedPhotoIds.add(photoId);
      return fullDataUrl;
    }
  } catch (e) {
    console.log("Aviso resolviendo foto en la nube:", e.message);
  }
  return val;
}

/**
 * Antes de guardar en appState/valdiviapp, sube todas las imágenes data:image/... a /cloudPhotos
 * y deja solo la referencia ligera "cloudphoto:ph_..." en el documento compartido.
 */
export async function offloadStatePhotosToCloud(state) {
  if (!state || typeof state !== "object") return state;

  const mapField = async (val) => {
    if (typeof val === "string" && val.startsWith("data:image/")) {
      try {
        return await uploadDataUrlToCloud(val);
      } catch (e) {
        console.log("Aviso subiendo foto a cloudPhotos:", e.message);
        return val.length <= 180000 ? val : val;
      }
    }
    return val;
  };

  const reports = Array.isArray(state.reports)
    ? await Promise.all(
        state.reports.map(async (r) => {
          const foto = r.foto !== undefined ? await mapField(r.foto) : undefined;
          const resolvePhoto = r.resolvePhoto !== undefined ? await mapField(r.resolvePhoto) : undefined;
          if (foto === r.foto && resolvePhoto === r.resolvePhoto) return r;
          const out = { ...r };
          if (foto !== undefined) out.foto = foto;
          if (resolvePhoto !== undefined) out.resolvePhoto = resolvePhoto;
          return out;
        })
      )
    : state.reports;

  const events = Array.isArray(state.events)
    ? await Promise.all(
        state.events.map(async (ev) => {
          const imagen = ev.imagen !== undefined ? await mapField(ev.imagen) : undefined;
          const folleto = ev.folleto !== undefined ? await mapField(ev.folleto) : undefined;
          if (imagen === ev.imagen && folleto === ev.folleto) return ev;
          const out = { ...ev };
          if (imagen !== undefined) out.imagen = imagen;
          if (folleto !== undefined) out.folleto = folleto;
          return out;
        })
      )
    : state.events;

  const bomberoReqs = Array.isArray(state.bomberoReqs)
    ? await Promise.all(
        state.bomberoReqs.map(async (req) => {
          const foto = req.foto !== undefined ? await mapField(req.foto) : undefined;
          if (foto === req.foto) return req;
          const out = { ...req };
          if (foto !== undefined) out.foto = foto;
          return out;
        })
      )
    : state.bomberoReqs;

  const suggestions = Array.isArray(state.suggestions)
    ? await Promise.all(
        state.suggestions.map(async (sug) => {
          const capturaUrl = sug.capturaUrl !== undefined ? await mapField(sug.capturaUrl) : undefined;
          if (capturaUrl === sug.capturaUrl) return sug;
          const out = { ...sug };
          if (capturaUrl !== undefined) out.capturaUrl = capturaUrl;
          return out;
        })
      )
    : state.suggestions;

  return { ...state, reports, events, bomberoReqs, suggestions };
}

/**
 * Al recibir el estado desde Firestore, reemplaza cada token "cloudphoto:ph_..." por su dataUrl
 * real desde caché o desde cloudPhotos para que las vistas puedan mostrar la imagen directo.
 */
export async function hydrateStatePhotosFromCloud(state) {
  if (!state || typeof state !== "object") return state;

  const reports = Array.isArray(state.reports)
    ? await Promise.all(
        state.reports.map(async (r) => {
          const foto = r.foto !== undefined ? await resolveCloudPhotoToken(r.foto) : undefined;
          const resolvePhoto = r.resolvePhoto !== undefined ? await resolveCloudPhotoToken(r.resolvePhoto) : undefined;
          if (foto === r.foto && resolvePhoto === r.resolvePhoto) return r;
          const out = { ...r };
          if (foto !== undefined) out.foto = foto;
          if (resolvePhoto !== undefined) out.resolvePhoto = resolvePhoto;
          return out;
        })
      )
    : state.reports;

  const events = Array.isArray(state.events)
    ? await Promise.all(
        state.events.map(async (ev) => {
          const imagen = ev.imagen !== undefined ? await resolveCloudPhotoToken(ev.imagen) : undefined;
          const folleto = ev.folleto !== undefined ? await resolveCloudPhotoToken(ev.folleto) : undefined;
          if (imagen === ev.imagen && folleto === ev.folleto) return ev;
          const out = { ...ev };
          if (imagen !== undefined) out.imagen = imagen;
          if (folleto !== undefined) out.folleto = folleto;
          return out;
        })
      )
    : state.events;

  const bomberoReqs = Array.isArray(state.bomberoReqs)
    ? await Promise.all(
        state.bomberoReqs.map(async (req) => {
          const foto = req.foto !== undefined ? await resolveCloudPhotoToken(req.foto) : undefined;
          if (foto === req.foto) return req;
          const out = { ...req };
          if (foto !== undefined) out.foto = foto;
          return out;
        })
      )
    : state.bomberoReqs;

  const suggestions = Array.isArray(state.suggestions)
    ? await Promise.all(
        state.suggestions.map(async (sug) => {
          const capturaUrl = sug.capturaUrl !== undefined ? await resolveCloudPhotoToken(sug.capturaUrl) : undefined;
          if (capturaUrl === sug.capturaUrl) return sug;
          const out = { ...sug };
          if (capturaUrl !== undefined) out.capturaUrl = capturaUrl;
          return out;
        })
      )
    : state.suggestions;

  return { ...state, reports, events, bomberoReqs, suggestions };
}
