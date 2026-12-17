/**
 * Pequeño helper para dar respuesta táctil (vibración suave) al tocar botones y acciones.
 * Usa expo-haptics si está disponible y cae en Vibration nativo en Android si falla.
 */
import { Vibration, Platform } from "react-native";

// Cargamos expo-haptics con require protegido para que no se caiga en entornos donde no esté enlazado
let ExpoHaptics = null;
try {
  ExpoHaptics = require("expo-haptics");
} catch (e) {}

// Vibración corta para botones normales y toques de navegación
export function triggerLight() {
  try {
    if (ExpoHaptics && ExpoHaptics.impactAsync) {
      ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light).catch(() => {
        if (Platform.OS === "android") Vibration.vibrate(10);
      });
      return;
    }
  } catch (e) {}
  try {
    if (Platform.OS === "android") Vibration.vibrate(10);
  } catch (e) {}
}

// Vibración un poco más notoria para confirmaciones o acciones de alerta
export function triggerMedium() {
  try {
    if (ExpoHaptics && ExpoHaptics.impactAsync) {
      ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium).catch(() => {
        if (Platform.OS === "android") Vibration.vibrate(18);
      });
      return;
    }
  } catch (e) {}
  try {
    if (Platform.OS === "android") Vibration.vibrate(18);
  } catch (e) {}
}
