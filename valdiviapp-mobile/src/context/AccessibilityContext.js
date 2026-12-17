/**
 * Contexto global de accesibilidad para activar o desactivar el modo Lectura Cómoda.
 * Expone el flag isComfortText y helpers para agrandar fuentes e interlineado en las pantallas.
 */
import React, { createContext, useContext } from "react";

export const AccessibilityContext = createContext({
  isComfortText: false,
  toggleComfortText: () => {},
});

export const useAccessibility = () => useContext(AccessibilityContext);

/**
 * Escala los tamaños de letra para el modo Lectura Cómoda (pensado para adultos mayores).
 * Sube más los textos chicos (alrededor de +25% a +35%) para que no queden difíciles de leer.
 */
export function scaleFont(size, isComfort) {
  if (!isComfort) return size;
  if (size <= 10.5) return 13.5;
  if (size <= 12) return 15;
  if (size <= 13.5) return 17;
  if (size <= 15) return 18.5;
  if (size <= 17) return 20.5;
  if (size <= 20) return 23;
  if (size <= 24) return 27;
  return Math.round(size * 1.25);
}

// Ajusta también el alto de línea en proporción para que las letras más grandes no se monten
export function scaleLineHeight(lh, isComfort) {
  if (!isComfort) return lh;
  return Math.round(lh * 1.32);
}
