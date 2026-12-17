/*
 * Pantalla de administración de usuarios dentro de la app móvil.
 * Permite aprobar o rechazar cuentas nuevas, revisar credenciales de bomberos
 * y aplicar bloqueos definitivos o degradaciones de rol con motivo obligatorio.
 */
import React, { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Modal, TextInput, Image, Pressable } from "react-native";
import { colors } from "../theme";
import { MaterialIcons } from "@expo/vector-icons";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

export default function UsersScreen({ state, onAprobar, onRechazar, onRevocar, onHacerBombero, onDegradarBombero, isDark = false, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  // Separamos las cuentas por estado y rol para mostrarlas en secciones distintas
  // Los admin y la cuenta maestra quedan en su propio bloque porque están protegidos contra bloqueos
  const pendientes = (state?.users || []).filter((u) => u.estado === "pendiente");
  const ciudadanos = (state?.users || []).filter((u) => u.estado === "aprobado" && u.role === "ciudadano");
  const bomberos = (state?.users || []).filter((u) => u.estado === "aprobado" && u.role === "bombero_validado");
  const administradores = (state?.users || []).filter((u) => u.role === "admin" || u.isMaster || u.email?.toLowerCase() === "admin@valdivia.cl");

  // Estados para controlar los tres modales de acción: revisar credencial, banear o quitar rol táctico
  const [reviewReq, setReviewReq] = useState(null);
  const [revokeUser, setRevokeUser] = useState(null);
  const [revokeReason, setRevokeReason] = useState("");
  
  const [degradeUser, setDegradeUser] = useState(null);
  const [degradeReason, setDegradeReason] = useState("");

  return (
    <View style={[{ flex: 1 }, isDark && { backgroundColor: "#121212" }]}>
      <ScrollView contentContainerStyle={[styles.wrap, isDark && { backgroundColor: "#121212" }]}>
        
        {/* Cuentas recién registradas esperando aprobación para poder reportar o donar */}
        <Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124" }, isComfortText && { fontSize: 22 }]}>
          Cuentas pendientes de aprobación
        </Text>
        <Text style={[styles.subtitle, { color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 14.5, lineHeight: 21 }]}>
          Solo cuentas aprobadas pueden reportar riesgos o donar ayuda.
        </Text>
        <View style={[styles.card, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e" }]}>
          {pendientes.length === 0 ? (
            <Text style={[styles.empty, { color: isDark ? "#9ca3af" : "#80868b" }, isComfortText && { fontSize: 15 }]}>
              No hay cuentas pendientes.
            </Text>
          ) : (
            pendientes.map((u, idx) => (
              <View key={u.id} style={[styles.itemCard, idx > 0 && styles.itemCardBorder, isDark && { borderTopColor: "#2a2b2e" }]}>
                <View style={styles.itemHeader}>
                  <View style={[styles.avatarCircle, { backgroundColor: isDark ? "rgba(234, 179, 8, 0.15)" : "#fef9c3" }]}>
                    <MaterialIcons name="hourglass-empty" size={20} color={isDark ? "#facc15" : "#ca8a04"} />
                  </View>
                  <View style={styles.userInfo}>
                    <Text 
                      style={[styles.itemTitle, { color: isDark ? "#ffffff" : "#202124" }, isComfortText && { fontSize: 16.5 }]} 
                      numberOfLines={1}
                    >
                      {u.nombre}
                    </Text>
                    <Text 
                      style={[styles.itemDesc, { color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 13.5 }]} 
                      numberOfLines={1}
                    >
                      {u.email}
                    </Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: isDark ? "rgba(234, 179, 8, 0.2)" : "#fef08a" }]}>
                    <Text style={{ fontSize: 11, fontWeight: "700", color: isDark ? "#fef08a" : "#854d0e" }}>Pendiente</Text>
                  </View>
                </View>
                <View style={styles.itemActions}>
                  <Button title="Aprobar" small onPress={() => onAprobar(u.id)} />
                  <Button title="Rechazar" small variant="dangerOutline" onPress={() => onRechazar(u.id)} />
                </View>
              </View>
            ))
          )}
        </View>

        {/* Cuentas raíz protegidas, no muestran botones de acción para evitar bloqueos accidentales */}
        <Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124", marginTop: 24 }, isComfortText && { fontSize: 22 }]}>
          Superadministradores (Inmunes)
        </Text>
        <Text style={[styles.subtitle, { color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 14.5, lineHeight: 21 }]}>
          Autoridad raíz de ValdiviApp: cuentas protegidas, inborrables e inbaneables.
        </Text>
        <View style={[styles.card, isDark && { backgroundColor: "#1e1e1e", borderColor: "rgba(245, 158, 11, 0.4)" }]}>
          {administradores.map((u, idx) => (
            <View key={u.id} style={[styles.itemCard, idx > 0 && styles.itemCardBorder, isDark && { borderTopColor: "#2a2b2e" }]}>
              <View style={styles.itemHeader}>
                <View style={[styles.avatarCircle, { backgroundColor: isDark ? "rgba(245, 158, 11, 0.2)" : "#fef3c7" }]}>
                  <MaterialIcons name="shield" size={20} color={isDark ? "#f59e0b" : "#d97706"} />
                </View>
                <View style={styles.userInfo}>
                  <Text 
                    style={[styles.itemTitle, { color: isDark ? "#ffffff" : "#202124" }, isComfortText && { fontSize: 16.5 }]} 
                    numberOfLines={1}
                  >
                    {u.nombre}
                  </Text>
                  <Text 
                    style={[styles.itemDesc, { color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 13.5 }]} 
                    numberOfLines={1}
                  >
                    {u.email}
                  </Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: isDark ? "rgba(245, 158, 11, 0.25)" : "#fef3c7" }]}>
                  <Text style={{ fontSize: 11, fontWeight: "800", color: isDark ? "#fbbf24" : "#b45309" }}>👑 Inmune</Text>
                </View>
              </View>
              <View style={{ marginTop: 6, paddingHorizontal: 4 }}>
                <Text style={{ fontSize: 12, color: isDark ? "#94a3b8" : "#64748b", fontStyle: "italic" }}>
                  Cuenta raíz protegida · Máxima autoridad permanente
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Ciudadanos aprobados, acá también aparece el botón si enviaron postulación para ser bombero */}
        <Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124", marginTop: 24 }, isComfortText && { fontSize: 22 }]}>
          Cuentas ciudadanas aprobadas
        </Text>
        <View style={[styles.card, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e" }]}>
          {ciudadanos.length === 0 ? (
            <Text style={[styles.empty, { color: isDark ? "#9ca3af" : "#80868b" }, isComfortText && { fontSize: 15 }]}>
              No hay ciudadanos normales aprobados.
            </Text>
          ) : (
            ciudadanos.map((u, idx) => {
              // Buscamos si este ciudadano tiene una solicitud de credencial pendiente en bomberoReqs
              const req = state?.bomberoReqs?.find((r) => r.userId === u.id);
              return (
                <View key={u.id} style={[styles.itemCard, idx > 0 && styles.itemCardBorder, isDark && { borderTopColor: "#2a2b2e" }]}>
                  <View style={styles.itemHeader}>
                    <View style={[styles.avatarCircle, { backgroundColor: isDark ? "rgba(2, 132, 199, 0.15)" : "#e0f2fe" }]}>
                      <MaterialIcons name="person" size={20} color={isDark ? "#38bdf8" : "#0284c7"} />
                    </View>
                    <View style={styles.userInfo}>
                      <Text 
                        style={[styles.itemTitle, { color: isDark ? "#ffffff" : "#202124" }, isComfortText && { fontSize: 16.5 }]} 
                        numberOfLines={1}
                      >
                        {u.nombre}
                      </Text>
                      <Text 
                        style={[styles.itemDesc, { color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 13.5 }]} 
                        numberOfLines={1}
                      >
                        {u.email}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isDark ? "rgba(16, 185, 129, 0.15)" : "#d1fae5" }]}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: isDark ? "#6ee7b7" : "#065f46" }}>Ciudadano</Text>
                    </View>
                  </View>
                  <View style={styles.itemActions}>
                    {req && (
                      <Button title="Ver Solicitud Bombero" small onPress={() => setReviewReq(req)} />
                    )}
                    <Button 
                      title="Revocar Cuenta" 
                      small 
                      variant="ghost" 
                      onPress={() => { setRevokeUser(u.id); setRevokeReason(""); }} 
                    />
                  </View>
                </View>
              );
            })
          )}
        </View>
        
        {/* Bomberos validados con acceso a funciones tácticas como la red de grifos */}
        <Text style={[styles.title, { color: isDark ? "#ffffff" : "#202124", marginTop: 24 }, isComfortText && { fontSize: 22 }]}>
          Bomberos Validados (Acceso Táctico)
        </Text>
        <View style={[styles.card, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e" }]}>
          {bomberos.length === 0 ? (
            <Text style={[styles.empty, { color: isDark ? "#9ca3af" : "#80868b" }, isComfortText && { fontSize: 15 }]}>
              Aún no hay bomberos validados en el sistema.
            </Text>
          ) : (
            bomberos.map((u, idx) => (
              <View key={u.id} style={[styles.itemCard, idx > 0 && styles.itemCardBorder, isDark && { borderTopColor: "#2a2b2e" }]}>
                <View style={styles.itemHeader}>
                  <View style={[styles.avatarCircle, { backgroundColor: isDark ? "rgba(239, 68, 68, 0.15)" : "#fee2e2" }]}>
                    <MaterialIcons name="local-fire-department" size={20} color={isDark ? "#f87171" : "#dc2626"} />
                  </View>
                  <View style={styles.userInfo}>
                    <Text 
                      style={[styles.itemTitle, { color: isDark ? "#ffffff" : "#202124" }, isComfortText && { fontSize: 16.5 }]} 
                      numberOfLines={1}
                    >
                      {u.nombre}
                    </Text>
                    <Text 
                      style={[styles.itemDesc, { color: isDark ? "#cbd5e1" : "#5f6368" }, isComfortText && { fontSize: 13.5 }]} 
                      numberOfLines={1}
                    >
                      {u.email}
                    </Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: isDark ? "rgba(239, 68, 68, 0.2)" : "#fee2e2" }]}>
                    <Text style={{ fontSize: 11, fontWeight: "700", color: isDark ? "#fca5a5" : "#991b1b" }}>Bombero TIB</Text>
                  </View>
                </View>
                <View style={styles.itemActions}>
                  <Button 
                    title="Revocar Credencial TIB" 
                    small 
                    variant="dangerOutline" 
                    onPress={() => { setDegradeUser(u.id); setDegradeReason(""); }} 
                  />
                  <Button 
                    title="Baneo Total" 
                    small 
                    variant="ghost" 
                    onPress={() => { setRevokeUser(u.id); setRevokeReason(""); }} 
                  />
                </View>
              </View>
            ))
          )}
        </View>

      </ScrollView>

      {/* Modal para revisar los datos y la credencial adjunta antes de ascender al usuario a bombero_validado */}
      <Modal visible={!!reviewReq} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <Text style={[styles.modalTitle, { color: isDark ? "#ffffff" : "#202124", marginBottom: 0 }]}>
                Solicitud de Bombero
              </Text>
              <Pressable onPress={() => setReviewReq(null)}>
                <MaterialIcons name="close" size={24} color={isDark ? "#ffffff" : colors.ink} />
              </Pressable>
            </View>
            {reviewReq && (
              <ScrollView style={{ maxHeight: 400 }}>
                <Text style={{ fontWeight: "bold", marginTop: 10, color: isDark ? "#cbd5e1" : "#1e293b" }}>Nombre:</Text>
                <Text style={{ color: isDark ? "#f1f5f9" : "#334155" }}>{reviewReq.nombre}</Text>
                <Text style={{ fontWeight: "bold", marginTop: 10, color: isDark ? "#cbd5e1" : "#1e293b" }}>RUT:</Text>
                <Text style={{ color: isDark ? "#f1f5f9" : "#334155" }}>{reviewReq.rut}</Text>
                <Text style={{ fontWeight: "bold", marginTop: 10, color: isDark ? "#cbd5e1" : "#1e293b" }}>Compañía:</Text>
                <Text style={{ color: isDark ? "#f1f5f9" : "#334155" }}>{reviewReq.compania}</Text>
                <Text style={{ fontWeight: "bold", marginTop: 10, color: isDark ? "#cbd5e1" : "#1e293b" }}>Cargo:</Text>
                <Text style={{ color: isDark ? "#f1f5f9" : "#334155" }}>{reviewReq.cargo}</Text>
                <Text style={{ fontWeight: "bold", marginTop: 10, color: isDark ? "#cbd5e1" : "#1e293b" }}>Credencial Adjunta:</Text>
                <Image source={{ uri: reviewReq.foto }} style={{ width: "100%", height: 200, marginTop: 10, borderRadius: 8, backgroundColor: "#eee" }} resizeMode="contain" />
              </ScrollView>
            )}
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
              <Button title="Rechazar" small variant="dangerOutline" onPress={() => setReviewReq(null)} />
              <Button title="Aprobar Ascenso" small onPress={() => {
                onHacerBombero(reviewReq.userId);
                setReviewReq(null);
              }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal de baneo total, exige ingresar un motivo antes de revocar el acceso */}
      <Modal visible={!!revokeUser} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            <Text style={[styles.modalTitle, { color: isDark ? "#ffffff" : "#202124" }]}>
              Baneo de Cuenta Ciudadana
            </Text>
            <Text style={{ color: isDark ? "#94a3b8" : colors.textSecondary, marginBottom: 15 }}>
              El usuario no podrá usar la app. Ingresa el motivo del bloqueo definitivo.
            </Text>
            <TextInput
              style={{
                backgroundColor: isDark ? "#2a2b2e" : "#F3F4F6",
                color: isDark ? "#ffffff" : "#1e293b",
                padding: 12,
                borderRadius: 8,
                minHeight: 80,
                textAlignVertical: "top",
              }}
              placeholder="Motivo (Ej: Spam de emergencias)"
              placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
              multiline
              value={revokeReason}
              onChangeText={setRevokeReason}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
              <Button title="Cancelar" small variant="ghost" onPress={() => setRevokeUser(null)} />
              <Button title="Bloquear Cuenta" small variant="danger" onPress={() => {
                if (!revokeReason.trim()) { alert("Debes ingresar un motivo."); return; }
                onRevocar(revokeUser, revokeReason);
                setRevokeUser(null);
              }} />
            </View>
          </View>
        </View>
      </Modal>
      
      {/* Modal para quitar solo el rol bombero_validado y devolver la cuenta a ciudadano */}
      <Modal visible={!!degradeUser} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            <Text style={[styles.modalTitle, { color: isDark ? "#ffffff" : "#202124" }]}>
              Revocar Privilegios Tácticos
            </Text>
            <Text style={{ color: isDark ? "#94a3b8" : colors.textSecondary, marginBottom: 15 }}>
              Degradará al usuario a Ciudadano y se le enviará una notificación informando el motivo.
            </Text>
            <TextInput
              style={{
                backgroundColor: isDark ? "#2a2b2e" : "#F3F4F6",
                color: isDark ? "#ffffff" : "#1e293b",
                padding: 12,
                borderRadius: 8,
                minHeight: 80,
                textAlignVertical: "top",
              }}
              placeholder="Motivo (Ej: Desvinculado de la institución, credencial expirada)"
              placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
              multiline
              value={degradeReason}
              onChangeText={setDegradeReason}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
              <Button title="Cancelar" small variant="ghost" onPress={() => setDegradeUser(null)} />
              <Button title="Revocar Credencial" small variant="danger" onPress={() => {
                if (!degradeReason.trim()) { alert("Debes ingresar un motivo."); return; }
                onDegradarBombero(degradeUser, degradeReason);
                setDegradeUser(null);
              }} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 115 },
  title: { fontSize: 20, fontWeight: "800", color: "#1e293b", marginBottom: 4, letterSpacing: -0.4 },
  subtitle: { fontSize: 13, color: "#64748b", marginBottom: 14, lineHeight: 19 },
  card: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#f1f5f9",
    borderRadius: 24,
    padding: 16,
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  itemCard: {
    paddingVertical: 14,
  },
  itemCardBorder: {
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  itemHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  userInfo: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  itemTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#1e293b",
    letterSpacing: -0.2,
  },
  itemDesc: {
    fontSize: 12.5,
    color: "#64748b",
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    alignSelf: "center",
  },
  itemActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 10,
    paddingLeft: 50,
  },
  empty: { textAlign: "center", color: "#94a3b8", paddingVertical: 14 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)", justifyContent: "center", padding: 24 },
  modalBox: { backgroundColor: "#fff", borderRadius: 28, padding: 24, shadowColor: "#0f172a", shadowOpacity: 0.14, shadowRadius: 24, elevation: 12 },
  modalTitle: { fontSize: 20, fontWeight: "800", color: "#1e293b", marginBottom: 8, letterSpacing: -0.4 },
});