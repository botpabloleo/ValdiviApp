/**
 * Paleta de colores, etiquetas y utilidades visuales compartidas en toda la app móvil.
 * Centraliza cómo se muestran los tipos de emergencia, estados de reportes/ayuda,
 * iniciales, fechas y alertas meteorológicas según el código del clima.
 */
export const lightColors = {
  ink: "#202124",
  riverDeep: "#1a73e8",
  river: "#4285f4",
  riverLight: "#e8f0fe",
  paper: "#f1f3f4",
  card: "#ffffff",
  line: "#dadce0",
  
  flood: "#1967d2", 
  floodBg: "#e8f0fe", 
  fire: "#d93025", 
  fireBg: "#fce8e6", 
  transit: "#f29900", 
  transitBg: "#fef7e0", 
  
  amber: "#f29900",
  amberBg: "#fef7e0",
  success: "#188038",
  successBg: "#e6f4ea",
  danger: "#d93025",
  dangerBg: "#fce8e6",
  
  textSecondary: "#5f6368",
  textMuted: "#80868b",
};

export const darkColors = {
  ink: "#f1f3f4",
  riverDeep: "#60a5fa",
  river: "#3b82f6",
  riverLight: "#1e293b",
  paper: "#121212",
  card: "#1e1e1e",
  line: "#2e3440",
  
  flood: "#60a5fa", 
  floodBg: "#172554", 
  fire: "#f87171", 
  fireBg: "#450a0a", 
  transit: "#fbbf24", 
  transitBg: "#451a03", 
  
  amber: "#fbbf24",
  amberBg: "#451a03",
  success: "#34d399",
  successBg: "#064e3b",
  danger: "#f87171",
  dangerBg: "#450a0a",
  
  textSecondary: "#9ca3af",
  textMuted: "#6b7280",
};

export const colors = { ...lightColors };

// Mantenemos colors apuntando a lightColors para evitar que los StyleSheet estáticos queden desfasados
export function setGlobalTheme(isDark) {
  Object.assign(colors, lightColors);
}


// Etiquetas y colores según el tipo de emergencia reportada (inundación, incendio, tránsito u otro)
export function tipoLabel(t) {
  if (t === "inundacion") return "Inundación";
  if (t === "incendio") return "Incendio";
  if (t === "otro") return "Otro";
  return "Tránsito";
}
export function tipoColor(t) {
  if (t === "inundacion") return colors.flood;
  if (t === "incendio") return colors.fire;
  if (t === "otro") return "#9334e6"; // Morado para categoría Otro
  return colors.transit;
}
export function tipoBg(t) {
  if (t === "inundacion") return colors.floodBg;
  if (t === "incendio") return colors.fireBg;
  if (t === "otro") return "#f3e8fd";
  return colors.transitBg;
}
// Textos y pares de color (texto y fondo) para el estado de reportes y campañas de ayuda
export function estadoLabel(e) {
  if (e === "validado") return "Validado";
  if (e === "rechazado") return "Rechazado";
  if (e === "cubierta") return "Cubierta";
  if (e === "en proceso") return "En proceso";
  if (e === "abierta") return "Abierta";
  return "Pendiente";
}
export function estadoColors(e) {
  if (e === "validado" || e === "cubierta") return { fg: colors.success, bg: colors.successBg };
  if (e === "rechazado") return { fg: colors.danger, bg: colors.dangerBg };
  if (e === "en proceso") return { fg: colors.amber, bg: colors.amberBg };
  return { fg: colors.textSecondary, bg: colors.paper };
}
// Colores de los chips de categoría en la sección de eventos comunitarios
export function catColor(c) {
  if (c === "Emergencias") return { fg: colors.fire, bg: colors.fireBg };
  if (c === "Salud") return { fg: colors.success, bg: colors.successBg };
  if (c === "Deportes") return { fg: colors.riverDeep, bg: colors.riverLight };
  if (c === "Cultura") return { fg: "#9334e6", bg: "#f3e8fd" };
  return { fg: colors.textSecondary, bg: colors.paper };
}
// Convierte una fecha ISO (YYYY-MM-DD) a formato corto legible en español (ej. 15 dic 2026)
export function formatFecha(iso) {
  const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const p = String(iso).split("-");
  if (p.length !== 3) return iso;
  return `${parseInt(p[2], 10)} ${meses[parseInt(p[1], 10) - 1]} ${p[0]}`;
}
// Saca hasta dos iniciales del nombre para mostrar en avatares cuando no hay foto
export function initials(name) {
  const parts = (name || "?").trim().split(/\s+/);
  return ((parts[0] || "?")[0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}

// Traduce los códigos meteorológicos WMO (que devuelve Open-Meteo) a ícono y descripción en español
export function weatherInfo(code) {
  const m = {
    0: ["☀️", "Despejado"], 1: ["🌤️", "Mayormente despejado"], 2: ["⛅", "Parcialmente nublado"], 3: ["☁️", "Nublado"],
    45: ["🌫️", "Niebla"], 48: ["🌫️", "Niebla escarchada"],
    51: ["🌧️", "Llovizna leve"], 53: ["🌧️", "Llovizna"], 55: ["🌧️", "Llovizna intensa"],
    56: ["🌧️", "Llovizna helada"], 57: ["🌧️", "Llovizna helada intensa"],
    61: ["🌧️", "Lluvia leve"], 63: ["🌧️", "Lluvia moderada"], 65: ["🌧️", "Lluvia intensa"],
    66: ["🌧️", "Lluvia helada"], 67: ["🌧️", "Lluvia helada intensa"],
    71: ["🌨️", "Nieve leve"], 73: ["🌨️", "Nieve moderada"], 75: ["❄️", "Nieve intensa"], 77: ["❄️", "Granizo fino"],
    80: ["🌧️", "Chubascos leves"], 81: ["🌧️", "Chubascos moderados"], 82: ["⛈️", "Chubascos violentos"],
    85: ["🌨️", "Chubascos de nieve"], 86: ["❄️", "Chubascos de nieve intensos"],
    95: ["⛈️", "Tormenta eléctrica"], 96: ["⛈️", "Tormenta con granizo"], 99: ["⛈️", "Tormenta con granizo intensa"],
  };
  return m[code] || ["❓", "Sin datos"];
}
// Genera avisos preventivos para Valdivia cuando hay lluvia intensa, niebla, heladas o viento fuerte
export function weatherAlerts(w) {
  const alerts = [];
  if (!w) return alerts;
  if ([65, 66, 67, 82, 95, 96, 99].includes(w.code) || w.precip >= 7.6) {
    alerts.push({ icon: "⚠️", text: "Lluvia intensa — riesgo de anegamiento." });
  }
  if ([45, 48].includes(w.code)) alerts.push({ icon: "🌫️", text: "Niebla — visibilidad reducida." });
  if (w.temp >= 28) alerts.push({ icon: "🔥", text: "Calor — hidrátate." });
  if (w.temp <= 2) alerts.push({ icon: "❄️", text: "Heladas — abriga a niños." });
  if (w.wind >= 50) alerts.push({ icon: "💨", text: "Viento fuerte." });
  return alerts;
}