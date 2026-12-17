/**
 * Botón reutilizable de la app con variantes visuales (primario, secundario, peligro, etc.).
 * Incluye respuesta táctil al presionarlo y agranda su altura y letra cuando está activo
 * el modo Lectura Cómoda para facilitar el toque.
 */
import React from "react";
import { Pressable, Text, StyleSheet } from "react-native";
import { triggerLight } from "../services/haptics";
import { colors } from "../theme";
import { useAccessibility } from "../context/AccessibilityContext";

export default function Button({ 
  title, 
  onPress, 
  variant = "primary", 
  small = false, 
  style, 
  disabled = false,
  isComfortText: propComfort,
}) {
  // Permite forzar el modo Lectura Cómoda por prop o heredarlo del contexto global
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);

  // Mapeo de variantes a estilos y color de texto para mantener consistencia en toda la interfaz
  const isSecondary = variant === "secondary" || variant === "outline";
  const isGhost = variant === "ghost";
  const isDangerOutline = variant === "dangerOutline";
  const isDanger = variant === "danger";
  const isFacebook = variant === "facebook";

  const variantStyle = isGhost
    ? styles.ghost
    : isSecondary
    ? styles.secondary
    : isDangerOutline
    ? styles.dangerOutline
    : isDanger
    ? styles.danger
    : isFacebook
    ? styles.facebook
    : styles.primary;

  const textColor = isGhost
    ? "#475569"
    : isSecondary
    ? "#1e293b"
    : isDangerOutline
    ? colors.danger
    : "#ffffff";

  // Bloqueamos el toque si está deshabilitado y damos vibración leve antes de ejecutar onPress
  const handlePress = (e) => {
    if (disabled) return;
    triggerLight();
    if (onPress) onPress(e);
  };

  return (
    <Pressable
      onPress={disabled ? undefined : handlePress}
      accessibilityRole="button"
      accessibilityLabel={typeof title === "string" ? title : undefined}
      style={({ pressed }) => [
        styles.base,
        variantStyle,
        small ? styles.small : styles.standard,
        isComfortText && (small ? styles.comfortSmall : styles.comfortStandard),
        pressed && !disabled && { opacity: 0.88, transform: [{ scale: 0.96 }] },
        disabled && { opacity: 0.5 },
        style,
      ]}
    >
      <Text 
        style={[
          styles.text, 
          { color: textColor }, 
          small && { fontSize: 13 },
          isComfortText && { fontSize: small ? 16 : 18.5, fontWeight: "800", letterSpacing: -0.1 },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0f172a",
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  standard: {
    minHeight: 48,
    paddingVertical: 13,
    paddingHorizontal: 22,
  },
  comfortStandard: {
    minHeight: 56,
    paddingVertical: 15,
    paddingHorizontal: 24,
  },
  small: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  comfortSmall: {
    minHeight: 48,
    paddingVertical: 11,
    paddingHorizontal: 18,
  },
  primary: {
    backgroundColor: "#0ea5e9",
    borderColor: "#0284c7",
  },
  secondary: {
    backgroundColor: "#f1f5f9",
    borderColor: "#e2e8f0",
    shadowOpacity: 0.02,
    elevation: 0,
  },
  ghost: {
    backgroundColor: "transparent",
    borderColor: "#e2e8f0",
    shadowOpacity: 0,
    elevation: 0,
  },
  dangerOutline: {
    backgroundColor: "#fef2f2",
    borderColor: "#fecaca",
    shadowOpacity: 0,
    elevation: 0,
  },
  danger: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  facebook: {
    backgroundColor: "#1877F2",
    borderColor: "#1877F2",
  },
  text: {
    fontSize: 14.5,
    fontWeight: "700",
    letterSpacing: -0.2,
    textAlign: "center",
  },
});
