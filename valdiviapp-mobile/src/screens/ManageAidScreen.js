// Pantalla exclusiva para administradores donde crean campañas de ayuda para familias damnificadas.
// También permite cambiar el estado de cada necesidad entre abierta, en proceso y cubierta.
import React, { useState } from "react";
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable, Alert } from "react-native";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import { colors, estadoLabel, estadoColors } from "../theme";
import Badge from "../components/Badge";
import Button from "../components/Button";
import { useAccessibility } from "../context/AccessibilityContext";

// Opciones fijas para clasificar cada prenda o insumo dentro del formulario
const GENEROS = ["Hombre", "Mujer", "Niño", "Niña", "N/A"];

export default function ManageAidScreen({ state, onAddNecesidades, onCubrir, onReabrir, isDark = false, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  const [familia, setFamilia] = useState("");
  const [contacto, setContacto] = useState("");
  // Partimos con una fila vacía usando Date.now() como id temporal en el formulario
  const [necesidades, setNecesidades] = useState([
    { id: Date.now().toString(), tipo: "", talla: "", genero: "Hombre", cantidad: "1" }
  ]);
  const [error, setError] = useState("");

  // Helpers para editar o agregar artículos en la lista dinámica antes de guardar
  function updateItem(id, field, value) {
    setNecesidades(prev => prev.map(n => n.id === id ? { ...n, [field]: value } : n));
  }

  function addItem() {
    setNecesidades(prev => [...prev, { id: Date.now().toString(), tipo: "", talla: "", genero: "Hombre", cantidad: "1" }]);
  }

  // Siempre dejamos al menos un ítem en pantalla para que el formulario no quede vacío
  function removeItem(id) {
    if (necesidades.length === 1) return;
    setNecesidades(prev => prev.filter(n => n.id !== id));
  }

  // Valida familia y contacto y descarta filas incompletas antes de enviar la campaña al store.
  // Si no ponen talla queda como "N/A" y todas las necesidades parten en estado "abierta".
  function handleAdd() {
    if (!familia.trim() || !contacto.trim()) {
      setError("Completa el nombre de familia y el contacto.");
      return;
    }
    
    const validas = necesidades.filter(n => n.tipo.trim() && n.cantidad.trim());
    if (validas.length === 0) {
      setError("Debes agregar al menos una prenda o insumo con su tipo y cantidad.");
      return;
    }

    const payload = validas.map((n, i) => ({
      id: "n" + Date.now() + i,
      tipo: n.tipo.trim(),
      talla: n.talla.trim() || "N/A",
      genero: n.genero,
      cantidad: n.cantidad.trim(),
      estado: "abierta"
    }));

    setError("");
    onAddNecesidades(familia.trim(), contacto.trim(), payload);
    setFamilia("");
    setContacto("");
    setNecesidades([{ id: Date.now().toString(), tipo: "", talla: "", genero: "Hombre", cantidad: "1" }]);
  }

  return (
    <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Gestionar solicitudes de ayuda</Text>
      <Text style={styles.subtitle}>Crea una solicitud agrupando todas las prendas o insumos que necesite una familia.</Text>

      {/* Bloque con los datos generales de la familia y el punto de entrega */}
      <View style={styles.formBlock}>
        <Text style={styles.blockTitle}>Datos de la Familia</Text>
        <Text style={styles.label}>Familia o Beneficiario</Text>
        <TextInput style={styles.input} placeholder="Nombre de la familia" value={familia} onChangeText={setFamilia} />
        {state.aid.length > 0 && (
          // Mostramos las familias ya registradas como referencia para evitar duplicar nombres
          <Text style={styles.existingHint}>Ya registradas: {state.aid.map((f) => f.familia).join(", ")}</Text>
        )}

        <Text style={styles.label}>Dónde donar (contacto o dirección)</Text>
        <TextInput style={styles.input} placeholder="Ej: Sede vecinal X / +56 9 1234 5678" value={contacto} onChangeText={setContacto} />
      </View>

      {/* Lista dinámica donde el admin agrega todas las prendas o insumos que necesita la familia */}
      <Text style={styles.blockTitle}>Prendas / Insumos solicitados</Text>
      {necesidades.map((item, index) => (
        <View key={item.id} style={styles.dynamicRow}>
          <View style={styles.rowHeader}>
            <Text style={styles.rowNum}>Item {index + 1}</Text>
            {necesidades.length > 1 && (
              <Pressable onPress={() => removeItem(item.id)} style={styles.removeBtn}>
                <MaterialIcons name="delete-outline" size={20} color={colors.danger} />
              </Pressable>
            )}
          </View>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 2 }}>
              <Text style={styles.label}>Tipo</Text>
              <TextInput style={styles.input} placeholder="Ej: Chaqueta" value={item.tipo} onChangeText={(val) => updateItem(item.id, "tipo", val)} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Cantidad</Text>
              <TextInput style={styles.input} placeholder="Ej: 2" value={item.cantidad} onChangeText={(val) => updateItem(item.id, "cantidad", val)} keyboardType="numeric" />
            </View>
          </View>

          <View style={{ flexDirection: "row", gap: 10, marginTop: 5 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Talla</Text>
              <TextInput style={styles.input} placeholder="Ej: M, 40" value={item.talla} onChangeText={(val) => updateItem(item.id, "talla", val)} />
            </View>
          </View>
          
          <Text style={styles.label}>Género</Text>
          <View style={styles.chipsRow}>
            {GENEROS.map((g) => (
              <Pressable key={g} onPress={() => updateItem(item.id, "genero", g)} style={[styles.chip, item.genero === g && styles.chipActive]}>
                <Text style={[styles.chipText, item.genero === g && styles.chipTextActive]}>{g}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      <Pressable onPress={addItem} style={styles.addMoreBtn}>
        <FontAwesome5 name="plus" size={12} color={colors.riverDeep} />
        <Text style={styles.addMoreText}>Añadir otro artículo</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title="Publicar Solicitud de Ayuda" onPress={handleAdd} style={{ marginTop: 10, marginBottom: 30 }} />

      {/* Listado de campañas activas para marcar entregas cubiertas o reabrir una que no se concretó */}
      <Text style={styles.blockTitle}>Solicitudes Activas</Text>
      {state.aid.map((fam) => (
        <View key={fam.id} style={styles.familyCard}>
          <Text style={styles.familyTitle}>{fam.familia}</Text>
          {fam.contacto ? <Text style={styles.contactText}>Contacto: {fam.contacto}</Text> : null}
          {fam.necesidades.map((n) => {
            const ec = estadoColors(n.estado);
            return (
              <View key={n.id} style={styles.needRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.needTitle}>{n.tipo} • talla {n.talla} • {n.genero}</Text>
                  <Text style={styles.needDesc}>{n.cantidad} unidad(es)</Text>
                  <View style={{ marginTop: 6, alignSelf: 'flex-start' }}><Badge label={estadoLabel(n.estado)} fg={ec.fg} bg={ec.bg} /></View>
                </View>
                <View style={{ gap: 6 }}>
                  {n.estado === "en proceso" && <Button title="Volver a abierta" small variant="ghost" onPress={() => onReabrir(fam.id, n.id)} />}
                  {n.estado !== "cubierta" && <Button title="Marcar cubierta" small onPress={() => onCubrir(fam.id, n.id)} />}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 115 },
  title: { fontSize: 21, fontWeight: "800", color: "#1e293b", marginBottom: 4, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: "#64748b", marginBottom: 20, lineHeight: 19 },
  
  blockTitle: { fontSize: 14, fontWeight: "800", color: "#0284c7", marginTop: 10, marginBottom: 12, textTransform: "uppercase", letterSpacing: 0.4 },
  formBlock: { backgroundColor: "#ffffff", padding: 18, borderRadius: 24, marginBottom: 20, borderWidth: 1, borderColor: "#f1f5f9", shadowColor: "#0f172a", shadowOpacity: 0.05, shadowRadius: 14, elevation: 2 },
  
  dynamicRow: { backgroundColor: "#ffffff", padding: 18, borderRadius: 24, marginBottom: 14, borderWidth: 1, borderColor: "#f1f5f9", shadowColor: "#0f172a", shadowOpacity: 0.06, shadowRadius: 14, elevation: 2 },
  rowHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "#f1f5f9" },
  rowNum: { fontSize: 12, fontWeight: "800", color: "#94a3b8", textTransform: "uppercase" },
  removeBtn: { padding: 4 },

  label: { fontSize: 12.5, fontWeight: "700", color: "#334155", marginTop: 10, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 14, padding: 12, backgroundColor: "#f8fafc", fontSize: 14 },
  existingHint: { fontSize: 11, color: "#94a3b8", marginTop: 4 },
  
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" },
  chipActive: { backgroundColor: "#0284c7", borderColor: "#0284c7" },
  chipText: { fontSize: 12, color: "#475569", fontWeight: "600" },
  chipTextActive: { color: "#fff", fontWeight: "700" },
  
  addMoreBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#f0f9ff", paddingVertical: 13, borderRadius: 999, marginBottom: 20, borderWidth: 1, borderColor: "#bae6fd" },
  addMoreText: { fontSize: 13.5, fontWeight: "700", color: "#0284c7" },

  error: { color: colors.danger, fontSize: 12.5, marginTop: 10, textAlign: "center", fontWeight: "600" },
  
  familyCard: { backgroundColor: "#ffffff", borderWidth: 1, borderColor: "#f1f5f9", borderRadius: 24, padding: 18, marginBottom: 16, shadowColor: "#0f172a", shadowOpacity: 0.06, shadowRadius: 14, elevation: 2 },
  familyTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b" },
  contactText: { fontSize: 13, color: "#64748b", marginTop: 4 },
  needRow: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "#f1f5f9", paddingVertical: 14, alignItems: "flex-start", gap: 10, marginTop: 10 },
  needTitle: { fontSize: 14, fontWeight: "700", color: "#1e293b" },
  needDesc: { fontSize: 13, color: "#64748b", marginTop: 2 },
});