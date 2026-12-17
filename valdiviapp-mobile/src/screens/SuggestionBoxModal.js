/*
 * Modal del buzón de sugerencias y reportes de errores de la app.
 * Permite a cualquier vecino enviar ideas, felicitaciones o bugs con captura
 * opcional, y revisar el estado de sus envíos desde la pestaña "Mis Envíos".
 */
import React, { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Image,
  Dimensions,
  ActivityIndicator
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { assetToCloudDataUrl, isAssetOverMaxSize, MAX_IMAGE_MB } from "../services/cloudPhoto";
import Constants from "expo-constants";
import { useAccessibility } from "../context/AccessibilityContext";
import { colors } from "../theme";
import Button from "../components/Button";

// Clave local en AsyncStorage para recordar los IDs de tickets creados desde este teléfono
const STORAGE_KEY_TICKETS = "@valdiviapp_local_suggestion_ids";

// Categorías disponibles en el buzón para ordenar los aportes y mostrar su chip de color
export const SUGGESTION_TYPES = [
  { key: "bug", label: "Bug / Error en App", icon: "bug", color: "#ea580c", bg: "#fff7ed" },
  { key: "mejora", label: "Mejora para la App", icon: "lightbulb", color: "#0284c7", bg: "#f0f9ff" },
  { key: "implementar", label: "Idea / Función Nueva", icon: "rocket", color: "#7c3aed", bg: "#f5f3ff" },
  { key: "felicitacion", label: "Felicitación", icon: "thumbs-up", color: "#16a34a", bg: "#f0fdf4" },
  { key: "otro", label: "Otro Aporte", icon: "comment-alt", color: "#475569", bg: "#f8fafc" },
];

// Estados del ticket que actualiza el equipo administrador desde el panel web
export const ESTADO_LABELS = {
  pendiente: { label: "Pendiente", color: "#d97706", bg: "#fef3c7" },
  en_revision: { label: "En Revisión", color: "#0284c7", bg: "#e0f2fe" },
  atendido: { label: "Atendido / Resuelto", color: "#16a34a", bg: "#dcfce7" },
  descartado: { label: "Descartado", color: "#64748b", bg: "#f1f5f9" },
};

export default function SuggestionBoxModal({
  visible,
  onClose,
  onSubmit,
  suggestions = [],
  currentUser = null,
  isDark = false,
  initialTab = "nuevo",
  isComfortText: propComfort
}) {
  // Soporta el modo texto cómodo ya sea por prop directa o desde el contexto global
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  const [activeTab, setActiveTab] = useState(initialTab); // "nuevo" | "mis_envios"
  const [tipo, setTipo] = useState("mejora");
  const [titulo, setTitulo] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [nombre, setNombre] = useState(currentUser?.nombre || "");
  const [email, setEmail] = useState(currentUser?.email || "");
  const [anonimo, setAnonimo] = useState(false);
  const [capturaUrl, setCapturaUrl] = useState(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [error, setError] = useState("");
  const [loadingList, setLoadingList] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);
  const [localTicketIds, setLocalTicketIds] = useState([]);

  // Datos técnicos básicos del teléfono que solo se adjuntan cuando el tipo es "bug"
  const deviceDiagnostic = {
    appVersion: Constants?.expoConfig?.version || "1.0.0",
    os: `${Platform.OS} ${Platform.Version || ""}`.trim(),
    model: Platform.constants?.Model || Platform.constants?.Brand || (Platform.OS === "android" ? "Dispositivo Android" : "Dispositivo iOS"),
    screen: `${Math.round(Dimensions.get("window").width)}x${Math.round(Dimensions.get("window").height)}`
  };

  // Al abrir el modal cargamos los IDs guardados en el dispositivo para mostrar envíos anónimos previos
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY_TICKETS);
        if (stored) {
          setLocalTicketIds(JSON.parse(stored));
        }
      } catch (e) {
        console.log("Error leyendo tickets locales:", e);
      }
    })();
  }, [visible]);

  // Reiniciamos errores y recargamos nombre y correo del usuario actual cada vez que aparece el modal
  useEffect(() => {
    if (visible) {
      setActiveTab(initialTab || "nuevo");
      setSubmittedSuccess(false);
      setError("");
      if (currentUser) {
        setNombre(currentUser.nombre || "");
        setEmail(currentUser.email || "");
      }
    }
  }, [visible, initialTab, currentUser]);

  // Simulamos un breve refresco visual al abrir "Mis Envíos" para dar feedback al cambiar de pestaña
  const handleTabChange = (tabKey) => {
    setActiveTab(tabKey);
    if (tabKey === "mis_envios") {
      setLoadingList(true);
      setTimeout(() => setLoadingList(false), 250);
    }
  };

  // Juntamos los envíos propios por ID local del teléfono, userId o correo ingresado
  const mySuggestions = suggestions.filter((s) => {
    if (localTicketIds.includes(s.id)) return true;
    if (currentUser) {
      return (s.userId && s.userId === currentUser.id) ||
             (s.autorEmail && s.autorEmail.toLowerCase() === currentUser.email?.toLowerCase());
    }
    return email.trim() && s.autorEmail && s.autorEmail.toLowerCase() === email.trim().toLowerCase();
  });

  // Abre la galería con compresión media, valida el límite de peso (MAX_IMAGE_MB) y prepara la foto para Firestore
  const pickScreenshot = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permiso requerido", "Se requiere permiso para acceder a tus fotos.");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.45,
        base64: true,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        if (isAssetOverMaxSize(asset)) {
          Alert.alert("Archivo muy grande", `La imagen no puede superar los ${MAX_IMAGE_MB} MB.`);
          return;
        }
        const cloudUri = await assetToCloudDataUrl(asset);
        setCapturaUrl(cloudUri || asset.uri);
      }
    } catch (e) {
      Alert.alert("Error", "No se pudo seleccionar la imagen: " + e.message);
    }
  };

  // Valida los largos máximos, limpia la identidad si va anónimo y guarda el ID localmente antes de enviar
  const handleSubmit = async () => {
    if (!titulo.trim()) {
      setError("Por favor ingresa un asunto o título breve.");
      return;
    }
    if (titulo.length > 120) {
      setError("El título no puede superar los 120 caracteres.");
      return;
    }
    if (!mensaje.trim()) {
      setError("Por favor describe tu sugerencia o error con detalle.");
      return;
    }
    if (mensaje.length > 1500) {
      setError("El mensaje no puede superar los 1500 caracteres.");
      return;
    }

    setError("");

    // En envíos anónimos, la identidad NO viaja al servidor
    const authorName = anonimo ? "Vecino Anónimo" : (currentUser?.nombre || nombre.trim() || "Vecino de Valdivia");
    const authorEmail = anonimo ? null : (currentUser?.email || (email.trim() ? email.trim() : null));
    const userId = anonimo ? null : (currentUser?.id || null);

    const nowIso = new Date().toISOString();
    const payload = {
      tipo,
      titulo: titulo.trim(),
      mensaje: mensaje.trim(),
      autorNombre: authorName,
      autorEmail: authorEmail,
      anonimo,
      userId,
      capturaUrl: capturaUrl || null,
      diagnosticoDispositivo: tipo === "bug" ? deviceDiagnostic : null,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    // Registrar el ID localmente en el dispositivo para que el usuario pueda ver sus envíos anónimos
    const newId = "sug_" + Date.now();
    payload.id = newId;

    try {
      const nextLocal = [newId, ...localTicketIds];
      setLocalTicketIds(nextLocal);
      await AsyncStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(nextLocal));
    } catch (e) {
      console.log("Error guardando ID local:", e);
    }

    onSubmit(payload);
    setSubmittedSuccess(true);
  };

  // Limpia solo el borrador del formulario para que el usuario pueda mandar otro aporte seguido
  const handleReset = () => {
    setTitulo("");
    setMensaje("");
    setCapturaUrl(null);
    setSubmittedSuccess(false);
    setError("");
  };

  // Convierte una fecha ISO en tiempo relativo corto para las tarjetas del historial
  const formatRelativeTime = (isoString) => {
    if (!isoString) return "recientemente";
    const ts = new Date(isoString).getTime();
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return "hace unos segundos";
    if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
    return `hace ${Math.floor(diff / 86400)} d`;
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={[
            styles.modalBox,
            {
              backgroundColor: isDark ? "#1e222b" : "#ffffff",
              borderColor: isDark ? "#3b4252" : "#e5e7eb",
            },
          ]}
        >
          {/* CABECERA */}
          <View style={styles.headerRow}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
              <View style={[styles.iconWrap, { backgroundColor: isDark ? "#2e3440" : "#eff6ff" }]}>
                <FontAwesome5 name="paper-plane" size={17} color={isDark ? "#60a5fa" : colors.riverDeep} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: isDark ? "#ffffff" : "#202124" }]}>
                  Buzón de la App
                </Text>
                <Text style={[styles.modalSub, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
                  Sugerencias, bugs técnicos e ideas para ValdiviApp
                </Text>
              </View>
            </View>

            <Pressable
              style={[styles.closeBtn, { backgroundColor: isDark ? "#2e3440" : "#f1f3f4" }]}
              onPress={onClose}
              hitSlop={8}
            >
              <MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#5f6368"} />
            </Pressable>
          </View>

          {/* Aviso para que no se use este buzón en emergencias reales en curso */}
          <View style={[styles.noticeBox, { backgroundColor: isDark ? "#242526" : "#f8fafc", borderColor: isDark ? "#3b4252" : "#e2e8f0" }]}>
            <MaterialIcons name="info-outline" size={15} color={isDark ? "#93c5fd" : "#0284c7"} style={{ marginTop: 1 }} />
            <Text style={[styles.noticeText, { color: isDark ? "#cbd5e1" : "#475569" }]}>
              Para emergencias ciudadanas inmediatas (131, 132, 133) usa el botón <Text style={{ fontWeight: "700" }}>Reportar</Text>. Este buzón es exclusivamente para mejoras, bugs e ideas de la aplicación.
            </Text>
          </View>

          {/* BARRA DE PESTAÑAS */}
          <View style={[styles.tabBar, { backgroundColor: isDark ? "#242526" : "#f1f5f9" }]}>
            <Pressable
              style={[
                styles.tabBtn,
                activeTab === "nuevo" && {
                  backgroundColor: isDark ? "#2e3440" : "#ffffff",
                  shadowColor: "#000",
                  shadowOpacity: 0.08,
                  shadowRadius: 3,
                  elevation: 2,
                },
              ]}
              onPress={() => handleTabChange("nuevo")}
            >
              <MaterialIcons
                name="edit"
                size={16}
                color={activeTab === "nuevo" ? (isDark ? "#ffffff" : colors.riverDeep) : (isDark ? "#9ca3af" : "#64748b")}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  {
                    color: activeTab === "nuevo" ? (isDark ? "#ffffff" : colors.riverDeep) : (isDark ? "#9ca3af" : "#64748b"),
                    fontWeight: activeTab === "nuevo" ? "700" : "500",
                  },
                ]}
              >
                Nuevo Aporte
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.tabBtn,
                activeTab === "mis_envios" && {
                  backgroundColor: isDark ? "#2e3440" : "#ffffff",
                  shadowColor: "#000",
                  shadowOpacity: 0.08,
                  shadowRadius: 3,
                  elevation: 2,
                },
              ]}
              onPress={() => handleTabChange("mis_envios")}
            >
              <MaterialIcons
                name="inbox"
                size={16}
                color={activeTab === "mis_envios" ? (isDark ? "#ffffff" : colors.riverDeep) : (isDark ? "#9ca3af" : "#64748b")}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  {
                    color: activeTab === "mis_envios" ? (isDark ? "#ffffff" : colors.riverDeep) : (isDark ? "#9ca3af" : "#64748b"),
                    fontWeight: activeTab === "mis_envios" ? "700" : "500",
                  },
                ]}
              >
                Mis Envíos ({mySuggestions.length})
              </Text>
            </Pressable>
          </View>

          {/* CONTENIDO PESTAÑA: NUEVO */}
          {activeTab === "nuevo" && (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 10 }}>
              {submittedSuccess ? (
                <View style={[styles.successCard, { backgroundColor: isDark ? "#1e3a2f" : "#ecfdf5", borderColor: isDark ? "#065f46" : "#a7f3d0" }]}>
                  <View style={styles.successIconCircle}>
                    <MaterialIcons name="check" size={32} color="#10b981" />
                  </View>
                  <Text style={[styles.successTitle, { color: isDark ? "#ffffff" : "#065f46" }]}>
                    ¡Mensaje recibido por el equipo!
                  </Text>
                  <Text style={[styles.successDesc, { color: isDark ? "#cbd5e1" : "#047857" }]}>
                    Tu aporte ha sido registrado en el Centro de Mando. Compromiso del equipo: <Text style={{ fontWeight: "700" }}>primera respuesta en 48 h hábiles</Text>. Puedes seguir el estado en tiempo real en la pestaña "Mis Envíos".
                  </Text>
                  <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
                    <Button
                      title="Enviar otro"
                      variant="ghost"
                      small
                      onPress={handleReset}
                    />
                    <Button
                      title="Ver mis envíos"
                      small
                      onPress={() => { setSubmittedSuccess(false); handleTabChange("mis_envios"); }}
                    />
                  </View>
                </View>
              ) : (
                <>
                  {/* SELECTOR DE TIPO */}
                  <Text style={[styles.fieldLabel, { color: isDark ? "#ffffff" : "#202124" }]}>
                    ¿Qué deseas comunicarnos?
                  </Text>
                  <View style={styles.typesGrid}>
                    {SUGGESTION_TYPES.map((t) => {
                      const isSelected = tipo === t.key;
                      return (
                        <Pressable
                          key={t.key}
                          style={[
                            styles.typeChip,
                            {
                              backgroundColor: isSelected
                                ? (isDark ? "#2e3440" : t.bg)
                                : (isDark ? "#242526" : "#f8fafc"),
                              borderColor: isSelected ? t.color : (isDark ? "#3b4252" : "#e2e8f0"),
                              borderWidth: isSelected ? 1.5 : 1,
                            },
                          ]}
                          onPress={() => setTipo(t.key)}
                        >
                          <FontAwesome5 name={t.icon} size={12} color={t.color} />
                          <Text
                            style={[
                              styles.typeChipText,
                              {
                                color: isSelected
                                  ? (isDark ? "#ffffff" : t.color)
                                  : (isDark ? "#cbd5e1" : "#475569"),
                                fontWeight: isSelected ? "700" : "500",
                              },
                            ]}
                          >
                            {t.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Si el usuario reporta un bug mostramos de forma transparente qué datos del equipo se adjuntan */}
                  {tipo === "bug" && (
                    <View style={[styles.diagBox, { backgroundColor: isDark ? "#2c2419" : "#fff7ed", borderColor: isDark ? "#7c2d12" : "#fdba74" }]}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 }}>
                        <FontAwesome5 name="microchip" size={13} color="#ea580c" />
                        <Text style={{ fontSize: 12, fontWeight: "700", color: isDark ? "#fdba74" : "#9a3412" }}>
                          Diagnóstico Técnico Adjunto (Transparencia de Datos)
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11, color: isDark ? "#fed7aa" : "#7c2d12", lineHeight: 15 }}>
                        Para facilitar la solución rápida del fallo, se adjuntarán automáticamente los siguientes datos no identificatorios:
                      </Text>
                      <View style={{ marginTop: 5, padding: 6, backgroundColor: isDark ? "#1f1812" : "#ffedd5", borderRadius: 6 }}>
                        <Text style={{ fontSize: 11, color: isDark ? "#fed7aa" : "#9a3412", fontWeight: "600" }}>
                          • Versión App: v{deviceDiagnostic.appVersion}
                          {"\n"}• Sistema Operativo: {deviceDiagnostic.os}
                          {"\n"}• Modelo del Dispositivo: {deviceDiagnostic.model}
                          {"\n"}• Resolución de Pantalla: {deviceDiagnostic.screen}
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* ASUNTO / TÍTULO */}
                  <Text style={[styles.fieldLabel, { color: isDark ? "#ffffff" : "#202124", marginTop: 14 }]}>
                    Asunto o Título breve (máx. 120 car.):
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: isDark ? "#242526" : "#f9fafb",
                        borderColor: isDark ? "#3b4252" : "#d1d5db",
                        color: isDark ? "#ffffff" : "#202124",
                      },
                    ]}
                    maxLength={120}
                    placeholder={
                      tipo === "bug"
                        ? "Ej: La foto no carga en la pantalla de reporte"
                        : tipo === "mejora"
                        ? "Ej: Indicar qué calles tienen ciclovía activa"
                        : tipo === "implementar"
                        ? "Ej: Notificaciones personalizadas por sector o barrio"
                        : tipo === "felicitacion"
                        ? "Ej: Gran trabajo con la red de grifos en tiempo real"
                        : "Ej: Consulta técnica o propuesta para la app"
                    }
                    placeholderTextColor={isDark ? "#9ca3af" : "#9ca3af"}
                    value={titulo}
                    onChangeText={setTitulo}
                  />

                  {/* DETALLE / MENSAJE */}
                  <Text style={[styles.fieldLabel, { color: isDark ? "#ffffff" : "#202124", marginTop: 14 }]}>
                    Mensaje detallado (máx. 1500 car.):
                  </Text>
                  <TextInput
                    style={[
                      styles.textarea,
                      {
                        backgroundColor: isDark ? "#242526" : "#f9fafb",
                        borderColor: isDark ? "#3b4252" : "#d1d5db",
                        color: isDark ? "#ffffff" : "#202124",
                      },
                    ]}
                    maxLength={1500}
                    placeholder="Describe tu sugerencia, cómo reproducir el error o cómo te gustaría que funcionara la función..."
                    placeholderTextColor={isDark ? "#9ca3af" : "#9ca3af"}
                    multiline
                    numberOfLines={4}
                    value={mensaje}
                    onChangeText={setMensaje}
                  />

                  {/* CAPTURA OPCIONAL CON AVISO DE PRIVACIDAD */}
                  <View style={{ marginTop: 12 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <Text style={[styles.fieldLabel, { color: isDark ? "#ffffff" : "#202124", marginBottom: 0 }]}>
                        Captura de pantalla (opcional):
                      </Text>
                      {capturaUrl ? (
                        <Pressable onPress={() => setCapturaUrl(null)} hitSlop={6}>
                          <Text style={{ fontSize: 11.5, color: "#ef4444", fontWeight: "600" }}>Quitar foto</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {/* Aviso antes de adjuntar para que el usuario no suba capturas con datos privados */}
                    <Text style={{ fontSize: 11, color: isDark ? "#fca5a5" : "#b91c1c", marginBottom: 6, lineHeight: 14 }}>
                      ⚠️ Advertencia de privacidad: Asegúrate de que la captura no contenga contraseñas, chats privados, números telefónicos ni datos sensibles personales.
                    </Text>

                    {capturaUrl ? (
                      <View style={{ position: "relative", borderRadius: 10, overflow: "hidden", borderWidth: 1, borderColor: isDark ? "#3b4252" : "#d1d5db" }}>
                        <Image source={{ uri: capturaUrl }} style={{ width: "100%", height: 130 }} resizeMode="cover" />
                        <Pressable
                          style={styles.removeImageBtn}
                          onPress={() => setCapturaUrl(null)}
                        >
                          <MaterialIcons name="close" size={16} color="#ffffff" />
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        style={[styles.attachBtn, { backgroundColor: isDark ? "#242526" : "#f1f5f9", borderColor: isDark ? "#3b4252" : "#cbd5e1" }]}
                        onPress={pickScreenshot}
                      >
                        <MaterialIcons name="add-a-photo" size={18} color={isDark ? "#60a5fa" : colors.riverDeep} />
                        <Text style={{ fontSize: 12.5, fontWeight: "600", color: isDark ? "#cbd5e1" : "#475569" }}>
                          Adjuntar captura o imagen
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  {/* Selector entre envío firmado o anónimo, en anónimo solo queda una clave local en el teléfono */}
                  <View style={[styles.senderBox, { backgroundColor: isDark ? "#242526" : "#f1f5f9", borderColor: isDark ? "#3b4252" : "#e2e8f0" }]}>
                    {currentUser ? (
                      <View>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={[styles.senderLabel, { color: isDark ? "#ffffff" : "#202124" }]}>
                              {anonimo ? "🛡️ Remitente 100% Anónimo" : `Enviando firmado como: ${currentUser.nombre}`}
                            </Text>
                            <Text style={{ fontSize: 11, color: isDark ? "#cbd5e1" : "#64748b", marginTop: 2 }}>
                              {anonimo
                                ? "No se almacena ningún vínculo con tu cuenta en el servidor. Tu dispositivo guarda una clave local para consultar respuestas. Si desinstalas la app o cambias de teléfono, perderás el acceso a este ticket."
                                : currentUser.email}
                            </Text>
                          </View>
                          <Pressable
                            style={[
                              styles.anonimoBtn,
                              { backgroundColor: anonimo ? (isDark ? "#0284c7" : colors.riverDeep) : (isDark ? "#2e3440" : "#e2e8f0") },
                            ]}
                            onPress={() => setAnonimo(!anonimo)}
                          >
                            <Text style={{ fontSize: 11, fontWeight: "700", color: anonimo ? "#ffffff" : (isDark ? "#cbd5e1" : "#475569") }}>
                              {anonimo ? "✓ Modo Anónimo" : "Hacer Anónimo"}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View>
                        <Text style={[styles.senderLabel, { color: isDark ? "#ffffff" : "#202124", marginBottom: 6 }]}>
                          Datos de contacto (opcional):
                        </Text>
                        <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
                          <TextInput
                            style={[
                              styles.smallInput,
                              {
                                backgroundColor: isDark ? "#1e222b" : "#ffffff",
                                borderColor: isDark ? "#3b4252" : "#d1d5db",
                                color: isDark ? "#ffffff" : "#202124",
                              },
                            ]}
                            placeholder="Nombre (opcional)"
                            placeholderTextColor={isDark ? "#9ca3af" : "#9ca3af"}
                            value={nombre}
                            onChangeText={setNombre}
                          />
                          <TextInput
                            style={[
                              styles.smallInput,
                              {
                                backgroundColor: isDark ? "#1e222b" : "#ffffff",
                                borderColor: isDark ? "#3b4252" : "#d1d5db",
                                color: isDark ? "#ffffff" : "#202124",
                              },
                            ]}
                            placeholder="Correo (opcional)"
                            placeholderTextColor={isDark ? "#9ca3af" : "#9ca3af"}
                            value={email}
                            onChangeText={setEmail}
                            keyboardType="email-address"
                            autoCapitalize="none"
                          />
                        </View>
                        <Pressable
                          style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                          onPress={() => setAnonimo(!anonimo)}
                        >
                          <MaterialIcons
                            name={anonimo ? "check-box" : "check-box-outline-blank"}
                            size={18}
                            color={anonimo ? colors.riverDeep : (isDark ? "#9ca3af" : "#64748b")}
                          />
                          <Text style={{ fontSize: 11.5, color: isDark ? "#cbd5e1" : "#475569" }}>
                            Prefiero enviar este aporte de forma 100% anónima
                          </Text>
                        </Pressable>
                      </View>
                    )}
                  </View>

                  {/* MENSAJE DE ERROR */}
                  {error ? (
                    <Text style={styles.errorText}>
                      ⚠️ {error}
                    </Text>
                  ) : null}

                  {/* BOTÓN ENVIAR */}
                  <View style={{ marginTop: 16 }}>
                    <Button
                      title="Enviar Aporte al Equipo"
                      icon="send"
                      onPress={handleSubmit}
                    />
                  </View>
                </>
              )}
            </ScrollView>
          )}

          {/* CONTENIDO PESTAÑA: MIS ENVÍOS */}
          {activeTab === "mis_envios" && (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 10 }}>
              {loadingList ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="small" color={isDark ? "#60a5fa" : colors.riverDeep} />
                  <Text style={[styles.loadingText, { color: isDark ? "#cbd5e1" : "#64748b" }]}>
                    Sincronizando estado de tus envíos...
                  </Text>
                </View>
              ) : mySuggestions.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <View style={[styles.emptyIconCircle, { backgroundColor: isDark ? "#242526" : "#f1f5f9" }]}>
                    <FontAwesome5 name="paper-plane" size={30} color={isDark ? "#60a5fa" : "#0284c7"} />
                  </View>
                  <Text style={[styles.emptyTitle, { color: isDark ? "#ffffff" : "#202124" }]}>
                    Aún no tienes envíos registrados
                  </Text>
                  <Text style={[styles.emptyDesc, { color: isDark ? "#cbd5e1" : "#64748b" }]}>
                    Tus ideas, avisos de bugs y sugerencias ayudan a construir una mejor ValdiviApp. Cuando envíes un aporte, podrás seguir aquí su estado y leer la respuesta del equipo.
                  </Text>
                  <View style={{ marginTop: 14 }}>
                    <Button
                      title="Escribir una sugerencia o bug"
                      icon="edit"
                      small
                      onPress={() => handleTabChange("nuevo")}
                    />
                  </View>
                </View>
              ) : (
                <View style={{ gap: 12 }}>
                  {mySuggestions.map((item) => {
                    const typeObj = SUGGESTION_TYPES.find((t) => t.key === item.tipo) || SUGGESTION_TYPES[4];
                    const estadoObj = ESTADO_LABELS[item.estado] || ESTADO_LABELS.pendiente;
                    const isPending = item.estado === "pendiente";
                    const isReview = item.estado === "en_revision";
                    const isDismissed = item.estado === "descartado";

                    return (
                      <View
                        key={item.id}
                        style={[
                          styles.historyCard,
                          {
                            backgroundColor: isDark ? "#242526" : "#f8fafc",
                            borderColor: isDark ? "#3b4252" : "#e2e8f0",
                          },
                        ]}
                      >
                        {/* BADGES TIPO Y ESTADO */}
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                          <View style={[styles.badgePill, { backgroundColor: isDark ? "#2e3440" : typeObj.bg, borderColor: typeObj.color }]}>
                            <FontAwesome5 name={typeObj.icon} size={11} color={typeObj.color} />
                            <Text style={[styles.badgePillText, { color: typeObj.color }]}>
                              {typeObj.label}
                            </Text>
                          </View>

                          <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                            {item.anonimo ? (
                              <View style={[styles.badgePill, { backgroundColor: isDark ? "#2e3440" : "#f1f5f9", borderColor: "#94a3b8" }]}>
                                <Text style={{ fontSize: 10, color: isDark ? "#94a3b8" : "#64748b", fontWeight: "600" }}>
                                  Anónimo
                                </Text>
                              </View>
                            ) : null}
                            <View style={[styles.badgePill, { backgroundColor: isDark ? "#2e3440" : estadoObj.bg, borderColor: estadoObj.color }]}>
                              <Text style={[styles.badgePillText, { color: estadoObj.color, fontWeight: "700" }]}>
                                {estadoObj.label}
                              </Text>
                            </View>
                          </View>
                        </View>

                        <Text style={[styles.historyTitle, { color: isDark ? "#ffffff" : "#202124" }]}>
                          {item.titulo}
                        </Text>
                        <Text style={[styles.historyDesc, { color: isDark ? "#cbd5e1" : "#475569" }]}>
                          {item.mensaje}
                        </Text>

                        {/* CAPTURA ADJUNTA PREVIEW */}
                        {item.capturaUrl ? (
                          <Pressable
                            style={{ marginTop: 8 }}
                            onPress={() => setPreviewImage(item.capturaUrl)}
                          >
                            <Image
                              source={{ uri: item.capturaUrl }}
                              style={{ width: "100%", height: 110, borderRadius: 8 }}
                              resizeMode="cover"
                            />
                            <Text style={{ fontSize: 10.5, color: isDark ? "#93c5fd" : "#0284c7", marginTop: 2 }}>
                              🔍 Toca para ampliar captura adjunta
                            </Text>
                          </Pressable>
                        ) : null}

                        {/* Compromiso de respuesta de 48 h hábiles y fechas del último movimiento del ticket */}
                        <View style={[styles.slaBox, { backgroundColor: isDark ? "#2e3440" : "#f1f5f9" }]}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                            <MaterialIcons name="schedule" size={13} color={isDark ? "#93c5fd" : "#0284c7"} />
                            <Text style={{ fontSize: 11, fontWeight: "700", color: isDark ? "#ffffff" : "#1e293b" }}>
                              {isPending
                                ? "⏱️ Compromiso: Primera respuesta en 48 h hábiles"
                                : isReview
                                ? "🔍 En revisión activa por el equipo técnico"
                                : isDismissed
                                ? "ℹ️ Ticket cerrado y archivado"
                                : "✅ Ticket atendido y resuelto"}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 10.5, color: isDark ? "#9ca3af" : "#64748b", marginTop: 2 }}>
                            Enviado: {item.createdAt ? formatRelativeTime(item.createdAt) : (item.fecha || "Recientemente")} • Última actualización: {formatRelativeTime(item.updatedAt || item.createdAt)}
                          </Text>
                        </View>

                        {/* MOTIVO DE DESCARTE (SI APLICA) */}
                        {isDismissed && item.motivoDescarte ? (
                          <View style={[styles.dismissBox, { backgroundColor: isDark ? "#2e2525" : "#fef2f2", borderColor: isDark ? "#7f1d1d" : "#fecaca" }]}>
                            <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#ef4444" }}>
                              Motivo del descarte:
                            </Text>
                            <Text style={{ fontSize: 12, color: isDark ? "#fca5a5" : "#b91c1c", marginTop: 2 }}>
                              {item.motivoDescarte}
                            </Text>
                          </View>
                        ) : null}

                        {/* RESPUESTA DEL ADMINISTRADOR */}
                        {item.respuestaAdmin ? (
                          <View style={[styles.replyBox, { backgroundColor: isDark ? "#142e1d" : "#f0fdf4", borderColor: isDark ? "#065f46" : "#86efac" }]}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 3 }}>
                              <MaterialIcons name="forum" size={15} color="#16a34a" />
                              <Text style={{ fontSize: 12, fontWeight: "700", color: "#16a34a" }}>
                                Respuesta de la Administración ({item.respondedBy || "Equipo ValdiviApp"}):
                              </Text>
                            </View>
                            <Text style={{ fontSize: 12.5, color: isDark ? "#e2e8f0" : "#14532d", lineHeight: 18 }}>
                              {item.respuestaAdmin}
                            </Text>
                            {item.respondedAt ? (
                              <Text style={{ fontSize: 10, color: isDark ? "#86efac" : "#15803d", marginTop: 4 }}>
                                Respondido: {formatRelativeTime(item.respondedAt)}
                              </Text>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          )}

        </View>
      </KeyboardAvoidingView>

      {/* Vista ampliada al tocar una captura adjunta dentro de "Mis Envíos" */}
      {previewImage && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPreviewImage(null)}>
          <Pressable style={styles.lightboxOverlay} onPress={() => setPreviewImage(null)}>
            <Image source={{ uri: previewImage }} style={styles.lightboxImage} resizeMode="contain" />
            <Pressable style={styles.lightboxCloseBtn} onPress={() => setPreviewImage(null)}>
              <MaterialIcons name="close" size={24} color="#ffffff" />
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  modalBox: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "92%",
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    elevation: 8,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    display: "flex",
    flexDirection: "column",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  modalSub: {
    fontSize: 11.5,
    marginTop: 1,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
  },
  noticeBox: {
    flexDirection: "row",
    gap: 6,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  noticeText: {
    fontSize: 11,
    flex: 1,
    lineHeight: 15,
  },
  tabBar: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 9,
    gap: 6,
  },
  tabBtnText: {
    fontSize: 12.5,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: "700",
    marginBottom: 6,
  },
  typesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  typeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 20,
  },
  typeChipText: {
    fontSize: 11.5,
  },
  diagBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  textarea: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    minHeight: 80,
    textAlignVertical: "top",
  },
  attachBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "dashed",
  },
  removeImageBtn: {
    position: "absolute",
    top: 6,
    right: 6,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 14,
    padding: 4,
  },
  senderBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginTop: 14,
  },
  senderLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  anonimoBtn: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 14,
  },
  smallInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
  },
  errorText: {
    color: "#ef4444",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 8,
  },
  successCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    textAlign: "center",
    marginVertical: 15,
  },
  successIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(16, 185, 129, 0.15)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  successTitle: {
    fontSize: 17,
    fontWeight: "800",
    marginBottom: 6,
  },
  successDesc: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  loadingContainer: {
    paddingVertical: 40,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    fontSize: 12.5,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 36,
    paddingHorizontal: 20,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 6,
  },
  emptyDesc: {
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 6,
  },
  historyCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
  },
  badgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  historyTitle: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 3,
  },
  historyDesc: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  slaBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: 8,
  },
  dismissBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  replyBox: {
    marginTop: 8,
    padding: 9,
    borderRadius: 9,
    borderWidth: 1,
  },
  lightboxOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.88)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  lightboxImage: {
    width: "100%",
    height: "80%",
  },
  lightboxCloseBtn: {
    position: "absolute",
    top: 40,
    right: 20,
    backgroundColor: "rgba(255,255,255,0.2)",
    padding: 8,
    borderRadius: 20,
  },
});
