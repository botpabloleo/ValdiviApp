// Pantalla para crear, editar y moderar eventos comunitarios en Valdivia.
// Los ciudadanos la usan para proponer actividades (quedan pendientes) y los
// administradores para publicarlas directo, aprobar propuestas o editar eventos.
import React, { useState, useRef, useMemo } from "react";
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable, Image, Platform, Modal, Keyboard, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { WebView } from "react-native-webview";
import * as ImagePicker from "expo-image-picker";
import { assetToCloudDataUrl, isAssetOverMaxSize, MAX_IMAGE_MB } from "../services/cloudPhoto";
import * as Location from "expo-location";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import { triggerLight } from "../services/haptics";
import { getFastLocation, getInstantCachedLocation } from "../services/location";
import { colors, formatFecha } from "../theme";
import { VALDIVIA_REGION } from "../data/seed";
import { isEventExpired } from "../store";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

const CATS = ["Cultura", "Emergencias", "Salud", "Deportes", "Comunidad"];

// Formateamos fechas y horas en hora local porque el selector nativo entrega Date
// y Firestore guarda el rango en texto plano ("YYYY-MM-DD" y "HH:MM")
function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function toHHMM(d) {
  return d.toTimeString().slice(0, 5);
}
function formatEventDates(e) {
  const ini = formatFecha(e.fecha);
  if (e.fechaFin && e.fechaFin !== e.fecha) {
    return `${ini} al ${formatFecha(e.fechaFin)}`;
  }
  return ini;
}

export default function PublishEventScreen({ state, isAdmin, onAdd, onUpdate, onDelete, onApprove, isDark = false, isComfortText: propComfort }) {
  // Si viene isComfortText por prop manda ese valor, si no usamos el del contexto global
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  const webViewRef = useRef(null);
  const scrollRef = useRef(null);

  const [editingId, setEditingId] = useState(null);

  const [titulo, setTitulo] = useState("");
  const [fecha, setFecha] = useState(new Date());
  const [fechaFin, setFechaFin] = useState(null);
  const [horaInicio, setHoraInicio] = useState(new Date());
  const [horaFin, setHoraFin] = useState(null);
  const [showDate, setShowDate] = useState(false);
  const [showDateFin, setShowDateFin] = useState(false);
  const [showHoraInicio, setShowHoraInicio] = useState(false);
  const [showHoraFin, setShowHoraFin] = useState(false);
  const [lugar, setLugar] = useState("");
  const [cat, setCat] = useState("Cultura");
  const [desc, setDesc] = useState("");
  const [imagenUri, setImagenUri] = useState(null); // Banner principal del evento
  const [folletoUri, setFolletoUri] = useState(null); // Afiche o folleto opcional
  
  const [point, setPoint] = useState(null);
  const [tempPoint, setTempPoint] = useState(null);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);

  // Sacamos los eventos ya vencidos para que no aparezcan en moderación ni publicados
  const pendingEvents = state.events.filter(e => e.estado === "pendiente" && !isEventExpired(e));
  const approvedEvents = state.events.filter(e => (!e.estado || e.estado === "aprobado") && !isEventExpired(e));

  // Esperamos 600 ms desde la última tecla para no saturar Nominatim con peticiones
  React.useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (searchQuery.trim().length > 2) {
        performSearch(searchQuery);
      } else {
        setSearchResults([]);
      }
    }, 600);
    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  // Acotamos la búsqueda a Valdivia y mandamos User-Agent como exige OpenStreetMap
  async function performSearch(query) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + " Valdivia, Chile")}&limit=5`, {
        headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0' }
      });
      const data = await res.json();
      setSearchResults(data);
    } catch(e) {}
  }

  // Validamos el límite de 20 MB antes de comprimir y convertir la imagen para cloudPhotos
  async function pickImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.35, base64: true });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `La imagen no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setImagenUri(cloudUri);
    }
  }

  // Mismo flujo que el banner, pero guardado aparte como afiche adicional
  async function pickFolleto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.35, base64: true });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `El folleto no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setFolletoUri(cloudUri);
    }
  }

  // Valida fechas, horas y que el evento no nazca ya vencido antes de enviarlo al store.
  // Si edita un admin actualiza el existente, si propone un ciudadano queda pendiente de revisión.
  function handleSave() {
    if (!titulo.trim()) { setError("Ingresa un título para el evento."); return; }
    const fechaIniStr = toISODate(fecha);
    const fechaFinStr = fechaFin ? toISODate(fechaFin) : fechaIniStr;
    if (fechaFinStr < fechaIniStr) {
      setError("La fecha de término no puede ser anterior a la fecha de inicio.");
      return;
    }
    if (fechaFinStr === fechaIniStr && horaFin && toHHMM(horaFin) <= toHHMM(horaInicio)) {
      setError("La hora de término debe ser posterior a la hora de inicio.");
      return;
    }
    const horario = horaFin ? `${toHHMM(horaInicio)} - ${toHHMM(horaFin)}` : toHHMM(horaInicio);
    const payload = {
      titulo: titulo.trim(),
      fecha: fechaIniStr,
      fechaFin: fechaFinStr !== fechaIniStr ? fechaFinStr : "",
      horario,
      lugar: lugar.trim(),
      cat,
      desc: desc.trim() || "Sin descripción.",
      imagen: imagenUri || "",
      folleto: folletoUri || "",
      lat: point ? point.latitude : null,
      lng: point ? point.longitude : null,
    };
    if (isEventExpired(payload)) {
      setError("La fecha u hora de término del evento ya pasó.");
      return;
    }
    setError("");
    
    if (editingId && isAdmin) {
      onUpdate(editingId, payload);
    } else {
      onAdd(payload, isAdmin);
    }
    cancelEdit();
  }

  // Solo administradores pueden tocar un evento publicado para editarlo en el formulario.
  // Reconstruimos los Date de inicio/término y separamos el rango "HH:MM - HH:MM" si existe.
  function editEvent(e) {
    if (!isAdmin) return;
    setEditingId(e.id);
    setTitulo(e.titulo);
    
    const [y, m, d] = (e.fecha || toISODate(new Date())).slice(0, 10).split("-").map(Number);
    setFecha(new Date(y, m - 1, d));
    if (e.fechaFin && /^\d{4}-\d{2}-\d{2}/.test(e.fechaFin) && e.fechaFin.slice(0, 10) !== e.fecha.slice(0, 10)) {
      const [yf, mf, df] = e.fechaFin.slice(0, 10).split("-").map(Number);
      setFechaFin(new Date(yf, mf - 1, df));
    } else {
      setFechaFin(null);
    }
    
    const hInicio = new Date();
    if (e.horario) {
      const parts = e.horario.split(" - ");
      const [h1, m1] = parts[0].split(":");
      hInicio.setHours(parseInt(h1), parseInt(m1), 0);
      setHoraInicio(hInicio);
      
      if (parts[1]) {
        const hFin = new Date();
        const [h2, m2] = parts[1].split(":");
        hFin.setHours(parseInt(h2), parseInt(m2), 0);
        setHoraFin(hFin);
      } else {
        setHoraFin(null);
      }
    } else {
      setHoraFin(null);
    }

    setLugar(e.lugar || "");
    setCat(e.cat || "Cultura");
    setDesc(e.desc || "");
    setImagenUri(e.imagen || null);
    setFolletoUri(e.folleto || null);
    
    if (e.lat && e.lng) {
      setPoint({ latitude: e.lat, longitude: e.lng });
    } else {
      setPoint(null);
    }

    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setShowForm(true);
  }

  // Resetea los campos del formulario y vuelve a la vista inicial
  function cancelEdit() {
    setShowForm(false);
    setEditingId(null);
    setTitulo("");
    setFecha(new Date());
    setFechaFin(null);
    setHoraInicio(new Date());
    setHoraFin(null);
    setLugar("");
    setCat("Cultura");
    setDesc("");
    setImagenUri(null);
    setFolletoUri(null);
    setPoint(null);
    setError("");
  }

  // Usamos tempPoint para mover el pin libremente y recién guardar al confirmar en el modal
  function openMap() {
    setTempPoint(point);
    setSearchQuery("");
    setSearchResults([]);
    setIsMapExpanded(true);
  }

  function confirmMap() {
    setPoint(tempPoint);
    setIsMapExpanded(false);
  }

  // Mueve el mapa Leaflet dentro del WebView inyectando JS sin recargar todo el HTML
  function selectLocation(lat, lon) {
    Keyboard.dismiss();
    setTempPoint({ latitude: parseFloat(lat), longitude: parseFloat(lon) });
    webViewRef.current?.injectJavaScript(`
      map.setView([${lat}, ${lon}], 17);
      if (window.marker) { map.removeLayer(window.marker); }
      window.marker = L.marker([${lat}, ${lon}]).addTo(map);
      true;
    `);
    setSearchResults([]);
    setSearchQuery("");
  }

  // Pinta primero la última ubicación en caché para responder rápido y luego afina con el GPS
  async function centerOnUser() {
    if (locating) return;
    setLocating(true);
    triggerLight();
    try {
      const instant = getInstantCachedLocation();
      if (instant) {
        setTempPoint({ latitude: instant.latitude, longitude: instant.longitude });
        webViewRef.current?.injectJavaScript(`
          map.setView([${instant.latitude}, ${instant.longitude}], 17);
          if (window.marker) { map.removeLayer(window.marker); }
          window.marker = L.marker([${instant.latitude}, ${instant.longitude}]).addTo(map);
          true;
        `);
      }

      const location = await getFastLocation({
        timeout: 3000,
        onFastCoords: (coords) => {
          setTempPoint({ latitude: coords.latitude, longitude: coords.longitude });
          webViewRef.current?.injectJavaScript(`
            map.setView([${coords.latitude}, ${coords.longitude}], 17);
            if (window.marker) { map.removeLayer(window.marker); }
            window.marker = L.marker([${coords.latitude}, ${coords.longitude}]).addTo(map);
            true;
          `);
        }
      });

      if (location) {
        const lat = location.latitude;
        const lng = location.longitude;
        setTempPoint({ latitude: lat, longitude: lng });
        webViewRef.current?.injectJavaScript(`
          map.setView([${lat}, ${lng}], 17);
          if (window.marker) { map.removeLayer(window.marker); }
          window.marker = L.marker([${lat}, ${lng}]).addTo(map);
          true;
        `);
      } else if (!instant) {
        Alert.alert("Error", "No se pudo obtener la ubicación.");
      }
    } catch (e) {
      console.warn("Error en centerOnUser:", e);
    } finally {
      setLocating(false);
    }
  }

  // Armamos el mapa con Leaflet porque permite marcar cualquier punto sin depender de Google Maps API.
  // Al tocar el mapa, postMessage envía lat y lng de vuelta a React Native.
  const webViewSource = useMemo(() => {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style> body { padding: 0; margin: 0; } #map { height: 100vh; width: 100vw; background: #f8fafc; } .leaflet-tile { image-rendering: -webkit-optimize-contrast !important; } .leaflet-control-attribution { display: none !important; } </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          var map = L.map('map', {zoomControl: false}).setView([${VALDIVIA_REGION.latitude}, ${VALDIVIA_REGION.longitude}], 14);
          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, detectRetina: true, subdomains: ['a', 'b', 'c'] }).addTo(map);
          
          window.marker = null;
          ${tempPoint ? `window.marker = L.marker([${tempPoint.latitude}, ${tempPoint.longitude}]).addTo(map); map.setView([${tempPoint.latitude}, ${tempPoint.longitude}], 16);` : ''}

          map.on('click', function(e) {
            if (window.marker) { map.removeLayer(window.marker); }
            window.marker = L.marker(e.latlng).addTo(map);
            window.ReactNativeWebView.postMessage(JSON.stringify({ latitude: e.latlng.lat, longitude: e.latlng.lng }));
          });
        </script>
      </body>
      </html>
    `;
    return { html };
  }, [tempPoint]); 

  // Sirve tanto para rechazar una propuesta pendiente como para eliminar un evento publicado
  function confirmDelete(id, titulo, isReject = false) {
    Alert.alert(isReject ? "Rechazar evento" : "Eliminar evento", `¿Seguro que deseas eliminar "${titulo}"?`, [
      { text: "Cancelar", style: "cancel" },
      { text: isReject ? "Rechazar" : "Eliminar", style: "destructive", onPress: () => {
          if (editingId === id) cancelEdit();
          onDelete(id);
      }}
    ]);
  }

  // Alternamos entre la vista inicial (botón y listas admin) y el formulario según showForm
  return (
    <>
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.wrap, isDark && { backgroundColor: "#121212" }]} keyboardShouldPersistTaps="handled">
        {!showForm ? (
          <View style={{flex: 1}}>
            <Pressable 
              style={{backgroundColor: colors.danger, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 12, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 5, elevation: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 25}}
              onPress={() => setShowForm(true)}
            >
              <MaterialIcons name={isAdmin ? "add-alert" : "event"} size={24} color="#fff" style={{marginRight: 8}} />
              <Text style={{color: '#fff', fontWeight: 'bold', fontSize: 16}}>{isAdmin ? "Publicar Nuevo Evento" : "Proponer Nuevo Evento"}</Text>
            </Pressable>
            
            {/* Solo administradores: bandeja de propuestas ciudadanas esperando aprobación */}
      {isAdmin && pendingEvents.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.amberDeep }]}>Eventos Pendientes de Aprobación</Text>
          {pendingEvents.map((e) => (
            <View key={e.id} style={[styles.eventCard, isDark && { backgroundColor: "#1e1e1e" }, { borderColor: colors.amber }]}>
              {e.imagen ? <Image source={{ uri: e.imagen }} style={{width: 60, height: 60, borderRadius: 6, marginRight: 10}} /> : null}
              <View style={{ flex: 1 }}>
                <Text style={[styles.eventTitle, { color: isDark ? "#ffffff" : "#202124" }]}>{e.titulo}</Text>
                <Text style={[styles.eventMeta, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
                  <MaterialIcons name="event" size={12} /> {formatEventDates(e)} {e.horario ? `• ${e.horario}` : ""}
                </Text>
                <Text style={[styles.eventMeta, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
                  <MaterialIcons name="label" size={12} /> {e.cat}
                </Text>
              </View>
              <View style={[styles.eventActions, { flexDirection: 'row', gap: 6 }]}>
                <Pressable onPress={() => onApprove(e.id)} style={[styles.iconBtn, {backgroundColor: colors.riverLight}]}>
                  <MaterialIcons name="check" size={20} color={colors.riverDeep} />
                </Pressable>
                <Pressable onPress={() => confirmDelete(e.id, e.titulo, true)} style={styles.iconBtn}>
                  <MaterialIcons name="close" size={20} color={colors.danger} />
                </Pressable>
              </View>
            </View>
          ))}
        </>
      )}

      {/* Solo administradores: eventos activos que se pueden tocar para editar o borrar */}
      {isAdmin && (
        <>
          <Text style={[styles.sectionTitle, { color: isDark ? "#ffffff" : "#202124" }]}>Eventos Publicados</Text>
          {approvedEvents.length === 0 ? (
            <Text style={styles.hint}>No hay eventos publicados.</Text>
          ) : (
            approvedEvents.map((e) => (
              <Pressable key={e.id} style={[styles.eventCard, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2e3440" }]} onPress={() => editEvent(e)}>
                {e.imagen ? <Image source={{ uri: e.imagen }} style={{width: 60, height: 60, borderRadius: 6, marginRight: 10}} /> : null}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.eventTitle, { color: isDark ? "#ffffff" : "#202124" }]}>{e.titulo}</Text>
                  <Text style={[styles.eventMeta, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
                    <MaterialIcons name="event" size={12} /> {formatFecha(e.fecha)} {e.horario ? `• ${e.horario}` : ""}
                  </Text>
                  <Text style={[styles.eventMeta, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
                    <MaterialIcons name="label" size={12} /> {e.cat}
                  </Text>
                </View>
                <View style={styles.eventActions}>
                  <Pressable onPress={(evt) => { evt.stopPropagation(); confirmDelete(e.id, e.titulo); }} style={styles.iconBtn}>
                    <MaterialIcons name="delete" size={20} color={colors.danger} />
                  </Pressable>
                </View>
              </Pressable>
            ))
          )}
        </>
      )}
          </View>
        ) : (
          <View style={{flex: 1}}>
            <Pressable onPress={() => { setShowForm(false); if(editingId) cancelEdit(); }} style={{flexDirection: "row", alignItems: "center", marginBottom: 15}}>
              <MaterialIcons name="arrow-back" size={24} color={colors.ink} />
              <Text style={{fontSize: 16, color: colors.ink, marginLeft: 8, fontWeight: "600"}}>Volver a Eventos</Text>
            </Pressable>
            
            <Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124" }]}>
        {isAdmin ? (editingId ? "Editando evento" : "Publicar evento u operativo") : "Proponer evento comunitario"}
      </Text>
      <Text style={[styles.subtitle, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
        {isAdmin 
          ? (editingId ? "Modifica los datos y presiona Guardar Cambios." : "Difunde actividades y operativos hacia la comunidad.")
          : "Difunde actividades vecinales. Un administrador revisará tu propuesta antes de publicarla en el mapa."}
      </Text>

      <View style={[styles.formBlock, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e" }]}>
        <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Título del evento</Text>
        <TextInput style={[styles.input, isDark && { backgroundColor: "#242526", borderColor: "#3b4252", color: "#ffffff" }]} placeholder="Ej: Feria de Emprendedores" value={titulo} onChangeText={setTitulo} />

        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Fecha inicio</Text>
            <Pressable style={[styles.inputPicker, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }]} onPress={() => setShowDate(true)}>
              <MaterialIcons name="calendar-today" size={16} color={colors.textSecondary} style={{marginRight:6}} />
              <Text style={[styles.inputText, { color: isDark ? "#ffffff" : "#202124" }]}>{formatFecha(toISODate(fecha))}</Text>
            </Pressable>
            {showDate && (
              <DateTimePicker value={fecha} mode="date" display={Platform.OS === "ios" ? "spinner" : "default"} onChange={(e, d) => { setShowDate(Platform.OS === "ios"); if (d) setFecha(d); }} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Hora inicio</Text>
            <Pressable style={[styles.inputPicker, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }]} onPress={() => setShowHoraInicio(true)}>
              <MaterialIcons name="access-time" size={16} color={colors.textSecondary} style={{marginRight:6}} />
              <Text style={[styles.inputText, { color: isDark ? "#ffffff" : "#202124" }]}>{toHHMM(horaInicio)}</Text>
            </Pressable>
            {showHoraInicio && (
              <DateTimePicker value={horaInicio} mode="time" display={Platform.OS === "ios" ? "spinner" : "default"} onChange={(e, d) => { setShowHoraInicio(Platform.OS === "ios"); if (d) setHoraInicio(d); }} />
            )}
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Fecha término (opcional)</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Pressable style={[styles.inputPicker, { flex: 1 }, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }]} onPress={() => setShowDateFin(true)}>
                <MaterialIcons name="event-available" size={16} color={colors.textSecondary} style={{marginRight:6}} />
                <Text style={[styles.inputText, { color: isDark ? "#ffffff" : "#202124" }]} numberOfLines={1}>
                  {fechaFin ? formatFecha(toISODate(fechaFin)) : "Mismo día"}
                </Text>
              </Pressable>
              {fechaFin && (
                <Pressable onPress={() => setFechaFin(null)} style={{ padding: 6 }}>
                  <MaterialIcons name="close" size={18} color={colors.textSecondary} />
                </Pressable>
              )}
            </View>
            {showDateFin && (
              <DateTimePicker value={fechaFin || fecha} mode="date" minimumDate={fecha} display={Platform.OS === "ios" ? "spinner" : "default"} onChange={(e, d) => { setShowDateFin(Platform.OS === "ios"); if (d) setFechaFin(d); }} />
            )}
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Hora término (opcional)</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Pressable style={[styles.inputPicker, { flex: 1 }, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }]} onPress={() => setShowHoraFin(true)}>
                <MaterialIcons name="access-time" size={16} color={colors.textSecondary} style={{marginRight:6}} />
                <Text style={[styles.inputText, { color: isDark ? "#ffffff" : "#202124" }]} numberOfLines={1}>
                  {horaFin ? toHHMM(horaFin) : "23:59"}
                </Text>
              </Pressable>
              {horaFin && (
                <Pressable onPress={() => setHoraFin(null)} style={{ padding: 6 }}>
                  <MaterialIcons name="close" size={18} color={colors.textSecondary} />
                </Pressable>
              )}
            </View>
            {showHoraFin && (
              <DateTimePicker value={horaFin || horaInicio} mode="time" display={Platform.OS === "ios" ? "spinner" : "default"} onChange={(e, d) => { setShowHoraFin(Platform.OS === "ios"); if (d) setHoraFin(d); }} />
            )}
          </View>
        </View>
        <Text style={[styles.hint, { marginTop: 6 }]}>
          El evento se eliminará automáticamente de la agenda y del mapa apenas pase su fecha y hora de término.
        </Text>

        <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Lugar (dirección)</Text>
        <TextInput style={[styles.input, isDark && { backgroundColor: "#242526", borderColor: "#3b4252", color: "#ffffff" }]} placeholder="Ej: Sede Vecinal, Plaza..." value={lugar} onChangeText={setLugar} />

        <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Ubicación en el mapa</Text>
        <Text style={styles.hint}>{point ? `Marcado: ${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}` : "Toca el botón para abrir el mapa."}</Text>
        <Button title={point ? "Cambiar ubicación" : "Abrir mapa para ubicar"} variant="secondary" small onPress={openMap} />

        <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Categoría</Text>
        <View style={styles.chipsRow}>
          {CATS.map((c) => (
            <Pressable key={c} onPress={() => setCat(c)} style={[styles.chip, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }, cat === c && (isDark ? { backgroundColor: "#2563eb", borderColor: "#3b82f6" } : styles.chipActive)]}>
              <Text style={[styles.chipText, isDark && { color: "#e2e8f0" }, cat === c && styles.chipTextActive]}>{c}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Descripción</Text>
        <TextInput style={styles.textarea} multiline placeholder="Detalle breve del evento" value={desc} onChangeText={setDesc} />

        <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Banner Principal</Text>
            <Button title={imagenUri ? "Cambiar Banner" : "Subir Banner"} variant="ghost" small onPress={pickImage} />
            {imagenUri ? <Image source={{ uri: imagenUri }} style={styles.preview} /> : null}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Folleto Extra (Opcional)</Text>
            <Button title={folletoUri ? "Cambiar Folleto" : "Añadir Folleto"} variant="ghost" small onPress={pickFolleto} />
            {folletoUri ? <Image source={{ uri: folletoUri }} style={styles.preview} /> : null}
          </View>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        
        <View style={{ marginTop: 20, gap: 10 }}>
          <Button title={isAdmin ? (editingId ? "Guardar Cambios" : "Publicar Evento") : "Enviar Propuesta de Evento"} onPress={handleSave} />
          {editingId && isAdmin && <Button title="Cancelar Edición" variant="ghost" onPress={cancelEdit} />}
        </View>
      </View>
          </View>
        )}
      </ScrollView>
      {/* Modal a pantalla completa con buscador de calles y mapa Leaflet para ubicar el evento */}
      <Modal visible={isMapExpanded} animationType="slide">
        <SafeAreaView style={{ flex: 1, backgroundColor: isDark ? "#121212" : "#fff" }}>
          <View style={[styles.modalHeader, isDark && { backgroundColor: "#18191a", borderColor: "#2a2b2e" }]}>
            <Pressable onPress={() => setIsMapExpanded(false)} style={styles.iconBtnHeader}>
              <MaterialIcons name="close" size={24} color={colors.ink} />
            </Pressable>
            <Text style={styles.modalTitle}>Ubicación del evento</Text>
            <Pressable onPress={confirmMap} disabled={!tempPoint} style={[styles.iconBtnHeader, !tempPoint && {opacity:0.3}]}>
              <MaterialIcons name="check" size={26} color={colors.riverDeep} />
            </Pressable>
          </View>

          <View style={{ flex: 1 }}>
            <WebView 
              ref={webViewRef}
              source={webViewSource}
              style={{ flex: 1 }}
              scrollEnabled={false}
              onMessage={(event) => {
                try {
                  const coords = JSON.parse(event.nativeEvent.data);
                  setTempPoint(coords);
                } catch (e) {}
              }}
            />

            <View style={styles.topFloating} pointerEvents="box-none">
              <View style={[styles.searchContainer, isDark && { backgroundColor: "#242526", borderColor: "#3b4252" }]}>
                <FontAwesome5 name="search" size={16} color={colors.textSecondary} style={{marginRight: 10}} />
                <TextInput 
                  style={{ flex: 1, fontSize: 15, color: colors.ink }} 
                  placeholder="Buscar calle en Valdivia..."
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery.length > 0 && (
                  <Pressable onPress={() => { setSearchQuery(""); setSearchResults([]); Keyboard.dismiss(); }} style={{padding:4}}>
                    <MaterialIcons name="close" size={20} color={colors.textMuted} />
                  </Pressable>
                )}
              </View>

              {searchResults.length > 0 && (
                <View style={styles.searchResults}>
                  <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 200 }}>
                    {searchResults.map((res, i) => (
                      <Pressable key={i} style={styles.searchResultItem} onPress={() => selectLocation(res.lat, res.lon)}>
                        <MaterialIcons name="place" size={20} color={colors.riverDeep} />
                        <Text style={{ fontSize: 13, color: colors.ink, marginLeft: 10, flex: 1 }}>{res.display_name}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              )}
            </View>
            
            <Pressable style={[styles.fab, { opacity: locating ? 0.5 : 1 }]} onPress={centerOnUser} disabled={locating}>
              <MaterialIcons name="my-location" size={26} color={locating ? colors.textMuted : colors.riverDeep} />
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 115 },
  title: { fontSize: 21, fontWeight: "800", color: "#1e293b", marginBottom: 4, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: "#64748b", marginBottom: 20, lineHeight: 19 },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b", marginTop: 10, marginBottom: 12 },
  
  formBlock: { backgroundColor: "#ffffff", padding: 18, borderRadius: 24, marginBottom: 24, borderWidth: 1, borderColor: "#f1f5f9", shadowColor: "#0f172a", shadowOpacity: 0.05, shadowRadius: 14, elevation: 2 },
  
  label: { fontSize: 12.5, fontWeight: "700", color: "#334155", marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 14, padding: 12, backgroundColor: "#f8fafc", fontSize: 14 },
  inputPicker: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 14, padding: 12, backgroundColor: "#f8fafc" },
  inputText: { fontSize: 14, color: "#1e293b" },
  hint: { fontSize: 12, color: "#64748b", marginBottom: 8 },
  
  textarea: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 16, padding: 12, minHeight: 75, textAlignVertical: "top", backgroundColor: "#f8fafc", fontSize: 14 },
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" },
  chipActive: { backgroundColor: "#0284c7", borderColor: "#0284c7" },
  chipText: { fontSize: 12.5, color: "#475569", fontWeight: "600" },
  chipTextActive: { color: "#fff", fontWeight: "700" },
  preview: { width: "100%", height: 105, borderRadius: 16, marginTop: 10, resizeMode: "cover" },
  error: { color: colors.danger, fontSize: 12.5, marginTop: 10, fontWeight: "600" },
  
  eventCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", padding: 16, borderRadius: 24, marginBottom: 12, borderWidth: 1, borderColor: "#f1f5f9", shadowColor: "#0f172a", shadowOpacity: 0.05, shadowRadius: 12, elevation: 2 },
  eventTitle: { fontSize: 15, fontWeight: "800", color: "#1e293b", marginBottom: 4 },
  eventMeta: { fontSize: 12, color: "#64748b", marginTop: 2, fontWeight: "500" },
  eventActions: { paddingLeft: 10 },
  iconBtn: { padding: 8, backgroundColor: "#fef2f2", borderRadius: 999 },

  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 15, paddingVertical: 12, borderBottomWidth: 1, borderColor: "#f1f5f9", backgroundColor: "#fff", elevation: 4, zIndex: 20 },
  modalTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b" },
  iconBtnHeader: { padding: 4 },
  topFloating: { position: "absolute", top: 15, left: 0, right: 0, zIndex: 10 },
  searchContainer: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.95)", marginHorizontal: 15, marginBottom: 12, borderRadius: 999, paddingHorizontal: 15, height: 48, shadowColor: "#0f172a", shadowOpacity: 0.12, shadowRadius: 12, elevation: 5 },
  searchResults: { backgroundColor: "rgba(255,255,255,0.98)", marginHorizontal: 15, borderRadius: 20, paddingVertical: 5, shadowColor: "#0f172a", shadowOpacity: 0.15, shadowRadius: 16, elevation: 6 },
  searchResultItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  fab: { position: "absolute", bottom: 20, right: 15, width: 50, height: 50, borderRadius: 25, backgroundColor: "rgba(255,255,255,0.95)", justifyContent: "center", alignItems: "center", shadowColor: "#0f172a", shadowOpacity: 0.15, shadowRadius: 10, elevation: 5, zIndex: 10 },
});
