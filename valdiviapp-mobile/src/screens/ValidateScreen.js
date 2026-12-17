/*
 * Pantalla de gestión operativa para Bomberos validados o personal autorizado.
 * Permite cerrar reportes activos cuando termina la emergencia y publicar avisos
 * oficiales desde terreno sin las restricciones de radio o cooldown ciudadano.
 */
import React, { useState, useRef, useMemo } from "react";
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable, Modal, Keyboard, Alert } from "react-native";
import { WebView } from "react-native-webview";
import * as ImagePicker from "expo-image-picker";
import { assetToCloudDataUrl, isAssetOverMaxSize, MAX_IMAGE_MB } from "../services/cloudPhoto";
import { Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Location from "expo-location";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import { triggerLight } from "../services/haptics";
import { getFastLocation, getInstantCachedLocation } from "../services/location";
import { colors, tipoLabel, tipoColor, tipoBg, formatFecha } from "../theme";
import { VALDIVIA_REGION } from "../data/seed";
import Badge from "../components/Badge";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

// Categorías disponibles para clasificar los reportes institucionales
const TIPOS = [
  { key: "inundacion", label: "Inundación" },
  { key: "incendio", label: "Incendio" },
  { key: "transito", label: "Corte de tránsito" },
  { key: "otro", label: "Otro" },
];


// Busca la dirección aproximada en Nominatim repartiendo las llamadas con un retardo aleatorio
function ReportAddress({ lat, lng }) {
  const [addr, setAddr] = React.useState("Obteniendo dirección...");
  React.useEffect(() => {
    const timer = setTimeout(() => {
      fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`, {
      headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0' }
    })
      .then(r => r.json())
      .then(d => {
        if (d && d.display_name) {
          const parts = d.display_name.split(", ");
          setAddr(parts.slice(0, 3).join(", "));
        } else {
          setAddr("Ubicación marcada");
        }
      })
      .catch(() => setAddr(`Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`));
    }, Math.floor(Math.random() * 2000));
    return () => clearTimeout(timer);
  }, [lat, lng]);
  return <Text>{addr}</Text>;
}

export default function ValidateScreen({ state, onValidar, onRechazar, onCerrar, onCrear, isDark = false, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  // Filtramos reportes por estado para listar en esta vista los que siguen activos en el mapa
  const pendientes = state.reports.filter((r) => r.estado === "pendiente");
  const activos = state.reports.filter((r) => r.estado === "validado");
  
  const webViewRef = useRef(null);

  const [tipo, setTipo] = useState("inundacion");
  const [maxPhoto, setMaxPhoto] = useState(null);
  const [desc, setDesc] = useState("");
  const [point, setPoint] = useState(null);
  const [error, setError] = useState("");
    const [showForm, setShowForm] = useState(false);

  
  const [tempPoint, setTempPoint] = useState(null);
  const [photoUri, setPhotoUri] = useState(null);

  // Adjunta una imagen desde galería comprimida y validando el tope en MB antes de subirla
  async function pickPhoto() {
    let result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.35, base64: true });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `La imagen no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setPhotoUri(cloudUri);
    }
  }

  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);

  // Esperamos 600 ms al escribir en el buscador para evitar llamadas repetidas a Nominatim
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

  // Consulta direcciones en OpenStreetMap acotadas a Valdivia, Chile
  async function performSearch(query) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + " Valdivia, Chile")}&limit=5`, {
        headers: { 'User-Agent': 'Valdiviapp-Mobile/1.0' }
      });
      const data = await res.json();
      setSearchResults(data);
    } catch(e) {}
  }

  // Verifica descripción y punto en el mapa antes de publicar el reporte oficial
  function handleCrear() {
    if (!desc.trim()) { setError("Describe la emergencia antes de publicar."); return; }
    if (!point) { setError("Toca el mapa para marcar la ubicación."); return; }
    setError("");
    onCrear({ tipo, desc: desc.trim(), lat: point.latitude, lng: point.longitude });
    setDesc(""); setPoint(null);
  }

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

  // Centra el mapa Leaflet en la dirección elegida del buscador y mueve el marcador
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

  // Ubica al usuario usando primero la caché instantánea y luego una lectura GPS de hasta 3 s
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

      let location = await getFastLocation({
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

  // Arma el HTML del mapa Leaflet que captura toques en el mapa y los envía vía postMessage
  const webViewSource = useMemo(() => {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style> body { padding: 0; margin: 0; } #map { height: 100vh; width: 100vw; background: #e5e5e5; } .leaflet-control-attribution { display: none !important; } </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          var map = L.map('map', {zoomControl: false}).setView([${VALDIVIA_REGION.latitude}, ${VALDIVIA_REGION.longitude}], 14);
          L.tileLayer('https://a.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
          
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

  return (
    <>
      <ScrollView contentContainerStyle={[styles.wrap, isDark && { backgroundColor: "#121212" }]} keyboardShouldPersistTaps="handled">
        {!showForm ? (
          <View style={{flex: 1}}>
            <Pressable 
              style={{backgroundColor: colors.danger, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 12, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 5, elevation: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 25}}
              onPress={() => setShowForm(true)}
            >
              <MaterialIcons name="add-alert" size={24} color="#fff" style={{marginRight: 8}} />
              <Text style={{color: '#fff', fontWeight: 'bold', fontSize: 16}}>Crear Reporte</Text>
            </Pressable>

        <Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124", marginTop: 4 }]}>Reportes Activos en el Mapa</Text>
        <Text style={[styles.subtitle, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Reportes visibles actualmente para la comunidad. Ciérralos cuando la emergencia haya terminado.</Text>

        {activos.length === 0 ? (
          <Text style={[styles.empty, { color: isDark ? "#9ca3af" : "#80868b" }]}>No hay reportes activos.</Text>
        ) : (
          activos.map((item) => (
            <View key={item.id} style={[styles.item, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2e3440" }]}>
              <Badge label={tipoLabel(item.tipo)} fg={tipoColor(item.tipo)} bg={tipoBg(item.tipo)} />
              <Text style={[styles.itemDesc, { color: isDark ? "#ffffff" : "#202124" }]}>{item.desc}</Text>
              {item.foto ? <Pressable onPress={() => setMaxPhoto(item.foto)}><Image source={{uri: item.foto}} style={{width: "100%", height: 120, borderRadius: 8, marginTop: 8}} resizeMode="cover" /></Pressable> : null}
              <Text style={[styles.itemMeta, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Reportado el {formatFecha(item.ts)} • <ReportAddress lat={item.lat} lng={item.lng} isDark={isDark} /></Text>
              <View style={styles.actions}>
                <Button title="Cerrar / Eliminar del Mapa" small variant="dangerOutline" onPress={() => onCerrar(item.id)} />
              </View>
            </View>
          ))
        )}

        
          </View>
        ) : (
          <View style={{flex: 1}}>
            <Pressable onPress={() => setShowForm(false)} style={{flexDirection: "row", alignItems: "center", marginBottom: 15}}>
              <MaterialIcons name="arrow-back" size={24} color={colors.ink} />
              <Text style={{fontSize: 16, color: colors.ink, marginLeft: 8, fontWeight: "600"}}>Volver a Reportes</Text>
            </Pressable>
            
<Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124", marginTop: 0 }]}>Crear reporte</Text>

      <Text style={[styles.subtitle, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Para emergencias o avisos oficiales que la institución detecta en terreno.</Text>

      <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Tipo de riesgo</Text>
      <View style={styles.chipsRow}>
        {TIPOS.map((t) => (
          <Pressable key={t.key} onPress={() => setTipo(t.key)} style={[styles.chip, tipo === t.key && styles.chipActive]}>
            <Text style={[styles.chipText, tipo === t.key && styles.chipTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Descripción</Text>
        <TextInput style={styles.textarea} multiline placeholder="Describe la emergencia" value={desc} onChangeText={setDesc} />

        <Text style={[styles.label, { color: isDark ? "#ffffff" : "#202124" }]}>Evidencia fotográfica (opcional)</Text>
        <Button title={photoUri ? "Cambiar foto" : "Adjuntar foto"} variant="ghost" small onPress={pickPhoto} />
        {photoUri ? <Image source={{ uri: photoUri }} style={{width: 100, height: 100, borderRadius: 8, marginTop: 10, alignSelf: "center", marginBottom: 15}} /> : null}


      <Text style={styles.label}>Ubicación</Text>
      <Text style={styles.hint}>{point ? `Ubicación: ${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}` : "Toca el mapa para marcar la ubicación."}</Text>
      <Button title={point ? "Modificar ubicación" : "Abrir mapa para ubicar"} variant="secondary" small onPress={openMap} />

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={{ marginTop: 16, gap: 10 }}>
        <Button title="Publicar reporte" onPress={handleCrear} />
        <Button title="Cancelar reporte" variant="ghost" onPress={() => { setDesc(""); setPoint(null); setShowForm(false); }} />
      </View>
          </View>
        )}
      </ScrollView>
{/* Modal con el mapa Leaflet para marcar o buscar la ubicación del reporte */}
      <Modal visible={isMapExpanded} animationType="slide">
        <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }}>
          <View style={styles.modalHeader}>
            <Pressable onPress={() => setIsMapExpanded(false)} style={styles.iconBtnHeader}>
              <MaterialIcons name="close" size={24} color={colors.ink} />
            </Pressable>
            <Text style={styles.modalTitle}>Ubicación del reporte</Text>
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
              <View style={styles.searchContainer}>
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
    
        {
          // Visor en pantalla completa cuando se toca la foto adjunta de un reporte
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
  title: { fontSize: 21, fontWeight: "800", color: "#1e293b", marginBottom: 4, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: "#64748b", marginBottom: 16, lineHeight: 19 },
  item: {
    backgroundColor: "#ffffff",
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  itemDesc: { fontSize: 14, color: "#1e293b", marginTop: 8, fontWeight: "500", lineHeight: 20 },
  itemMeta: { fontSize: 12, color: "#64748b", marginTop: 6 },
  actions: { flexDirection: "row", gap: 8, marginTop: 12 },
  empty: { textAlign: "center", color: "#94a3b8", paddingVertical: 20 },
  
  label: { fontSize: 12.5, fontWeight: "700", color: "#334155", marginTop: 12, marginBottom: 6 },
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingVertical: 9, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" },
  chipActive: { backgroundColor: "#0284c7", borderColor: "#0284c7" },
  chipText: { fontSize: 13, color: "#475569", fontWeight: "600" },
  chipTextActive: { color: "#fff", fontWeight: "700" },
  
  textarea: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 18, padding: 14, minHeight: 84, textAlignVertical: "top", backgroundColor: "#fff", fontSize: 14 },
  hint: { fontSize: 12, color: "#64748b", marginBottom: 8 },
  error: { color: colors.danger, fontSize: 12.5, marginTop: 10, fontWeight: "600" },
  
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 15, paddingVertical: 12, borderBottomWidth: 1, borderColor: "#f1f5f9", backgroundColor: "#fff", elevation: 4, zIndex: 20 },
  modalTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b" },
  iconBtnHeader: { padding: 4 },
  topFloating: { position: "absolute", top: 15, left: 0, right: 0, zIndex: 10 },
  searchContainer: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.95)", marginHorizontal: 15, marginBottom: 12, borderRadius: 999, paddingHorizontal: 15, height: 48, shadowColor: "#0f172a", shadowOpacity: 0.12, shadowRadius: 12, elevation: 5 },
  searchResults: { backgroundColor: "rgba(255,255,255,0.98)", marginHorizontal: 15, borderRadius: 20, paddingVertical: 5, shadowColor: "#0f172a", shadowOpacity: 0.15, shadowRadius: 16, elevation: 6 },
  searchResultItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  fab: { position: "absolute", bottom: 20, right: 15, width: 50, height: 50, borderRadius: 25, backgroundColor: "rgba(255,255,255,0.95)", justifyContent: "center", alignItems: "center", shadowColor: "#0f172a", shadowOpacity: 0.15, shadowRadius: 10, elevation: 5, zIndex: 10 },
});
