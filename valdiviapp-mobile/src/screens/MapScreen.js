/**
 * Pantalla principal del mapa comunitario de ValdiviApp.
 * Muestra reportes ciudadanos, eventos aprobados, clima y grifos para bomberos
 * usando Leaflet dentro de un WebView, además de tarjetas de detalle y controles flotantes.
 */
import React, { useState, useEffect, useRef, useMemo } from "react";
import { View, Text, StyleSheet, Pressable, Modal, ScrollView, Alert, TextInput, Image, Keyboard, Linking, Dimensions } from "react-native";
import { WebView } from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
import { assetToCloudDataUrl, isAssetOverMaxSize, MAX_IMAGE_MB } from "../services/cloudPhoto";
import { triggerLight, triggerMedium } from "../services/haptics";
import { getFastLocation, getInstantCachedLocation, startLocationWatcher, getDistanceMeters, getValdiviaSector, getEstimatedStreetNumber } from "../services/location";
import { colors, tipoLabel, tipoColor, weatherInfo, weatherAlerts, formatFecha } from "../theme";
import { VALDIVIA_REGION, seedState } from "../data/seed";
import { isEventExpired } from "../store";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

// Calculamos la distancia en metros con Haversine para ubicar grifos cercanos y validar proximidad
function getDistMeters(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 999999;
  const R = 6371000; // metros
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// Categorías que se pueden activar o desactivar desde los filtros del mapa
const TIPOS = [
  { key: "inundacion", label: "Inundación", icon: "water" },
  { key: "incendio", label: "Incendio", icon: "fire" },
  { key: "transito", label: "Tránsito", icon: "car-crash" },
  { key: "otro", label: "Otro", icon: "exclamation-circle" },
  { key: "eventos", label: "Eventos Comunitarios", icon: "calendar-alt" },
  { key: "grifos", label: "Grifos (Bomberos)", icon: "fire-extinguisher" },
];

export default function MapScreen({ 
  state, 
  isAdmin, 
  currentUser, 
  focus, 
  onFocusConsumed, 
  onReportTraffic, 
  onReportResolved, 
  onLikeReport, 
  onDislikeReport, 
  onReportUser,
  onResolveMyReport,
  onDeleteMyReport,
  showSummary: showSummaryProp,
  onToggleSummary,
  onSelectionChange,
  isDark = false,
  isComfortText = false,
}) {
  const insets = useSafeAreaInsets();
  const webViewRef = useRef(null);
  // Personal de emergencia y admins ven herramientas tácticas como grifos y el botón de solución
  const isEmergencyStaff = isAdmin || currentUser?.role === 'bombero_validado' || currentUser?.role === 'validador_bombero' || currentUser?.role === 'moderador_muni';
  const isBombero = isEmergencyStaff;
  
  const [filters, setFilters] = useState({ inundacion: true, incendio: true, transito: true, otro: true, eventos: true, grifos: false });
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [showSummaryLocal, setShowSummaryLocal] = useState(false);
  const showSummary = showSummaryProp !== undefined ? showSummaryProp : showSummaryLocal;
  const setShowSummary = onToggleSummary || setShowSummaryLocal;
  const [showSosModal, setShowSosModal] = useState(false);
  const [showMyReportsOnly, setShowMyReportsOnly] = useState(false);
  const [showOnlyRecent, setShowOnlyRecent] = useState(true);
  // Ventana de 3 horas para considerar un reporte como reciente en el mapa
  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
  const ONE_HOUR_MS = THREE_HOURS_MS; // compatibilidad interna
  const [maxPhoto, setMaxPhoto] = useState(null);
  const [weather, setWeather] = useState(null);
  const [showForecast, setShowForecast] = useState(false);
  const [showActiveReports, setShowActiveReports] = useState(false);
  const [locating, setLocating] = useState(false);
  const [lastUserLoc, setLastUserLoc] = useState(null);
  const [checkingDistance, setCheckingDistance] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  
  const [selSearch, setSelSearch] = useState(null);
  const [selEvent, setSelEvent] = useState(null);
  const [selReport, setSelReport] = useState(null);
  const [selGrifo, setSelGrifo] = useState(null);
  const [showReportDetailsModal, setShowReportDetailsModal] = useState(false);
  const [showEventDetailsModal, setShowEventDetailsModal] = useState(false);
  const [resolveReportId, setResolveReportId] = useState(null);
  const [resolvePhoto, setResolvePhoto] = useState(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const addressCache = useRef({});

  // Guardamos en caché la calle resuelta por Nominatim para no repetir consultas al leer en voz alta
  const handleAddressResolved = (reportId, street) => {
    if (reportId && street) {
      addressCache.current[reportId] = street;
    }
  };

  // Corta la locución activa en el WebView y sincroniza el estado del botón de audio
  const stopAllSpeech = () => {
    try {
      webViewRef.current?.injectJavaScript("if (typeof window.stopSpeech === 'function') window.stopSpeech(); true;");
    } catch(e) {}
    setIsSpeaking(false);
  };

  // Notificar cambio de selección activa para ocultar la pestaña inferior del resumen
  useEffect(() => {
    if (onSelectionChange) {
      onSelectionChange(Boolean(selReport || selEvent));
    }
  }, [selReport?.id, selEvent?.id, onSelectionChange]);

  // Detener locución si se cierra la tarjeta o cambia el reporte/evento
  useEffect(() => {
    stopAllSpeech();
    if (!selReport) setShowReportDetailsModal(false);
    if (!selEvent) setShowEventDetailsModal(false);
  }, [selReport?.id, selEvent?.id]);

  // Lee el reporte en voz alta usando el TTS del WebView, priorizando la dirección exacta si existe
  const toggleSpeakReport = async (report) => {
    triggerMedium();
    if (isSpeaking) {
      stopAllSpeech();
      return;
    }
    const tipo = tipoLabel(report.tipo);
    const desc = report.desc || report.descripcion || "Sin descripción de detalles.";
    const sector = getValdiviaSector(report.lat, report.lng);

    // Priorizar dirección concreta con calle y número guardada o en caché
    let dir = report.direccion || addressCache.current[report.id];
    // Si falta la dirección, consultamos Nominatim con timeout corto de 800 ms para no trabar el audio
    if (!dir && report.lat && report.lng) {
      try {
        const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 800));
        const fetchPromise = fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${report.lat}&lon=${report.lng}&zoom=18&addressdetails=1`, {
          headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0' }
        }).then(r => r.json());
        const d = await Promise.race([fetchPromise, timeoutPromise]);
        if (d) {
          const addrObj = d.address || {};
          const road = addrObj.road || addrObj.pedestrian || addrObj.street;
          let num = addrObj.house_number;
          if (!num && d.display_name) {
            const first = d.display_name.split(',')[0].trim();
            if (/^\d+/.test(first)) num = first;
          }
          if (!num && (report.lat && report.lng)) {
            num = getEstimatedStreetNumber(report.lat, report.lng);
          }
          if (road) {
            dir = `${road} #${num}`;
          }
          if (dir) addressCache.current[report.id] = dir;
        }
      } catch(e) {}
    }

    const cleanDir = dir ? dir.replace('#', 'número ') : '';
    const ubicacionTexto = cleanDir ? `en ${cleanDir}, ${sector}` : `en ${sector}`;
    const severidad = report.severidad ? `Nivel de severidad ${report.severidad}.` : "";
    const texto = `Alerta ciudadana de ${tipo} en Valdivia, ${ubicacionTexto}. ${severidad} Detalle del incidente: ${desc}.`;

    try {
      webViewRef.current?.injectJavaScript(`if (typeof window.speakText === 'function') window.speakText(${JSON.stringify(texto)}); true;`);
      setIsSpeaking(true);
    } catch (e) {
      setIsSpeaking(false);
    }
  };

  // Arma el resumen hablado de un evento comunitario y lo manda al reproductor del WebView
  const toggleSpeakEvent = (ev) => {
    triggerMedium();
    if (isSpeaking) {
      stopAllSpeech();
      return;
    }
    const titulo = ev.titulo || "Evento comunitario";
    const desc = ev.desc || ev.descripcion || "";
    const sector = getValdiviaSector(ev.lat, ev.lng);
    const lugar = ev.lugar ? `${ev.lugar}, en ${sector}` : `en ${sector}`;
    const fecha = ev.fecha ? `Fecha: ${ev.fecha}.` : "";
    const texto = `Evento comunitario en Valdivia: ${titulo}. Lugar: ${lugar}. ${fecha} Detalles: ${desc}.`;

    try {
      webViewRef.current?.injectJavaScript(`if (typeof window.speakText === 'function') window.speakText(${JSON.stringify(texto)}); true;`);
      setIsSpeaking(true);
    } catch (e) {
      setIsSpeaking(false);
    }
  };

  // Pool de grifos garantizado (prioriza Firestore y respalda con seedState de 300 grifos reales)
  const hydrantsPool = useMemo(() => {
    return (state?.grifos && state.grifos.length > 0) ? state.grifos : (seedState?.grifos || []);
  }, [state?.grifos]);

  // Serialización para el WebView de Leaflet
  const hydrantsSerialized = useMemo(() => {
    const list = hydrantsPool;
    return JSON.stringify(list.map(g => ({
      id: String(g.id || ''),
      lat: Number(g.lat),
      lng: Number(g.lng),
      ubicacion: String(g.ubicacion || 'Valdivia').replace(/['"]/g, ''),
      estado: g.estado || 'operativo',
      diam_grifo: g.diam_grifo || '',
      modelo: g.modelo || ''
    })));
  }, [hydrantsPool]);

  // Grifo más cercano al incendio seleccionado (solo para bomberos y personal táctico)
  const nearestHydrant = useMemo(() => {
    if (!isEmergencyStaff || !selReport || selReport.tipo?.toLowerCase() !== 'incendio') return null;
    const rLat = Number(selReport.lat);
    const rLng = Number(selReport.lng);
    if (isNaN(rLat) || isNaN(rLng)) return null;
    let best = null;
    let minD = Infinity;
    for (const g of hydrantsPool) {
      if (g.lat == null || g.lng == null) continue;
      const gLat = Number(g.lat);
      const gLng = Number(g.lng);
      if (isNaN(gLat) || isNaN(gLng)) continue;
      const d = getDistMeters(rLat, rLng, gLat, gLng);
      if (d < minD) {
        minD = d;
        best = { ...g, dist: d, lat: gLat, lng: gLng };
      }
    }
    return best;
  }, [isEmergencyStaff, selReport?.id, selReport?.lat, selReport?.lng, selReport?.tipo, hydrantsPool]);


  // Selecciona una foto de evidencia para cerrar la emergencia, validando el límite de peso
  async function pickResolvePhoto() {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.35,
      base64: true,
    });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `La foto no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setResolvePhoto(cloudUri);
    }
  }
  useEffect(() => {
    loadWeather();
  }, []);

  // Precalentar la ubicación del usuario de inmediato en segundo plano
  useEffect(() => {
    getFastLocation({
      preferCached: true,
      onFastCoords: (coords) => {
        setLastUserLoc(coords);
      }
    }).then((coords) => {
      if (coords) setLastUserLoc(coords);
    });

    let watcherSub = null;
    startLocationWatcher((coords) => {
      setLastUserLoc(coords);
      webViewRef.current?.injectJavaScript(`
        if (typeof window.updateUserMarker === 'function') {
          window.updateUserMarker(${coords.latitude}, ${coords.longitude}, false);
        }
        true;
      `);
    }).then((sub) => {
      watcherSub = sub;
    });

    return () => {
      if (watcherSub && typeof watcherSub.remove === 'function') {
        watcherSub.remove();
      }
    };
  }, []);

  // Sincronizar ruta táctica y grifo más cercano en el mapa cuando se selecciona un incendio (solo bomberos y personal de emergencia)
  useEffect(() => {
    if (isEmergencyStaff && selReport && selReport.tipo?.toLowerCase() === 'incendio') {
      webViewRef.current?.injectJavaScript(`
        if (typeof window.highlightNearestGrifoForFire === 'function') {
          window.highlightNearestGrifoForFire(${selReport.lat}, ${selReport.lng});
        }
        true;
      `);
    } else {
      webViewRef.current?.injectJavaScript(`
        if (typeof window.clearTacticalHydrant === 'function') {
          window.clearTacticalHydrant();
        }
        true;
      `);
    }
  }, [isEmergencyStaff, selReport?.id, selReport?.tipo, selReport?.lat, selReport?.lng]);

  // Reintenta centrar el mapa en el WebView por si Leaflet todavía está terminando de cargar
  function centerMap(lat, lng) {
    let attempts = 0;
    const interval = setInterval(() => {
      if (webViewRef.current) {
        webViewRef.current.injectJavaScript(`
          try {
            if (typeof map !== 'undefined') {
              if (typeof window.focusPointAboveCard === 'function') {
                window.focusPointAboveCard(${lat}, ${lng}, 16);
              } else {
                map.setView([${lat}, ${lng}], 16);
              }
            }
          } catch(e){}
          true;
        `);
      }
      attempts++;
      if (attempts >= 10) clearInterval(interval);
    }, 400);
  }


  // Selecciona una foto de evidencia para cerrar la emergencia, validando el límite de peso
  async function pickResolvePhoto() {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.35,
      base64: true,
    });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `La foto no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setResolvePhoto(cloudUri);
    }
  }
  // Cuando otra pestaña pide enfocar un reporte o evento por ID, abrimos su tarjeta y movemos el mapa
  useEffect(() => {
    if (focus) {
      const targetR = state.reports.find(r => r.id === focus);
      if (targetR) { 
        setSelReport(targetR); 
        setSelEvent(null);
        setSelSearch(null); setSelGrifo(null);
        centerMap(targetR.lat, targetR.lng); 
      }
      const targetE = state.events.find(e => e.id === focus);
      if (targetE) { 
        setSelEvent(targetE); 
        setSelReport(null);
        setSelSearch(null); setSelGrifo(null);
        centerMap(targetE.lat, targetE.lng); 
      }
      onFocusConsumed && onFocusConsumed();
    }
  }, [focus]);


  // Selecciona una foto de evidencia para cerrar la emergencia, validando el límite de peso
  async function pickResolvePhoto() {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.35,
      base64: true,
    });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `La foto no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setResolvePhoto(cloudUri);
    }
  }
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (searchQuery.trim().length > 2) {
        performSearch(searchQuery);
      } else {
        setSearchResults([]);
      }
    }, 600); // 600ms de retraso para no saturar la API mientras el usuario escribe

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  // Trae el clima actual y pronóstico de 7 días para Valdivia desde Open-Meteo
  async function loadWeather() {
    setWeather(null);
    try {
      const res = await fetch(
        "https://api.open-meteo.com/v1/forecast?latitude=-39.8142&longitude=-73.2459&current=temperature_2m,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=America%2FSantiago"
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      setWeather({ 
        temp: data.current.temperature_2m, 
        code: data.current.weather_code, 
        precip: data.current.precipitation, 
        wind: data.current.wind_speed_10m,
        daily: data.daily
      });
    } catch (e) {
      setWeather({ error: e.message || "Error" });
    }
  }

  const pendientes = state.reports.filter((r) => r.estado === "pendiente").length;
  const validados = state.reports.filter((r) => r.estado === "validado").length;
  const myReportsCount = state.reports.filter(r => r.userId === currentUser?.id).length;

  // Revisa si el reporte sigue dentro de las últimas 3 horas usando su timestamp o fecha
  const isRecent = (r) => {
    if (!r.ts && !r.fecha) return false;
    const t = typeof r.ts === 'number' ? r.ts : new Date(r.ts || (r.fecha ? r.fecha + 'T12:00:00' : 0)).getTime();
    if (isNaN(t) || t === 0) return false;
    return (Date.now() - t) < THREE_HOURS_MS;
  };

  // Filtra los pines visibles según dislikes, estado, shadowban, vigencia de 3 horas y categoría
  const visible = state.reports.filter((r) => {
    // Si el reporte alcanzó 3 dislikes o fue desmentido, resuelto o archivado, se oculta del mapa
    if (r.estado === "desmentido" || (Array.isArray(r.dislikes) && r.dislikes.length >= 3) || r.estado === "resuelto" || r.estado === "archivado") {
      if (!(showMyReportsOnly && r.userId === currentUser?.id)) return false;
    }

    // Shadowban: El reporte solo es visible para el propio autor o el administrador
    if (r.isShadowbanned) {
      if (r.userId !== currentUser?.id && !isAdmin) return false;
    }

    // Filtro "Mis Reportes"
    if (showMyReportsOnly) {
      if (r.userId !== currentUser?.id) return false;
    }

    // Ocultamos reportes con más de 3 horas salvo que el usuario esté revisando los suyos
    if (showOnlyRecent && !showMyReportsOnly) {
      if (!isRecent(r)) return false;
    }

    // Filtro por tipo de incidente
    if (!filters[r.tipo]) return false;

    return r.estado === "validado" || (isAdmin && r.estado === "pendiente") || (showMyReportsOnly && r.userId === currentUser?.id);
  });

  function toggleFilter(key) {
    setFilters((f) => ({ ...f, [key]: !f[key] }));
  }

  

  // Centra el mapa en el usuario partiendo por la caché instantánea y refinando con GPS
  async function centerOnUser() {
    if (locating) return;
    triggerLight();
    setLocating(true);
    try {
      // 1. Reacción instantánea: centrar y ubicar en 0 ms si ya está en caché o última conocida
      const instantLoc = getInstantCachedLocation() || lastUserLoc;
      if (instantLoc) {
        webViewRef.current?.injectJavaScript(`
          if (typeof window.updateUserMarker === 'function') {
            window.updateUserMarker(${instantLoc.latitude}, ${instantLoc.longitude}, true);
          } else {
            map.setView([${instantLoc.latitude}, ${instantLoc.longitude}], 16);
            if (window.userMarker) { map.removeLayer(window.userMarker); }
            window.userMarker = L.circleMarker([${instantLoc.latitude}, ${instantLoc.longitude}], {radius: 7, color: '#fff', fillColor: '#1a73e8', fillOpacity: 1, weight: 2}).addTo(map);
          }
          true;
        `);
      }

      // 2. Refrescar con timeout rápido para no congelar la pantalla
      const location = await getFastLocation({
        timeout: 3000,
        onFastCoords: (coords) => {
          setLastUserLoc(coords);
          webViewRef.current?.injectJavaScript(`
            if (typeof window.updateUserMarker === 'function') {
              window.updateUserMarker(${coords.latitude}, ${coords.longitude}, true);
            } else {
              map.setView([${coords.latitude}, ${coords.longitude}], 16);
            }
            true;
          `);
        }
      });

      if (location) {
        setLastUserLoc(location);
        webViewRef.current?.injectJavaScript(`
          if (typeof window.updateUserMarker === 'function') {
            window.updateUserMarker(${location.latitude}, ${location.longitude}, true);
          } else {
            map.setView([${location.latitude}, ${location.longitude}], 16);
          }
          true;
        `);
      } else if (!instantLoc) {
        Alert.alert("Ubicación no disponible", "No fue posible acceder a tu ubicación. Verifica que el GPS esté encendido.");
      }
    } catch (error) {
      console.warn("Error en centerOnUser:", error);
    } finally {
      setLocating(false);
    }
  }

  // Valida que el vecino esté a menos de 500 m del incidente antes de confirmar o marcar como falso
  async function handleVoteReport(type) {
    if (!selReport) return;
    if (checkingDistance) return;
    setCheckingDistance(true);
    try {
      // Ubicación ultra rápida (0ms si está en memoria o en última registrada)
      let freshLoc = getInstantCachedLocation() || lastUserLoc;
      if (!freshLoc) {
        freshLoc = await getFastLocation({ preferCached: true, timeout: 2500 });
      }

      if (!freshLoc) {
        Alert.alert(
          '📍 Ubicación GPS requerida',
          'Para confirmar o indicar falso en un reporte comunitario, debes permitir el acceso a tu ubicación para verificar que te encuentras cerca del incidente.'
        );
        return;
      }

      setLastUserLoc(freshLoc);
      const userLat = freshLoc.latitude;
      const userLng = freshLoc.longitude;

      const distMeters = getDistanceMeters(userLat, userLng, selReport.lat, selReport.lng);
      const MAX_METERS = 500; // Radio máximo de proximidad vecinal

      if (distMeters > MAX_METERS) {
        const distLabel = distMeters >= 1000 ? `${(distMeters / 1000).toFixed(1)} km` : `${distMeters} metros`;
        Alert.alert(
          '📍 Fuera de rango de verificación',
          `Te encuentras a aprox. ${distLabel} del incidente.\n\nPor seguridad y veracidad comunitaria, solo vecinos que se encuentren a menos de 500 metros pueden confirmar o desmentir un reporte en el mapa.`
        );
        return;
      }

      if (type === 'like') {
        onLikeReport(selReport.id);
      } else {
        // Con 3 votos de falso el reporte desaparece del mapa, así que cerramos la tarjeta de inmediato
        const nextCount = ((selReport.dislikes || []).includes(currentUser?.id) ? (selReport.dislikes || []).length : (selReport.dislikes || []).length + 1);
        onDislikeReport(selReport.id);
        if (nextCount >= 3) {
          setSelReport(null);
        }
      }
    } catch (err) {
      Alert.alert('Error de GPS', 'No fue posible verificar tu ubicación actual. Revisa que el GPS de tu teléfono esté activado.');
    } finally {
      setCheckingDistance(false);
    }
  }

  // Busca direcciones dentro de Valdivia usando Nominatim para el buscador del mapa
  async function performSearch(query) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + " Valdivia, Chile")}&limit=5`, {
        headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0 (prototipo)' }
      });
      const data = await res.json();
      setSearchResults(data);
    } catch(e) {
    }
  }

  // Mueve el mapa al lugar elegido y deja un pin temporal con su nombre
  function selectLocation(lat, lon, name) {
    Keyboard.dismiss();
    const safeTitle = (name || '').split(',')[0].replace(/[<>&"']/g, '');
    setSelSearch({ name, lat: parseFloat(lat), lng: parseFloat(lon) });
    setSelEvent(null);
    setSelReport(null);
    centerMap(lat, lon);
    webViewRef.current?.injectJavaScript(`
      if (window.searchMarker) { map.removeLayer(window.searchMarker); }
      var customIcon = L.divIcon({
        className: 'custom-div-icon',
        html: "<div style='background-color:#d93025;width:14px;height:14px;border-radius:50%;border:2px solid white;box-shadow:0 2px 4px rgba(0,0,0,0.4);'></div>",
        iconSize: [14, 14],
        iconAnchor: [7, 7]
      });
      window.searchMarker = L.marker([${Number(lat)}, ${Number(lon)}], {icon: customIcon})
        .bindPopup("<div style='font-family:sans-serif;'><b>Resultado:</b><br>" + ${JSON.stringify(safeTitle)} + "</div>")
        .addTo(map)
        .openPopup();
      true;
    `);
    setSearchResults([]);
    setSearchQuery("");
  }

  // Recibe eventos desde el WebView cuando el usuario toca un pin o cambia el estado del audio
  function handleMessage(event) {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'speech_status') {
        setIsSpeaking(Boolean(data.speaking));
        return;
      }
      if (data.type === 'marker_click') {
        if (data.kind === 'report') {
          const r = state.reports.find(x => x.id === data.id);
          if (r) { setSelReport(r); setSelEvent(null); setSelSearch(null); setSelGrifo(null); }
        } else if (data.kind === 'event') {
          const e = state.events.find(x => x.id === data.id);
          if (e) { setSelEvent(e); setSelReport(null); setSelSearch(null); setSelGrifo(null); }
        } else if (data.kind === 'grifo') {
          const g = state.grifos.find(x => x.id === data.id);
          if (g) { setSelGrifo(g); setSelEvent(null); setSelReport(null); setSelSearch(null); }
        }
      }
    } catch(e) {}
  }

  const info = weather && !weather.error ? weatherInfo(weather.code) : null;
  const alerts = weather && !weather.error ? weatherAlerts(weather) : [];

  // HTML completo de Leaflet con pines de reportes, eventos, grifos y lógica TTS dentro del WebView
  const mapHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
      <style> 
        body { padding: 0; margin: 0; } 
        #map { height: 100vh; width: 100vw; background: ${isDark ? '#121212' : '#f8fafc'}; } 
        .leaflet-control-attribution { display: none !important; }
        
        /* HD crisp tile rendering */
        .leaflet-tile {
          image-rendering: -webkit-optimize-contrast !important;
        }

        /* Radar pulse suave para emergencias críticas (incendios / inundaciones) */
        @keyframes gentlePulse {
          0% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.7); }
          70% { box-shadow: 0 0 0 12px rgba(220, 38, 38, 0); }
          100% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0); }
        }
        .critical-pulse {
          animation: gentlePulse 2.2s infinite ease-out !important;
        }

        ${isDark ? `
          html, body, #map { background: #121212 !important; }
          .leaflet-tile-pane {
            filter: brightness(0.85) invert(100%) contrast(1.15) hue-rotate(185deg) saturate(0.35);
          }
          .leaflet-container {
            background: #121212 !important;
          }
        ` : ''}
      </style>
    </head>
    <body>
      <div id="map"></div>
      <script>
        var map = L.map('map', {zoomControl: false}).setView([${VALDIVIA_REGION.latitude}, ${VALDIVIA_REGION.longitude}], 14);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, detectRetina: true, subdomains: ['a', 'b', 'c'] }).addTo(map);
        window.userMarker = null;
        window.searchMarker = null;
        window.tacticalHydrantLayer = null;

        window.updateUserMarker = function(lat, lng, shouldCenter) {
          if (typeof map === 'undefined') return;
          if (!window.userMarker) {
            window.userMarker = L.circleMarker([lat, lng], {
              radius: 7.5,
              color: '#ffffff',
              fillColor: '#1a73e8',
              fillOpacity: 1,
              weight: 2.5
            }).addTo(map);
          } else {
            window.userMarker.setLatLng([lat, lng]);
          }
          if (shouldCenter) {
            map.setView([lat, lng], 16, { animate: true });
          }
        };

        var allHydrants = ${hydrantsSerialized};

        window.speechQueue = [];
        window.isAudioPlaying = false;

        function chunkText(text, maxLen) {
          var limit = maxLen || 140;
          var sentences = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text];
          var chunks = [];
          var current = '';
          for (var i = 0; i < sentences.length; i++) {
            var s = sentences[i].trim();
            if ((current + ' ' + s).trim().length <= limit) {
              current = (current + ' ' + s).trim();
            } else {
              if (current) chunks.push(current);
              if (s.length <= limit) {
                current = s;
              } else {
                var words = s.split(' ');
                current = '';
                for (var j = 0; j < words.length; j++) {
                  if ((current + ' ' + words[j]).trim().length <= limit) {
                    current = (current + ' ' + words[j]).trim();
                  } else {
                    if (current) chunks.push(current);
                    current = words[j];
                  }
                }
              }
            }
          }
          if (current) chunks.push(current);
          return chunks;
        }

        function playNextInQueue() {
          if (!window.speechQueue || window.speechQueue.length === 0) {
            window.isAudioPlaying = false;
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'speech_status', speaking: false }));
            }
            return;
          }

          var chunk = window.speechQueue.shift();
          var cleanText = encodeURIComponent(chunk);
          var url = "https://translate.google.com/translate_tts?ie=UTF-8&tl=es&client=tw-ob&q=" + cleanText;

          var audioEl = document.getElementById('ttsAudio');
          if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.id = 'ttsAudio';
            audioEl.setAttribute('playsinline', '');
            document.body.appendChild(audioEl);
          }

          audioEl.onended = function() {
            playNextInQueue();
          };

          audioEl.onerror = function() {
            if ('speechSynthesis' in window) {
              try {
                var u = new SpeechSynthesisUtterance(chunk);
                u.lang = 'es-CL';
                u.onend = function() { playNextInQueue(); };
                u.onerror = function() { playNextInQueue(); };
                window.speechSynthesis.speak(u);
                return;
              } catch(e) {}
            }
            playNextInQueue();
          };

          try {
            audioEl.src = url;
            audioEl.load();
            var playPromise = audioEl.play();
            if (playPromise !== undefined) {
              playPromise.catch(function(err) {
                console.log("Audio play error:", err);
                if ('speechSynthesis' in window) {
                  try {
                    var u = new SpeechSynthesisUtterance(chunk);
                    u.lang = 'es-CL';
                    u.onend = function() { playNextInQueue(); };
                    u.onerror = function() { playNextInQueue(); };
                    window.speechSynthesis.speak(u);
                    return;
                  } catch(e) {}
                }
                playNextInQueue();
              });
            }
          } catch(e) {
            playNextInQueue();
          }
        }

        window.speakText = function(text) {
          window.stopSpeech();
          if (!text || !text.trim()) return;

          window.speechQueue = chunkText(text, 140);
          if (window.speechQueue.length > 0) {
            window.isAudioPlaying = true;
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'speech_status', speaking: true }));
            }
            playNextInQueue();
          }
        };

        window.stopSpeech = function() {
          window.speechQueue = [];
          window.isAudioPlaying = false;
          var audioEl = document.getElementById('ttsAudio');
          if (audioEl) {
            try {
              audioEl.pause();
              audioEl.currentTime = 0;
            } catch(e) {}
          }
          if ('speechSynthesis' in window) {
            try {
              window.speechSynthesis.cancel();
            } catch(e) {}
          }
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'speech_status', speaking: false }));
          }
        };

        function getDistMeters(lat1, lon1, lat2, lon2) {
          if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 999999;
          var R = 6371000;
          var dLat = (lat2 - lat1) * (Math.PI / 180);
          var dLon = (lon2 - lon1) * (Math.PI / 180);
          var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
          return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
        }

        window.clearTacticalHydrant = function() {
          if (window.tacticalHydrantLayer && typeof map !== 'undefined') {
            map.removeLayer(window.tacticalHydrantLayer);
            window.tacticalHydrantLayer = null;
          }
        };

        window.focusPointAboveCard = function(lat, lng, zoom) {
          if (typeof map === 'undefined') return;
          var z = zoom || 17;
          var targetPoint = map.project([lat, lng], z);
          var cardH = window.innerHeight * 0.56;
          var visibleCenterY = (window.innerHeight - cardH) / 2;
          var offsetY = (window.innerHeight / 2) - visibleCenterY;
          targetPoint.y += offsetY;
          var targetLatLng = map.unproject(targetPoint, z);
          map.setView(targetLatLng, z);
        };

        window.highlightNearestGrifoForFire = function(fireLat, fireLng) {
          window.clearTacticalHydrant();
          if (!allHydrants || !allHydrants.length || typeof map === 'undefined') return;
          var fLat = Number(fireLat);
          var fLng = Number(fireLng);
          if (isNaN(fLat) || isNaN(fLng)) return;

          var best = null;
          var minD = Infinity;
          for (var i = 0; i < allHydrants.length; i++) {
            var g = allHydrants[i];
            if (isNaN(g.lat) || isNaN(g.lng)) continue;
            var d = getDistMeters(fLat, fLng, g.lat, g.lng);
            if (d < minD) {
              minD = d;
              best = g;
            }
          }

          if (best) {
            window.tacticalHydrantLayer = L.layerGroup();
            
            // Línea punteada táctica entre incendio y grifo
            L.polyline([[fLat, fLng], [best.lat, best.lng]], {
              color: '#ef4444',
              weight: 3.5,
              dashArray: '6, 8',
              opacity: 0.95
            }).addTo(window.tacticalHydrantLayer);

            var gColor = best.estado === 'operativo' ? '#2563eb' : '#dc2626';
            var iconHtml = "<div style='background-color:" + gColor + ";width:30px;height:30px;border-radius:8px;border:2.5px solid white;box-shadow:0 3px 8px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;'><svg width='18' height='18' viewBox='0 0 24 24' fill='white'><path d='M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,4A8,8 0 0,1 20,12A8,8 0 0,1 12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4M11,6V10.26C9.28,10.74 8,12.22 8,14H6V16H8C8,18.21 9.79,20 12,20C14.21,20 16,18.21 16,16H18V14H16C16,12.22 14.72,10.74 13,10.26V6H11Z'/></svg></div>";

            var gMarker = L.marker([best.lat, best.lng], {
              icon: L.divIcon({ className: 'tactical-grifo-marker', html: iconHtml, iconSize: [30, 30], iconAnchor: [15, 15] })
            }).addTo(window.tacticalHydrantLayer);

            var numId = best.id ? best.id.replace('g_', '') : '';
            var stBadge = best.estado === 'operativo' ? '<span style="color:#10b981;font-weight:bold;">🟢 Operativo</span>' : '<span style="color:#ef4444;font-weight:bold;">🔴 Inoperativo</span>';
            var popupContent = '<div style="font-family:sans-serif;font-size:12px;line-height:1.4;">' +
              '<b>Grifo de Apoyo #' + numId + '</b><br>' +
              best.ubicacion + '<br>' +
              stBadge + ' · <b>~' + Math.round(minD) + 'm del fuego</b>' +
              '</div>';

            gMarker.bindPopup(popupContent, { autoPan: false });

            window.tacticalHydrantLayer.addTo(map);
            gMarker.openPopup();

            // Ajustar encuadre para que el fuego y el grifo queden completamente visibles sobre la ventana inferior
            var cardH = Math.round(window.innerHeight * 0.58);
            map.fitBounds([[fLat, fLng], [best.lat, best.lng]], {
              paddingTopLeft: [45, 110],
              paddingBottomRight: [45, cardH],
              maxZoom: 17
            });
          }
        };
        
        ${visible.map(r => {
          const c = tipoColor(r.tipo);
          const svgIcon = r.tipo === 'incendio'
            ? "<svg width='14' height='14' viewBox='0 0 24 24' fill='white'><path d='M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67z'/></svg>"
            : r.tipo === 'inundacion'
            ? "<svg width='14' height='14' viewBox='0 0 24 24' fill='white'><path d='M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z'/></svg>"
            : r.tipo === 'transito'
            ? "<svg width='14' height='14' viewBox='0 0 24 24' fill='white'><path d='M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z'/></svg>"
            : "<svg width='14' height='14' viewBox='0 0 24 24' fill='white'><path d='M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z'/></svg>";
          const isCrit = r.tipo === 'incendio' || r.tipo === 'inundacion';
          const badgeHtml = `<div class="${isCrit ? 'critical-pulse' : ''}" style="background-color:${c};width:30px;height:30px;border-radius:50%;border:2.5px solid #ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.3);display:flex;align-items:center;justify-content:center;">${svgIcon}</div>`;
          return `
          L.circle([${r.lat}, ${r.lng}], {
            color: '${c}',
            fillColor: '${c}',
            fillOpacity: 0.16,
            weight: 1.5,
            radius: 75
          }).on('click', function() {
            ${r.tipo === 'incendio' ? `window.highlightNearestGrifoForFire(${r.lat}, ${r.lng});` : `window.clearTacticalHydrant();`}
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'marker_click', id: '${r.id}', kind: 'report' }));
          }).addTo(map);
          L.marker([${r.lat}, ${r.lng}], {
            icon: L.divIcon({ className: 'custom-rep-pin', html: ${JSON.stringify(badgeHtml)}, iconSize: [30, 30], iconAnchor: [15, 15] })
          }).on('click', function() {
            ${r.tipo === 'incendio' ? `window.highlightNearestGrifoForFire(${r.lat}, ${r.lng});` : `window.clearTacticalHydrant();`}
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'marker_click', id: '${r.id}', kind: 'report' }));
          }).addTo(map);
        `;
        }).join('')}

        ${(filters.eventos ? state.events.filter(e => (!e.estado || e.estado === "aprobado") && e.lat != null && e.lng != null && !isEventExpired(e)) : []).map(e => {
          const evBadge = `<div style="background-color:#0d9488;width:30px;height:30px;border-radius:50%;border:2.5px solid #ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.3);display:flex;align-items:center;justify-content:center;"><svg width='14' height='14' viewBox='0 0 24 24' fill='white'><path d='M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10z'/></svg></div>`;
          return `
          L.circle([${e.lat}, ${e.lng}], {
            color: '#0d9488',
            fillColor: '#0d9488',
            fillOpacity: 0.15,
            weight: 1.5,
            radius: 85
          }).on('click', function() {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'marker_click', id: '${e.id}', kind: 'event' }));
          }).addTo(map);
          L.marker([${e.lat}, ${e.lng}], {
            icon: L.divIcon({ className: 'custom-ev-pin', html: ${JSON.stringify(evBadge)}, iconSize: [30, 30], iconAnchor: [15, 15] })
          }).on('click', function() {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'marker_click', id: '${e.id}', kind: 'event' }));
          }).addTo(map);
        `;
        }).join('')}
      
        ${filters.grifos && isBombero && state.grifos ? state.grifos.map(g => `
          var iconHtml = "<div style='background-color:${g.estado === 'operativo' ? '#3b82f6' : '#ef4444'};width:20px;height:20px;border-radius:4px;border:2px solid white;box-shadow:0 2px 4px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;'><svg width='12' height='12' viewBox='0 0 24 24' fill='white'><path d='M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,4A8,8 0 0,1 20,12A8,8 0 0,1 12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4M11,6V10.26C9.28,10.74 8,12.22 8,14H6V16H8C8,18.21 9.79,20 12,20C14.21,20 16,18.21 16,16H18V14H16C16,12.22 14.72,10.74 13,10.26V6H11Z'/></svg></div>";
          L.marker([${g.lat}, ${g.lng}], {
            icon: L.divIcon({ className: 'custom-grifo-icon', html: iconHtml, iconSize: [20, 20], iconAnchor: [10, 10] })
          }).on('click', function() {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'marker_click', id: '${g.id}', kind: 'grifo' }));
          }).addTo(map);
        `).join('') : ''}
      </script>
    </body>
    </html>
  `;

  // Mapa Leaflet montado en WebView para manejar cientos de pines y grifos sin trabar la UI
  return (
    <View style={{ flex: 1, backgroundColor: "#e5e5e5" }}>
      <WebView 
        ref={webViewRef}
        source={{ html: mapHtml }}
        style={StyleSheet.absoluteFill}
        scrollEnabled={false}
        androidLayerType="hardware"
        scalesPageToFit={false}
        overScrollMode="never"
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback={true}
        onMessage={handleMessage}
      />
      
      {/* CONTROLES FLOTANTES SUPERIORES DERECHOS (CON ETIQUETAS DESCRIPTIVAS) */}
      <View style={[styles.topRightStack, { top: insets.top + 10 }]} pointerEvents="box-none">
        {/* 1. Botón Buscar Dirección */}
        <Pressable
          style={({ pressed }) => [
            styles.floatingPod,
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
          onPress={() => {
            triggerLight();
            if (showSearchBar) {
              setSearchQuery("");
              setSearchResults([]);
              Keyboard.dismiss();
            }
            setShowSearchBar(!showSearchBar);
          }}
          accessibilityRole="button"
          accessibilityLabel={showSearchBar ? "Cerrar búsqueda" : "Buscar calle o lugar"}
        >
          <View
            style={[
              styles.floatingCircleRightBtn,
              isDark && { backgroundColor: "rgba(30, 32, 40, 0.94)", borderColor: "rgba(255,255,255,0.12)" },
              showSearchBar && { backgroundColor: "#0284c7", borderColor: "#0284c7" },
            ]}
          >
            <FontAwesome5 
              name={showSearchBar ? "times" : "search"} 
              size={16} 
              color={showSearchBar ? "#ffffff" : (isDark ? "#f8fafc" : "#334155")} 
            />
          </View>
          <View style={[styles.floatingLabelBadge, isDark && styles.floatingLabelBadgeDark, isComfortText && styles.floatingLabelBadgeComfort]}>
            <Text style={[styles.floatingLabelText, isDark && styles.floatingLabelTextDark, isComfortText && styles.floatingLabelTextComfort]}>
              {showSearchBar ? "Cerrar" : "Buscar"}
            </Text>
          </View>
        </Pressable>

        {/* 2. Botón Mi Ubicación GPS */}
        <Pressable
          style={({ pressed }) => [
            styles.floatingPod,
            locating && { opacity: 0.6 },
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
          onPress={() => {
            triggerLight();
            centerOnUser();
          }}
          disabled={locating}
          accessibilityRole="button"
          accessibilityLabel="Centrar en tu ubicación"
        >
          <View
            style={[
              styles.floatingCircleRightBtn,
              isDark && { backgroundColor: "rgba(30, 32, 40, 0.94)", borderColor: "rgba(255,255,255,0.12)" },
            ]}
          >
            <FontAwesome5 
              name="location-arrow" 
              size={16} 
              color={locating ? colors.textMuted : (isDark ? "#38bdf8" : "#0284c7")} 
            />
          </View>
          <View style={[styles.floatingLabelBadge, isDark && styles.floatingLabelBadgeDark, isComfortText && styles.floatingLabelBadgeComfort]}>
            <Text style={[styles.floatingLabelText, isDark && styles.floatingLabelTextDark, isComfortText && styles.floatingLabelTextComfort]}>
              {locating ? "Buscando..." : "Tu ubicación"}
            </Text>
          </View>
        </Pressable>

        {/* 3. Botón Filtros de Eventos / Incidentes */}
        <Pressable
          style={({ pressed }) => [
            styles.floatingPod,
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
          onPress={() => {
            triggerLight();
            setShowFilterModal(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Filtros de mapa"
        >
          <View
            style={[
              styles.floatingCircleRightBtn,
              isDark && { backgroundColor: "rgba(30, 32, 40, 0.94)", borderColor: "rgba(255,255,255,0.12)" },
            ]}
          >
            <MaterialIcons name="tune" size={20} color={isDark ? "#38bdf8" : "#0284c7"} />
          </View>
          <View style={[styles.floatingLabelBadge, isDark && styles.floatingLabelBadgeDark, isComfortText && styles.floatingLabelBadgeComfort]}>
            <Text style={[styles.floatingLabelText, isDark && styles.floatingLabelTextDark, isComfortText && styles.floatingLabelTextComfort]}>
              Filtros
            </Text>
          </View>
        </Pressable>

        {/* 4. Botón Llamados de Emergencia Oficial SOS */}
        <Pressable
          style={({ pressed }) => [
            styles.floatingPod,
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
          onPress={() => {
            triggerMedium();
            setShowSosModal(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Llamados de Emergencia Oficial SOS"
        >
          <View
            style={[
              styles.floatingCircleRightBtn,
              { backgroundColor: isDark ? "rgba(220, 38, 38, 0.94)" : "rgba(255, 255, 255, 0.96)" },
              isDark && { borderColor: "rgba(255,255,255,0.2)" },
            ]}
          >
            <FontAwesome5 name="phone-alt" size={16} color={isDark ? "#ffffff" : "#dc2626"} />
          </View>
          <View style={[styles.floatingLabelBadge, isDark && styles.floatingLabelBadgeDark, { borderColor: "rgba(220, 38, 38, 0.3)" }, isComfortText && styles.floatingLabelBadgeComfort]}>
            <Text style={[styles.floatingLabelText, { color: isDark ? "#fca5a5" : "#dc2626" }, isComfortText && styles.floatingLabelTextComfort]}>
              Emergencia
            </Text>
          </View>
        </Pressable>
      </View>

      {/* Barra de Búsqueda Flotante Desplegable (Solo cuando se activa la lupa) */}
      {showSearchBar && (
        <View style={[styles.topSearchFloating, { top: insets.top + 10 }]} pointerEvents="box-none">
          <View style={[styles.searchContainer, isDark && { backgroundColor: "rgba(30, 32, 40, 0.96)", borderColor: "#333846" }]}>
            <FontAwesome5 name="search" size={14} color={colors.textSecondary} style={styles.searchIcon} />
            <TextInput 
              style={[styles.searchInput, isDark && { color: "#fff" }]} 
              placeholder="Buscar calle o lugar..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              autoFocus
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => { setSearchQuery(""); setSearchResults([]); }} style={styles.searchClear}>
                <MaterialIcons name="close" size={18} color={colors.textMuted} />
              </Pressable>
            )}
          </View>

          {searchResults.length > 0 && (
            <View style={[styles.searchResults, isDark && { backgroundColor: "rgba(30, 32, 40, 0.98)", borderColor: "#333846" }]}>
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 210 }}>
                {searchResults.map((res, i) => (
                  <Pressable key={i} style={styles.searchResultItem} onPress={() => { selectLocation(res.lat, res.lon, res.display_name); setShowSearchBar(false); }}>
                    <MaterialIcons name="place" size={18} color="#0284c7" />
                    <Text style={[styles.searchResultText, isDark && { color: "#ffffff" }]} numberOfLines={2}>{res.display_name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      )}

      {/* RESUMEN DESPLEGADO ACOPLADO AL PANEL INFERIOR */}
      {!selSearch && !selEvent && !selReport && !selGrifo && showSummary && (
        <View
          style={[
            styles.bottomCard,
            isDark && { backgroundColor: "rgba(26, 28, 35, 0.98)", borderColor: "rgba(255,255,255,0.08)" },
            { bottom: Math.max(insets.bottom, 12) + 28, paddingBottom: 46 },
          ]}
        >
          {/* Pestañita que sobresale arriba del resumen con flechita hacia abajo para guardarlo */}
          <Pressable
            onPress={() => setShowSummary(false)}
            style={[
              styles.summaryTopNotch,
              isDark && { backgroundColor: "rgba(26, 28, 35, 0.98)", borderColor: "rgba(255,255,255,0.08)" },
            ]}
          >
            <MaterialIcons name="keyboard-arrow-down" size={20} color={isDark ? "#38bdf8" : "#0284c7"} />
          </Pressable>

          {/* Cabecera del resumen diario y botón para abrir el pronóstico */}
          <View style={styles.sheetTopHeader}>
            <Pressable style={styles.sheetTitleGroup} onPress={() => setShowActiveReports(true)}>
              <MaterialIcons name="wb-twilight" size={22} color={isDark ? "#94a3b8" : "#64748b"} />
              <Text style={[styles.sheetBigTitle, { color: isDark ? "#f8fafc" : "#334155" }]}>Hoy</Text>
            </Pressable>

            <Pressable
              onPress={() => { if (weather && !weather.error && weather.daily) setShowForecast(true); }}
              style={[styles.weatherPillBtn, isDark && { backgroundColor: "#252832", borderColor: "#333846" }]}
            >
              {weather === null ? (
                <Text style={[styles.muted, { color: isDark ? "#9ca3af" : "#64748b" }]}>Clima...</Text>
              ) : weather.error ? (
                <Text style={[styles.muted, { color: isDark ? "#9ca3af" : "#64748b" }]}>Clima</Text>
              ) : (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={[styles.wTempText, { color: isDark ? "#f1f5f9" : "#334155" }]}>
                    {info[0]} {Math.round(weather.temp)}° · Valdivia
                  </Text>
                  <MaterialIcons name="keyboard-arrow-down" size={18} color={isDark ? "#94a3b8" : "#64748b"} />
                </View>
              )}
            </Pressable>
          </View>

          {/* Línea de tiempo con el conteo de reportes validados y en revisión */}
          <Pressable style={styles.timelineContainer} onPress={() => setShowActiveReports(true)}>
            <View style={[styles.timelineVerticalLine, isDark && { backgroundColor: "#333846" }]} />

            {/* Nodo 1: Validados */}
            <View style={styles.timelineNodeRow}>
              <View style={[styles.timelineCircleBadge, { backgroundColor: "#10b981" }]}>
                <FontAwesome5 name="check" size={12} color="#fff" />
              </View>
              <View style={styles.timelineNodeContent}>
                <Text style={[styles.timelineNodeTitle, { color: isDark ? "#f8fafc" : "#334155" }]}>
                  Reportes Validados ({validados})
                </Text>
                <Text style={[styles.timelineNodeSub, { color: isDark ? "#94a3b8" : "#64748b" }]}>
                  Activos en el mapa · Toca para ver detalle
                </Text>
              </View>
              <View style={[styles.chevronCircle, isDark && { backgroundColor: "#252832" }]}>
                <MaterialIcons name="chevron-right" size={18} color={isDark ? "#94a3b8" : "#64748b"} />
              </View>
            </View>

            {/* Nodo 2: Pendientes */}
            <View style={[styles.timelineNodeRow, { marginTop: 12 }]}>
              <View style={[styles.timelineCircleBadge, { backgroundColor: "#0ea5e9" }]}>
                <FontAwesome5 name="clock" size={12} color="#fff" />
              </View>
              <View style={styles.timelineNodeContent}>
                <Text style={[styles.timelineNodeTitle, { color: isDark ? "#f8fafc" : "#334155" }]}>
                  En Revisión ({pendientes})
                </Text>
                <Text style={[styles.timelineNodeSub, { color: isDark ? "#94a3b8" : "#64748b" }]}>
                  Monitoreo comunitario · Vigencia 1h
                </Text>
              </View>
            </View>
          </Pressable>

          {alerts.length > 0 && (
            <View style={styles.alertsContainer}>
              {alerts.map((a, i) => (
                <Text key={i} style={[styles.alertText, isDark && { backgroundColor: "#3a1d1d", color: "#fca5a5", borderWidth: 1, borderColor: "#7f1d1d" }]}>
                  {a.icon} {a.text}
                </Text>
              ))}
            </View>
          )}
        </View>
      )}
        {
          // Tarjeta inferior con ficha del grifo seleccionado (visible solo para personal autorizado)
          selGrifo && (
          <View style={[styles.bottomCard, isDark && { backgroundColor: "rgba(24, 26, 32, 0.97)" }, { paddingBottom: Math.max(insets.bottom, 12) + 78 }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.compactRow}>
              <View style={[styles.timelineCircleBadge, { backgroundColor: "#3b82f6", marginRight: 12 }]}>
                <FontAwesome5 name="fire-extinguisher" size={13} color="#fff" />
              </View>
              <View style={styles.compactStats}>
                 <Text style={[styles.statMainText, { color: isDark ? "#ffffff" : "#1e293b" }]}>Grifo: {selGrifo.ubicacion}</Text>
                 <Text style={[styles.statMiniText, { color: isDark ? "#cbd5e1" : "#64748b" }]} numberOfLines={2}>Modelo: {selGrifo.modelo} · Diámetro: {selGrifo.diam_grifo}mm · Año: {selGrifo.anio}</Text>
              </View>
              <Pressable onPress={() => setSelGrifo(null)} style={[styles.closeBtn, isDark && { backgroundColor: "#252832" }]}>
                <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#64748b"} />
              </Pressable>
            </View>
            <Pressable 
              style={{backgroundColor: "#0284c7", padding: 13, borderRadius: 999, alignItems: "center", marginTop: 6}}
              onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selGrifo.lat},${selGrifo.lng}`)}
            >
              <Text style={{color: "#fff", fontWeight: "700", fontSize: 14}}>Cómo llegar</Text>
            </Pressable>
          </View>
        )}


      {/* Tarjeta inferior para la dirección elegida en el buscador */}
      {selSearch && (
        <View style={[styles.bottomCard, isDark && { backgroundColor: "rgba(24, 26, 32, 0.97)" }, { paddingBottom: Math.max(insets.bottom, 12) + 78 }]}>
          <View style={styles.sheetHandle} />
          <View style={styles.compactRow}>
            <View style={[styles.timelineCircleBadge, { backgroundColor: "#64748b", marginRight: 12 }]}>
              <MaterialIcons name="place" size={16} color="#fff" />
            </View>
            <View style={styles.compactStats}>
               <Text style={[styles.statMainText, { color: isDark ? "#ffffff" : "#1e293b" }]}>{selSearch.name.split(",")[0]}</Text>
               <Text style={[styles.statMiniText, { color: isDark ? "#cbd5e1" : "#64748b" }]} numberOfLines={1}>{selSearch.name}</Text>
            </View>
            <Pressable onPress={() => { setSelSearch(null); setSelGrifo(null); webViewRef.current?.injectJavaScript("if(window.searchMarker)map.removeLayer(window.searchMarker);true;"); }} style={[styles.closeBtn, isDark && { backgroundColor: "#252832" }]}>
              <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#64748b"} />
            </Pressable>
          </View>
        </View>
      )}

      {/* Tarjeta flotante resumida al tocar un evento comunitario */}
      {selEvent && (
        <View 
          style={[
            styles.compactPreviewCard, 
            { bottom: Math.max(insets.bottom, 12) + 82 },
            isDark && styles.compactPreviewCardDark
          ]}
        >
          <View style={styles.compactPreviewHeader}>
            <View style={[styles.timelineCircleBadge, { backgroundColor: "#0d9488", marginRight: 10 }]}>
              <MaterialIcons name="event" size={16} color="#fff" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Text style={[styles.compactPreviewTitle, { color: isDark ? "#ffffff" : "#1e293b" }, isComfortText && { fontSize: 16.5 }]} numberOfLines={1}>
                  {selEvent.titulo}
                </Text>
                {selEvent.cat && (
                  <View style={[styles.miniOfficialPill, { backgroundColor: isDark ? "rgba(13, 148, 136, 0.2)" : "#ccfbf1", borderColor: "#0d9488" }]}>
                    <Text style={[styles.miniOfficialText, { color: isDark ? "#5eead4" : "#0f766e" }]}>{selEvent.cat}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.statMiniText, { color: isDark ? "#cbd5e1" : "#64748b" }, isComfortText && { fontSize: 13 }]} numberOfLines={1}>
                📍 {selEvent.lugar}
              </Text>
            </View>
            <Pressable 
              onPress={() => { setSelEvent(null); setShowEventDetailsModal(false); }} 
              style={[styles.closeBtn, isDark && { backgroundColor: "#252832" }]}
              accessibilityLabel="Cerrar evento"
            >
              <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#64748b"} />
            </Pressable>
          </View>

          <Text style={[styles.compactPreviewDesc, { color: isDark ? "#cbd5e1" : "#475569" }, isComfortText && { fontSize: 14.5, lineHeight: 20 }]} numberOfLines={2}>
            {selEvent.desc}
          </Text>

          <View style={styles.compactPreviewActions}>
            <Pressable 
              style={[styles.compactBtnOutline, isDark && { backgroundColor: "#1e293b", borderColor: "#334155" }]}
              onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selEvent.lat},${selEvent.lng}`)}
            >
              <FontAwesome5 name="directions" size={12} color={isDark ? "#38bdf8" : "#0284c7"} />
              <Text style={[styles.compactBtnOutlineText, { color: isDark ? "#38bdf8" : "#0284c7" }]}>Cómo llegar</Text>
            </Pressable>

            <Pressable 
              style={styles.compactBtnPrimary}
              onPress={() => {
                triggerLight();
                setShowEventDetailsModal(true);
              }}
            >
              <MaterialIcons name="open-in-new" size={15} color="#fff" />
              <Text style={styles.compactBtnPrimaryText}>Ver más detalles</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Modal de Detalles Completos de Evento */}
      <Modal
        visible={Boolean(showEventDetailsModal && selEvent)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowEventDetailsModal(false)}
      >
        {selEvent ? (
          <View style={styles.detailsModalOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowEventDetailsModal(false)} />
            <View style={[styles.detailsModalBox, isDark && styles.detailsModalBoxDark]}>
              <View style={styles.sheetHandle} />
              <View style={styles.detailsModalHeader}>
                <View style={[styles.timelineCircleBadge, { backgroundColor: "#0d9488", marginRight: 10 }]}>
                  <MaterialIcons name="event" size={16} color="#fff" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.detailsModalTitle, { color: isDark ? "#ffffff" : "#1e293b" }, isComfortText && { fontSize: 18 }]} numberOfLines={2}>
                    {selEvent.titulo}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: isDark ? "#cbd5e1" : "#64748b", marginTop: 2 }}>
                    📍 {selEvent.lugar}
                  </Text>
                </View>
                <Pressable onPress={() => setShowEventDetailsModal(false)} style={[styles.closeBtn, isDark && { backgroundColor: "#252832" }]}>
                  <MaterialIcons name="close" size={22} color={isDark ? "#ffffff" : "#64748b"} />
                </Pressable>
              </View>

              <ScrollView style={{ maxHeight: SCREEN_HEIGHT * 0.72 }} contentContainerStyle={{ paddingBottom: 25 }} showsVerticalScrollIndicator={false}>
                {selEvent.imagen ? (
                  <Pressable onPress={() => setMaxPhoto(selEvent.imagen)}>
                    <Image source={{ uri: selEvent.imagen }} style={styles.detailsModalPhoto} resizeMode="cover" />
                    <View style={styles.photoZoomBadge}>
                      <MaterialIcons name="zoom-in" size={16} color="#fff" />
                      <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>Toca para ampliar</Text>
                    </View>
                  </Pressable>
                ) : null}

                {/* Narrador de voz TTS */}
                <Pressable
                  onPress={() => toggleSpeakEvent(selEvent)}
                  accessibilityRole="button"
                  accessibilityLabel={isSpeaking ? "Detener lectura de voz" : "Escuchar evento en voz alta"}
                  style={({ pressed }) => [
                    styles.ttsBar,
                    isDark && styles.ttsBarDark,
                    isSpeaking && styles.ttsBarActive,
                    pressed && { transform: [{ scale: 0.98 }] },
                  ]}
                >
                  <View style={[styles.ttsIconCircle, isSpeaking && styles.ttsIconCircleActive]}>
                    <MaterialIcons name={isSpeaking ? "stop" : "volume-up"} size={20} color={isSpeaking ? "#ffffff" : (isDark ? "#38bdf8" : "#0284c7")} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.ttsTitle, isDark && { color: "#ffffff" }, isSpeaking && { color: "#ffffff" }, isComfortText && { fontSize: 15 }]}>
                      {isSpeaking ? "Detener lectura de voz" : "Escuchar evento en voz alta"}
                    </Text>
                    <Text style={[styles.ttsSubtitle, isDark && { color: "#94a3b8" }, isSpeaking && { color: "rgba(255,255,255,0.85)" }]}>
                      {isSpeaking ? "Reproduciendo..." : "Toca aquí para escuchar el evento por audio"}
                    </Text>
                  </View>
                  {isSpeaking && <Text style={{ fontSize: 14, color: "#ffffff", fontWeight: "800" }}>🔊</Text>}
                </Pressable>

                {/* Datos de fecha y hora */}
                <View style={[styles.eventMetaCard, isDark && { backgroundColor: "#1e293b", borderColor: "#334155" }]}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <MaterialIcons name="calendar-today" size={16} color={isDark ? "#38bdf8" : "#0284c7"} />
                    <Text style={{ fontSize: 13, fontWeight: "700", color: isDark ? "#ffffff" : "#1e293b" }}>
                      Fecha: {selEvent.fecha ? `${formatFecha(selEvent.fecha)}${selEvent.fechaFin && selEvent.fechaFin !== selEvent.fecha ? ` al ${formatFecha(selEvent.fechaFin)}` : ""}` : "Por confirmar"}
                    </Text>
                  </View>
                  {selEvent.horario && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
                      <MaterialIcons name="access-time" size={16} color={isDark ? "#38bdf8" : "#0284c7"} />
                      <Text style={{ fontSize: 13, color: isDark ? "#cbd5e1" : "#475569" }}>
                        Horario: {selEvent.horario}
                      </Text>
                    </View>
                  )}
                  {selEvent.cat && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
                      <MaterialIcons name="label" size={16} color={isDark ? "#38bdf8" : "#0284c7"} />
                      <Text style={{ fontSize: 13, color: isDark ? "#cbd5e1" : "#475569" }}>
                        Categoría: {selEvent.cat}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Descripción completa */}
                <View style={{ marginVertical: 12 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: isDark ? "#94a3b8" : "#64748b", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
                    Información y Detalles
                  </Text>
                  <Text style={[{ fontSize: 14.5, color: isDark ? "#e2e8f0" : "#334155", lineHeight: 22 }, isComfortText && { fontSize: 17, lineHeight: 26 }]}>
                    {selEvent.desc}
                  </Text>
                </View>

                {/* Botones de acción */}
                <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                  <Pressable 
                    style={{ backgroundColor: "#0284c7", paddingVertical: 13, borderRadius: 999, alignItems: "center", flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 }}
                    onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selEvent.lat},${selEvent.lng}`)}
                  >
                    <FontAwesome5 name="directions" size={14} color="#fff" />
                    <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13.5 }}>Cómo llegar al evento</Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </View>
        ) : null}
      </Modal>

      {/* Tarjeta flotante resumida al tocar un reporte en el mapa */}
      {selReport && (
        <View 
          style={[
            styles.compactPreviewCard, 
            { bottom: Math.max(insets.bottom, 12) + 82 },
            isDark && styles.compactPreviewCardDark
          ]}
        >
          {/* Cabecera con icono, tipo de incidente, insignias y botón de cierre */}
          <View style={styles.compactPreviewHeader}>
            <View style={[styles.timelineCircleBadge, { backgroundColor: tipoColor(selReport.tipo), marginRight: 10 }]}>
              <FontAwesome5 
                name={selReport.tipo === "incendio" ? "fire" : selReport.tipo === "inundacion" ? "water" : selReport.tipo === "transito" ? "car-crash" : "exclamation"} 
                size={14} 
                color="#fff" 
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Text 
                  style={[styles.compactPreviewTitle, { color: isDark ? "#ffffff" : "#1e293b" }, isComfortText && { fontSize: 16.5 }]} 
                  numberOfLines={1}
                >
                  Reporte: {tipoLabel(selReport.tipo)}
                </Text>
                {(selReport.origen === "backoffice" || selReport.isOfficial) && (
                  <View style={styles.miniOfficialPill}>
                    <MaterialIcons name="verified" size={12} color="#0284c7" />
                    <Text style={styles.miniOfficialText}>Oficial</Text>
                  </View>
                )}
                {selReport.estado === "resuelto" && (
                  <View style={[styles.miniOfficialPill, { backgroundColor: "#d1fae5", borderColor: "#10b981" }]}>
                    <Text style={[styles.miniOfficialText, { color: "#059669" }]}>Resuelto</Text>
                  </View>
                )}
              </View>
              <ReportAddress lat={selReport.lat} lng={selReport.lng} reportId={selReport.id} reportDireccion={selReport.direccion} reportSector={selReport.sector} onAddressResolved={handleAddressResolved} isDark={isDark} isComfortText={isComfortText} />
            </View>
            <Pressable 
              onPress={() => { 
                setSelReport(null); 
                setShowReportDetailsModal(false);
                webViewRef.current?.injectJavaScript("if (typeof window.clearTacticalHydrant === 'function') window.clearTacticalHydrant(); true;"); 
              }} 
              style={[styles.closeBtn, isDark && { backgroundColor: "#252832" }]}
              accessibilityLabel="Cerrar detalle"
            >
              <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#64748b"} />
            </Pressable>
          </View>

          {/* Vista previa corta de la descripción */}
          <Text 
            style={[styles.compactPreviewDesc, { color: isDark ? "#cbd5e1" : "#475569" }, isComfortText && { fontSize: 14.5, lineHeight: 20 }]} 
            numberOfLines={2}
          >
            {selReport.desc}
          </Text>

          {/* Chip con la distancia al grifo más cercano si es incendio y lo ve personal táctico */}
          {isEmergencyStaff && selReport.tipo === "incendio" && nearestHydrant && (
            <View style={[styles.miniHydrantPill, isDark && { backgroundColor: "rgba(30, 41, 59, 0.9)", borderColor: "#3b82f6" }]}>
              <FontAwesome5 name="fire-extinguisher" size={11} color="#3b82f6" />
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: isDark ? "#93c5fd" : "#1d4ed8" }}>
                Grifo #{nearestHydrant.id?.replace('g_', '')} a ~{nearestHydrant.dist}m ({nearestHydrant.estado})
              </Text>
            </View>
          )}

          {/* Botones de ruta para personal de emergencia y acceso a la ficha completa */}
          <View style={styles.compactPreviewActions}>
            {isEmergencyStaff && (
              <Pressable 
                style={[styles.compactBtnOutline, isDark && { backgroundColor: "#1e293b", borderColor: "#334155" }]}
                onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selReport.lat},${selReport.lng}`)}
              >
                <FontAwesome5 name="directions" size={12} color={isDark ? "#38bdf8" : "#0284c7"} />
                <Text style={[styles.compactBtnOutlineText, { color: isDark ? "#38bdf8" : "#0284c7" }]}>Cómo llegar</Text>
              </Pressable>
            )}

            <Pressable 
              style={[styles.compactBtnPrimary, !isEmergencyStaff && { flex: 1 }]}
              onPress={() => {
                triggerLight();
                setShowReportDetailsModal(true);
              }}
            >
              <MaterialIcons name="open-in-new" size={15} color="#fff" />
              <Text style={styles.compactBtnPrimaryText}>Ver más detalles</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Modal con la ficha completa del reporte para no sobrecargar la tarjeta flotante */}
      <Modal
        visible={Boolean(showReportDetailsModal && selReport)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowReportDetailsModal(false)}
      >
        {selReport ? (
          <View style={styles.detailsModalOverlay}>
            <Pressable 
              style={StyleSheet.absoluteFill} 
              onPress={() => setShowReportDetailsModal(false)} 
            />
            <View style={[styles.detailsModalBox, isDark && styles.detailsModalBoxDark]}>
              {/* Indicador visual superior del modal */}
              <View style={styles.sheetHandle} />

              {/* Cabecera del modal con tipo de reporte y dirección */}
              <View style={styles.detailsModalHeader}>
                <View style={[styles.timelineCircleBadge, { backgroundColor: tipoColor(selReport.tipo), marginRight: 10 }]}>
                  <FontAwesome5 
                    name={selReport.tipo === "incendio" ? "fire" : selReport.tipo === "inundacion" ? "water" : selReport.tipo === "transito" ? "car-crash" : "exclamation"} 
                    size={15} 
                    color="#fff" 
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Text style={[styles.detailsModalTitle, { color: isDark ? "#ffffff" : "#1e293b" }, isComfortText && { fontSize: 18 }]}>
                      Reporte: {tipoLabel(selReport.tipo)}
                    </Text>
                    {(selReport.origen === "backoffice" || selReport.isOfficial) && (
                      <View style={styles.miniOfficialPill}>
                        <MaterialIcons name="verified" size={12} color="#0284c7" />
                        <Text style={styles.miniOfficialText}>Alerta Oficial</Text>
                      </View>
                    )}
                  </View>
                  <ReportAddress lat={selReport.lat} lng={selReport.lng} reportId={selReport.id} reportDireccion={selReport.direccion} reportSector={selReport.sector} onAddressResolved={handleAddressResolved} isDark={isDark} isComfortText={isComfortText} />
                </View>
                <Pressable 
                  onPress={() => setShowReportDetailsModal(false)}
                  style={[styles.closeBtn, isDark && { backgroundColor: "#252832" }]}
                >
                  <MaterialIcons name="close" size={22} color={isDark ? "#ffffff" : "#64748b"} />
                </Pressable>
              </View>

              {/* Contenido desplazable con foto, audio y detalles */}
              <ScrollView 
                style={{ maxHeight: SCREEN_HEIGHT * 0.72 }} 
                contentContainerStyle={{ paddingBottom: 30 }}
                showsVerticalScrollIndicator={false}
              >
                {/* Foto del incidente con toque para ampliar en pantalla completa */}
                {selReport.foto ? (
                  <Pressable onPress={() => setMaxPhoto(selReport.foto)}>
                    <Image 
                      source={{ uri: selReport.foto }} 
                      style={styles.detailsModalPhoto} 
                      resizeMode="cover" 
                    />
                    <View style={styles.photoZoomBadge}>
                      <MaterialIcons name="zoom-in" size={16} color="#fff" />
                      <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>Toca para ampliar</Text>
                    </View>
                  </Pressable>
                ) : null}

                {/* Botón accesible para escuchar el reporte en voz alta */}
                <Pressable
                  onPress={() => toggleSpeakReport(selReport)}
                  accessibilityRole="button"
                  accessibilityLabel={isSpeaking ? "Detener lectura de voz" : "Escuchar reporte en voz alta"}
                  style={({ pressed }) => [
                    styles.ttsBar,
                    isDark && styles.ttsBarDark,
                    isSpeaking && styles.ttsBarActive,
                    pressed && { transform: [{ scale: 0.98 }] },
                  ]}
                >
                  <View style={[styles.ttsIconCircle, isSpeaking && styles.ttsIconCircleActive]}>
                    <MaterialIcons 
                      name={isSpeaking ? "stop" : "volume-up"} 
                      size={20} 
                      color={isSpeaking ? "#ffffff" : (isDark ? "#38bdf8" : "#0284c7")} 
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.ttsTitle, isDark && { color: "#ffffff" }, isSpeaking && { color: "#ffffff" }, isComfortText && { fontSize: 15 }]}>
                      {isSpeaking ? "Detener lectura de voz" : "Escuchar reporte en voz alta"}
                    </Text>
                    <Text style={[styles.ttsSubtitle, isDark && { color: "#94a3b8" }, isSpeaking && { color: "rgba(255,255,255,0.85)" }]}>
                      {isSpeaking ? "Reproduciendo..." : "Toca aquí para escuchar el reporte por audio"}
                    </Text>
                  </View>
                  {isSpeaking && (
                    <Text style={{ fontSize: 14, color: "#ffffff", fontWeight: "800" }}>🔊</Text>
                  )}
                </Pressable>

                {/* Ficha Táctica de Grifo de Apoyo (Para Incendios - Solo bomberos / emergencia) */}
                {isEmergencyStaff && selReport.tipo === 'incendio' && nearestHydrant && (
                  <View style={[styles.detailsHydrantCard, isDark && styles.detailsHydrantCardDark]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <FontAwesome5 name="fire-extinguisher" size={14} color="#3b82f6" />
                        <Text style={{ fontSize: 13, fontWeight: '800', color: isDark ? '#93c5fd' : '#1d4ed8' }}>
                          Grifo de Apoyo Táctico
                        </Text>
                      </View>
                      <View style={{
                        backgroundColor: nearestHydrant.estado === 'operativo' ? '#10b981' : '#ef4444',
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 999
                      }}>
                        <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' }}>
                          {nearestHydrant.estado === 'operativo' ? 'Operativo' : 'Inoperativo'}
                        </Text>
                      </View>
                    </View>

                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: isDark ? '#f1f5f9' : '#1e293b', marginBottom: 2 }}>
                      📍 #{nearestHydrant.id?.replace('g_', '')} · {nearestHydrant.ubicacion || 'Valdivia'}
                    </Text>

                    <Text style={{ fontSize: 11.5, color: isDark ? '#94a3b8' : '#475569', marginBottom: 10 }}>
                      Distancia al fuego: <Text style={{ fontWeight: '800', color: isDark ? '#38bdf8' : '#0284c7' }}>~{nearestHydrant.dist}m</Text>
                      {nearestHydrant.diam_grifo ? ` · Diám: ${nearestHydrant.diam_grifo}mm` : ''}
                      {nearestHydrant.modelo ? ` · Mod: ${nearestHydrant.modelo}` : ''}
                    </Text>

                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        style={{
                          backgroundColor: '#2563eb',
                          paddingVertical: 10,
                          paddingHorizontal: 12,
                          borderRadius: 999,
                          alignItems: 'center',
                          flex: 1,
                          flexDirection: 'row',
                          justifyContent: 'center',
                          gap: 6
                        }}
                        onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${nearestHydrant.lat},${nearestHydrant.lng}`)}
                      >
                        <FontAwesome5 name="directions" size={12} color="#fff" />
                        <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12.5 }}>Cómo llegar al grifo</Text>
                      </Pressable>

                      <Pressable
                        style={{
                          backgroundColor: isDark ? '#334155' : '#e2e8f0',
                          paddingVertical: 10,
                          paddingHorizontal: 12,
                          borderRadius: 999,
                          alignItems: 'center',
                          flex: 1,
                          flexDirection: 'row',
                          justifyContent: 'center',
                          gap: 6
                        }}
                        onPress={() => {
                          setShowReportDetailsModal(false);
                          webViewRef.current?.injectJavaScript(`
                            if (typeof window.focusPointAboveCard === 'function') {
                              window.focusPointAboveCard(${nearestHydrant.lat}, ${nearestHydrant.lng}, 17);
                            } else {
                              map.setView([${nearestHydrant.lat}, ${nearestHydrant.lng}], 17);
                            }
                            if (window.highlightGrifo) { map.removeLayer(window.highlightGrifo); }
                            window.highlightGrifo = L.circleMarker([${nearestHydrant.lat}, ${nearestHydrant.lng}], {
                              radius: 14,
                              color: '#3b82f6',
                              weight: 3,
                              fillColor: '#60a5fa',
                              fillOpacity: 0.5
                            }).addTo(map);
                            true;
                          `);
                        }}
                      >
                        <FontAwesome5 name="map-pin" size={11} color={isDark ? '#e2e8f0' : '#334155'} />
                        <Text style={{ color: isDark ? '#f1f5f9' : '#1e293b', fontWeight: '700', fontSize: 12.5 }}>Ver en mapa</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* Descripción completa del incidente */}
                <View style={{ marginTop: 12, marginBottom: 12 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: isDark ? "#94a3b8" : "#64748b", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>
                    Detalles del Reporte
                  </Text>
                  <Text style={[{ fontSize: 14.5, color: isDark ? "#f3f4f6" : "#334155", lineHeight: 22 }, isComfortText && { fontSize: 17, lineHeight: 26 }]}>
                    {selReport.desc}
                  </Text>
                </View>

                {/* Conteo de confirmaciones y votos falsos de la comunidad */}
                {selReport.likes && selReport.likes.length > 0 && (
                  <Text style={{ fontSize: 12.5, color: '#10b981', fontWeight: 'bold', marginBottom: 4 }}>
                    <FontAwesome5 name="check-circle" /> {selReport.likes.length} vecinos confirman esto
                  </Text>
                )}
                {selReport.dislikes && selReport.dislikes.length > 0 && (
                  <Text style={{ fontSize: 12.5, color: '#ef4444', fontWeight: 'bold', marginBottom: 10 }}>
                    <FontAwesome5 name="times-circle" /> {selReport.dislikes.length} vecinos dicen que es falso
                  </Text>
                )}

                {/* Muestra la distancia actual para saber si el vecino está dentro del rango de 500 m */}
                {lastUserLoc && (
                  (() => {
                    const dM = getDistMeters(lastUserLoc.latitude, lastUserLoc.longitude, selReport.lat, selReport.lng);
                    const isClose = dM <= 500;
                    return (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 8 }}>
                        <FontAwesome5 name="map-marker-alt" size={12} color={isClose ? '#10b981' : '#f59e0b'} />
                        <Text style={{ fontSize: 12, color: isClose ? (isDark ? '#34d399' : '#059669') : (isDark ? '#fbbf24' : '#d97706'), fontWeight: '600' }}>
                          {isClose
                            ? `Estás a ~${dM}m (dentro del rango para verificar)`
                            : `A ~${dM >= 1000 ? (dM / 1000).toFixed(1) + ' km' : dM + 'm'} (se requiere estar a <500m)`}
                        </Text>
                      </View>
                    );
                  })()
                )}

                {/* Botones de validación vecinal o denuncia, según si el reporte es oficial o ciudadano */}
                {!isAdmin && currentUser && selReport.userId !== currentUser?.id && (
                  (selReport.origen === "backoffice" || selReport.isOfficial) ? (
                    <View style={{ flexDirection: 'row', gap: 8, marginVertical: 10 }}>
                      <Pressable 
                        style={{
                          backgroundColor: (selReport.likes || []).includes(currentUser.id) ? '#059669' : '#0284c7',
                          paddingVertical: 11,
                          borderRadius: 999,
                          alignItems: 'center',
                          flex: 1,
                          flexDirection: 'row',
                          justifyContent: 'center',
                          gap: 6
                        }}
                        onPress={() => onLikeReport(selReport.id)}
                      >
                        <FontAwesome5 name="check" size={13} color="#fff" />
                        <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12.5 }}>
                          {(selReport.likes || []).includes(currentUser.id) ? "✓ Estoy informado / En el lugar" : "👍 Entendido / En el lugar"}
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8, marginVertical: 10 }}>
                      {!(selReport.likes || []).includes(currentUser.id) && !(selReport.dislikes || []).includes(currentUser.id) && (
                        <>
                          <Pressable 
                            style={{ backgroundColor: '#10b981', paddingVertical: 11, borderRadius: 999, alignItems: 'center', flex: 1, opacity: checkingDistance ? 0.6 : 1 }} 
                            onPress={() => handleVoteReport('like')}
                            disabled={checkingDistance}
                          >
                            <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12.5 }}>
                              {checkingDistance ? 'Verificando...' : '👍 Confirmo'}
                            </Text>
                          </Pressable>
                          <Pressable 
                            style={{ backgroundColor: '#ef4444', paddingVertical: 11, borderRadius: 999, alignItems: 'center', flex: 1, opacity: checkingDistance ? 0.6 : 1 }} 
                            onPress={() => handleVoteReport('dislike')}
                            disabled={checkingDistance}
                          >
                            <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12.5 }}>
                              {checkingDistance ? 'Verificando...' : '👎 Falso'}
                            </Text>
                          </Pressable>
                        </>
                      )}
                      <Pressable 
                        style={{ backgroundColor: '#f59e0b', paddingVertical: 11, borderRadius: 999, alignItems: 'center', flex: 1 }} 
                        onPress={() => {
                          Alert.alert(
                            "Denunciar publicación",
                            "Indica el motivo de la denuncia para el panel de administración:",
                            [
                              { text: "Reporte falso / broma", onPress: () => onReportUser(selReport.id, "Reporte falso o broma") },
                              { text: "Spam o contenido ofensivo", onPress: () => onReportUser(selReport.id, "Spam o información ofensiva") },
                              { text: "Ubicación incorrecta", onPress: () => onReportUser(selReport.id, "Ubicación falsa o incorrecta") },
                              { text: "Cancelar", style: "cancel" }
                            ]
                          );
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12.5 }}>⚠️ Denunciar</Text>
                      </Pressable>
                    </View>
                  )
                )}

                {/* Controles exclusivos del autor del reporte, mostrando su vigencia de 3 horas */}
                {Boolean(currentUser?.id && selReport.userId && selReport.userId === currentUser.id) && (
                  <View style={{ backgroundColor: isDark ? '#1e293b' : '#f0f9ff', padding: 12, borderRadius: 16, marginVertical: 10, borderWidth: 1, borderColor: isDark ? '#334155' : '#bae6fd' }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: isDark ? '#38bdf8' : '#0284c7', marginBottom: 4 }}>
                      👤 Reporte Creado por Ti
                    </Text>
                    <Text style={{ fontSize: 11.5, color: isDark ? '#cbd5e1' : '#475569', marginBottom: 8 }}>
                      {selReport.ts ? (
                        (Date.now() - selReport.ts < THREE_HOURS_MS)
                          ? `⏳ Vigencia: le quedan ~${Math.max(1, Math.round((THREE_HOURS_MS - (Date.now() - selReport.ts)) / 60000))} minutos antes de archivarse.`
                          : `⏰ Archivado: Han transcurrido más de 3 horas desde su publicación.`
                      ) : "Reporte activo en la sesión."}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {selReport.estado !== "resuelto" && (
                        <Pressable 
                          style={{ backgroundColor: '#10b981', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 999, flex: 1, alignItems: 'center' }}
                          onPress={() => {
                            onResolveMyReport && onResolveMyReport(selReport.id);
                            setShowReportDetailsModal(false);
                            setSelReport(null);
                          }}
                        >
                          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>✅ Marcar Resuelto</Text>
                        </Pressable>
                      )}
                      <Pressable 
                        style={{ backgroundColor: '#ef4444', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 999, flex: 1, alignItems: 'center' }}
                        onPress={() => {
                          Alert.alert(
                            "Eliminar Reporte",
                            "¿Deseas eliminar este reporte del sistema?",
                            [
                              { text: "Cancelar", style: "cancel" },
                              { 
                                text: "Eliminar", 
                                style: "destructive", 
                                onPress: () => {
                                  onDeleteMyReport && onDeleteMyReport(selReport.id);
                                  setShowReportDetailsModal(false);
                                  setSelReport(null);
                                }
                              }
                            ]
                          );
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>🗑️ Eliminar</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* Botones finales: ruta y solución para emergencia, o volver al mapa para ciudadanos */}
                <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                  {isEmergencyStaff ? (
                    <>
                      <Pressable 
                        style={{ backgroundColor: "#0284c7", paddingVertical: 13, borderRadius: 999, alignItems: "center", flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 }}
                        onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selReport.lat},${selReport.lng}`)}
                      >
                        <FontAwesome5 name="directions" size={14} color="#fff" />
                        <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13.5 }}>Cómo llegar al lugar</Text>
                      </Pressable>
                      
                      <Pressable 
                        style={{ backgroundColor: "#10b981", paddingVertical: 13, borderRadius: 999, alignItems: "center", flex: 1 }}
                        onPress={() => {
                          setResolveReportId(selReport.id);
                          setResolvePhoto(null);
                          setShowReportDetailsModal(false);
                          setSelReport(null);
                        }}
                      >
                        <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13.5 }}>Solucionado</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable 
                      style={{ backgroundColor: isDark ? "#334155" : "#e2e8f0", paddingVertical: 13, borderRadius: 999, alignItems: "center", flex: 1, flexDirection: 'row', justifyContent: 'center', gap: 6 }}
                      onPress={() => setShowReportDetailsModal(false)}
                    >
                      <MaterialIcons name="close" size={18} color={isDark ? "#f1f5f9" : "#1e293b"} />
                      <Text style={{ color: isDark ? "#f1f5f9" : "#1e293b", fontWeight: "700", fontSize: 13.5 }}>Volver al mapa</Text>
                    </Pressable>
                  )}
                </View>

                {isAdmin && selReport.resolvePhoto && (
                  <Pressable 
                    style={{ backgroundColor: colors.amber, paddingVertical: 12, borderRadius: 999, alignItems: "center", marginTop: 8 }}
                    onPress={() => setMaxPhoto(selReport.resolvePhoto)}
                  >
                    <Text style={{ color: isDark ? "#ffffff" : colors.ink, fontWeight: "800", fontSize: 13.5 }}>Ver Evidencia de Solución</Text>
                  </Pressable>
                )}
              </ScrollView>
            </View>
          </View>
        ) : null}
      </Modal>

      {/* Modal con el listado cronológico de reportes validados activos */}
      <Modal visible={showActiveReports} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={[styles.forecastModal, isDark && { backgroundColor: "#1e2028" }, { paddingBottom: insets.bottom + 24, maxHeight: "82%" }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.forecastHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <MaterialIcons name="wb-twilight" size={22} color={isDark ? "#38bdf8" : "#0284c7"} />
                <Text style={[styles.forecastTitle, { color: isDark ? "#ffffff" : "#1e293b" }]}>Reportes Activos (Validados)</Text>
              </View>
              <Pressable onPress={() => setShowActiveReports(false)} style={[styles.closeBtn, { backgroundColor: isDark ? "#252832" : "#f1f5f9" }]}>
                <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#64748b"} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {state.reports.filter(r => r.estado === "validado").length === 0 ? (
                <Text style={{color: colors.textMuted, textAlign: "center", marginVertical: 30}}>No hay reportes activos.</Text>
              ) : (
                state.reports.filter(r => r.estado === "validado").map((r, i, arr) => (
                  <View key={i} style={{ flexDirection: "row", gap: 14, paddingBottom: 18, position: "relative" }}>
                    {i < arr.length - 1 && (
                      <View style={{ position: "absolute", left: 16, top: 34, bottom: 0, width: 2, backgroundColor: isDark ? "#2e3340" : "#cbd5e1" }} />
                    )}
                    <View style={[styles.timelineCircleBadge, { backgroundColor: tipoColor(r.tipo), marginTop: 2 }]}>
                      <FontAwesome5 name={r.tipo === "incendio" ? "fire" : r.tipo === "inundacion" ? "water" : r.tipo === "transito" ? "car-crash" : "exclamation"} size={12} color="#fff" />
                    </View>
                    <View style={{ flex: 1, backgroundColor: isDark ? "#252832" : "#f8fafc", padding: 14, borderRadius: 20, borderWidth: 1, borderColor: isDark ? "#2e3340" : "#f1f5f9" }}>
                      <View style={{flexDirection: "row", justifyContent: "space-between", alignItems: "center"}}>
                        <Text style={{fontSize: 15, fontWeight: "800", color: isDark ? "#ffffff" : "#1e293b"}}>{tipoLabel(r.tipo)}</Text>
                        <Text style={{fontSize: 11.5, color: isDark ? "#94a3b8" : "#64748b", fontWeight: "600"}}>{formatFecha(r.ts)}</Text>
                      </View>
                      <Text style={{fontSize: 13.5, color: isDark ? "#e2e8f0" : "#334155", marginTop: 4, lineHeight: 19}}>{r.desc}</Text>
                      <View style={{flexDirection: "row", alignItems: "center", marginTop: 8}}>
                        <MaterialIcons name="place" size={14} color="#0284c7" />
                        <View style={{ marginLeft: 4, flex: 1 }}>
                          <ReportAddress lat={r.lat} lng={r.lng} reportId={r.id} reportDireccion={r.direccion} reportSector={r.sector} onAddressResolved={handleAddressResolved} isDark={isDark} />
                        </View>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>


      {/* MODAL DE FILTROS DEL MAPA (ACTIVAR / DESACTIVAR EVENTOS) */}
      <Modal visible={showFilterModal} animationType="slide" transparent={true} onRequestClose={() => setShowFilterModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.forecastModal, isDark && { backgroundColor: "#1a1c23", borderColor: "#2e3340", borderWidth: 1 }, { paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.forecastHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={[styles.timelineCircleBadge, { backgroundColor: "#0284c7" }]}>
                  <MaterialIcons name="tune" size={16} color="#fff" />
                </View>
                <View>
                  <Text style={[styles.forecastTitle, { color: isDark ? "#ffffff" : "#1e293b" }]}>Filtros del Mapa</Text>
                  <Text style={{ fontSize: 12, color: isDark ? "#94a3b8" : "#64748b", fontWeight: "500" }}>Activa o desactiva qué eventos ver</Text>
                </View>
              </View>
              <Pressable onPress={() => setShowFilterModal(false)} style={[styles.closeBtn, { backgroundColor: isDark ? "#2e3440" : "#f1f5f9" }]}>
                <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#64748b"} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12, fontWeight: "800", color: isDark ? "#94a3b8" : "#64748b", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>
                Rango de Tiempo y Autor
              </Text>

              {/* Alterna entre reportes de las últimas 3 horas e historial completo */}
              <Pressable
                style={[styles.filterModalRow, isDark && { backgroundColor: "#252832", borderColor: "#2e3340" }]}
                onPress={() => setShowOnlyRecent(!showOnlyRecent)}
              >
                <View style={[styles.timelineCircleBadge, { backgroundColor: showOnlyRecent ? "#10b981" : "#64748b" }]}>
                  <FontAwesome5 name={showOnlyRecent ? "clock" : "history"} size={13} color="#fff" />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={{ fontSize: 14.5, fontWeight: "700", color: isDark ? "#ffffff" : "#1e293b" }}>
                    {showOnlyRecent ? "Solo Activas (< 3 horas)" : "Todo el Historial"}
                  </Text>
                  <Text style={{ fontSize: 12, color: isDark ? "#94a3b8" : "#64748b" }}>
                    {showOnlyRecent ? "Oculta reportes antiguos (> 3 horas) para evitar saturación" : "Muestra todos los reportes históricos"}
                  </Text>
                </View>
                <View style={[styles.filterTogglePill, showOnlyRecent ? { backgroundColor: "#10b981" } : { backgroundColor: isDark ? "#334155" : "#cbd5e1" }]}>
                  <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>{showOnlyRecent ? "3H ON" : "TODO"}</Text>
                </View>
              </Pressable>

              {/* Filtro Mis Reportes */}
              {currentUser && (
                <Pressable
                  style={[styles.filterModalRow, isDark && { backgroundColor: "#252832", borderColor: "#2e3340" }]}
                  onPress={() => setShowMyReportsOnly(!showMyReportsOnly)}
                >
                  <View style={[styles.timelineCircleBadge, { backgroundColor: showMyReportsOnly ? "#3b82f6" : "#64748b" }]}>
                    <FontAwesome5 name="user" size={13} color="#fff" />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: isDark ? "#ffffff" : "#1e293b" }}>
                      Mis Reportes ({myReportsCount})
                    </Text>
                    <Text style={{ fontSize: 12, color: isDark ? "#94a3b8" : "#64748b" }}>
                      Mostrar únicamente alertas enviadas por mí
                    </Text>
                  </View>
                  <View style={[styles.filterTogglePill, showMyReportsOnly ? { backgroundColor: "#3b82f6" } : { backgroundColor: isDark ? "#334155" : "#cbd5e1" }]}>
                    <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>{showMyReportsOnly ? "ON" : "OFF"}</Text>
                  </View>
                </Pressable>
              )}

              <Text style={{ fontSize: 12, fontWeight: "800", color: isDark ? "#94a3b8" : "#64748b", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 14, marginBottom: 8 }}>
                Categorías en el Mapa
              </Text>

              {TIPOS.filter(t => t.key !== "grifos" || isBombero).map((t) => {
                const active = !!filters[t.key];
                const badgeColor =
                  t.key === "incendio" ? "#ef4444" :
                  t.key === "inundacion" ? "#3b82f6" :
                  t.key === "transito" ? "#f59e0b" :
                  t.key === "eventos" ? "#0d9488" :
                  t.key === "grifos" ? "#dc2626" : "#10b981";
                const iconName =
                  t.key === "incendio" ? "fire" :
                  t.key === "inundacion" ? "water" :
                  t.key === "transito" ? "car-crash" :
                  t.key === "eventos" ? "calendar-alt" :
                  t.key === "grifos" ? "fire-extinguisher" : "exclamation";
                return (
                  <Pressable
                    key={t.key}
                    style={[styles.filterModalRow, isDark && { backgroundColor: "#252832", borderColor: "#2e3340" }, !active && { opacity: 0.65 }]}
                    onPress={() => {
                      if (t.key === "eventos" && filters.eventos) setSelEvent(null);
                      setFilters((f) => ({ ...f, [t.key]: !f[t.key] }));
                    }}
                  >
                    <View style={[styles.timelineCircleBadge, { backgroundColor: active ? badgeColor : "#94a3b8" }]}>
                      <FontAwesome5 name={iconName} size={13} color="#fff" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: "700", color: isDark ? "#ffffff" : "#1e293b" }}>
                        {t.label}
                      </Text>
                      <Text style={{ fontSize: 12, color: isDark ? "#94a3b8" : "#64748b" }}>
                        {active ? "Visible en el mapa" : "Oculto en el mapa"}
                      </Text>
                    </View>
                    <View style={[styles.filterTogglePill, active ? { backgroundColor: badgeColor } : { backgroundColor: isDark ? "#334155" : "#cbd5e1" }]}>
                      <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>{active ? "VISIBLE" : "OCULTO"}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL DE ESCALAMIENTO A EMERGENCIAS OFICIALES */}
      <Modal visible={showSosModal} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={[styles.sosModalContent, isDark && { backgroundColor: "#1e1e1e" }, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.sosModalHeader}>
              <View style={{flexDirection: "row", alignItems: "center", gap: 8}}>
                <FontAwesome5 name="ambulance" size={20} color="#dc2626" />
                <Text style={[styles.sosModalTitle, isDark && { color: "#ffffff" }]}>Llamados de Emergencia Oficial</Text>
              </View>
              <Pressable onPress={() => setShowSosModal(false)} style={[styles.closeBtn, { backgroundColor: isDark ? "#2e3440" : "#f1f3f4" }]}>
                <MaterialIcons name="close" size={22} color={isDark ? "#ffffff" : "#5f6368"} />
              </Pressable>
            </View>

            <View style={[styles.sosNoticeBox, isDark && { backgroundColor: "#3a1d1d", borderColor: "#7f1d1d" }]}>
              <Text style={[styles.sosNoticeTitle, isDark && { color: "#fca5a5" }]}>⚠️ AVISO IMPORTANTE</Text>
              <Text style={[styles.sosNoticeDesc, isDark && { color: "#fecaca" }]}>
                ValdiviApp es una red vecinal colaborativa. <Text style={{fontWeight: "bold"}}>NO reemplaza los números de emergencia oficiales.</Text> Ante una emergencia real con riesgo vital o peligro inminente, llama de inmediato:
              </Text>
            </View>

            <ScrollView style={{marginTop: 10, maxHeight: 350}}>
              {/* 132 Bomberos */}
              <Pressable style={[styles.callCardBomberos, isDark && { backgroundColor: "#242526", borderColor: "#7f1d1d" }]} onPress={() => Linking.openURL('tel:132')}>
                <View style={styles.callCardRow}>
                  <View style={[styles.callIconBox, { backgroundColor: '#dc2626' }]}>
                    <FontAwesome5 name="fire-extinguisher" size={20} color="#fff" />
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={[styles.callCardMain, isDark && { color: "#ffffff" }]}>132 · Bomberos de Valdivia</Text>
                    <Text style={[styles.callCardSub, isDark && { color: "#cbd5e1" }]}>Incendios, rescate vehicular, fugas de gas</Text>
                  </View>
                  <FontAwesome5 name="phone-alt" size={18} color="#dc2626" />
                </View>
              </Pressable>

              {/* 133 Carabineros */}
              <Pressable style={[styles.callCardCarabineros, isDark && { backgroundColor: "#242526", borderColor: "#166534" }]} onPress={() => Linking.openURL('tel:133')}>
                <View style={styles.callCardRow}>
                  <View style={[styles.callIconBox, { backgroundColor: '#15803d' }]}>
                    <FontAwesome5 name="shield-alt" size={20} color="#fff" />
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={[styles.callCardMain, isDark && { color: "#ffffff" }]}>133 · Carabineros de Chile</Text>
                    <Text style={[styles.callCardSub, isDark && { color: "#cbd5e1" }]}>Seguridad pública, choques, denuncias urgentes</Text>
                  </View>
                  <FontAwesome5 name="phone-alt" size={18} color="#15803d" />
                </View>
              </Pressable>

              {/* 131 SAMU */}
              <Pressable style={[styles.callCardSamu, isDark && { backgroundColor: "#242526", borderColor: "#0369a1" }]} onPress={() => Linking.openURL('tel:131')}>
                <View style={styles.callCardRow}>
                  <View style={[styles.callIconBox, { backgroundColor: '#0284c7' }]}>
                    <FontAwesome5 name="briefcase-medical" size={20} color="#fff" />
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={[styles.callCardMain, isDark && { color: "#ffffff" }]}>131 · SAMU Ambulancia</Text>
                    <Text style={[styles.callCardSub, isDark && { color: "#cbd5e1" }]}>Urgencias médicas con riesgo vital</Text>
                  </View>
                  <FontAwesome5 name="phone-alt" size={18} color="#0284c7" />
                </View>
              </Pressable>

              {/* 137 Emergencias Marítimas */}
              <Pressable style={[styles.callCardArmada, isDark && { backgroundColor: "#242526", borderColor: "#1d4ed8" }]} onPress={() => Linking.openURL('tel:137')}>
                <View style={styles.callCardRow}>
                  <View style={[styles.callIconBox, { backgroundColor: '#1e3a8a' }]}>
                    <FontAwesome5 name="anchor" size={20} color="#fff" />
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={[styles.callCardMain, isDark && { color: "#ffffff" }]}>137 · Emergencias Marítimas / Fluviales</Text>
                    <Text style={[styles.callCardSub, isDark && { color: "#cbd5e1" }]}>Ríos Calle-Calle, Valdivia, Niebla y costa</Text>
                  </View>
                  <FontAwesome5 name="phone-alt" size={18} color="#1e3a8a" />
                </View>
              </Pressable>

              {/* 1451 Seguridad Ciudadana */}
              <Pressable style={[styles.callCardMuni, isDark && { backgroundColor: "#242526", borderColor: "#b45309" }]} onPress={() => Linking.openURL('tel:1451')}>
                <View style={styles.callCardRow}>
                  <View style={[styles.callIconBox, { backgroundColor: '#d97706' }]}>
                    <FontAwesome5 name="city" size={18} color="#fff" />
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={[styles.callCardMain, isDark && { color: "#ffffff" }]}>1451 · Seguridad Municipal Valdivia</Text>
                    <Text style={[styles.callCardSub, isDark && { color: "#cbd5e1" }]}>Patrullaje preventivo y asistencia comunal</Text>
                  </View>
                  <FontAwesome5 name="phone-alt" size={18} color="#d97706" />
                </View>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal con el pronóstico extendido de 7 días */}
      <Modal visible={showForecast} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={[styles.forecastModal, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.forecastHeader}>
              <Text style={[styles.forecastTitle, { color: isDark ? "#ffffff" : "#202124" }]}>Pronóstico 7 días</Text>
              <Pressable onPress={() => setShowForecast(false)} style={[styles.closeBtn, { backgroundColor: isDark ? "#2e3440" : "#f1f3f4" }]}>
                <MaterialIcons name="close" size={22} color={isDark ? "#ffffff" : "#5f6368"} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 400 }}>
              {weather?.daily?.time?.map((date, i) => {
                const dayInfo = weatherInfo(weather.daily.weather_code[i]);
                const max = Math.round(weather.daily.temperature_2m_max[i]);
                const min = Math.round(weather.daily.temperature_2m_min[i]);
                const dayStr = date.substring(8, 10) + "/" + date.substring(5, 7);
                return (
                  <View key={i} style={[styles.forecastRow, isDark && { borderBottomColor: "#2a2b2e" }]}>
                    <Text style={[styles.forecastDay, { color: isDark ? "#ffffff" : "#202124" }]}>{i === 0 ? "Hoy" : dayStr}</Text>
                    <Text style={styles.forecastIcon}>{dayInfo[0]}</Text>
                    <Text style={[styles.forecastDesc, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>{dayInfo[1]}</Text>
                    <View style={styles.forecastTemps}>
                      <Text style={[styles.forecastMin, { color: isDark ? "#9ca3af" : "#80868b" }]}>{min}°</Text>
                      <View style={[styles.tempBar, isDark && { backgroundColor: "#3b4252" }]} />
                      <Text style={[styles.forecastMax, { color: isDark ? "#ffffff" : "#202124" }]}>{max}°</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
        {
          // Visor a pantalla completa para ampliar fotos de reportes, eventos o evidencias
          maxPhoto && (
          <Modal visible={true} transparent={true} animationType="fade" onRequestClose={() => setMaxPhoto(null)}>
            <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center'}}>
              <Pressable style={{position: 'absolute', top: 40, right: 20, zIndex: 10, padding: 10}} onPress={() => setMaxPhoto(null)}>
                <MaterialIcons name="close" size={32} color="#fff" />
              </Pressable>
              <Image source={{uri: maxPhoto}} style={{width: '100%', height: '100%'}} resizeMode="contain" />
            </View>
          </Modal>
        )}


        {/* Modal para que personal autorizado suba foto de evidencia y cierre la emergencia */}
        <Modal visible={!!resolveReportId} animationType="slide" transparent={true}>
          <View style={styles.modalOverlay}>
            <View style={[styles.forecastModal, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }, { paddingBottom: 20 }]}>
              <View style={styles.forecastHeader}>
                <Text style={[styles.forecastTitle, { color: isDark ? "#ffffff" : "#202124" }]}>Evidencia de Solución</Text>
                <Pressable onPress={() => setResolveReportId(null)} style={[styles.closeBtn, { backgroundColor: isDark ? "#2e3440" : "#f1f3f4" }]}>
                  <MaterialIcons name="close" size={22} color={isDark ? "#ffffff" : "#5f6368"} />
                </Pressable>
              </View>
              <Text style={{color: isDark ? "#cbd5e1" : colors.textSecondary, marginBottom: 15}}>Sube una fotografía demostrando que la emergencia ya fue resuelta para que un administrador pueda cerrar el caso oficialmente.</Text>
              
              <Pressable onPress={pickResolvePhoto} style={{backgroundColor: isDark ? '#242526' : '#F3F4F6', padding: 20, borderRadius: 8, alignItems: 'center', marginVertical: 10, borderWidth: 1, borderColor: resolvePhoto ? colors.riverDeep : (isDark ? '#3b4252' : 'transparent')}}>
                {resolvePhoto ? (
                  <Image source={{uri: resolvePhoto}} style={{width: 100, height: 60, borderRadius: 4}} resizeMode="cover" />
                ) : (
                  <>
                    <MaterialIcons name="add-a-photo" size={32} color={isDark ? "#9ca3af" : "#6B7280"} />
                    <Text style={{color: isDark ? "#cbd5e1" : '#6B7280', fontSize: 13, marginTop: 8}}>Tocar para subir evidencia</Text>
                  </>
                )}
              </Pressable>

              <View style={{flexDirection: 'row', gap: 10, marginTop: 10}}>
                <Pressable onPress={() => setResolveReportId(null)} style={{flex: 1, padding: 12, alignItems: 'center', borderRadius: 8, backgroundColor: isDark ? '#2e3440' : colors.card}}>
                  <Text style={{color: isDark ? "#ffffff" : colors.ink, fontWeight: '700'}}>Cancelar</Text>
                </Pressable>
                <Pressable onPress={() => {
                  if(!resolvePhoto) { alert("Sube una foto de evidencia."); return; }
                  if(onReportResolved) onReportResolved(resolveReportId, resolvePhoto);
                  setResolveReportId(null);
                }} style={{flex: 1, padding: 12, alignItems: 'center', borderRadius: 8, backgroundColor: '#10b981'}}>
                  <Text style={{color: '#fff', fontWeight: '700'}}>Enviar al Admin</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

    </View>
  );
}

// Resuelve y muestra calle y sector del reporte, usando primero la dirección guardada y si no Nominatim
function ReportAddress({ lat, lng, reportId, reportDireccion, reportSector, onAddressResolved, isDark = false, isComfortText = false }) {
  const initialSector = React.useMemo(() => reportSector || getValdiviaSector(lat, lng), [lat, lng, reportSector]);

  // Si el reporte ya cuenta con una dirección concreta guardada
  const initialAddr = React.useMemo(() => {
    if (reportDireccion) {
      if (reportDireccion.includes("·")) return reportDireccion;
      const hasNumber = /#\d+/.test(reportDireccion);
      const street = hasNumber ? reportDireccion : `${reportDireccion} #${getEstimatedStreetNumber(lat, lng)}`;
      return `${street} · ${initialSector}`;
    }
    return null;
  }, [reportDireccion, initialSector, lat, lng]);

  const [addr, setAddr] = React.useState(initialAddr || initialSector);

  React.useEffect(() => {
    if (initialAddr) {
      setAddr(initialAddr);
      if (onAddressResolved && reportId) {
        onAddressResolved(reportId, initialAddr.split(" · ")[0]);
      }
      return;
    }

    let isMounted = true;
    fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`, {
      headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0' }
    })
      .then(r => r.json())
      .then(d => {
        if (!isMounted) return;
        if (d) {
          const addrObj = d.address || {};
          const road = addrObj.road || addrObj.pedestrian || addrObj.footway || addrObj.street;
          let num = addrObj.house_number;
          if (!num && d.display_name) {
            const first = d.display_name.split(",")[0].trim();
            if (/^\d+/.test(first)) num = first;
          }
          if (!num && lat && lng) {
            num = getEstimatedStreetNumber(lat, lng);
          }

          let streetExact = "";
          if (road) {
            streetExact = `${road} #${num}`;
          } else if (d.display_name) {
            const firstTwo = d.display_name.split(", ").slice(0, 2).join(", ");
            streetExact = `${firstTwo} #${num}`;
          } else {
            streetExact = `Ubicación #${num}`;
          }

          const full = `${streetExact} · ${initialSector}`;
          setAddr(full);
          if (onAddressResolved && reportId) {
            onAddressResolved(reportId, streetExact);
          }
        } else {
          setAddr(`Ubicación #${getEstimatedStreetNumber(lat, lng)} · ${initialSector}`);
        }
      })
      .catch(() => {
        if (isMounted) setAddr(`Ubicación #${getEstimatedStreetNumber(lat, lng)} · ${initialSector}`);
      });

    return () => { isMounted = false; };
  }, [lat, lng, initialSector, reportId, initialAddr]);

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
      <MaterialIcons name="place" size={13} color={isDark ? "#38bdf8" : "#0284c7"} />
      <Text 
        style={[
          { fontSize: 12.5, color: isDark ? "#cbd5e1" : "#475569", fontWeight: "600" }, 
          isComfortText && { fontSize: 15, fontWeight: "700" }
        ]} 
        numberOfLines={1}
      >
        {addr}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  topFloating: { position: "absolute", left: 0, right: 0, zIndex: 10 },
  topRightStack: {
    position: "absolute",
    right: 14,
    zIndex: 20,
    alignItems: "center",
    gap: 8,
  },
  floatingPod: {
    alignItems: "center",
    justifyContent: "center",
  },
  verticalCapsule: {
    width: 44,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.85)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    overflow: "hidden",
  },
  capsuleHalfBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  capsuleDivider: {
    height: 1,
    backgroundColor: "#e2e8f0",
    marginHorizontal: 8,
  },
  floatingCircleRightBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.85)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0f172a",
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  floatingLabelBadge: {
    marginTop: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    borderWidth: 1,
    borderColor: "rgba(0, 0, 0, 0.08)",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  floatingLabelBadgeDark: {
    backgroundColor: "rgba(26, 28, 35, 0.96)",
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  floatingLabelBadgeComfort: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 9,
  },
  floatingLabelText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#1e293b",
    letterSpacing: -0.1,
    textAlign: "center",
  },
  floatingLabelTextDark: {
    color: "#e2e8f0",
  },
  floatingLabelTextComfort: {
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
  },
  ttsBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#eff6ff",
    borderColor: "#bfdbfe",
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 8,
    marginBottom: 8,
    gap: 10,
  },
  ttsBarDark: {
    backgroundColor: "rgba(30, 41, 59, 0.9)",
    borderColor: "#1e3a8a",
  },
  ttsBarActive: {
    backgroundColor: "#0284c7",
    borderColor: "#0369a1",
  },
  ttsIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#dbeafe",
    alignItems: "center",
    justifyContent: "center",
  },
  ttsIconCircleActive: {
    backgroundColor: "#0369a1",
  },
  ttsTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0369a1",
    letterSpacing: -0.1,
  },
  ttsSubtitle: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 1,
  },
  summaryBadgeDot: {
    position: "absolute",
    top: -2,
    right: -2,
    backgroundColor: "#10b981",
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#ffffff",
  },
  summaryBadgeText: {
    color: "#ffffff",
    fontSize: 9.5,
    fontWeight: "800",
  },
  topSearchFloating: {
    position: "absolute",
    left: 68,
    right: 68,
    zIndex: 25,
  },
  filterModalRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#f1f5f9",
    borderRadius: 20,
    padding: 13,
    marginBottom: 8,
  },
  filterTogglePill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    marginBottom: 8,
    borderRadius: 999,
    paddingHorizontal: 14,
    height: 44,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.85)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  searchIcon: { marginRight: 10 },
  searchInput: { flex: 1, fontSize: 14.5, color: "#1e293b", fontWeight: "500" },
  searchClear: { padding: 4 },
  
  searchResults: { backgroundColor: "rgba(255,255,255,0.97)", marginHorizontal: 15, marginBottom: 10, borderRadius: 20, paddingVertical: 6, shadowColor: "#0f172a", shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  searchResultItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  searchResultText: { fontSize: 13, color: "#1e293b", marginLeft: 10, flex: 1, fontWeight: "500" },
  
  filterScroll: { paddingHorizontal: 15, gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", paddingVertical: 9, paddingHorizontal: 14, borderRadius: 999, shadowColor: "#0f172a", shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  chipOn: { backgroundColor: "#0284c7" },
  chipOff: { backgroundColor: "rgba(255, 255, 255, 0.92)" },
  chipText: { fontSize: 12.5, color: "#475569", fontWeight: "600" },
  
  fab: {
    position: "absolute",
    right: 16,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.85)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    zIndex: 10,
  },
  
  summaryPullTab: {
    position: "absolute",
    left: 16,
    right: 16,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    paddingTop: 5,
    paddingBottom: 38,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: "rgba(226, 232, 240, 0.95)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
    zIndex: 10,
  },
  summaryPullTabInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  summaryPullTabText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#334155",
    letterSpacing: -0.2,
  },
  summaryTopNotch: {
    alignSelf: "center",
    width: 60,
    height: 22,
    marginTop: -27,
    marginBottom: 8,
    backgroundColor: "rgba(255, 255, 255, 0.98)",
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "rgba(226, 232, 240, 0.95)",
    alignItems: "center",
    justifyContent: "center",
  },
  collapseArrowRow: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 4,
  },
  bottomCard: {
    position: "absolute",
    bottom: 0,
    left: 16,
    right: 16,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    paddingHorizontal: 20,
    paddingTop: 6,
    borderWidth: 1,
    borderColor: "rgba(226, 232, 240, 0.95)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: -6 },
    elevation: 12,
    zIndex: 10,
  },
  sheetHandle: {
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#cbd5e1",
    alignSelf: "center",
    marginBottom: 10,
  },
  sheetTopHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  sheetTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sheetBigTitle: {
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  weatherPillBtn: {
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    flexDirection: "row",
    alignItems: "center",
  },
  wTempText: { fontSize: 13.5, fontWeight: "700" },
  muted: { color: colors.textMuted, fontSize: 12.5, fontStyle: "italic" },

  timelineContainer: {
    position: "relative",
    paddingVertical: 4,
    paddingLeft: 2,
  },
  timelineVerticalLine: {
    position: "absolute",
    left: 17,
    top: 18,
    bottom: 18,
    width: 2,
    backgroundColor: "#cbd5e1",
  },
  timelineNodeRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  timelineCircleBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2.5,
    borderColor: "#ffffff",
    shadowColor: "#0f172a",
    shadowOpacity: 0.15,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  timelineNodeContent: {
    flex: 1,
    marginLeft: 12,
  },
  timelineNodeTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  timelineNodeSub: {
    fontSize: 12,
    marginTop: 1,
    fontWeight: "500",
  },
  chevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  
  compactRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  compactStats: { flex: 1 },
  statMainText: { fontSize: 16, fontWeight: "800", color: "#1e293b", letterSpacing: -0.3 },
  statMiniText: { fontSize: 12.5, fontWeight: "500", color: "#64748b" },
  
  alertsContainer: { marginTop: 8, marginBottom: 4, gap: 6 },
  alertText: { color: colors.danger, fontSize: 11.5, backgroundColor: colors.dangerBg, padding: 9, borderRadius: 12, overflow: "hidden", fontWeight: "600" },
  
  modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)", justifyContent: "flex-end" },
  forecastModal: { backgroundColor: "#fff", borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 22, paddingTop: 12 },
  forecastHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 18 },
  forecastTitle: { fontSize: 19, fontWeight: "800", color: "#1e293b", letterSpacing: -0.4 },
  closeBtn: { width: 32, height: 32, backgroundColor: "#f1f5f9", borderRadius: 16, alignItems: "center", justifyContent: "center" },
  forecastRow: { flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderColor: "#f1f5f9" },
  forecastDay: { width: 55, fontSize: 14, color: "#1e293b", fontWeight: "700" },
  forecastIcon: { fontSize: 22, width: 40, textAlign: "center" },
  forecastDesc: { flex: 1, fontSize: 14, color: "#64748b", fontWeight: "500" },
  forecastTemps: { flexDirection: "row", alignItems: "center", gap: 8 },
  forecastMin: { fontSize: 14, color: "#94a3b8", width: 25, textAlign: "right", fontWeight: "600" },
  tempBar: { width: 40, height: 4, borderRadius: 2, backgroundColor: "#e2e8f0" },
  forecastMax: { fontSize: 14, color: "#1e293b", fontWeight: "800", width: 25 },
  sosBannerRow: { marginHorizontal: 15, marginBottom: 8 },
  sosBannerBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(220, 38, 38, 0.94)", paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, shadowColor: "#dc2626", shadowOpacity: 0.25, shadowRadius: 8, elevation: 4, gap: 8 },
  sosBannerText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  sosModalContent: { backgroundColor: "#fff", borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 22, paddingTop: 18 },
  sosModalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  sosModalTitle: { fontSize: 18, fontWeight: "800", color: "#1e293b", letterSpacing: -0.3 },
  sosNoticeBox: { backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca", borderRadius: 16, padding: 14, marginBottom: 8 },
  sosNoticeTitle: { color: "#b91c1c", fontWeight: "800", fontSize: 13, marginBottom: 4 },
  sosNoticeDesc: { color: "#450a0a", fontSize: 12, lineHeight: 17 },
  callCardBomberos: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#fecaca", borderRadius: 18, padding: 13, marginBottom: 8 },
  callCardCarabineros: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#bbf7d0", borderRadius: 18, padding: 13, marginBottom: 8 },
  callCardSamu: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#bae6fd", borderRadius: 18, padding: 13, marginBottom: 8 },
  callCardArmada: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#bfdbfe", borderRadius: 18, padding: 13, marginBottom: 8 },
  callCardMuni: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#fde68a", borderRadius: 18, padding: 13, marginBottom: 8 },
  callCardRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  callIconBox: { width: 40, height: 40, borderRadius: 20, justifyContent: "center", alignItems: "center", borderWidth: 2, borderColor: "#fff", shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 4, elevation: 2 },
  callCardMain: { fontSize: 14, fontWeight: "800", color: "#1e293b" },
  callCardSub: { fontSize: 11.5, color: "#64748b", marginTop: 2 },

  /* ESTILOS PARA TARJETAS COMPACTAS Y MODAL DE DETALLES FLOTANTES */
  compactPreviewCard: {
    position: "absolute",
    left: 14,
    right: 14,
    backgroundColor: "rgba(255, 255, 255, 0.98)",
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: "rgba(226, 232, 240, 0.95)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
    zIndex: 95,
  },
  compactPreviewCardDark: {
    backgroundColor: "rgba(24, 26, 32, 0.98)",
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  compactPreviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  compactPreviewTitle: {
    fontSize: 15.5,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  miniOfficialPill: {
    backgroundColor: "#e0f2fe",
    borderColor: "#0284c7",
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  miniOfficialText: {
    fontSize: 10.5,
    fontWeight: "800",
    color: "#0369a1",
  },
  compactPreviewDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 10,
  },
  miniHydrantPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#eff6ff",
    borderColor: "#93c5fd",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 10,
    alignSelf: "flex-start",
  },
  compactPreviewActions: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
  },
  compactBtnOutline: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.2,
    borderColor: "#0284c7",
    backgroundColor: "#f0f9ff",
  },
  compactBtnOutlineText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  compactBtnPrimary: {
    flex: 1.2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#0284c7",
  },
  compactBtnPrimaryText: {
    color: "#fff",
    fontSize: 12.5,
    fontWeight: "800",
  },
  detailsModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  detailsModalBox: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 20,
    shadowColor: "#0f172a",
    shadowOpacity: 0.2,
    shadowRadius: 28,
    elevation: 20,
  },
  detailsModalBoxDark: {
    backgroundColor: "#181a20",
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  detailsModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  detailsModalTitle: {
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  detailsModalPhoto: {
    width: "100%",
    height: 190,
    borderRadius: 18,
    marginBottom: 12,
  },
  photoZoomBadge: {
    position: "absolute",
    bottom: 20,
    right: 10,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  detailsHydrantCard: {
    backgroundColor: "#eff6ff",
    borderColor: "#93c5fd",
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 12,
    marginTop: 6,
    marginBottom: 12,
  },
  detailsHydrantCardDark: {
    backgroundColor: "rgba(30, 41, 59, 0.95)",
    borderColor: "#3b82f6",
  },
  eventMetaCard: {
    backgroundColor: "#f8fafc",
    borderColor: "#e2e8f0",
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginVertical: 10,
  },
});
