// Pantalla de la agenda comunitaria donde los vecinos ven eventos aprobados y vigentes.
// Permite abrir el detalle completo, ampliar afiches, ir al mapa o proponer una actividad.
import React, { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Image, Alert, Modal } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialIcons } from "@expo/vector-icons";
import { colors, formatFecha } from "../theme";
import { isEventExpired } from "../store";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

// Si el evento dura varios días mostramos el rango completo, si no solo la fecha de inicio
function formatEventDates(e) {
  const ini = formatFecha(e.fecha);
  if (e.fechaFin && e.fechaFin !== e.fecha) {
    return `${ini} al ${formatFecha(e.fechaFin)}`;
  }
  return ini;
}

export default function EventsScreen({ state, onGotoMap, onPropose, canPropose, onRequireLogin, isDark = false, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  // Dejamos solo eventos aprobados (o antiguos sin estado) cuya fecha y hora de término no hayan pasado
  const approvedEvents = state.events.filter(e => (!e.estado || e.estado === "aprobado") && !isEventExpired(e));
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [fullScreenImage, setFullScreenImage] = useState(null);

  // Solo cuentas vecinales aprobadas pueden proponer eventos, con un aviso previo para evitar mal uso
  function handlePropose() {
    if (canPropose && !canPropose.hasAccount) {
      Alert.alert("Inicia sesión", "Debes tener una cuenta vecinal para poder proponer eventos comunitarios.", [
        { text: "Cancelar", style: "cancel" },
        { text: "Ingresar", onPress: onRequireLogin }
      ]);
      return;
    }
    if (canPropose && !canPropose.approved) {
      Alert.alert("Cuenta en revisión", "Tu cuenta debe ser aprobada por el panel de administración antes de que puedas proponer eventos comunitarios.");
      return;
    }

    Alert.alert(
      "Advertencia",
      "Al solicitar añadir un evento, si la información no es verídica o se hace un mal uso, corres el riesgo de que tu cuenta sea restringida permanentemente.",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Entendido", onPress: onPropose }
      ]
    );
  }

  // Encabezado con acceso para proponer eventos, lista de tarjetas activas y modales de detalle/zoom
  return (
    <View style={[styles.wrap, isDark && { backgroundColor: "#121212" }]}>
      <View style={[styles.headerRow, isDark && { backgroundColor: "#18191a", borderBottomColor: "#2a2b2e" }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, isComfortText && { fontSize: 26, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Agenda Comunitaria</Text>
          <Text style={[styles.subtitle, isComfortText && { fontSize: 16, lineHeight: 22 }, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Actividades y operativos activos.</Text>
        </View>
        <Button title="Añadir evento" small isComfortText={isComfortText} onPress={handlePropose} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {approvedEvents.length === 0 ? (
          <Text style={[styles.empty, isComfortText && { fontSize: 16 }, isDark && { color: "#9ca3af" }]}>No hay eventos comunitarios publicados en este momento.</Text>
        ) : (
          // Tarjetas de eventos activos, al tocarlas abren la ficha en modal
          approvedEvents.map((e) => (
            <Pressable key={e.id} style={[styles.card, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e" }]} onPress={() => setSelectedEvent(e)}>
              {e.imagen ? <Image source={{ uri: e.imagen }} style={styles.banner} /> : null}
              <View style={styles.cardBody}>
                <Text style={[styles.cardTitle, isComfortText && { fontSize: 20, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>{e.titulo}</Text>
                <View style={styles.metaRow}>
                  <MaterialIcons name="event" size={isComfortText ? 18 : 14} color={colors.textSecondary} />
                  <Text style={[{ fontSize: 13, color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 15.5, fontWeight: "600" }]}>{formatEventDates(e)} {e.horario ? `• ${e.horario}` : ""}</Text>
                </View>
                <View style={styles.metaRow}>
                  <MaterialIcons name="place" size={isComfortText ? 18 : 14} color={colors.textSecondary} />
                  <Text style={[{ fontSize: 13, color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 15.5, fontWeight: "600" }]} numberOfLines={1}>{e.lugar}</Text>
                </View>
                <Text style={[styles.readMore, isComfortText && { fontSize: 15, fontWeight: "800" }, { color: isDark ? "#60a5fa" : colors.riverDeep }]}>Toca para ver más detalles</Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>

      {/* Modal principal con la ficha completa del evento seleccionado */}
      <Modal visible={!!selectedEvent} animationType="slide" transparent={false} onRequestClose={() => setSelectedEvent(null)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: isDark ? "#121212" : colors.paper }}>
          <View style={[styles.modalHeader, isDark && { backgroundColor: "#18191a", borderColor: "#2a2b2e" }]}>
            <Pressable onPress={() => setSelectedEvent(null)} style={styles.iconBtnHeader}>
              <MaterialIcons name="arrow-back" size={isComfortText ? 28 : 24} color={isDark ? "#ffffff" : colors.ink} />
            </Pressable>
            <Text style={[styles.modalTitle, isComfortText && { fontSize: 22, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Detalles del Evento</Text>
            <View style={{ width: 24 }} />
          </View>
          
          {selectedEvent && (
            <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
              {selectedEvent.imagen ? (
                <Pressable onPress={() => setFullScreenImage(selectedEvent.imagen)}>
                  <Image source={{ uri: selectedEvent.imagen }} style={styles.modalBanner} />
                  <View style={styles.expandIconOverlay}>
                    <MaterialIcons name="zoom-out-map" size={24} color="#fff" />
                  </View>
                </Pressable>
              ) : null}
              
              <View style={styles.modalBody}>
                <Text style={[styles.modalEventTitle, isComfortText && { fontSize: 24, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>{selectedEvent.titulo}</Text>
                
                <View style={[styles.modalMetaBlock, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e" }]}>
                  <View style={styles.modalMetaItem}>
                    <MaterialIcons name="event" size={isComfortText ? 24 : 20} color={isDark ? "#60a5fa" : colors.riverDeep} />
                    <View style={{ marginLeft: 10 }}>
                      <Text style={[styles.modalMetaLabel, isComfortText && { fontSize: 13, fontWeight: "800" }, { color: isDark ? "#9ca3af" : "#80868b" }]}>Fecha y Hora</Text>
                      <Text style={[styles.modalMetaValue, isComfortText && { fontSize: 17, fontWeight: "700" }, { color: isDark ? "#ffffff" : "#202124" }]}>{formatEventDates(selectedEvent)} {selectedEvent.horario ? `• ${selectedEvent.horario}` : ""}</Text>
                    </View>
                  </View>
                  
                  <View style={styles.modalMetaItem}>
                    <MaterialIcons name="place" size={isComfortText ? 24 : 20} color={isDark ? "#60a5fa" : colors.riverDeep} />
                    <View style={{ marginLeft: 10, flex: 1 }}>
                      <Text style={[styles.modalMetaLabel, isComfortText && { fontSize: 13, fontWeight: "800" }, { color: isDark ? "#9ca3af" : "#80868b" }]}>Ubicación</Text>
                      <Text style={[styles.modalMetaValue, isComfortText && { fontSize: 17, fontWeight: "700" }, { color: isDark ? "#ffffff" : "#202124" }]}>{selectedEvent.lugar}</Text>
                    </View>
                  </View>
                  
                  <View style={styles.modalMetaItem}>
                    <MaterialIcons name="label" size={isComfortText ? 24 : 20} color={isDark ? "#60a5fa" : colors.riverDeep} />
                    <View style={{ marginLeft: 10 }}>
                      <Text style={[styles.modalMetaLabel, isComfortText && { fontSize: 13, fontWeight: "800" }, { color: isDark ? "#9ca3af" : "#80868b" }]}>Categoría</Text>
                      <Text style={[styles.modalMetaValue, isComfortText && { fontSize: 17, fontWeight: "700" }, { color: isDark ? "#ffffff" : "#202124" }]}>{selectedEvent.cat}</Text>
                    </View>
                  </View>
                </View>

                {selectedEvent.lat && selectedEvent.lng ? (
                  // Si el evento tiene coordenadas guardadas mostramos el acceso directo al mapa principal
                  <Button 
                    title="Ver en el mapa interactivo" 
                    variant="secondary"
                    isComfortText={isComfortText}
                    onPress={() => {
                      const id = selectedEvent.id;
                      setSelectedEvent(null);
                      onGotoMap(id);
                    }} 
                    style={{ marginBottom: 20 }}
                  />
                ) : null}

                <Text style={[styles.modalSectionTitle, isComfortText && { fontSize: 19, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#202124" }]}>Acerca de este evento</Text>
                <Text style={[styles.modalDesc, isComfortText && { fontSize: 18, lineHeight: 26, fontWeight: "500" }, { color: isDark ? "#f3f4f6" : "#202124" }]}>{selectedEvent.desc}</Text>

                {selectedEvent.folleto ? (
                  <View style={{ marginTop: 24 }}>
                    <Text style={[styles.modalSectionTitle, isComfortText && { fontSize: 19, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#202124" }]}>Folleto / Ilustración</Text>
                    <Pressable onPress={() => setFullScreenImage(selectedEvent.folleto)}>
                      <Image source={{ uri: selectedEvent.folleto }} style={styles.folletoImage} />
                      <View style={styles.expandIconOverlayFolleto}>
                        <MaterialIcons name="zoom-out-map" size={28} color={colors.riverDeep} />
                      </View>
                    </Pressable>
                  </View>
                ) : null}

              </View>
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>

      {/* Modal secundario para ampliar el banner o el folleto a pantalla completa */}
      <Modal visible={!!fullScreenImage} transparent animationType="fade" onRequestClose={() => setFullScreenImage(null)}>
        <View style={styles.fullScreenOverlay}>
          <Pressable style={styles.fullScreenCloseBtn} onPress={() => setFullScreenImage(null)}>
            <MaterialIcons name="close" size={32} color="#fff" />
          </Pressable>
          <Image source={{ uri: fullScreenImage }} style={styles.fullScreenImage} />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f1f5f9", backgroundColor: "#fff" },
  title: { fontSize: 21, fontWeight: "800", color: "#1e293b", letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: "#64748b", marginTop: 2 },
  scroll: { padding: 18, paddingBottom: 115 },
  empty: { textAlign: "center", color: "#94a3b8", marginTop: 40, fontSize: 14 },
  
  card: {
    backgroundColor: "#fff",
    borderRadius: 24,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    overflow: "hidden",
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  banner: { width: "100%", height: 135, resizeMode: "cover" },
  cardBody: { padding: 18 },
  cardTitle: { fontSize: 17.5, fontWeight: "800", color: "#1e293b", marginBottom: 8, letterSpacing: -0.3 },
  metaRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  metaText: { fontSize: 13, color: "#64748b", marginLeft: 6, fontWeight: "500", flex: 1 },
  readMore: { fontSize: 13, color: "#0284c7", fontWeight: "700", marginTop: 8, textAlign: "right" },
  
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderColor: "#f1f5f9", backgroundColor: "#fff", elevation: 2, zIndex: 10 },
  modalTitle: { fontSize: 17, fontWeight: "800", color: "#1e293b" },
  iconBtnHeader: { padding: 4 },
  
  modalBanner: { width: "100%", height: 210, resizeMode: "cover" },
  expandIconOverlay: { position: "absolute", bottom: 10, right: 10, backgroundColor: "rgba(15,23,42,0.6)", borderRadius: 20, padding: 6 },
  expandIconOverlayFolleto: { position: "absolute", top: 10, right: 10, backgroundColor: "rgba(255,255,255,0.88)", borderRadius: 20, padding: 6 },
  modalBody: { padding: 22 },
  modalEventTitle: { fontSize: 24, fontWeight: "900", color: "#1e293b", marginBottom: 20, letterSpacing: -0.5 },
  
  modalMetaBlock: { backgroundColor: "#fff", borderRadius: 24, padding: 18, marginBottom: 20, borderWidth: 1, borderColor: "#f1f5f9", shadowColor: "#0f172a", shadowOpacity: 0.05, shadowRadius: 12, elevation: 2 },
  modalMetaItem: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  modalMetaLabel: { fontSize: 11, color: "#94a3b8", fontWeight: "700", textTransform: "uppercase", marginBottom: 2 },
  modalMetaValue: { fontSize: 14, color: "#1e293b", fontWeight: "600" },
  
  modalSectionTitle: { fontSize: 18, fontWeight: "800", color: "#1e293b", marginBottom: 10, letterSpacing: -0.3 },
  modalDesc: { fontSize: 15, color: "#334155", lineHeight: 24 },
  
  folletoImage: { width: "100%", height: 400, resizeMode: "contain", borderRadius: 20, backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#f1f5f9" },

  fullScreenOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center", alignItems: "center" },
  fullScreenCloseBtn: { position: "absolute", top: 40, right: 20, zIndex: 50, padding: 10 },
  fullScreenImage: { width: "100%", height: "100%", resizeMode: "contain" }
});
