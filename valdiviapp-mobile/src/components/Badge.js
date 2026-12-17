/**
 * Etiqueta tipo pill con un punto de color y texto corto para mostrar estados o categorías
 * (por ejemplo Validado, Pendiente o tipo de emergencia) en tarjetas y detalles.
 */
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useAccessibility } from "../context/AccessibilityContext";

export default function Badge({ label, fg, bg, isComfortText: propComfort }) {
  // Si la pantalla no pasa isComfortText por prop, lo leemos directo del contexto de accesibilidad
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);

  return (
    <View style={[styles.badge, { backgroundColor: bg }, isComfortText && styles.badgeComfort]}>
      <View style={[styles.dot, { backgroundColor: fg }, isComfortText && { width: 8, height: 8, borderRadius: 4 }]} />
      <Text style={[styles.text, { color: fg }, isComfortText && styles.textComfort]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 11,
    paddingVertical: 4.5,
    borderRadius: 999,
    alignSelf: "flex-start",
    gap: 6,
  },
  badgeComfort: {
    paddingHorizontal: 14,
    paddingVertical: 6.5,
    gap: 7,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  text: {
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: -0.1,
  },
  textComfort: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0,
  },
});
