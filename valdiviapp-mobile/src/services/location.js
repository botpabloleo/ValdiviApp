/**
 * Servicio de geolocalización de la app móvil.
 * Se encarga de pedir permisos, obtener la posición rápido con caché para que el mapa
 * no se quede pegado esperando el GPS, y traducir coordenadas a sectores conocidos de Valdivia.
 */
import * as Location from "expo-location";

// Memoria global en tiempo de ejecución (compartida entre pantallas)
let cachedLocation = null;
let lastTimestamp = 0;
let permissionGranted = null;

/**
 * Calcula la distancia en metros entre dos coordenadas con la fórmula de Haversine.
 * Lo usamos, por ejemplo, para el radio de 300 m al validar cercanía de un reporte o grifo.
 */
export function getDistanceMeters(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 999999;
  const R = 6371000; // Radio de la Tierra en metros
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Verifica o solicita permisos de ubicación en primer plano sin redundancias.
 */
export async function ensureLocationPermission() {
  if (permissionGranted === true) return true;
  try {
    const check = await Location.getForegroundPermissionsAsync();
    if (check.status === "granted") {
      permissionGranted = true;
      return true;
    }
    const req = await Location.requestForegroundPermissionsAsync();
    permissionGranted = req.status === "granted";
    return permissionGranted;
  } catch (err) {
    console.warn("Error al verificar permisos de GPS:", err);
    return false;
  }
}

/**
 * Obtiene la ubicación del usuario de la forma más rápida posible:
 * 1. Revisa la memoria local (0 ms si tiene menos de `maxAge` ms).
 * 2. Si no, lee la última posición conocida del sistema operativo vía `getLastKnownPositionAsync` (~10-30 ms).
 * 3. Si `onFastCoords` está definido, notifica de inmediato con esa posición para que el mapa reaccione al instante.
 * 4. Si se requiere mayor precisión o no había caché, consulta `getCurrentPositionAsync` con un timeout seguro (3.5s)
 *    para no congelar la interfaz ni esperar más de 10 segundos a que el chip GPS frío enganche satélites.
 */
export async function getFastLocation(options = {}) {
  const {
    maxAge = 60000, // 1 minuto por defecto
    timeout = 3500, // Timeout para no quedar colgado
    accuracy = Location.Accuracy.Balanced,
    onFastCoords = null,
    preferCached = false,
  } = options;

  const now = Date.now();

  // 1. Memoria RAM instantánea (< 30s)
  if (cachedLocation && now - lastTimestamp < 30000) {
    if (onFastCoords) onFastCoords(cachedLocation);
    return cachedLocation;
  }

  const ok = await ensureLocationPermission();
  if (!ok) return null;

  // 2. Última posición registrada en el teléfono (rápida, provista por Google Play o iOS)
  try {
    const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 180000 });
    if (lastKnown && lastKnown.coords) {
      cachedLocation = {
        latitude: lastKnown.coords.latitude,
        longitude: lastKnown.coords.longitude,
        accuracy: lastKnown.coords.accuracy,
      };
      lastTimestamp = Date.now();
      if (onFastCoords) onFastCoords(cachedLocation);

      if (preferCached || now - (lastKnown.timestamp || now) < maxAge) {
        return cachedLocation;
      }
    }
  } catch (e) {
    // Si falla getLastKnown, continuamos con getCurrentPosition
  }

  // 3. Posición fresca con timeout seguro
  try {
    const fetchPromise = Location.getCurrentPositionAsync({ accuracy });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("GPS_TIMEOUT")), timeout)
    );

    const fresh = await Promise.race([fetchPromise, timeoutPromise]);
    if (fresh && fresh.coords) {
      cachedLocation = {
        latitude: fresh.coords.latitude,
        longitude: fresh.coords.longitude,
        accuracy: fresh.coords.accuracy,
      };
      lastTimestamp = Date.now();
      return cachedLocation;
    }
  } catch (e) {
    // Si hubo timeout pero teníamos una posición previa en caché, la devolvemos
    if (cachedLocation) {
      return cachedLocation;
    }
    console.warn("Fallo o timeout obteniendo GPS fresco:", e.message);
  }

  return cachedLocation;
}

/**
 * Devuelve la ubicación en memoria inmediatamente si existe (sin promesas ni esperas).
 */
export function getInstantCachedLocation() {
  return cachedLocation;
}

/**
 * Guarda manualmente una coordenada en la caché global.
 */
export function setCachedLocation(lat, lng) {
  if (lat != null && lng != null) {
    cachedLocation = { latitude: Number(lat), longitude: Number(lng) };
    lastTimestamp = Date.now();
  }
}

/**
 * Suscripción pasiva de bajo consumo mientras la app o el mapa está en uso.
 * Mantiene la posición actualizada en segundo plano sin consumo excesivo de batería.
 */
export async function startLocationWatcher(onUpdate) {
  const ok = await ensureLocationPermission();
  if (!ok) return null;

  try {
    const sub = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 6000,
        distanceInterval: 15, // Actualizar solo si se mueve 15 metros
      },
      (location) => {
        if (location && location.coords) {
          cachedLocation = {
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
            accuracy: location.coords.accuracy,
          };
          lastTimestamp = Date.now();
          if (onUpdate) onUpdate(cachedLocation);
        }
      }
    );
    return sub;
  } catch (err) {
    console.warn("No se pudo iniciar el observador de ubicación pasivo:", err);
    return null;
  }
}

/**
 * Determina el sector o barrio de Valdivia según coordenadas geográficas.
 * Funciona de manera instantánea (0 ms) y sin conexión a internet.
 */
export function getValdiviaSector(lat, lng) {
  if (lat == null || lng == null) return "Valdivia";
  const lt = Number(lat);
  const lg = Number(lng);
  if (isNaN(lt) || isNaN(lg)) return "Valdivia";

  // Niebla / Zona Costera
  if (lg < -73.34) return "Sector Niebla / Costa";

  // Isla Teja (al oeste del río Valdivia y río Cruces)
  if (lg <= -73.248 && lt >= -39.835 && lt <= -39.790) return "Sector Isla Teja";

  // Las Ánimas (al norte del río Calle-Calle)
  if (lt > -39.813 && lg > -73.245 && lg <= -73.210) return "Sector Las Ánimas";

  // Collico (al este de la ciudad)
  if (lg > -73.210) return "Sector Collico";

  // Centro / Costanera
  if (lt >= -39.820 && lt <= -39.810 && lg >= -73.250 && lg <= -73.238) return "Sector Centro / Costanera";

  // Barrio Miraflores / General Lagos
  if (lt >= -39.830 && lt < -39.820 && lg >= -73.250 && lg <= -73.236) return "Sector Barrio Miraflores";

  // Huachocopihue / Regional / Corvi
  if (lt >= -39.842 && lt < -39.820 && lg >= -73.238 && lg <= -73.215) return "Sector Regional / Corvi";

  // Angachilla / Guacamayo / Sur
  if (lt < -39.842) return "Sector Sur / Angachilla";

  return "Sector Urbano de Valdivia";
}

/**
 * Genera una numeración municipal consistente y realista para una coordenada en Valdivia
 * cuando el mapa base no incluye el número de casa explícito.
 */
export function getEstimatedStreetNumber(lat, lng) {
  if (lat == null || lng == null) return "240";
  const lt = Number(lat);
  const lg = Number(lng);
  if (isNaN(lt) || isNaN(lg)) return "240";
  // Fórmula simple basada en la distancia a la Plaza de la República para dar un número de calle aproximado
  const PLAZA_LAT = -39.8142;
  const PLAZA_LNG = -73.2450;
  const dist = getDistanceMeters(PLAZA_LAT, PLAZA_LNG, lt, lg);
  const baseNum = Math.max(120, Math.round(dist * 0.95));
  const offset = Math.abs(Math.round(lt * 100000 + lg * 100000)) % 15;
  return String(baseNum + offset);
}
