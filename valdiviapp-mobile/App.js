/*
 * Punto de entrada principal de ValdiviApp móvil. Acá centralizamos la sesión del usuario,
 * la sincronización con el store compartido, las reglas de negocio de reportes, ayuda y eventos,
 * y la navegación entre pestañas según el rol (ciudadano o administrador).
 */
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View, Text, Pressable, StyleSheet, ScrollView, StatusBar,
  Platform, ToastAndroid, Alert, Modal, TextInput, Image, LogBox, Switch, AppState,
} from "react-native";
import * as Updates from "expo-updates";
import { FontAwesome5, MaterialIcons } from "@expo/vector-icons";
import * as ImagePicker from 'expo-image-picker';
import { CloudPhotoResizer, assetToCloudDataUrl, isAssetOverMaxSize, MAX_IMAGE_MB } from './src/services/cloudPhoto';
import { getDistanceMeters } from './src/services/location';
import { triggerLight, triggerMedium } from './src/services/haptics';
import { colors, initials, setGlobalTheme } from "./src/theme";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { loadState, saveState, subscribeToState, loadSession, saveSession, isEventExpired } from "./src/store";
import { auth } from "./src/firebase";
import { AccessibilityContext, scaleFont, scaleLineHeight } from "./src/context/AccessibilityContext";

// Silenciamos avisos nativos de módulos que no aplican en este build de Expo y Firebase
LogBox.ignoreLogs([
  "No native ExponentConstants module found",
  "No native ExpoFirebaseCore module found",
  "SafeAreaView has been deprecated",
]);

import AuthScreen from "./src/screens/AuthScreen";
import MapScreen from "./src/screens/MapScreen";
import ReportScreen from "./src/screens/ReportScreen";
import AidScreen from "./src/screens/AidScreen";
import EventsScreen from "./src/screens/EventsScreen";
import ValidateScreen from "./src/screens/ValidateScreen";
import ManageAidScreen from "./src/screens/ManageAidScreen";
import PublishEventScreen from "./src/screens/PublishEventScreen";
import UsersScreen from "./src/screens/UsersScreen";
import SuggestionBoxModal from "./src/screens/SuggestionBoxModal";
import Button from "./src/components/Button";

// Pestañas distintas para el menú inferior: los admins ven validación y gestión en vez de reportar
const CITIZEN_TABS = [
  { key: "mapa", icon: "map-marker-alt", label: "Mapa" },
  { key: "reportar", icon: "bullhorn", label: "Reportar" },
  { key: "ayuda", icon: "hands-helping", label: "Ayuda" },
  { key: "eventos", icon: "calendar-alt", label: "Eventos" },
];
const ADMIN_TABS = [
  { key: "mapa", icon: "map-marker-alt", label: "Mapa" },
  { key: "validar", icon: "bullhorn", label: "Reportes" },
  { key: "gestionar", icon: "box-open", label: "Ayuda" },
  { key: "publicar", icon: "calendar-alt", label: "Eventos" },
  { key: "usuarios", icon: "users", label: "Usuarios" },
];

// Feedback rápido multiplataforma: toast corto en Android y alerta nativa en iOS
function notify(msg) {
  if (Platform.OS === "android") ToastAndroid.show(msg, ToastAndroid.SHORT);
  else Alert.alert("Valdiviapp", msg);
}

function MainApp() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [tab, setTab] = useState("mapa");
  const [showMapSummary, setShowMapSummary] = useState(false);
  const [hasActiveMapSelection, setHasActiveMapSelection] = useState(false);
  const [showCitizenEvent, setShowCitizenEvent] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [acctVisible, setAcctVisible] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [showSuggestionModal, setShowSuggestionModal] = useState(false);
  const [suggestionModalTab, setSuggestionModalTab] = useState("nuevo");
  const [notifBadge, setNotifBadge] = useState(true);
  const [avatarError, setAvatarError] = useState(false);
  const prevNotifsRef = useRef([]);

  // Detectar respuestas de la administración al buzón y alertar al usuario
  useEffect(() => {
    if (!state?.notifications || !currentUser) return;
    const myNotifs = state.notifications.filter(
      n => n.targetUser === currentUser.id || (n.targetEmail && n.targetEmail.toLowerCase() === currentUser.email?.toLowerCase())
    );
    if (prevNotifsRef.current.length > 0) {
      const newItems = myNotifs.filter(n => !prevNotifsRef.current.some(p => p.id === n.id));
      const responseNotif = newItems.find(n => n.suggestionId || n.tipo === "buzon_respuesta" || (n.text && n.text.toLowerCase().includes("respondi")));
      if (responseNotif) {
        Alert.alert(
          "📬 Respuesta de la Administración",
          responseNotif.text,
          [
            {
              text: "Ver en Mis Envíos",
              onPress: () => {
                setSuggestionModalTab("mis_envios");
                setShowSuggestionModal(true);
              }
            },
            { text: "Entendido", style: "cancel" }
          ]
        );
      }
    }
    prevNotifsRef.current = myNotifs;
  }, [state?.notifications, currentUser]);
  const [showBomberoModal, setShowBomberoModal] = useState(false);
  const [bomberoForm, setBomberoForm] = useState({ rut: '', nombre: '', compania: '', cargo: '', foto: null });
  const [mapFocus, setMapFocus] = useState(null);
  const [isDark, setIsDark] = useState(false);
  const [isComfortText, setIsComfortText] = useState(false);

  // En builds de producción revisamos actualizaciones OTA al abrir la app o volver de segundo plano
  useEffect(() => {
    async function syncOtaUpdate() {
      try {
        if (__DEV__ || !Updates.isEnabled) return;
        const update = await Updates.checkForUpdateAsync();
        if (update.isAvailable) {
          await Updates.fetchUpdateAsync();
          await Updates.reloadAsync();
        }
      } catch (e) {}
    }
    syncOtaUpdate();
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") syncOtaUpdate();
    });
    return () => sub.remove();
  }, []);

  // Cargamos las preferencias visuales locales (tema oscuro y modo lectura cómoda para adulto mayor)
  useEffect(() => {
    AsyncStorage.getItem("@valdiviapp_theme_dark").then(val => {
      if (val === "true") {
        setIsDark(true);
        setGlobalTheme(true);
      }
    }).catch(() => {});

    AsyncStorage.getItem("@valdiviapp_comfort_text").then(val => {
      if (val === "true") {
        setIsComfortText(true);
      }
    }).catch(() => {});
  }, []);

  const toggleDarkMode = async () => {
    const next = !isDark;
    setIsDark(next);
    setGlobalTheme(next);
    try {
      await AsyncStorage.setItem("@valdiviapp_theme_dark", next ? "true" : "false");
    } catch(e) {}
  };

  const toggleComfortText = async () => {
    triggerLight();
    const next = !isComfortText;
    setIsComfortText(next);
    try {
      await AsyncStorage.setItem("@valdiviapp_comfort_text", next ? "true" : "false");
    } catch(e) {}
  };

  // Al montar la app cargamos el estado inicial, restauramos la sesión y nos suscribimos a cambios en vivo
  useEffect(() => {
    let unsub = () => {};
    (async () => {
      const s = await loadState();
      let activeState = s;
      const uid = await loadSession();
      if (uid) {
        const u = s.users.find((x) => x.id === uid);
        if (u) {
          const nowIso = new Date().toISOString();
          const uUpdated = { ...u, lastLogin: nowIso };
          setCurrentUser(uUpdated);
          const nextUsers = s.users.map((x) => (x.id === u.id ? { ...x, lastLogin: nowIso } : x));
          activeState = { ...s, users: nextUsers };
          AsyncStorage.setItem("valdiviapp-state", JSON.stringify(activeState)).catch(() => {});
        }
      }
      setState(activeState);
      unsub = subscribeToState((liveState) => {
        if (liveState) setState(liveState);
      });
    })();
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, []);

  // Sincronizar automáticamente estado de verificación de correo desde Firebase Auth
  useEffect(() => {
    try {
      const { onAuthStateChanged } = require("firebase/auth");
      const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
        if (fbUser && fbUser.email) {
          const cleanEmail = fbUser.email.toLowerCase();
          const isVer = Boolean(fbUser.emailVerified);
          setState((prev) => {
            if (!prev?.users) return prev;
            const target = prev.users.find((x) => x.email && x.email.toLowerCase() === cleanEmail);
            if (target && isVer && !target.emailVerified) {
              const nextUsers = prev.users.map((x) => (x.id === target.id ? { ...x, emailVerified: true } : x));
              const next = { ...prev, users: nextUsers };
              persist(next);
              return next;
            }
            return prev;
          });
        }
      });
      return () => {
        if (typeof unsubAuth === "function") unsubAuth();
      };
    } catch (e) {}
  }, []);

  // Sincronizar automáticamente foto de perfil desde Google / Firebase Auth
  useEffect(() => {
    if (!currentUser) return;
    setAvatarError(false);
    (async () => {
      let photo = currentUser.photoURL;
      // 1. Intentar desde Firebase Auth
      if (!photo && auth.currentUser?.photoURL) {
        photo = auth.currentUser.photoURL;
      }
      // 2. Intentar desde Google Play Services nativo
      if (!photo) {
        try {
          const { GoogleSignin } = require("@react-native-google-signin/google-signin");
          const gUser = await GoogleSignin.getCurrentUser();
          const p = gUser?.data?.user?.photo || gUser?.user?.photo;
          if (p) photo = p;
        } catch (e) {}
      }
      if (photo && photo !== currentUser.photoURL) {
        const updated = { ...currentUser, photoURL: photo };
        setCurrentUser(updated);
        setState((prev) => {
          if (!prev?.users) return prev;
          const newUsers = prev.users.map((u) =>
            u.id === updated.id || (u.email && u.email.toLowerCase() === updated.email?.toLowerCase())
              ? { ...u, photoURL: photo }
              : u
          );
          const next = { ...prev, users: newUsers };
          persist(next);
          return next;
        });
      }
    })();
  }, [currentUser?.id, currentUser?.photoURL]);

  // Actualizamos el estado en memoria de inmediato y delegamos el guardado persistente al store
  const persist = useCallback((next) => {
    setState(next);
    saveState(next);
  }, []);

  // Limpieza automática cada 60s de eventos cuya fecha/hora de término ya pasó
  useEffect(() => {
    const timer = setInterval(() => {
      setState((prev) => {
        if (!prev || !Array.isArray(prev.events) || prev.events.length === 0) return prev;
        const now = Date.now();
        if (!prev.events.some((ev) => isEventExpired(ev, now))) return prev;
        const activeEvents = prev.events.filter((ev) => !isEventExpired(ev, now));
        const next = { ...prev, events: activeEvents };
        saveState(next);
        return next;
      });
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  // Permisos efectivos: el rol admin o correos maestros habilitan gestión total, y cualquier cuenta aprobada puede operar
  const isAdmin = currentUser?.role === "admin" || (currentUser?.email && (process.env.EXPO_PUBLIC_ADMIN_EMAILS || 'admin@valdivia.cl').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(currentUser.email.toLowerCase()));
  const isApproved = !!currentUser && (currentUser.role === "admin" || currentUser.estado === "aprobado" || currentUser.estado === "validado");


  // Selección de foto de credencial TIB para bomberos, validando el límite de peso antes de procesarla
  async function pickBomberoFoto() {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.35,
      base64: true,
    });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      if (isAssetOverMaxSize(asset)) {
        Alert.alert("Archivo muy grande", `La credencial/foto no debe superar los ${MAX_IMAGE_MB} MB.`);
        return;
      }
      const cloudUri = await assetToCloudDataUrl(asset);
      setBomberoForm({ ...bomberoForm, foto: cloudUri });
    }
  }

  // Guarda la solicitud de validación de bombero y genera una notificación exclusiva para administradores
  function submitBomberoForm(payload) {
    const next = { 
        ...state, 
        bomberoReqs: [...state.bomberoReqs, { userId: currentUser.id, ...payload }],
        notifications: [{id: "n"+Date.now(), text: `Nueva solicitud de validación TIB de ${payload.nombre}.`, forAdmin: true}, ...state.notifications]
    };
    persist(next);
    setNotifBadge(true);
    notify("Solicitud enviada al administrador.");
    setShowBomberoModal(false); 
    setAcctVisible(false);
  }
  function requireLogin() {
    setShowAuth(true);
  }

  // Registra el último acceso, sincroniza el usuario en el estado compartido y dispara la bienvenida la primera vez
  async function handleLogin(u) {
    const nowIso = new Date().toISOString();
    const isEmailVer = auth.currentUser?.emailVerified ? true : Boolean(u.emailVerified);
    const updatedUser = { ...u, lastLogin: nowIso, emailVerified: isEmailVer };
    setCurrentUser(updatedUser);
    setNotifBadge(true);
    await saveSession(u.id);
    setShowAuth(false);
    setTab("mapa");

    const existingUsers = state?.users || [];
    const hasUser = existingUsers.some(x => x.id === u.id || (x.email && x.email.toLowerCase() === u.email?.toLowerCase()));
    const nextUsers = hasUser
      ? existingUsers.map(x => (x.id === u.id || (x.email && x.email.toLowerCase() === u.email?.toLowerCase())) ? { ...x, ...u, lastLogin: nowIso } : x)
      : [...existingUsers, updatedUser];

    // Notificación y alerta de bienvenida solo en el primer ingreso de esta cuenta
    const welcomeKey = "welcome_v1_" + (u.id || u.email);
    const existingNotifs = state?.notifications || [];
    const alreadyWelcomed = existingNotifs.some(n => n.id === welcomeKey);
    let nextNotifs = existingNotifs;
    if (!alreadyWelcomed) {
      const welcomeNotif = {
        id: welcomeKey,
        text: `🎉 ¡Bienvenido/a a Valdiviapp, ${u.nombre || "Ciudadano"}! Gracias por sumarte a nuestra red comunitaria. Ahora puedes reportar incidentes, colaborar y consultar el mapa en tiempo real.`,
        date: nowIso,
        targetUser: u.id,
        targetEmail: u.email,
      };
      nextNotifs = [welcomeNotif, ...existingNotifs];
      Alert.alert(
        `🎉 ¡Bienvenido/a a Valdiviapp!`,
        `Hola ${u.nombre || "vecino/a"}, tu cuenta ha sido vinculada exitosamente con rol Ciudadano.\n\nYa puedes reportar incidentes, revisar el mapa comunitario y recibir alertas en tiempo real.`,
        [{ text: "Explorar la app", style: "default" }]
      );
    }
    persist({ ...state, users: nextUsers, notifications: nextNotifs });
  }

  // Crea o actualiza la ficha del usuario en el estado global dejando rol ciudadano aprobado por defecto
  async function handleRegister(newUser) {
    const nowIso = new Date().toISOString();
    const userObj = {
      id: newUser.id || "u" + Date.now(),
      nombre: newUser.nombre || "Usuario",
      email: newUser.email,
      password: newUser.password || "",
      telefono: newUser.telefono || "",
      photoURL: newUser.photoURL || "",
      role: newUser.role || "ciudadano",
      estado: newUser.estado || "aprobado",
      emailVerified: Boolean(newUser.emailVerified),
      lastLogin: newUser.lastLogin || nowIso,
    };
    const next = { ...state, users: [...state.users.filter(u => u.email.toLowerCase() !== newUser.email.toLowerCase()), userObj] };
    persist(next);
  }

  // Acceso rápido con cuenta social simulada para pruebas cuando no se usa el flujo completo de Google
  async function handleSocialLogin(provider, demoEmail) {
    let u = state.users.find((x) => x.email.toLowerCase() === demoEmail);
    let next = state;
    if (!u) {
      u = { id: "u" + Date.now(), nombre: "Cuenta de " + provider, email: demoEmail, password: "", role: "ciudadano", estado: "aprobado" };
      next = { ...state, users: [...state.users, u] };
      persist(next);
    }
    setCurrentUser(u);
    setNotifBadge(true);
    await saveSession(u.id);
    setShowAuth(false);
    notify(`Sesión iniciada con ${provider} (simulado para el prototipo).`);
    setTab("mapa");
  }

  // Cierra sesión tanto en almacenamiento local como en Firebase Auth y Google Sign-In
  async function handleLogout() {
    setCurrentUser(null);
    await saveSession("");
    try {
      const { signOut } = require("firebase/auth");
      await signOut(auth);
    } catch (e) {}
    try {
      const { GoogleSignin } = require("@react-native-google-signin/google-signin");
      await GoogleSignin.signOut();
    } catch (e) {}
    setAcctVisible(false);
    setTab("mapa");
    notify("Has cerrado sesión.");
  }

  // Registra un aporte del buzón ciudadano con marca de tiempo y compromiso de respuesta de 15 minutos
  function addSuggestion(payload) {
    const id = "sug_" + Date.now();
    const now = new Date();
    const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const fechaStr = `${now.getDate()} ${meses[now.getMonth()]} ${now.getFullYear()} · ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const newSug = {
      id,
      ...payload,
      fecha: fechaStr,
      ts: Date.now(),
      createdTs: Date.now(),
      createdAt: now.toISOString(),
      updatedTs: Date.now(),
      updatedAt: now.toISOString(),
      slaTargetMinutes: 15,
      estado: "pendiente",
      respuestaAdmin: "",
      adminNota: "",
    };
    const next = {
      ...state,
      suggestions: [newSug, ...(state.suggestions || [])],
    };
    persist(next);
    notify("¡Aporte enviado! Tiempo estimado de respuesta: ~15 min.");
  }

  // Publica un reporte nuevo o lo agrupa con uno activo del mismo tipo a menos de 200 m para evitar duplicados
  function addReport(payload) {
    const isMaster = currentUser?.role === "admin" || (process.env.EXPO_PUBLIC_ADMIN_EMAILS || 'admin@valdivia.cl').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(currentUser?.email?.toLowerCase());
    // Cooldown de 30 minutos por usuario (administradores exentos para gestión y pruebas oficiales)
    if (currentUser && !isMaster) {
      const userReports = (state.reports || []).filter(r => r.userId === currentUser.id && r.ts);
      if (userReports.length > 0) {
        const lastTs = Math.max(...userReports.map(r => r.ts));
        const diff = Date.now() - lastTs;
        const COOLDOWN_MS = 30 * 60 * 1000;
        if (diff < COOLDOWN_MS) {
          const rem = Math.ceil((COOLDOWN_MS - diff) / 60000);
          notify(`Cooldown activo: espera ${rem} min para emitir otro reporte.`);
          return;
        }
      }
    }

    const isShadowbanned = isMaster ? false : !!(currentUser?.shadowbanned || currentUser?.isShadowbanned);
    const uid = currentUser?.id || auth?.currentUser?.uid || (isMaster ? "u_admin" : "u_anon");

    // Si ya hay un reporte activo del mismo tipo a menos de 200 m (últimas 3 h), agrupamos en vez de crear otro pin
    if (!isShadowbanned && payload.lat != null && payload.lng != null) {
      const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
      const DUPLICATE_RADIUS_METERS = 200;
      const now = Date.now();
      let closestDup = null;
      let closestDist = Infinity;

      for (const r of (state.reports || [])) {
        if (r.isShadowbanned) continue;
        if (r.estado !== "validado" && r.estado !== "pendiente") continue;
        if ((r.tipo || "").toLowerCase() !== (payload.tipo || "").toLowerCase()) continue;
        const rTs = typeof r.ts === "number" ? r.ts : new Date(r.ts || 0).getTime();
        if (!rTs || isNaN(rTs) || (now - rTs) >= THREE_HOURS_MS) continue;
        if (r.lat == null || r.lng == null) continue;

        const d = getDistanceMeters(r.lat, r.lng, payload.lat, payload.lng);
        if (d <= DUPLICATE_RADIUS_METERS && d < closestDist) {
          closestDup = r;
          closestDist = d;
        }
      }

      if (closestDup) {
        const next = {
          ...state,
          reports: (state.reports || []).map((r) => {
            if (r.id !== closestDup.id) return r;
            const prevLikes = r.likes || r.confirmaciones || [];
            const nextLikes = prevLikes.includes(uid) ? prevLikes : [...prevLikes, uid];
            const prevDislikes = r.dislikes || [];
            return {
              ...r,
              likes: nextLikes,
              confirmaciones: nextLikes,
              dislikes: prevDislikes.filter((x) => x !== uid),
              reportesAgrupados: (r.reportesAgrupados || 1) + 1,
              foto: r.foto || payload.foto || null,
              photoSource: r.foto ? r.photoSource : (payload.photoSource || null),
            };
          }),
        };
        persist(next);
        notify(`Reporte agrupado con aviso existente a ${closestDist} m. Sumamos tu confirmación.`);
        setMapFocus(closestDup.id);
        setTab("mapa");
        return;
      }
    }

    const id = "r" + Date.now();
    const newReport = { 
      id, 
      ...payload, 
      estado: "validado", 
      fecha: new Date().toISOString().split("T")[0], 
      ts: Date.now(), 
      userId: uid, 
      autorEmail: currentUser?.email || (isMaster ? "admin@valdivia.cl" : null),
      autorNombre: currentUser?.nombre || (isMaster ? "Administrador" : "Ciudadano"),
      isOfficial: isMaster,
      isShadowbanned,
      likes: [], 
      confirmaciones: [],
      dislikes: [] 
    };
    const next = { 
      ...state, 
      reports: [
        ...state.reports, 
        newReport
      ] 
    };
    persist(next);
    notify("Tu reporte ha sido publicado en el mapa.");
    setMapFocus({ lat: payload.lat, lng: payload.lng });
    setTab("mapa");
  }

  // Suma una confirmación ciudadana al reporte y quita un eventual dislike previo del mismo usuario
  function likeReport(id) {
    if (!currentUser) { notify("Debes iniciar sesión"); return; }
    const next = {
      ...state,
      reports: state.reports.map(r => {
        if (r.id === id) {
          const likes = r.likes || r.confirmaciones || [];
          const dislikes = r.dislikes || [];
          if (!likes.includes(currentUser.id)) {
            const nextLikes = [...likes, currentUser.id];
            return {
              ...r,
              likes: nextLikes,
              confirmaciones: nextLikes,
              dislikes: dislikes.filter(x => x !== currentUser.id)
            };
          }
        }
        return r;
      })
    };
    persist(next);
    notify("Has confirmado este reporte.");
  }

  // Permite votar un reporte ciudadano como falso, protegiendo las alertas oficiales emitidas por la central
  function dislikeReport(id) {
    if (!currentUser) { notify("Debes iniciar sesión"); return; }
    const targetReport = state.reports.find(r => r.id === id);
    if (targetReport && (targetReport.origen === "backoffice" || targetReport.isOfficial)) {
      notify("Las alertas oficiales emitidas por la central no admiten votación de falso.");
      return;
    }
    let autoDesmentido = false;
    const next = {
      ...state,
      reports: state.reports.map(r => {
        if (r.id === id) {
          const likes = r.likes || r.confirmaciones || [];
          const dislikes = r.dislikes || [];
          if (!dislikes.includes(currentUser.id)) {
            const nextDislikes = [...dislikes, currentUser.id];
            const nextLikes = likes.filter(x => x !== currentUser.id);
            let estado = r.estado;
            // Al llegar a 3 o más dislikes, el reporte se desmiente y se oculta del mapa
            if (nextDislikes.length >= 3) {
              estado = "desmentido";
              autoDesmentido = true;
            }
            return {
              ...r,
              dislikes: nextDislikes,
              likes: nextLikes,
              confirmaciones: nextLikes,
              estado
            };
          }
        }
        return r;
      })
    };
    persist(next);
    if (autoDesmentido) {
      notify("El reporte alcanzó 3 votos de falso y fue ocultado del mapa.");
    } else {
      notify("Has indicado que este reporte es falso.");
    }
  }

  // Acciones directas del autor para marcar como resuelto o borrar su propio reporte desde el mapa
  function resolveMyReport(id) {
    if (!currentUser) return;
    const next = {
      ...state,
      reports: state.reports.map(r => r.id === id ? { ...r, estado: "resuelto" } : r)
    };
    persist(next);
    notify("Tu reporte ha sido marcado como resuelto.");
  }

  function deleteMyReport(id) {
    if (!currentUser) return;
    const next = {
      ...state,
      reports: state.reports.filter(r => r.id !== id)
    };
    persist(next);
    notify("Reporte eliminado.");
  }

  // Permite denunciar al autor de un reporte por mal uso una sola vez por vecino, excluyendo alertas oficiales
  function reportUserByReport(reportId, reason = "Reporte falso / mal uso vecinal") {
    if (!currentUser) { notify("Debes iniciar sesión"); return; }
    const report = state.reports.find(r => r.id === reportId);
    if (report && (report.origen === "backoffice" || report.isOfficial)) {
      notify("No se puede denunciar una alerta oficial emitida por la central.");
      return;
    }
    if (!report || !report.userId) { notify("No se puede reportar a este usuario."); return; }
    
    const denunciaObj = {
      by: currentUser.id,
      byName: currentUser.nombre || "Vecino de la comunidad",
      reason: reason,
      date: new Date().toISOString(),
      reportId: report.id,
      reportTipo: report.tipo || "Emergencia",
    };

    const next = {
      ...state,
      users: state.users.map(u => {
        if (u.id === report.userId) {
          const reportedBy = Array.isArray(u.reportedBy) ? u.reportedBy : [];
          const denuncias = Array.isArray(u.denuncias) ? u.denuncias : [];
          const hasReported = reportedBy.some(x => (typeof x === 'string' ? x : x.by) === currentUser.id);
          if (!hasReported) {
            return {
              ...u,
              reportedBy: [...reportedBy, currentUser.id],
              denuncias: [denunciaObj, ...denuncias],
            };
          }
        }
        return u;
      })
    };
    persist(next);
    notify("Has reportado a este usuario por mal uso.");
  }

  // Adjunta foto de evidencia cuando un vecino avisa que una emergencia ya se resolvió y notifica al admin
  function reportarSolucionado(id, photoUri) {
    const report = state.reports.find(r => r.id === id);
    const msg = report ? `Un ciudadano indica que el reporte de ${report.tipo} ya fue resuelto. Revisa las validaciones para cerrarlo.` : `Un ciudadano indica que un reporte ya fue resuelto.`;
    const next = { 
      ...state, 
      reports: state.reports.map(r => r.id === id ? { ...r, resolvePhoto: photoUri } : r),
      notifications: [{id: "n"+Date.now(), text: msg, forAdmin: true, reportId: id}, ...state.notifications] 
    };
    persist(next);
    setNotifBadge(true);
    notify("Evidencia enviada. Un administrador cerrará el reporte pronto.");
  }
  function setReportEstado(id, estado) {
    const next = { ...state, reports: state.reports.map((r) => (r.id === id ? { ...r, estado } : r)) };
    persist(next);
    notify(estado === "validado" ? "Reporte validado y visible." : "Reporte rechazado y oculto.");
  }

  

  // Publicación directa de alerta oficial desde el móvil con marca isOfficial para blindarla ante dislikes
  function crearReporteAdmin(payload) {
    const id = "r" + Date.now();
    const isMaster = currentUser?.role === "admin" || (process.env.EXPO_PUBLIC_ADMIN_EMAILS || 'admin@valdivia.cl').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(currentUser?.email?.toLowerCase());

    const newReport = {
      id,
      ...payload,
      estado: "validado",
      fecha: new Date().toISOString().split("T")[0],
      ts: Date.now(),
      userId: currentUser?.id || auth?.currentUser?.uid || "u_admin",
      autorEmail: currentUser?.email || "admin@valdivia.cl",
      autorNombre: currentUser?.nombre || "Administrador Oficial",
      isOfficial: true,
      isShadowbanned: false,
      likes: [],
      confirmaciones: [],
      dislikes: []
    };

    const next = { ...state, reports: [...state.reports, newReport] };
    persist(next);
    notify("Reporte oficial creado directamente.");
    setMapFocus({ lat: payload.lat, lng: payload.lng });
    setTab("mapa");
  }

  // Suma aportes ciudadanos a una campaña de acopio y permite al admin marcar o reabrir artículos
  function confirmarDonar(reqId, qty) {
    const next = { ...state, aid: state.aid.map((f) => (f.id === reqId ? { ...f, recibidas: (f.recibidas || 0) + qty } : f)) };
    persist(next);
    notify("¡Gracias por tu aporte! Nos pondremos en contacto.");
  }

  function cubrirNecesidad(fId, nId) {
    const next = {
      ...state, aid: state.aid.map((f) => {
        if (f.id === fId) {
          return {
            ...f,
            necesidades: f.necesidades.map(n => n.id === nId ? { ...n, estado: "cubierta" } : n)
          };
        }
        return f;
      })
    };
    persist(next);
    notify("Artículo marcado como cubierto.");
  }
  function reabrirNecesidad(fId, nId) {
    const next = {
      ...state, aid: state.aid.map((f) => {
        if (f.id === fId) {
          return {
            ...f,
            necesidades: f.necesidades.map(n => n.id === nId ? { ...n, estado: "abierta" } : n)
          };
        }
        return f;
      })
    };
    persist(next);
    notify("Artículo reabierto y visible para donaciones.");
  }
  // Agrupa nuevas necesidades bajo una familia existente (sin duplicar por nombre) o crea una ficha nueva
  function addNecesidades(familia, contacto, nuevasArr) {
    const existente = state.aid.find((f) => f.familia.trim().toLowerCase() === familia.toLowerCase());
    let next;
    if (existente) {
      next = { ...state, aid: state.aid.map((f) => (f.id === existente.id ? { ...f, contacto: f.contacto || contacto, necesidades: [...f.necesidades, ...nuevasArr] } : f)) };
      notify(`Se agregaron ${nuevasArr.length} solicitudes a la familia ${existente.familia}.`);
    } else {
      next = { ...state, aid: [...state.aid, { id: "a" + Date.now(), familia, contacto, necesidades: nuevasArr }] };
      notify(`Nueva solicitud creada para ${familia}.`);
    }
    persist(next);
  }

  // Los eventos creados por administradores se publican al tiro, mientras los propuestos por vecinos quedan pendientes
  function addEvent(payload, isAdminAction) {
    const id = "e" + Date.now();
    const estado = isAdminAction ? "aprobado" : "pendiente";
    const next = { ...state, events: [...state.events, { id, estado, ...payload }] };
    persist(next);
    notify(isAdminAction ? "Evento publicado exitosamente." : "Evento propuesto enviado a revisión.");
  }
  function updateEvent(id, payload) {
    const next = { ...state, events: state.events.map(e => e.id === id ? { ...e, ...payload } : e) };
    persist(next);
    notify("Evento actualizado.");
  }
  function deleteEvent(id) {
    const next = { ...state, events: state.events.filter(e => e.id !== id) };
    persist(next);
    notify("Evento eliminado.");
  }
  function approveEvent(id) {
    const next = { ...state, events: state.events.map(e => e.id === id ? { ...e, estado: "aprobado" } : e) };
    persist(next);
    notify("Evento ciudadano aprobado y publicado.");
  }

  // Gestión de roles y estados de cuenta: aprobar, rechazar o ascender a bombero_validado
  function aprobarUsuario(id) {
    const next = { ...state, users: state.users.map((u) => (u.id === id ? { ...u, estado: "aprobado" } : u)) };
    persist(next);
    notify("Cuenta aprobada.");
  }
  function rechazarUsuario(id) {
    const next = { ...state, users: state.users.filter((u) => u.id !== id) };
    persist(next);
    notify("Solicitud de cuenta rechazada.");
  }
  function hacerBombero(id) {
    const next = { ...state, users: state.users.map((u) => (u.id === id ? { ...u, role: "bombero_validado" } : u)) };
    persist(next);
    notify("Ciudadano ascendido a Bombero Validado.");
  }


  // Revoca permisos tácticos de bombero o acceso general, protegiendo siempre las cuentas admin contra degradación
  function degradarBombero(id, reason) {
    const target = state.users?.find((u) => u.id === id);
    if (target && (target.role === "admin" || target.email?.toLowerCase() === "admin@valdivia.cl" || target.isMaster)) {
      notify("Acción denegada: No se puede degradar la cuenta de Administrador.");
      return;
    }
    const next = { 
        ...state, 
        users: state.users.map((u) => (u.id === id ? { ...u, role: "ciudadano" } : u)),
        notifications: [{id: "n"+Date.now(), text: `Tus privilegios tácticos de Bombero han sido revocados por la administración. Motivo: ${reason}`, targetUser: id}, ...state.notifications]
    };
    persist(next);
    notify("Privilegios tácticos revocados exitosamente.");
  }
  function revocarUsuario(id, reason) {
    const target = state.users?.find((u) => u.id === id);
    if (target && (target.role === "admin" || target.email?.toLowerCase() === "admin@valdivia.cl" || target.isMaster)) {
      notify("Acción denegada: La cuenta de Administrador es permanente e inmune.");
      return;
    }
    const next = { ...state, users: state.users.map((u) => (u.id === id ? { ...u, estado: "revocado", revokeReason: reason } : u)) };
    persist(next);
    notify("Acceso revocado.");
  }

  // Esperamos a que cargue el estado inicial antes de renderizar las pantallas
  if (!state) {
    return (
      <View style={[styles.loading, isDark && { backgroundColor: "#121212" }]}>
        <Text style={{ color: isDark ? "#ffffff" : colors.ink }}>Cargando Valdiviapp...</Text>
      </View>
    );
  }

  // La pestaña Reportar exige sesión iniciada, mientras mapa, ayuda y eventos se pueden recorrer como invitado
  if (showAuth || (tab === "reportar" && !currentUser)) {
    return (
      <AccessibilityContext.Provider value={{ isComfortText, toggleComfortText }}>
        <View style={{ flex: 1, backgroundColor: isDark ? "#121212" : "#e3efe6", paddingTop: insets.top }}>
          <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={isDark ? "#121212" : "#e3efe6"} />
          <AuthScreen
            users={state.users}
            onLogin={handleLogin}
            onRegister={handleRegister}
            onSkip={() => { setShowAuth(false); setTab("mapa"); }}
            isDark={isDark}
            isComfortText={isComfortText}
          />
        </View>
      </AccessibilityContext.Provider>
    );
  }

  const tabs = isAdmin ? ADMIN_TABS : CITIZEN_TABS;
  const roleTag = currentUser ? (isAdmin ? "Panel de Administración" : isApproved ? "Ciudadano" : "Cuenta en revisión") : "Modo Invitado";

  return (
    <AccessibilityContext.Provider value={{ isComfortText, toggleComfortText }}>
      <View style={[styles.safe, isDark && { backgroundColor: "#121316" }]}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} translucent backgroundColor="transparent" />
        
        {/* BOTONES FLOTANTES SUPERIORES (SOLO EN EL MAPA) */}
        {tab === "mapa" && (
          <View
            style={[
              styles.floatingTopStack,
              { top: insets.top + 10, left: 16, flexDirection: "column" },
            ]}
            pointerEvents="box-none"
          >
            {/* BOTON FLOTANTE MI CUENTA */}
            <Pressable
              onPress={() => {
                triggerLight();
                setAcctVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Mi cuenta y ajustes"
              style={({ pressed }) => [
                styles.floatingPod,
                pressed && { transform: [{ scale: 0.94 }] },
              ]}
            >
              <View
                style={[
                  styles.floatingCircleBtn,
                  isDark && { backgroundColor: "rgba(30, 32, 40, 0.92)", borderColor: "rgba(255,255,255,0.1)" },
                ]}
              >
                {currentUser ? (
                  currentUser.photoURL && !avatarError ? (
                    <Image 
                      source={{ uri: currentUser.photoURL }} 
                      style={styles.avatarImg} 
                      onError={() => setAvatarError(true)}
                    />
                  ) : (
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{initials(currentUser.nombre)}</Text>
                    </View>
                  )
                ) : (
                  <MaterialIcons name="settings" size={22} color={isDark ? "#f8fafc" : "#334155"} />
                )}
              </View>
              <View style={[
                styles.floatingLabelBadge, 
                isDark && styles.floatingLabelBadgeDark, 
                isComfortText && styles.floatingLabelBadgeComfort
              ]}>
                <Text style={[
                  styles.floatingLabelText, 
                  isDark && styles.floatingLabelTextDark, 
                  isComfortText && styles.floatingLabelTextComfort
                ]}>
                  Mi cuenta
                </Text>
              </View>
            </Pressable>

            {/* BOTON FLOTANTE NOTIFICACIONES */}
            <Pressable
              onPress={() => {
                triggerLight();
                setShowNotifModal(true);
                setNotifBadge(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Avisos y notificaciones"
              style={({ pressed }) => [
                styles.floatingPod,
                pressed && { transform: [{ scale: 0.94 }] },
              ]}
            >
              <View
                style={[
                  styles.floatingCircleBtn,
                  isDark && { backgroundColor: "rgba(30, 32, 40, 0.92)", borderColor: "rgba(255,255,255,0.1)" },
                ]}
              >
                <MaterialIcons name="notifications-none" size={22} color={isDark ? "#f8fafc" : "#334155"} />
                {notifBadge && <View style={styles.notifDot} />}
              </View>
              <View style={[
                styles.floatingLabelBadge, 
                isDark && styles.floatingLabelBadgeDark, 
                isComfortText && styles.floatingLabelBadgeComfort
              ]}>
                <Text style={[
                  styles.floatingLabelText, 
                  isDark && styles.floatingLabelTextDark, 
                  isComfortText && styles.floatingLabelTextComfort
                ]}>
                  Avisos
                </Text>
              </View>
            </Pressable>
          </View>
        )}

        {/* BARRA SUPERIOR INTEGRADA PARA REPORTAR, AYUDA, EVENTOS, ETC. (NUNCA TAPA PALABRAS NI BOTONES) */}
        {tab !== "mapa" && (
          <View
            style={[
              styles.topAppHeader,
              { paddingTop: Math.max(insets.top, 12) + 4 },
              isDark && styles.topAppHeaderDark,
            ]}
          >
            <View style={styles.topAppHeaderLeft}>
              <Text style={[styles.topAppHeaderBrand, isDark && { color: "#38bdf8" }, isComfortText && { fontSize: 20 }]}>
                ValdiviApp
              </Text>
              <Text style={[styles.topAppHeaderSubtitle, isDark && { color: "#94a3b8" }, isComfortText && { fontSize: 13 }]}>
                {tab === "reportar" ? "Reportar Emergencia" :
                 tab === "ayuda" ? "Red de Ayuda" :
                 tab === "eventos" ? "Agenda de Eventos" :
                 tab === "validar" ? "Validación Comunitaria" :
                 tab === "gestionar" ? "Gestión de Acopio" :
                 tab === "publicar" ? "Publicar Eventos" :
                 tab === "usuarios" ? "Administración de Usuarios" : "Emergencias"}
              </Text>
            </View>

            <View style={styles.topAppHeaderActions}>
              {/* Botón Avisos */}
              <Pressable
                onPress={() => {
                  triggerLight();
                  setShowNotifModal(true);
                  setNotifBadge(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Avisos y notificaciones"
                style={({ pressed }) => [
                  styles.topHeaderActionBtn,
                  isDark && styles.topHeaderActionBtnDark,
                  pressed && { opacity: 0.75, transform: [{ scale: 0.95 }] },
                ]}
              >
                <MaterialIcons name="notifications-none" size={20} color={isDark ? "#f8fafc" : "#334155"} />
                {notifBadge && <View style={styles.topHeaderNotifDot} />}
                <Text style={[styles.topHeaderActionLabel, isDark && { color: "#e2e8f0" }, isComfortText && { fontSize: 13 }]}>Avisos</Text>
              </Pressable>

              {/* Botón Mi Cuenta */}
              <Pressable
                onPress={() => {
                  triggerLight();
                  setAcctVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Mi cuenta y ajustes"
                style={({ pressed }) => [
                  styles.topHeaderActionBtn,
                  isDark && styles.topHeaderActionBtnDark,
                  pressed && { opacity: 0.75, transform: [{ scale: 0.95 }] },
                ]}
              >
                {currentUser ? (
                  currentUser.photoURL && !avatarError ? (
                    <Image 
                      source={{ uri: currentUser.photoURL }} 
                      style={styles.topHeaderAvatarImg} 
                      onError={() => setAvatarError(true)}
                    />
                  ) : (
                    <View style={styles.topHeaderAvatar}>
                      <Text style={styles.topHeaderAvatarText}>{initials(currentUser.nombre)}</Text>
                    </View>
                  )
                ) : (
                  <MaterialIcons name="person-outline" size={20} color={isDark ? "#f8fafc" : "#334155"} />
                )}
                <Text style={[styles.topHeaderActionLabel, isDark && { color: "#e2e8f0" }, isComfortText && { fontSize: 13 }]}>Mi cuenta</Text>
              </Pressable>
            </View>
          </View>
        )}

      {/* CONTENIDO PRINCIPAL FULL-SCREEN */}
      {/* Renderizamos la vista activa según pestaña, validando estado de cuenta en Reportar y rol admin en gestión */}
      <View style={{ flex: 1, backgroundColor: isDark ? "#121316" : "#f4f6f9" }}>
        {tab === "mapa" && <MapScreen isDark={isDark} isComfortText={isComfortText} state={state} isAdmin={isAdmin} currentUser={currentUser} focus={mapFocus} onFocusConsumed={() => setMapFocus(null)} onReportResolved={reportarSolucionado} onLikeReport={likeReport} onDislikeReport={dislikeReport} onReportUser={reportUserByReport} onResolveMyReport={resolveMyReport} onDeleteMyReport={deleteMyReport} showSummary={showMapSummary} onToggleSummary={setShowMapSummary} onSelectionChange={setHasActiveMapSelection} />}
        {tab === "reportar" && isApproved && <ReportScreen isDark={isDark} isComfortText={isComfortText} onSubmit={addReport} state={state} currentUser={currentUser} />}
        {tab === "reportar" && !isApproved && currentUser && (
          <Locked text={
            currentUser.estado === "revocado"
              ? `Tu cuenta ha sido revocada.\n\nMotivo: ${currentUser.revokeReason}`
              : currentUser.estado === "suspendido"
              ? `Tu cuenta se encuentra temporalmente suspendida por emitir reportes no fidedignos o maliciosos.\n\nAnte situaciones de riesgo vital, comunícate directamente con las centrales oficiales: 132 (Bomberos), 131 (SAMU) o 133 (Carabineros).`
              : "Tu cuenta todavía no ha sido aprobada por un administrador."
          } />
        )}
        {tab === "ayuda" && (
          <AidScreen
            isDark={isDark}
            isComfortText={isComfortText}
            state={state}
            canDonate={{ hasAccount: !!currentUser, approved: isApproved }}
            onConfirmDonar={confirmarDonar}
            onRequireLogin={requireLogin}
          />
        )}
        
        {tab === "validar" && isAdmin && (
          <ValidateScreen isDark={isDark} isComfortText={isComfortText} state={state} onValidar={(id) => setReportEstado(id, "validado")} onRechazar={(id) => setReportEstado(id, "rechazado")} onCerrar={(id) => setReportEstado(id, "cerrado")} onCrear={crearReporteAdmin} />
        )}
        {tab === "gestionar" && isAdmin && <ManageAidScreen isDark={isDark} isComfortText={isComfortText} state={state} onAddNecesidades={addNecesidades} onCubrir={cubrirNecesidad} onReabrir={reabrirNecesidad} />}
        
        {tab === "eventos" && !isAdmin && (
          showCitizenEvent 
            ? <PublishEventScreen isDark={isDark} isComfortText={isComfortText} state={state} isAdmin={false} onAdd={(p) => { addEvent(p, false); setShowCitizenEvent(false); }} />
            : <EventsScreen isDark={isDark} isComfortText={isComfortText} state={state} onGotoMap={(f) => { setMapFocus(f); setTab("mapa"); }} onPropose={() => setShowCitizenEvent(true)} canPropose={{ hasAccount: !!currentUser, approved: isApproved }} onRequireLogin={() => setShowAuth(true)} />
        )}
        {(tab === "publicar" || (tab === "eventos" && isAdmin)) && isAdmin && <PublishEventScreen isDark={isDark} isComfortText={isComfortText} state={state} isAdmin={isAdmin} onAdd={addEvent} onUpdate={updateEvent} onDelete={deleteEvent} onApprove={approveEvent} />}

        {tab === "usuarios" && isAdmin && <UsersScreen isDark={isDark} isComfortText={isComfortText} state={state} onAprobar={aprobarUsuario} onRechazar={rechazarUsuario} onRevocar={revocarUsuario} onHacerBombero={hacerBombero} onDegradarBombero={degradarBombero} />}
      </View>

      {/* TABS INFERIORES FLOTANTES (ESTILO CAPSULA IOS / ARC) */}
      <View
        style={[
          styles.floatingDockOuter,
          { bottom: Math.max(insets.bottom, 12) },
        ]}
        pointerEvents="box-none"
      >
        {/* PESTAÑITA QUE SOBRESALE DEL MISMO PANEL INFERIOR (EN EL MAPA) */}
        {tab === "mapa" && !showMapSummary && !hasActiveMapSelection && (
          <Pressable
            onPress={() => setShowMapSummary(true)}
            style={[
              styles.dockPullTab,
              isDark && {
                backgroundColor: "rgba(26, 28, 35, 0.98)",
                borderColor: "rgba(255,255,255,0.08)",
              },
            ]}
          >
            <MaterialIcons
              name="keyboard-arrow-up"
              size={20}
              color={isDark ? "#38bdf8" : "#0284c7"}
            />
          </Pressable>
        )}

        <View
          style={[
            styles.bottomTabBar,
            isDark && {
              backgroundColor: "rgba(26, 28, 35, 0.96)",
              borderColor: "rgba(255,255,255,0.08)",
            },
            isComfortText && styles.bottomTabBarComfort,
          ]}
        >
          <View style={styles.tabsWrapper}>
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => {
                    triggerLight();
                    setTab(t.key);
                    setShowCitizenEvent(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t.label}
                  style={({ pressed }) => [
                    styles.tabBtn,
                    active && [
                      styles.tabBtnActive,
                      isDark && { backgroundColor: "rgba(14, 165, 233, 0.18)" },
                    ],
                    pressed && { transform: [{ scale: 0.94 }] },
                  ]}
                >
                  <FontAwesome5
                    name={t.icon}
                    size={isComfortText ? 21 : 17}
                    color={
                      active
                        ? isDark
                          ? "#38bdf8"
                          : "#0284c7"
                        : isDark
                        ? "#94a3b8"
                        : "#64748b"
                    }
                    style={{ marginBottom: 3 }}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabText,
                      isComfortText && styles.tabTextComfort,
                      isDark && { color: "#94a3b8" },
                      active &&
                        (isDark
                          ? { color: "#38bdf8", fontWeight: "800" }
                          : styles.tabTextActive),
                    ]}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* Modal de cuenta: perfil, solicitud para ser bombero, lectura cómoda, tema oscuro y buzón */}
      <Modal visible={acctVisible} transparent animationType="fade" onRequestClose={() => setAcctVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            {currentUser ? (
              <View style={{ alignItems: "center", marginBottom: 12 }}>
                {currentUser.photoURL && !avatarError ? (
                  <Image 
                    source={{ uri: currentUser.photoURL }} 
                    style={styles.modalAvatarImg} 
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <View style={[styles.avatar, { width: 60, height: 60, borderRadius: 30, marginBottom: 8 }]}>
                    <Text style={{ fontSize: 22, fontWeight: "800", color: "#fff" }}>{initials(currentUser.nombre)}</Text>
                  </View>
                )}
                <Text style={[styles.modalTitle, isComfortText && { fontSize: 24, fontWeight: "900" }, { marginBottom: 2, color: isDark ? "#ffffff" : "#202124" }]}>
                  {currentUser.nombre}
                </Text>
                <Text style={[{ fontSize: 13, color: isDark ? "#cbd5e1" : "#5f6368", marginBottom: 6 }, isComfortText && { fontSize: 16, fontWeight: "600" }]}>
                  {currentUser.email}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <MaterialIcons name="verified" size={isComfortText ? 18 : 15} color="#10b981" />
                  <Text style={[{ fontSize: 12, fontWeight: "700", color: "#10b981" }, isComfortText && { fontSize: 15, fontWeight: "800" }]}>
                    {isAdmin ? "Administrador" : currentUser?.role === 'bombero_validado' ? "Bombero Validado" : `Ciudadano${isApproved ? " Aprobado" : " (Pendiente)"}`}
                  </Text>
                </View>
              </View>
            ) : (
              <>
                <Text style={[styles.modalTitle, isComfortText && { fontSize: 24, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Mi cuenta</Text>
                <Text style={[styles.modalSubtitle, isComfortText && { fontSize: 16.5, lineHeight: 24 }, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>
                  Estás explorando en Modo Invitado. Inicia sesión para reportar o confirmar emergencias.
                </Text>
              </>
            )}
            {!currentUser && (
              <View style={{ marginBottom: 8 }}>
                <Button title="Iniciar sesión / Crear cuenta" small isComfortText={isComfortText} onPress={() => { setAcctVisible(false); setShowAuth(true); }} />
              </View>
            )}
            {currentUser?.role === 'ciudadano' && (
              <View style={{marginTop: 10, marginBottom: 10}}>
                <Button title="¿Eres bombero? Solicitar acceso" variant="outline" small isComfortText={isComfortText} onPress={() => {setAcctVisible(false); setShowBomberoModal(true);}} />
              </View>
            )}

            {/* OPCIONES DE ACCESIBILIDAD Y ADULTO MAYOR */}
            <View style={[styles.accessibilityCard, isDark && styles.accessibilityCardDark]}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: isComfortText ? 17 : 13.5, fontWeight: "800", color: isDark ? "#ffffff" : "#1e293b" }}>
                    Modo Lectura Cómoda
                  </Text>
                </View>
                <Switch
                  value={isComfortText}
                  onValueChange={toggleComfortText}
                  trackColor={{ false: isDark ? "#334155" : "#cbd5e1", true: "#0284c7" }}
                  thumbColor="#ffffff"
                />
              </View>
            </View>

            <View style={{ marginBottom: 8 }}>
              <Button 
                title={isDark ? "Cambiar a Modo Claro" : "Cambiar a Modo Oscuro"} 
                variant="secondary" 
                small 
                isComfortText={isComfortText}
                onPress={toggleDarkMode} 
              />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Button 
                title="Buzón de Sugerencias y Reclamos" 
                variant="secondary" 
                small 
                isComfortText={isComfortText}
                onPress={() => { setAcctVisible(false); setShowSuggestionModal(true); }} 
              />
            </View>
            <View style={styles.modalActions}>
              <Button title="Cerrar" variant="ghost" small isComfortText={isComfortText} onPress={() => setAcctVisible(false)} />
              {currentUser && <Button title="Cerrar sesión" variant="dangerOutline" small isComfortText={isComfortText} onPress={handleLogout} />}
            </View>
          </View>
        </View>
      </Modal>

      {/* Formulario para que un ciudadano envíe su credencial TIB y pida rol de bombero validado */}
      <Modal visible={showBomberoModal} transparent animationType="slide" onRequestClose={() => setShowBomberoModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            <Text style={[styles.modalTitle, isComfortText && { fontSize: 24, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Validación de Bombero</Text>
            <Text style={[styles.modalSubtitle, isComfortText && { fontSize: 16, lineHeight: 22 }, { color: isDark ? "#cbd5e1" : "#5f6368" }]}>Ingresa tus datos personales y adjunta tu credencial TIB para que el administrador verifique tu identidad.</Text>
            
            <ScrollView style={{maxHeight: 400}}>
                <TextInput
                  style={{backgroundColor: isDark ? '#242526' : '#F3F4F6', padding: 12, borderRadius: 8, marginBottom: 10, color: isDark ? '#ffffff' : colors.ink, borderWidth: isDark ? 1 : 0, borderColor: '#3b4252', fontSize: isComfortText ? 17 : 14}}
                  placeholder="RUT (Ej. 12.345.678-9)"
                  placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted}
                  value={bomberoForm.rut}
                  onChangeText={(t) => setBomberoForm({...bomberoForm, rut: t})}
                />

                <TextInput
                  style={{backgroundColor: isDark ? '#242526' : '#F3F4F6', padding: 12, borderRadius: 8, marginBottom: 10, color: isDark ? '#ffffff' : colors.ink, borderWidth: isDark ? 1 : 0, borderColor: '#3b4252', fontSize: isComfortText ? 17 : 14}}
                  placeholder="Nombre Completo"
                  placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted}
                  value={bomberoForm.nombre}
                  onChangeText={(t) => setBomberoForm({...bomberoForm, nombre: t})}
                />

                <TextInput
                  style={{backgroundColor: isDark ? '#242526' : '#F3F4F6', padding: 12, borderRadius: 8, marginBottom: 10, color: isDark ? '#ffffff' : colors.ink, borderWidth: isDark ? 1 : 0, borderColor: '#3b4252', fontSize: isComfortText ? 17 : 14}}
                  placeholder="Número de Compañía (Ej. 1ra Compañía)"
                  placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted}
                  value={bomberoForm.compania}
                  onChangeText={(t) => setBomberoForm({...bomberoForm, compania: t})}
                />
                
                <TextInput
                  style={{backgroundColor: isDark ? '#242526' : '#F3F4F6', padding: 12, borderRadius: 8, marginBottom: 10, color: isDark ? '#ffffff' : colors.ink, borderWidth: isDark ? 1 : 0, borderColor: '#3b4252', fontSize: isComfortText ? 17 : 14}}
                  placeholder="Cargo (Ej. Voluntario, Teniente)"
                  placeholderTextColor={isDark ? "#9ca3af" : colors.textMuted}
                  value={bomberoForm.cargo}
                  onChangeText={(t) => setBomberoForm({...bomberoForm, cargo: t})}
                />

                <Pressable onPress={pickBomberoFoto} style={{backgroundColor: isDark ? '#242526' : '#F3F4F6', padding: 20, borderRadius: 8, alignItems: 'center', marginVertical: 10, borderWidth: 1, borderColor: bomberoForm.foto ? (isDark ? '#60a5fa' : colors.riverDeep) : isDark ? '#3b4252' : 'transparent'}}>
                  {bomberoForm.foto ? (
                    <Image source={{uri: bomberoForm.foto}} style={{width: 100, height: 60, borderRadius: 4}} resizeMode="cover" />
                  ) : (
                    <>
                      <MaterialIcons name="add-a-photo" size={32} color={isDark ? "#9ca3af" : "#6B7280"} />
                      <Text style={[{color: isDark ? "#cbd5e1" : '#6B7280', fontSize: 13, marginTop: 8}, isComfortText && { fontSize: 16, fontWeight: "700" }]}>Tocar para subir foto credencial TIB</Text>
                    </>
                  )}
                </Pressable>
            </ScrollView>

            <View style={styles.modalActions}>
              <Button title="Cancelar" variant="ghost" small isComfortText={isComfortText} onPress={() => setShowBomberoModal(false)} />
              <Button title="Enviar Solicitud" small isComfortText={isComfortText} onPress={() => { 
                  if(!bomberoForm.rut || !bomberoForm.nombre || !bomberoForm.compania || !bomberoForm.foto) {
                      alert("Por favor completa todos los datos obligatorios y sube una foto.");
                      return;
                  }
                  submitBomberoForm(bomberoForm);
              }} />
            </View>
          </View>
        </View>
      </Modal>

      <SuggestionBoxModal
        visible={showSuggestionModal}
        onClose={() => setShowSuggestionModal(false)}
        onSubmit={addSuggestion}
        suggestions={state?.suggestions || []}
        currentUser={currentUser}
        isDark={isDark}
        isComfortText={isComfortText}
        initialTab={suggestionModalTab}
      />

      {/* Centro de avisos: filtra mensajes globales, personales o exclusivos de administrador */}
      <Modal visible={showNotifModal} transparent animationType="fade" onRequestClose={() => setShowNotifModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, isDark && { backgroundColor: "#1e1e1e", borderColor: "#2a2b2e", borderWidth: 1 }]}>
            <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15, alignItems: 'center'}}>
              <Text style={[styles.modalTitle, isComfortText && { fontSize: 24, fontWeight: "900" }, { color: isDark ? "#ffffff" : "#202124" }]}>Avisos y Alertas</Text>
              <Pressable onPress={() => setShowNotifModal(false)} style={{ padding: 4, borderRadius: 15, backgroundColor: isDark ? "#2e3440" : "#f1f3f4" }}><MaterialIcons name="close" size={20} color={isDark ? "#ffffff" : "#5f6368"}/></Pressable>
            </View>
            <ScrollView style={{maxHeight: 300}}>
              {state.notifications.filter(n => (isAdmin && n.forAdmin) || (n.targetUser === currentUser?.id) || (!n.forAdmin && !n.targetUser)).map(n => (
                <Pressable 
                  key={n.id} 
                  style={{paddingVertical: 12, borderBottomWidth: 1, borderColor: isDark ? "#2a2b2e" : colors.line}}
                  onPress={() => {
                    if(n.reportId) {
                      setShowNotifModal(false);
                      setTab("mapa");
                      setMapFocus(n.reportId);
                    } else if(n.suggestionId) {
                      setShowNotifModal(false);
                      setSuggestionModalTab("mis_envios");
                      setShowSuggestionModal(true);
                    }
                  }}
                >
                  <Text style={[{fontSize: 14, color: isDark ? "#ffffff" : "#202124", fontWeight: n.reportId ? '700' : '400'}, isComfortText && { fontSize: 17, lineHeight: 24, fontWeight: "700" }]}>{n.text}</Text>
                  {n.reportId && <Text style={[{fontSize: 12, color: isDark ? "#60a5fa" : colors.riverDeep, marginTop: 4}, isComfortText && { fontSize: 14.5, fontWeight: "800" }]}>Tocar para ver en el mapa</Text>}
                </Pressable>
              ))}
              {state.notifications.filter(n => (isAdmin && n.forAdmin) || (n.targetUser === currentUser?.id) || (!n.forAdmin && !n.targetUser)).length === 0 && (
                <Text style={[{color: isDark ? "#9ca3af" : "#80868b", textAlign: 'center', marginVertical: 20}, isComfortText && { fontSize: 16 }]}>No hay notificaciones.</Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

    </View>
    </AccessibilityContext.Provider>
  );
}

// Pantalla de bloqueo cuando la cuenta está suspendida, revocada o pendiente de aprobación
function Locked({ text }) {
  const { isComfortText } = useAccessibility();
  return (
    <View style={{ padding: 40, alignItems: "center", justifyContent: "center", flex: 1 }}>
      <MaterialIcons name="lock-outline" size={60} color={colors.textMuted} style={{ marginBottom: 15 }} />
      <Text style={[{ textAlign: "center", color: colors.textSecondary, fontSize: 15, lineHeight: 22 }, isComfortText && { fontSize: 18.5, lineHeight: 27, fontWeight: "600" }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f4f6f9" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#f4f6f9" },
  
  floatingTopStack: {
    position: "absolute",
    zIndex: 90,
    gap: 8,
  },
  floatingPod: {
    alignItems: "center",
    justifyContent: "center",
  },
  floatingCircleBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.85)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
    position: "relative",
  },
  floatingLabelBadge: {
    marginTop: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    borderWidth: 1,
    borderColor: "rgba(0, 0, 0, 0.08)",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  floatingLabelBadgeDark: {
    backgroundColor: "rgba(26, 28, 35, 0.96)",
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  floatingLabelBadgeComfort: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 9,
  },
  floatingLabelText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#1e293b",
    letterSpacing: -0.1,
    textAlign: "center",
  },
  floatingLabelTextDark: {
    color: "#e2e8f0",
  },
  floatingLabelTextComfort: {
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
  },
  accessibilityCard: {
    backgroundColor: "#f8fafc",
    borderColor: "#e2e8f0",
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
  },
  accessibilityCardDark: {
    backgroundColor: "#252832",
    borderColor: "#333846",
  },
  notifDot: {
    position: "absolute",
    top: 9,
    right: 9,
    width: 9,
    height: 9,
    backgroundColor: "#ef4444",
    borderRadius: 4.5,
    borderWidth: 1.5,
    borderColor: "#ffffff",
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#0284c7",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 13, fontWeight: "800", color: "#fff" },
  avatarImg: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  modalAvatarImg: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginBottom: 8,
  },
  
  floatingDockOuter: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 100,
  },
  dockPullTab: {
    alignSelf: "center",
    width: 60,
    height: 22,
    marginBottom: -2,
    zIndex: 10,
    backgroundColor: "rgba(255, 255, 255, 0.98)",
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "rgba(226, 232, 240, 0.95)",
    alignItems: "center",
    justifyContent: "center",
  },
  bottomTabBar: {
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderRadius: 34,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: "rgba(226, 232, 240, 0.95)",
    shadowColor: "#0f172a",
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  bottomTabBarComfort: {
    paddingVertical: 9,
    minHeight: 68,
  },
  tabsWrapper: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 4,
  },
  tabBtn: {
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 26,
  },
  tabBtnActive: {
    backgroundColor: "#e8eff7",
  },
  tabText: { color: "#64748b", fontSize: 10.5, fontWeight: "600", letterSpacing: -0.1 },
  tabTextActive: { color: "#0284c7", fontWeight: "800" },
  tabTextComfort: {
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0,
    marginTop: 2,
  },
  
    topAppHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    shadowColor: "#0f172a",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
    zIndex: 20,
  },
  topAppHeaderDark: {
    backgroundColor: "#181a20",
    borderBottomColor: "#262933",
  },
  topAppHeaderLeft: {
    flex: 1,
    paddingRight: 10,
  },
  topAppHeaderBrand: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0284c7",
    letterSpacing: -0.4,
  },
  topAppHeaderSubtitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 1,
  },
  topAppHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  topHeaderActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    position: "relative",
  },
  topHeaderActionBtnDark: {
    backgroundColor: "#252832",
    borderColor: "#2e3340",
  },
  topHeaderActionLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
  },
  topHeaderNotifDot: {
    position: "absolute",
    top: 5,
    left: 19,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#ef4444",
    borderWidth: 1.5,
    borderColor: "#ffffff",
  },
  topHeaderAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#0284c7",
    alignItems: "center",
    justifyContent: "center",
  },
  topHeaderAvatarImg: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  topHeaderAvatarText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
  },
  modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)", alignItems: "center", justifyContent: "center", padding: 20 },
  modalBox: { backgroundColor: "#fff", borderRadius: 28, padding: 24, width: "100%", maxWidth: 340, shadowColor: "#0f172a", shadowOpacity: 0.14, shadowRadius: 24, elevation: 12 },
  modalTitle: { fontSize: 20, fontWeight: "800", color: "#1e293b", marginBottom: 8, letterSpacing: -0.4 },
  modalSubtitle: { fontSize: 13.5, color: "#64748b", marginBottom: 14, lineHeight: 20 },
  modalActions: { flexDirection: "row", gap: 8, marginTop: 18, justifyContent: "flex-end" },
});

// Envolvemos la app con SafeAreaProvider y CloudPhotoResizer para manejar márgenes seguros y redimensionar fotos
export default function App() { return <SafeAreaProvider><CloudPhotoResizer /><MainApp /></SafeAreaProvider>; }









