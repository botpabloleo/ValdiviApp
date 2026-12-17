// Pantalla solidaria para ver campañas activas de ayuda a familias damnificadas en Valdivia.
// Muestra cada prenda o insumo pendiente y permite a usuarios aprobados comprometer una donación.
import React, { useState } from "react";
import { View, Text, StyleSheet, FlatList, Pressable, Modal, Linking, Alert } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { colors, estadoLabel, estadoColors } from "../theme";
import Badge from "../components/Badge";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

export default function AidScreen({ state, canDonate, onConfirmDonar, onRequireLogin, isDark = false, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);

  const [selected, setSelected] = useState(null); // Necesidad puntual elegida al tocar "Quiero donar"
  const [fam, setFam] = useState(null); // Familia dueña de esa necesidad
  const [error, setError] = useState("");

  // Guardamos familia y necesidad por separado porque el modal muestra datos de ambos
  function openDetail(f, n) {
    setFam(f);
    setSelected(n);
    setError("");
  }

  // Exigimos sesión activa y cuenta aprobada antes de pasar la necesidad a "en proceso"
  function confirmar() {
    if (!canDonate.hasAccount) { setSelected(null); onRequireLogin(); return; }
    if (!canDonate.approved) { setError("Tu cuenta debe estar aprobada para donar."); return; }
    onConfirmDonar(fam.id, selected.id);
    setSelected(null);
  }

  // Aviso previo para cuidar que el canal de correo se use solo en emergencias reales
  function handlePressDamnificadoEmail() {
    Alert.alert(
      "Uso exclusivo para damnificados reales",
      "Por favor, no des mal uso a este canal solidario. Está destinado únicamente a personas o familias realmente afectadas por una emergencia, y cada solicitud será verificada antes de publicarse.",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Entendido, redactar correo", onPress: () => launchDamnificadoEmail() },
      ]
    );
  }

  // Abre la app de correo con plantilla lista y, si falla mailto en el teléfono, cae a Gmail web
  async function launchDamnificadoEmail() {
    const email = "valdiviapp26@gmail.com";
    const subject = encodeURIComponent("Solicitud de ayuda para persona damnificada - ValdiviApp");
    const body = encodeURIComponent(
      "Hola equipo de ValdiviApp,\n\n" +
      "Solicito evaluar y publicar una campaña de ayuda verificada con la siguiente información:\n\n" +
      "• Nombre completo / Familia: \n" +
      "• RUT: \n" +
      "• Teléfono de contacto: \n" +
      "• Sector o dirección en Valdivia: \n" +
      "• Tipo de emergencia sufrida (incendio, inundación, otro): \n" +
      "• Punto o sede de acopio sugerido: \n" +
      "• Lista de necesidades (insumo/prenda, talla, género y cantidad): \n\n" +
      "(Puedes adjuntar fotos o respaldo de la emergencia directamente en este correo)."
    );
    const mailtoUrl = `mailto:${email}?subject=${subject}&body=${body}`;
    try {
      await Linking.openURL(mailtoUrl);
    } catch (e) {
      try {
        await Linking.openURL(`https://mail.google.com/mail/?view=cm&fs=1&to=${email}&su=${subject}&body=${body}`);
      } catch (err) {
        Alert.alert("Contacto directo", `Escríbenos con tu información y necesidades a: ${email}`);
      }
    }
  }

  return (
    <View style={[styles.wrap, isDark && { backgroundColor: "#121212" }]}>
      <Text style={[styles.title, isComfortText && { fontSize: 26, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Ayuda a damnificados</Text>
      <Text style={[styles.subtitle, isComfortText && { fontSize: 16, lineHeight: 22 }, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Solicitudes activas de ropa e insumos para familias afectadas. Cada familia puede tener varias necesidades (por integrante).</Text>

      <FlatList
        data={state.aid}
        keyExtractor={(f) => f.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 115 }}
        ListHeaderComponent={
          /* Banner superior para que personas damnificadas envíen sus datos al equipo y se verifique el caso */
          <View style={[styles.requestBanner, isDark && { backgroundColor: "#182232", borderColor: "#1e3a5f" }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <MaterialIcons name="volunteer-activism" size={20} color={isDark ? "#38bdf8" : "#0284c7"} />
              <Text style={[styles.requestBannerTitle, isComfortText && { fontSize: 18, fontWeight: "900" }, { color: isDark ? "#f8fafc" : "#0f172a" }]}>
                ¿Eres la persona damnificada?
              </Text>
            </View>
            <Text style={[styles.requestBannerText, isComfortText && { fontSize: 15.5, lineHeight: 22 }, { color: isDark ? "#cbd5e1" : "#334155" }]}>
              Mándanos un correo con tu información y tus necesidades a{" "}
              <Text style={{ fontWeight: "800", color: isDark ? "#38bdf8" : "#0284c7" }}>valdiviapp26@gmail.com</Text>{" "}
              para verificar el caso y publicar tu solicitud oficial.
            </Text>
            <Pressable
              onPress={handlePressDamnificadoEmail}
              style={({ pressed }) => [
                styles.requestEmailBtn,
                isDark && { backgroundColor: "#0284c7" },
                pressed && { opacity: 0.85 },
              ]}
            >
              <MaterialIcons name="mail-outline" size={17} color="#ffffff" />
              <Text style={[styles.requestEmailBtnText, isComfortText && { fontSize: 15.5 }]}>
                Redactar correo en Gmail
              </Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={<Text style={[styles.empty, isComfortText && { fontSize: 16 }, isDark && { color: "#9ca3af" }]}>No hay solicitudes activas.</Text>}
        renderItem={({ item: f }) => (
          // Cada familia agrupa varias necesidades individuales y solo las "abierta" dejan donar
          <View style={[styles.familyCard, isDark && { backgroundColor: "#1e2028", borderColor: "#2a2e39" }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <View style={styles.familyCircleBadge}>
                <Text style={{ color: "#fff", fontSize: 13, fontWeight: "800" }}>♥</Text>
              </View>
              <Text style={[styles.familyTitle, isComfortText && { fontSize: 20, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#1e293b", marginBottom: 0 }]}>{f.familia}</Text>
            </View>
            {f.necesidades.map((n) => {
              const ec = estadoColors(n.estado);
              return (
                <View key={n.id} style={[styles.needRow, isDark && { borderTopColor: "#2a2e39" }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.needTitle, isComfortText && { fontSize: 17.5, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#1e293b" }]}>{n.tipo} · talla {n.talla} · {n.genero}</Text>
                    <Text style={[styles.needDesc, isComfortText && { fontSize: 15.5 }, { color: isDark ? "#94a3b8" : "#64748b" }]}>Necesitan {n.cantidad} unidad(es).</Text>
                    <View style={{ marginTop: 6 }}><Badge label={estadoLabel(n.estado)} fg={ec.fg} bg={ec.bg} isComfortText={isComfortText} /></View>
                  </View>
                  {n.estado === "abierta" && <Button title="Quiero donar" small isComfortText={isComfortText} onPress={() => openDetail(f, n)} />}
                </View>
              );
            })}
          </View>
        )}
      />

      <Modal visible={!!selected} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            {selected && fam ? (
              // Modal de confirmación con talla, cantidad y punto de entrega de la donación
              <>
                <Badge label={selected.tipo} fg={colors.transit} bg={colors.transitBg} isComfortText={isComfortText} />
                <Text style={[styles.modalTitle, isComfortText && { fontSize: 24, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>{fam.familia}</Text>
                <View style={styles.detailGrid}>
                  <DetailItem label="Prenda / insumo" value={selected.tipo} isDark={isDark} isComfortText={isComfortText} />
                  <DetailItem label="Talla" value={selected.talla} isDark={isDark} isComfortText={isComfortText} />
                  <DetailItem label="Género" value={selected.genero} isDark={isDark} isComfortText={isComfortText} />
                  <DetailItem label="Cantidad" value={`${selected.cantidad} unidad(es)`} isDark={isDark} isComfortText={isComfortText} />
                </View>
                {fam.contacto ? (
                  <View style={[styles.contactBox, isDark && { backgroundColor: "#1e293b" }]}>
                    <Text style={[styles.contactText, isComfortText && { fontSize: 16, lineHeight: 22 }, isDark && { color: "#93c5fd" }]}>📍 Dónde llevar la donación{"\n"}{fam.contacto}</Text>
                  </View>
                ) : (
                  <Text style={[styles.noContact, isComfortText && { fontSize: 15 }, isDark && { color: "#9ca3af" }]}>Esta solicitud no tiene un punto de entrega registrado — coordina directo con la municipalidad.</Text>
                )}
                {error ? <Text style={[styles.error, isComfortText && { fontSize: 15 }]}>{error}</Text> : null}
                <Button title="Confirmar que quiero donar" isComfortText={isComfortText} onPress={confirmar} style={{ marginTop: 16 }} />
                <Pressable onPress={() => setSelected(null)} style={{ marginTop: 10, alignSelf: "center" }}>
                  <Text style={[styles.cancel, isComfortText && { fontSize: 16, fontWeight: "800" }, isDark && { color: "#9ca3af" }]}>Cancelar</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

// Subcomponente chico para ordenar los datos de la prenda en una grilla de dos columnas
function DetailItem({ label, value, isDark = false, isComfortText = false }) {
  return (
    <View style={styles.detailItem}>
      <Text style={[styles.detailLabel, isComfortText && { fontSize: 13, fontWeight: "800" }, { color: isDark ? "#9ca3af" : "#80868b" }]}>{label}</Text>
      <Text style={[styles.detailValue, isComfortText && { fontSize: 18, fontWeight: "800" }, { color: isDark ? "#ffffff" : "#202124" }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 18 },
  title: { fontSize: 21, fontWeight: "800", color: "#1e293b", marginBottom: 4, letterSpacing: -0.4 },
  subtitle: { fontSize: 13, color: "#64748b", marginBottom: 14, lineHeight: 19 },
  requestBanner: {
    backgroundColor: "#f0f9ff",
    borderWidth: 1,
    borderColor: "#bae6fd",
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
  },
  requestBannerTitle: { fontSize: 15, fontWeight: "800", color: "#0f172a" },
  requestBannerText: { fontSize: 13, color: "#334155", lineHeight: 19, marginBottom: 12 },
  requestEmailBtn: {
    backgroundColor: "#0284c7",
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "flex-start",
  },
  requestEmailBtnText: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
  familyCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#f1f5f9",
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  familyCircleBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#10b981",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#ffffff",
    shadowColor: "#0f172a",
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
  },
  familyTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b", marginBottom: 6, letterSpacing: -0.2 },
  needRow: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "#f1f5f9", paddingVertical: 12, alignItems: "center", gap: 10 },
  needTitle: { fontSize: 14, fontWeight: "700", color: "#1e293b" },
  needDesc: { fontSize: 12.5, color: "#64748b", marginTop: 2 },
  empty: { textAlign: "center", color: "#94a3b8", paddingVertical: 30 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)", alignItems: "center", justifyContent: "center", padding: 20 },
  modalBox: { backgroundColor: "#fff", borderRadius: 28, width: "100%", maxWidth: 380, padding: 24, shadowColor: "#0f172a", shadowOpacity: 0.14, shadowRadius: 24, elevation: 12 },
  modalTitle: { fontSize: 20, fontWeight: "800", color: "#1e293b", marginTop: 8, letterSpacing: -0.4 },
  detailGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 14 },
  detailItem: { width: "45%" },
  detailLabel: { fontSize: 10.5, color: "#94a3b8", textTransform: "uppercase", fontWeight: "700" },
  detailValue: { fontSize: 14.5, fontWeight: "700", color: "#1e293b", marginTop: 2 },
  contactBox: { backgroundColor: "#f0f9ff", borderRadius: 16, padding: 14, marginTop: 16, borderWidth: 1, borderColor: "#bae6fd" },
  contactText: { fontSize: 13, color: "#0284c7", fontWeight: "600", lineHeight: 19 },
  noContact: { fontSize: 12, color: "#94a3b8", marginTop: 12 },
  error: { color: colors.danger, fontSize: 12.5, marginTop: 10 },
  cancel: { color: "#64748b", fontSize: 13, fontWeight: "600" },
});
