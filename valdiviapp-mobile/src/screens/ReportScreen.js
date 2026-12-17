/*
 * Pantalla de reportes ciudadanos. Muestra las emergencias activas de las últimas
 * 3 horas para evitar duplicados y permite enviar nuevos reportes con foto y GPS.
 * Aplica cooldown de 30 minutos entre envíos y exige estar a menos de 300 m del punto.
 */
import React, { useState, useEffect, useRef, useMemo } from "react";
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable, Image, Modal, Keyboard, Alert, Linking } from "react-native";
import { WebView } from "react-native-webview";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { assetToCloudDataUrl, isAssetOverMaxSize, MAX_IMAGE_MB } from "../services/cloudPhoto";
import * as Location from "expo-location";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import { triggerLight } from "../services/haptics";
import { getFastLocation, getInstantCachedLocation, getDistanceMeters, getValdiviaSector, getEstimatedStreetNumber } from "../services/location";
import { colors, formatFecha, tipoBg, tipoColor, tipoLabel } from "../theme";
import { VALDIVIA_REGION } from "../data/seed";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

// Categorías disponibles para clasificar el reporte en el formulario
const TIPOS = [
  { key: "inundacion", label: "Inundación" },
  { key: "incendio", label: "Incendio" },
  { key: "transito", label: "Corte de tránsito" },
  { key: "otro", label: "Otro" },
];


// Fórmula de Haversine para distancia en km entre dos coordenadas
function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
  var R = 6371; // Radio promedio de la Tierra en km
  var dLat = (lat2-lat1) * (Math.PI/180);
  var dLon = (lon2-lon1) * (Math.PI/180); 
  var a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * (Math.PI/180)) * Math.cos(lat2 * (Math.PI/180)) * 
    Math.sin(dLon/2) * Math.sin(dLon/2); 
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); 
  return R * c;
}

export default function ReportScreen({ onSubmit, state, isDark = false, currentUser, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  const webViewRef = useRef(null);
  const coordsRef = useRef(null);

  const [tipo, setTipo] = useState("inundacion");
  const [tipoOtro, setTipoOtro] = useState("");
  const [desc, setDesc] = useState("");
  const [point, setPoint] = useState(null);
  const [tempPoint, setTempPoint] = useState(null);
  const [userLoc, setUserLoc] = useState(null);
  const [photoUri, setPhotoUri] = useState(null);
  // Guardamos si la foto salió de la cámara en vivo o de la galería
  const [photoSource, setPhotoSource] = useState(null);

  // Buscamos el último reporte del usuario para controlar la espera de 30 minutos
  const lastUserReport = useMemo(() => {
    if (!currentUser || !state?.reports) return null;
    const userReports = state.reports.filter(r => r.userId === currentUser.id && r.ts);
    if (!userReports.length) return null;
    return userReports.sort((a, b) => b.ts - a.ts)[0];
  }, [currentUser, state?.reports]);

  // Tiempo restante de bloqueo en minutos para frenar spam o reportes repetidos
  const cooldownRemainingMin = useMemo(() => {
    if (!lastUserReport?.ts) return 0;
    const elapsed = Date.now() - lastUserReport.ts;
    const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutos
    if (elapsed < COOLDOWN_MS) {
      return Math.ceil((COOLDOWN_MS - elapsed) / (60 * 1000));
    }
    return 0;
  }, [lastUserReport]);
  
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [maxPhoto, setMaxPhoto] = useState(null);
  
  // Regla de vigencia: un reporte sigue activo solo 3 horas antes de archivarse solo
  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
  const isReportActive = (r) => {
    if (r.estado !== "validado" && r.estado !== "pendiente") return false;
    const t = typeof r.ts === 'number' ? r.ts : new Date(r.ts || (r.fecha ? r.fecha + 'T12:00:00' : 0)).getTime();
    if (!t || isNaN(t)) return false;
    return (Date.now() - t) < THREE_HOURS_MS;
  };

  const activos = state
    ? state.reports
        .filter(isReportActive)
        .sort((a, b) => {
          const ta = typeof a.ts === 'number' ? a.ts : new Date(a.ts || 0).getTime();
          const tb = typeof b.ts === 'number' ? b.ts : new Date(b.ts || 0).getTime();
          return tb - ta;
        })
    : [];

  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    // Precargamos la ubicación apenas abre la pantalla para tener el GPS listo sin demoras
    getFastLocation({
      preferCached: true,
      onFastCoords: (loc) => {
        setUserLoc({ lat: loc.latitude, lng: loc.longitude });
      }
    }).then((loc) => {
      if (loc) {
        setUserLoc({ lat: loc.latitude, lng: loc.longitude });
      }
    });
  }, []);

  // Esperamos 600 ms después de tipear para no saturar Nominatim con cada letra
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (searchQuery.trim().length > 2) {
        performSearch(searchQuery);
      } else {
        setSearchResults([]);
      }
    }, 600);
    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  // Consulta calles en OpenStreetMap acotadas a Valdivia
  const performSearch = async (q) => {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q + ", Valdivia")}&limit=5`, {
        headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0' }
      });
      const data = await res.json();
      setSearchResults(data);
    } catch (e) {
      console.log(e);
    }
  };

  const selectLocation = (lat, lon) => {
    setTempPoint({ latitude: parseFloat(lat), longitude: parseFloat(lon) });
    setSearchQuery("");
    setSearchResults([]);
    Keyboard.dismiss();
  };

  // Toma foto en directo, revisa el peso máximo y la prepara para subir a Firestore
  const takePhotoWithCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permiso denegado", "Se requiere acceso a la cámara para capturar evidencia en vivo.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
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
      setPhotoUri(cloudUri);
      setPhotoSource('camera');
    }
  };

  // Selecciona una imagen existente desde la galería con la misma compresión y límite de peso
  const pickPhotoFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permiso denegado", "Se requiere acceso a la galería para adjuntar fotos.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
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
      setPhotoUri(cloudUri);
      setPhotoSource('gallery');
    }
  };

  const openMap = () => {
    setTempPoint(point || VALDIVIA_REGION);
    setIsMapExpanded(true);
  };

  const confirmMap = () => {
    setPoint(coordsRef.current || tempPoint);
    setIsMapExpanded(false);
  };

  // Centra el mapa en el usuario: primero responde con caché y luego afina por GPS (máx 3 s)
  const centerOnUser = async () => {
    if (locating) return;
    setLocating(true);
    triggerLight();
    try {
      // Reacción en 0 ms si ya tenemos una coordenada reciente en memoria
      const instant = getInstantCachedLocation() || (userLoc ? { latitude: userLoc.lat, longitude: userLoc.lng } : null);
      if (instant) {
        setTempPoint(instant);
        setUserLoc({ lat: instant.latitude, lng: instant.longitude });
        coordsRef.current = instant;
        webViewRef.current?.injectJavaScript(`
          map.setView([${instant.latitude}, ${instant.longitude}], 16);
          marker.setLatLng([${instant.latitude}, ${instant.longitude}]);
          true;
        `);
      }

      // Pedimos lectura fresca de GPS con timeout corto para no colgar la UI
      const loc = await getFastLocation({
        timeout: 3000,
        onFastCoords: (coords) => {
          setTempPoint(coords);
          setUserLoc({ lat: coords.latitude, lng: coords.longitude });
          coordsRef.current = coords;
          webViewRef.current?.injectJavaScript(`
            map.setView([${coords.latitude}, ${coords.longitude}], 16);
            marker.setLatLng([${coords.latitude}, ${coords.longitude}]);
            true;
          `);
        }
      });

      if (loc) {
        const lat = loc.latitude;
        const lng = loc.longitude;
        setTempPoint({ latitude: lat, longitude: lng });
        setUserLoc({ lat, lng });
        coordsRef.current = { latitude: lat, longitude: lng };
        webViewRef.current?.injectJavaScript(`
          map.setView([${lat}, ${lng}], 16);
          marker.setLatLng([${lat}, ${lng}]);
          true;
        `);
      } else if (!instant) {
        Alert.alert("Error", "No se pudo obtener la ubicación GPS.");
      }
    } catch (e) {
      console.warn("Error en centerOnUser:", e);
    }
    setLocating(false);
  };

  // Valida cooldown, campos y radio de 300 m antes de despachar el reporte
  const handleSubmit = async () => {
    if (cooldownRemainingMin > 0) {
      setError(`Cooldown activo: debes esperar ${cooldownRemainingMin} min antes de emitir otro reporte.`);
      Alert.alert("Control de spam comunitario", `Para evitar saturación y reportes duplicados, debes esperar ${cooldownRemainingMin} minutos para publicar un nuevo reporte.`);
      return;
    }
    if (!desc.trim()) { setError("Describe el riesgo antes de enviar."); return; }
    if (!point) { setError("Falta seleccionar la ubicación en el mapa."); return; }
    
    // Revisamos proximidad por GPS usando la caché rápida antes de consultar al hardware
    let currentCoords = getInstantCachedLocation() || (userLoc ? { latitude: userLoc.lat, longitude: userLoc.lng } : null);
    
    if (!currentCoords) {
      setError("Verificando ubicación actual (GPS)...");
      currentCoords = await getFastLocation({ preferCached: true, timeout: 2500 });
    }

    if (!currentCoords) {
      setError("No se pudo verificar tu GPS. Activa la ubicación para asegurar la veracidad del reporte.");
      return;
    }

    // Exigimos estar a lo más a 300 m del punto marcado para evitar reportes falsos a distancia
    const dist = getDistanceMeters(currentCoords.latitude, currentCoords.longitude, point.latitude, point.longitude);
    if (dist > 300) {
      setError(`Estás a ${dist} metros del lugar. Solo puedes reportar emergencias a un radio máximo de 300 metros (visual directa) para garantizar la veracidad.`);
      return;
    }

    setError("");
    const sector = getValdiviaSector(point.latitude, point.longitude);
    // Intentamos resolver el nombre de la calle con tope de 1 segundo para no trancar el envío
    let direccion = null;
    try {
      const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1000));
      const fetchPromise = fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${point.latitude}&lon=${point.longitude}&zoom=18&addressdetails=1`, {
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
        if (road && num) {
          direccion = `${road} #${num}`;
        } else if (road) {
          direccion = road;
        }
      }
    } catch(e) {}

    onSubmit({ 
      tipo, 
      tipoOtro: tipo === "otro" ? tipoOtro.trim() : null, 
      desc: desc.trim(), 
      lat: point.latitude, 
      lng: point.longitude, 
      direccion,
      sector,
      foto: photoUri,
      photoSource: photoUri ? photoSource : null
    });
    setDesc(""); setPoint(null); setPhotoUri(null); setPhotoSource(null); setTipoOtro(""); setTipo("inundacion"); setShowForm(false);
  };

  // Generamos el HTML del mapa Leaflet que corre dentro del WebView con el círculo de 300 m
  const webViewSource = useMemo(() => {
    const lat = userLoc ? userLoc.lat : VALDIVIA_REGION.latitude;
    const lng = userLoc ? userLoc.lng : VALDIVIA_REGION.longitude;
    
    return {
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
          <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
          <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
          <style>
            body, html, #map { height: 100%; margin: 0; padding: 0; background: ${isDark ? '#121212' : '#f8fafc'}; }
            .leaflet-tile { image-rendering: -webkit-optimize-contrast !important; }
            ${isDark ? `
              .leaflet-tile-pane {
                filter: brightness(0.85) invert(100%) contrast(1.15) hue-rotate(185deg) saturate(0.35);
              }
            ` : ''}
          </style>
        </head>
        <body>
          <div id="map"></div>
          <script>
            var map = L.map('map', { zoomControl: false }).setView([${lat}, ${lng}], 15);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, detectRetina: true, subdomains: ['a', 'b', 'c'] }).addTo(map);
            
            ${userLoc ? `
            // Circulo de area reportable (300m - Visual directa)
            L.circle([${lat}, ${lng}], {
              color: '#3b82f6',
              fillColor: '#3b82f6',
              fillOpacity: 0.1,
              weight: 2,
              radius: 300
            }).addTo(map);
            // Punto central del usuario
            L.circleMarker([${lat}, ${lng}], {
              radius: 6, color: '#fff', fillColor: '#3b82f6', fillOpacity: 1, weight: 2
            }).addTo(map);
            ` : ''}
            
            var marker = L.marker([${lat}, ${lng}]).addTo(map);
            map.on('move', function () {
              var center = map.getCenter();
              marker.setLatLng(center);
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pin_move', latitude: center.lat, longitude: center.lng }));
            });
          </script>
        </body>
        </html>
      `
    };
  }, [userLoc, isDark]);

  return (
    <>
      <ScrollView contentContainerStyle={[styles.wrap, isDark && { backgroundColor: "#121316" }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {/* Tarjeta fija para llamar directo a números oficiales en emergencias con riesgo vital */}
      <View style={[styles.emergencyCard, isDark ? { backgroundColor: "#1e2028", borderColor: "#333846" } : { backgroundColor: "#ffffff", borderColor: "#f1f5f9" }]}>
        <View style={{flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6}}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center" }}>
            <FontAwesome5 name="phone-alt" size={12} color="#dc2626" />
          </View>
          <Text style={[{ flex: 1, color: isDark ? "#ffffff" : "#1e293b", fontWeight: "800", fontSize: 14, lineHeight: 19 }, isComfortText && { fontSize: 17, lineHeight: 23, fontWeight: "900" }]}>
            ¿Es una emergencia urgente con riesgo vital?
          </Text>
        </View>
        <Text style={[styles.emergencyCardDesc, { color: isDark ? "#cbd5e1" : "#64748b", fontSize: 12.5, lineHeight: 18 }, isComfortText && { fontSize: 15, lineHeight: 22 }]}>
          ValdiviApp es una red vecinal y <Text style={{fontWeight: "700"}}>NO reemplaza el despacho oficial</Text>. Llama de inmediato:
        </Text>
        <View style={styles.callRow}>
          <Pressable style={styles.callBtnRed} onPress={() => Linking.openURL('tel:132')}>
            <View style={styles.callBtnInner}>
              <View style={styles.callBtnTopRow}>
                <FontAwesome5 name="fire-extinguisher" size={11} color="#ffffff" />
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.callBtnNum, isComfortText && { fontSize: 16 }]}>132</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.callBtnName, isComfortText && { fontSize: 12.5 }]}>Bomberos</Text>
            </View>
          </Pressable>
          <Pressable style={styles.callBtnGreen} onPress={() => Linking.openURL('tel:133')}>
            <View style={styles.callBtnInner}>
              <View style={styles.callBtnTopRow}>
                <FontAwesome5 name="shield-alt" size={11} color="#ffffff" />
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.callBtnNum, isComfortText && { fontSize: 16 }]}>133</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.callBtnName, isComfortText && { fontSize: 12.5 }]}>Carabineros</Text>
            </View>
          </Pressable>
          <Pressable style={styles.callBtnBlue} onPress={() => Linking.openURL('tel:131')}>
            <View style={styles.callBtnInner}>
              <View style={styles.callBtnTopRow}>
                <FontAwesome5 name="ambulance" size={11} color="#ffffff" />
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.callBtnNum, isComfortText && { fontSize: 16 }]}>131</Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.callBtnName, isComfortText && { fontSize: 12.5 }]}>SAMU</Text>
            </View>
          </Pressable>
        </View>
      </View>
      {!showForm ? (
        <View style={{flex: 1}}>
          {
            // Aviso visible cuando el usuario todavía está dentro de la espera de 30 minutos
            cooldownRemainingMin > 0 && (
            <View style={{
              backgroundColor: isDark ? "#291e11" : "#fffbeb",
              borderColor: isDark ? "#b45309" : "#fde68a",
              borderWidth: 1,
              borderRadius: 20,
              padding: 14,
              marginBottom: 16,
              flexDirection: "row",
              gap: 10,
              alignItems: "center"
            }}>
              <MaterialIcons name="timer" size={22} color="#f59e0b" />
              <View style={{ flex: 1 }}>
                <Text style={[{ fontWeight: "800", fontSize: 13, color: isDark ? "#fde68a" : "#92400e" }, isComfortText && { fontSize: 16 }]}>
                  Cooldown activo ({cooldownRemainingMin} min restantes)
                </Text>
                <Text style={[{ fontSize: 11.5, color: isDark ? "#fef3c7" : "#b45309", marginTop: 2 }, isComfortText && { fontSize: 14, lineHeight: 20 }]}>
                  Debes esperar 30 minutos entre reportes para evitar spam. Ante riesgo vital llama al 132 de Bomberos.
                </Text>
              </View>
            </View>
          )}
          <Pressable 
            style={{
              backgroundColor: cooldownRemainingMin > 0 ? (isDark ? "#3f2d1d" : "#fed7aa") : "#ef4444",
              paddingHorizontal: 20,
              paddingVertical: isComfortText ? 18 : 15,
              borderRadius: 999,
              shadowColor: "#ef4444",
              shadowOpacity: 0.25,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
              elevation: 5,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 24
            }}
            onPress={() => {
              if (cooldownRemainingMin > 0) {
                Alert.alert(
                  "Cooldown de seguridad (30 min)",
                  `Has emitido un reporte recientemente. Por seguridad y prevención de spam, debes esperar ${cooldownRemainingMin} minutos para publicar otro.\n\nSi requieres asistencia urgente, llama al 132.`
                );
                return;
              }
              setShowForm(true);
            }}
          >
            <MaterialIcons name={cooldownRemainingMin > 0 ? "timer" : "add-alert"} size={22} color={cooldownRemainingMin > 0 ? (isDark ? "#fbbf24" : "#c2410c") : "#fff"} style={{marginRight: 8}} />
            <Text style={[{color: cooldownRemainingMin > 0 ? (isDark ? "#fbbf24" : "#c2410c") : '#fff', fontWeight: '800', fontSize: 15.5, letterSpacing: -0.2}, isComfortText && { fontSize: 18.5, fontWeight: "900" }]}>
              {cooldownRemainingMin > 0 ? `Espera ${cooldownRemainingMin} min para reportar` : "Reportar Nueva Emergencia"}
            </Text>
          </Pressable>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <MaterialIcons name="wb-twilight" size={22} color={isDark ? "#38bdf8" : "#0284c7"} />
            <Text style={[styles.title, { fontSize: 22, color: isDark ? "#ffffff" : "#1e293b", marginBottom: 0 }, isComfortText && { fontSize: 26, fontWeight: "900" }]}>Emergencias Activas</Text>
          </View>
          <Text style={[styles.subtitle, { color: isDark ? "#94a3b8" : "#64748b" }, isComfortText && { fontSize: 16, lineHeight: 22 }]}>Revisa si alguien más ya reportó esta emergencia antes de publicarla.</Text>

          {
            // Lista de emergencias activas para que el vecino revise si ya fue reportada
            activos.length === 0 ? (
            <Text style={[{color: isDark ? "#9ca3af" : colors.textMuted, fontStyle: "italic", marginTop: 10, marginBottom: 20}, isComfortText && { fontSize: 16 }]}>No hay otras emergencias reportadas.</Text>
          ) : (
            activos.map((item, idx) => (
              <View key={item.id} style={{ flexDirection: "row", gap: 12, position: "relative" }}>
                {idx < activos.length - 1 && (
                  <View style={{ position: "absolute", left: 16, top: 36, bottom: 0, width: 2, backgroundColor: isDark ? "#2a2e39" : "#cbd5e1" }} />
                )}
                <View style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  backgroundColor: tipoColor(item.tipo),
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: 2.5,
                  borderColor: "#ffffff",
                  shadowColor: "#0f172a",
                  shadowOpacity: 0.15,
                  shadowRadius: 5,
                  elevation: 3,
                  marginTop: 2,
                }}>
                  <FontAwesome5 name={item.tipo === "incendio" ? "fire" : item.tipo === "inundacion" ? "water" : item.tipo === "transito" ? "car-crash" : "exclamation"} size={12} color="#fff" />
                </View>

                <View style={{flex: 1, backgroundColor: isDark ? "#1e2028" : "#fff", borderWidth: 1, borderColor: isDark ? "#2a2e39" : "#f1f5f9", padding: 16, borderRadius: 22, marginBottom: 14, shadowColor: "#0f172a", shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: {width:0, height:4}, elevation: 2}}>
                  <View style={{flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6}}>
                    <View style={{backgroundColor: tipoBg(item.tipo), paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999}}>
                      <Text style={[{fontSize: 11.5, color: tipoColor(item.tipo), fontWeight: "800"}, isComfortText && { fontSize: 14, fontWeight: "900" }]}>{tipoLabel(item.tipo)}</Text>
                    </View>
                    <Text style={[{fontSize: 11.5, color: isDark ? "#94a3b8" : "#64748b", fontWeight: "600"}, isComfortText && { fontSize: 14 }]}>{formatFecha(item.ts)}</Text>
                  </View>
                  <Text style={[{fontSize: 14, color: isDark ? "#ffffff" : "#1e293b", marginBottom: 6, lineHeight: 20, fontWeight: "500"}, isComfortText && { fontSize: 18, lineHeight: 26, fontWeight: "600" }]}>{item.desc}</Text>
                  {item.foto ? <Pressable onPress={() => setMaxPhoto(item.foto)}><Image source={{uri: item.foto}} style={{width: "100%", height: 130, borderRadius: 14, marginTop: 6, marginBottom: 6}} resizeMode="cover" /></Pressable> : null}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                    <MaterialIcons name="place" size={14} color="#0284c7" />
                    <ReportAddress lat={item.lat} lng={item.lng} reportDireccion={item.direccion} reportSector={item.sector} isDark={isDark} isComfortText={isComfortText} />
                  </View>
                </View>
              </View>
            ))
          )}




        </View>
      ) : (
        <View style={{flex: 1}}>
          <Pressable onPress={() => setShowForm(false)} style={{flexDirection: "row", alignItems: "center", marginBottom: 15}}>
            <MaterialIcons name="arrow-back" size={isComfortText ? 28 : 24} color={isDark ? "#ffffff" : colors.ink} />
            <Text style={[{fontSize: 16, color: isDark ? "#ffffff" : colors.ink, marginLeft: 8, fontWeight: "600"}, isComfortText && { fontSize: 18.5, fontWeight: "800" }]}>Volver a Emergencias</Text>
          </Pressable>
          
          <Text style={[styles.title, isComfortText && { fontSize: 26, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Reportar un riesgo</Text>
          <Text style={[styles.subtitle, isComfortText && { fontSize: 16, lineHeight: 22 }, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Sube evidencia de una inundación, incendio u otro riesgo urbano.</Text>

          <Text style={[styles.label, isComfortText && { fontSize: 17.5, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#202124" }]}>Tipo de riesgo</Text>
          <View style={styles.chipsRow}>
            {TIPOS.map((t) => (
              <Pressable key={t.key} onPress={() => setTipo(t.key)} style={[styles.chip, isComfortText && { paddingVertical: 12, paddingHorizontal: 16 }, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }, tipo === t.key && (isDark ? { backgroundColor: "#2563eb", borderColor: "#3b82f6" } : styles.chipActive)]}>
                <Text style={[styles.chipText, isComfortText && { fontSize: 16, fontWeight: "800" }, isDark && { color: "#e2e8f0" }, tipo === t.key && styles.chipTextActive]}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
          
          {tipo === "otro" && (
            <TextInput 
              style={[styles.textarea, { minHeight: 45, marginTop: 10 }, isDark && { backgroundColor: "#242526", borderColor: "#3b4252", color: "#ffffff" }, isComfortText && { fontSize: 18, minHeight: 52 }]} 
              placeholder="Escribe el tipo de riesgo..." 
              placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted}
              value={tipoOtro} 
              onChangeText={setTipoOtro} 
            />
          )}

          <Text style={[styles.label, isComfortText && { fontSize: 17.5, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#202124" }]}>Descripción</Text>
          <TextInput style={[styles.textarea, isDark && { backgroundColor: "#242526", borderColor: "#3b4252", color: "#ffffff" }, isComfortText && { fontSize: 18, lineHeight: 25, minHeight: 110 }]} multiline placeholder="Describe lo que está ocurriendo" placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted} value={desc} onChangeText={setDesc} />

          <Text style={[styles.label, isComfortText && { fontSize: 17.5, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#202124" }]}>Evidencia fotográfica (opcional)</Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 4, marginBottom: 8 }}>
            <Pressable 
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                paddingVertical: isComfortText ? 13 : 9,
                paddingHorizontal: 8,
                borderRadius: 8,
                backgroundColor: photoSource === 'camera' ? "#2563eb" : (isDark ? "#1e293b" : "#f1f5f9"),
                borderWidth: 1,
                borderColor: photoSource === 'camera' ? "#1d4ed8" : (isDark ? "#334155" : "#cbd5e1")
              }}
              onPress={takePhotoWithCamera}
            >
              <FontAwesome5 name="camera" size={isComfortText ? 16 : 13} color={photoSource === 'camera' ? "#fff" : (isDark ? "#94a3b8" : "#475569")} />
              <Text style={[{ fontSize: 12, fontWeight: "600", color: photoSource === 'camera' ? "#fff" : (isDark ? "#f1f5f9" : "#334155") }, isComfortText && { fontSize: 15, fontWeight: "800" }]}>
                {photoUri && photoSource === 'camera' ? "Foto tomada" : "Cámara en vivo"}
              </Text>
            </Pressable>

            <Pressable 
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                paddingVertical: isComfortText ? 13 : 9,
                paddingHorizontal: 8,
                borderRadius: 8,
                backgroundColor: photoSource === 'gallery' ? "#2563eb" : (isDark ? "#1e293b" : "#f1f5f9"),
                borderWidth: 1,
                borderColor: photoSource === 'gallery' ? "#1d4ed8" : (isDark ? "#334155" : "#cbd5e1")
              }}
              onPress={pickPhotoFromGallery}
            >
              <FontAwesome5 name="images" size={isComfortText ? 16 : 13} color={photoSource === 'gallery' ? "#fff" : (isDark ? "#94a3b8" : "#475569")} />
              <Text style={[{ fontSize: 12, fontWeight: "600", color: photoSource === 'gallery' ? "#fff" : (isDark ? "#f1f5f9" : "#334155") }, isComfortText && { fontSize: 15, fontWeight: "800" }]}>
                {photoUri && photoSource === 'gallery' ? "De Galería" : "Galería"}
              </Text>
            </Pressable>
          </View>

          {photoUri ? (
            <View style={{ position: "relative" }}>
              <Image source={{ uri: photoUri }} style={styles.preview} />
              <View style={{
                position: "absolute",
                top: 16,
                left: 8,
                backgroundColor: photoSource === 'camera' ? "rgba(16,185,129,0.92)" : "rgba(31,41,55,0.9)",
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 6,
                flexDirection: "row",
                alignItems: "center",
                gap: 5
              }}>
                <FontAwesome5 name={photoSource === 'camera' ? "camera" : "image"} size={10} color="#fff" />
                <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>
                  {photoSource === 'camera' ? "Cámara en directo" : "Archivo de galería"}
                </Text>
              </View>
              <Pressable 
                onPress={() => { setPhotoUri(null); setPhotoSource(null); }}
                style={{ position: "absolute", top: 16, right: 8, backgroundColor: "rgba(0,0,0,0.65)", borderRadius: 14, width: 28, height: 28, justifyContent: "center", alignItems: "center" }}
              >
                <MaterialIcons name="close" size={18} color="#fff" />
              </Pressable>
            </View>
          ) : null}

          <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Ubicación</Text>
          <Text style={[styles.hint, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>{point ? `Ubicación: ${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}` : "Presiona 'Abrir mapa' para ubicar el reporte."}</Text>
          
          <Button title={point ? "Modificar ubicación" : "Abrir mapa para ubicar"} variant="secondary" onPress={openMap} style={{marginBottom: 10}} />
              
          <Modal visible={isMapExpanded} animationType="slide">
            <SafeAreaView style={{ flex: 1, backgroundColor: isDark ? "#121212" : "#fff" }}>
              
              <View style={[styles.modalHeader, isDark && { backgroundColor: "#18191a", borderColor: "#2a2b2e" }]}>
                <Pressable onPress={() => setIsMapExpanded(false)} style={styles.iconBtn}>
                  <MaterialIcons name="close" size={24} color={colors.ink} />
                </Pressable>
                <Text style={[styles.modalTitle, isDark && { color: "#ffffff" }]}>Marcar Ubicación</Text>
                <Pressable onPress={confirmMap} disabled={!tempPoint} style={[styles.iconBtn, !tempPoint && {opacity:0.3}]}>
                  <MaterialIcons name="check" size={26} color={colors.riverDeep} />
                </Pressable>
              </View>

              <View style={{ flex: 1 }}>
                <WebView 
                  ref={webViewRef}
                  source={webViewSource}
                  style={{ flex: 1 }}
                  scrollEnabled={false}
                  androidLayerType="hardware"
                  scalesPageToFit={false}
                  onMessage={(event) => {
                    try {
                      const coords = JSON.parse(event.nativeEvent.data);
                      setTempPoint(coords);
                    } catch (e) {}
                  }}
                />

                <View style={styles.topFloating}>
                  <View style={[styles.searchContainer, isDark && { backgroundColor: "#242526", borderColor: "#3b4252", borderWidth: 1 }]}>
                    <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
                    <TextInput 
                      style={[styles.searchInput, isDark && { color: "#ffffff" }]} 
                      placeholder="Buscar calle en Valdivia..."
                      placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted}
                      placeholderTextColor={colors.textMuted}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      returnKeyType="search"
                    />
                    {searchQuery.length > 0 && (
                      <Pressable onPress={() => { setSearchQuery(""); setSearchResults([]); Keyboard.dismiss(); }} style={styles.searchClear}>
                        <MaterialIcons name="close" size={20} color={colors.textMuted} />
                      </Pressable>
                    )}
                  </View>

                  {searchResults.length > 0 && (
                    <View style={[styles.searchResults, isDark && { backgroundColor: "#242526", borderColor: "#3b4252", borderWidth: 1 }]}>
                      <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 200 }}>
                        {searchResults.map((res, i) => (
                          <Pressable key={i} style={styles.searchResultItem} onPress={() => selectLocation(res.lat, res.lon)}>
                            <MaterialIcons name="place" size={20} color={colors.riverDeep} />
                            <Text style={[styles.searchResultText, { color: isDark ? "#ffffff" : "#202124" }]} numberOfLines={2}>{res.display_name}</Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    </View>
                  )}
                </View>
                
                {/* Botón flotante para centrar el mapa en el GPS actual */}
                <Pressable style={[styles.fab, { opacity: locating ? 0.5 : 1 }]} onPress={centerOnUser} disabled={locating}>
                  <MaterialIcons name="my-location" size={26} color={locating ? colors.textMuted : colors.riverDeep} />
                </Pressable>

              </View>
            </SafeAreaView>
          </Modal>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={{ marginTop: 16, gap: 10 }}>
            <Button title="Enviar reporte" onPress={handleSubmit} />
            <Button title="Cancelar reporte" variant="ghost" onPress={() => { setDesc(""); setPoint(null); setPhotoUri(null); setShowForm(false); }} />
          </View>
        </View>
      )}
    </ScrollView>
      {
        // Visor a pantalla completa al tocar la foto de un reporte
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
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 115 },
  emergencyCard: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    marginBottom: 18,
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  callRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  callBtnRed: { flex: 1, backgroundColor: "#ef4444", borderRadius: 16, paddingVertical: 9, paddingHorizontal: 4, elevation: 2, shadowColor: "#ef4444", shadowOpacity: 0.2, shadowRadius: 6, alignItems: "center", justifyContent: "center" },
  callBtnGreen: { flex: 1, backgroundColor: "#10b981", borderRadius: 16, paddingVertical: 9, paddingHorizontal: 4, elevation: 2, shadowColor: "#10b981", shadowOpacity: 0.2, shadowRadius: 6, alignItems: "center", justifyContent: "center" },
  callBtnBlue: { flex: 1, backgroundColor: "#0284c7", borderRadius: 16, paddingVertical: 9, paddingHorizontal: 4, elevation: 2, shadowColor: "#0284c7", shadowOpacity: 0.2, shadowRadius: 6, alignItems: "center", justifyContent: "center" },
  callBtnInner: { alignItems: "center", justifyContent: "center", width: "100%" },
  callBtnTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  callBtnNum: { color: "#ffffff", fontWeight: "800", fontSize: 13.5, textAlign: "center" },
  callBtnName: { color: "#ffffff", fontWeight: "700", fontSize: 10.5, marginTop: 1, textAlign: "center" },
  title: { fontSize: 20, fontWeight: "800", color: "#1e293b", marginBottom: 4, letterSpacing: -0.4 },
  subtitle: { fontSize: 13, color: "#64748b", marginBottom: 16, lineHeight: 19 },
  label: { fontSize: 12.5, fontWeight: "700", color: "#334155", marginTop: 14, marginBottom: 8 },
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingVertical: 9, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" },
  chipActive: { backgroundColor: "#0284c7", borderColor: "#0284c7" },
  chipText: { fontSize: 13, color: "#475569", fontWeight: "600" },
  chipTextActive: { color: "#fff", fontWeight: "700" },
  textarea: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 18, padding: 14, minHeight: 84, textAlignVertical: "top", backgroundColor: "#fff", fontSize: 14 },
  preview: { width: "100%", height: 165, borderRadius: 18, marginTop: 10 },
  hint: { fontSize: 12, color: "#64748b", marginBottom: 8 },
  error: { color: colors.danger, fontSize: 12.5, marginTop: 10, fontWeight: "600" },
  
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderColor: "#f1f5f9", backgroundColor: "#fff", elevation: 4, zIndex: 20 },
  modalTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b" },
  iconBtn: { padding: 4 },

  topFloating: { position: "absolute", top: 15, left: 0, right: 0, zIndex: 10 },
  searchContainer: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.95)", marginHorizontal: 15, marginBottom: 12, borderRadius: 999, paddingHorizontal: 16, height: 48, shadowColor: "#0f172a", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  searchIcon: { marginRight: 10 },
  searchInput: { flex: 1, fontSize: 15, color: "#1e293b" },
  searchClear: { padding: 4 },
  
  searchResults: { backgroundColor: "rgba(255,255,255,0.98)", marginHorizontal: 15, borderRadius: 20, paddingVertical: 5, shadowColor: "#0f172a", shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  searchResultItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  searchResultText: { fontSize: 13, color: "#1e293b", marginLeft: 10, flex: 1, fontWeight: "500" },
  
  fab: { position: "absolute", bottom: 20, right: 15, width: 50, height: 50, borderRadius: 25, backgroundColor: "rgba(255,255,255,0.95)", justifyContent: "center", alignItems: "center", shadowColor: "#0f172a", shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5, zIndex: 10 },
});

// Resuelve la dirección y el sector del reporte, usando Nominatim solo si no venía guardada
function ReportAddress({ lat, lng, reportDireccion, reportSector, isDark = false, isComfortText = false }) {
  const initialSector = React.useMemo(() => reportSector || getValdiviaSector(lat, lng), [lat, lng, reportSector]);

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
        } else {
          setAddr(`Ubicación #${getEstimatedStreetNumber(lat, lng)} · ${initialSector}`);
        }
      })
      .catch(() => {
        if (isMounted) setAddr(initialAddr || initialSector);
      });
    return () => { isMounted = false; };
  }, [lat, lng, initialSector, initialAddr]);
  return <Text style={[{ color: isDark ? "#cbd5e1" : colors.textSecondary, fontSize: 12 }, isComfortText && { fontSize: 15, fontWeight: "700" }]}>{addr}</Text>;
}
