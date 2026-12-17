/**
 * Pantalla de acceso de ValdiviApp (bienvenida, inicio de sesión, registro y recuperación de clave).
 * Conecta con Firebase Auth y Google Sign-In, y sincroniza el perfil con la lista de usuarios de la app.
 * También permite entrar como invitado cuando el usuario solo quiere mirar el mapa.
 */
import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  Pressable,
  Image,
  Dimensions,
  Platform,
  KeyboardAvoidingView,
  Alert,
  Modal,
  ActivityIndicator,
} from "react-native";
import { MaterialIcons, FontAwesome5 } from "@expo/vector-icons";
import { useAccessibility } from "../context/AccessibilityContext";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
} from "firebase/auth";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import { auth, app } from "../firebase";
import { colors } from "../theme";

// Cierra sesiones OAuth pendientes al volver del navegador sin botar la app si no aplica
try {
  WebBrowser.maybeCompleteAuthSession();
} catch (e) {}

// Carga dinámica del SDK nativo de Google porque en Expo Go no existe el módulo compilado
let GoogleSigninModule = null;
try {
  const mod = require("@react-native-google-signin/google-signin");
  GoogleSigninModule = mod.GoogleSignin;
  GoogleSigninModule.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "",
    scopes: ["profile", "email"],
  });
} catch (e) {
  // En Expo Go sin compilación nativa aún
}

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

// Maneja los tres modos de entrada ("welcome", "login" y "register") en un solo componente
export default function AuthScreen({ users = [], onLogin, onRegister, onSkip, isDark = false, isComfortText: propComfort }) {
  const { isComfortText: ctxComfort } = useAccessibility();
  const isComfortText = propComfort !== undefined ? Boolean(propComfort) : Boolean(ctxComfort);
  // mode: "welcome" | "login" | "register"
  const [mode, setMode] = useState("welcome");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  // Contador de intentos fallidos y marca de tiempo para bloquear 60s tras 5 errores
  const [failCount, setFailCount] = useState(0);
  const [lockoutTime, setLockoutTime] = useState(0);

  // Modal para recuperar contraseña por correo
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMsg, setResetMsg] = useState("");
  const [resetError, setResetError] = useState("");

  // Valida credenciales contra Firebase Auth y contra la lista comunitaria de usuarios.
  // Exige correo verificado en cuentas Firebase y bloquea 60 segundos al quinto intento fallido.
  async function handleLogin() {
    if (lockoutTime > Date.now()) {
      const waitSec = Math.ceil((lockoutTime - Date.now()) / 1000);
      setError(`Demasiados intentos fallidos. Por seguridad, espera ${waitSec} segundos.`);
      return;
    }
    if (!email.trim()) {
      setError("Por favor ingresa tu correo o usuario.");
      return;
    }
    if (!password) {
      setError("Por favor ingresa tu contraseña.");
      return;
    }
    setError("");
    setLoading(true);

    try {
      let fbUser = null;
      let fbErrorCode = null;
      const cleanEmail = email.trim().toLowerCase();
      try {
        const res = await signInWithEmailAndPassword(auth, cleanEmail, password);
        fbUser = res.user;
      } catch (fbErr) {
        fbErrorCode = fbErr.code;
        console.log("Firebase Auth notice:", fbErr.code);
      }

      if (fbErrorCode === 'auth/too-many-requests') {
        setLockoutTime(Date.now() + 60000);
        setError("Demasiados intentos erróneos. Acceso suspendido temporalmente por seguridad (60 segundos).");
        setLoading(false);
        return;
      }

      // Validar si el usuario de Firebase Auth tiene su correo verificado
      if (fbUser && !fbUser.emailVerified) {
        setLoading(false);
        Alert.alert(
          "📩 Correo no confirmado",
          `Aún no has confirmado tu correo electrónico (${fbUser.email}).\n\nPor favor revisa tu bandeja de entrada o carpeta de spam y haz clic en el enlace de activación para poder ingresar.`,
          [
            {
              text: "Reenviar enlace",
              onPress: async () => {
                try {
                  await sendEmailVerification(fbUser);
                  Alert.alert("Enlace enviado", `Hemos reenviado el correo de confirmación a ${fbUser.email}.`);
                } catch (e) {
                  Alert.alert("Aviso", "No se pudo reenviar el correo: " + e.message);
                }
              },
            },
            { text: "Entendido", style: "cancel" },
          ]
        );
        return;
      }

      // 1. Si existe en la base comunitaria de ValdiviApp
      let u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
      if (u) {
        // Si Firebase no lo validó (por ejemplo cuentas semilla locales), comprobamos la clave guardada en el estado
        if (!fbUser && u.password && u.password !== password) {
          const nextFails = failCount + 1;
          setFailCount(nextFails);
          if (nextFails >= 5) {
            setLockoutTime(Date.now() + 60000);
            setError("Demasiados intentos fallidos consecutivos. Por seguridad espera 60 segundos.");
          } else {
            setError(`Correo o contraseña incorrectos. (${5 - nextFails} intentos restantes)`);
          }
          setLoading(false);
          return;
        }
        setFailCount(0);
        const updatedU = {
          ...u,
          emailVerified: fbUser ? Boolean(fbUser.emailVerified) : Boolean(u.emailVerified)
        };
        onLogin(updatedU);
        setLoading(false);
        return;
      }

      // 2. Si inició con éxito en Firebase pero aún no tenía registro local
      if (fbUser) {
        setFailCount(0);
        const newU = {
          id: fbUser.uid,
          nombre: fbUser.displayName || email.split("@")[0],
          email: fbUser.email.toLowerCase(),
          role: "ciudadano",
          estado: "aprobado",
        };
        onRegister(newU);
        onLogin(newU);
        setLoading(false);
        return;
      }

      // Si no pasó por Firebase ni coincidió en la lista local, sumamos un fallo hacia el bloqueo
      const nextFails = failCount + 1;
      setFailCount(nextFails);
      if (nextFails >= 5) {
        setLockoutTime(Date.now() + 60000);
        setError("Demasiados intentos fallidos consecutivos. Por seguridad espera 60 segundos.");
      } else {
        setError(`Correo o contraseña incorrectos. (${5 - nextFails} intentos restantes)`);
      }
    } catch (err) {
      setError("Error al iniciar sesión: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  // Crea la cuenta en Firebase Auth (mínimo 6 caracteres), manda correo de activación y guarda el perfil como ciudadano
  async function handleRegister() {
    if (!nombre.trim() || !email.trim() || password.length < 6) {
      setError("Por favor completa tu nombre, correo y una contraseña de al menos 6 caracteres.");
      return;
    }
    setError("");
    setLoading(true);

    try {
      // 1. Crear usuario en Firebase Auth
      const userCred = await createUserWithEmailAndPassword(
        auth,
        email.trim().toLowerCase(),
        password
      );

      // 2. Enviar correo de bienvenida y verificación oficial de Firebase
      try {
        await sendEmailVerification(userCred.user);
      } catch (emailErr) {
        console.log("Aviso al enviar verificación:", emailErr.message);
      }

      // 3. Crear el perfil en la base de datos de ValdiviApp
      const newUser = {
        id: userCred.user.uid,
        nombre: nombre.trim(),
        email: email.trim().toLowerCase(),
        telefono: telefono.trim(),
        role: "ciudadano",
        estado: "aprobado",
      };
      onRegister(newUser);

      setOkMsg("¡Cuenta creada! Revisa tu correo para activarla.");
      Alert.alert(
        "📩 Confirma tu correo para ingresar",
        `Tu cuenta ha sido creada exitosamente.\n\nHemos enviado un enlace de confirmación a:\n${email.trim()}\n\nPor favor revisa tu bandeja de entrada o spam y haz clic en el enlace para activar tu cuenta antes de iniciar sesión.`,
        [
          {
            text: "Ir a Iniciar Sesión",
            onPress: () => {
              setMode("login");
              setPassword("");
            },
          },
        ]
      );
    } catch (err) {
      if (err.code === "auth/email-already-in-use") {
        setError("Ya existe una cuenta registrada con este correo electrónico.");
      } else if (err.code === "auth/invalid-email") {
        setError("El formato del correo electrónico no es válido.");
      } else if (err.code === "auth/weak-password") {
        setError("La contraseña debe tener un mínimo de 6 caracteres.");
      } else {
        // Registro local de respaldo si Firebase Auth estuviese offline
        const localUser = {
          id: "u_" + Date.now(),
          nombre: nombre.trim(),
          email: email.trim().toLowerCase(),
          password,
          telefono: telefono.trim(),
          role: "ciudadano",
          estado: "aprobado",
        };
        onRegister(localUser);
        Alert.alert(
          "Cuenta creada",
          "Cuenta registrada en el sistema. Puedes iniciar sesión.",
          [{ text: "OK", onPress: () => onLogin(localUser) }]
        );
      }
    } finally {
      setLoading(false);
    }
  }

  // Abre el modal de recuperación precargando el correo que ya estaba escrito en el login
  function handleForgotPassword() {
    setResetEmail(email.trim());
    setResetError("");
    setResetMsg("");
    setShowResetModal(true);
  }

  // Pide a Firebase Auth enviar el correo oficial para restablecer la contraseña
  async function handleSendPasswordReset() {
    if (!resetEmail.trim()) {
      setResetError("Por favor ingresa tu correo electrónico.");
      return;
    }
    setResetLoading(true);
    setResetError("");
    setResetMsg("");

    try {
      await sendPasswordResetEmail(auth, resetEmail.trim().toLowerCase());
      setResetMsg(`¡Correo enviado con éxito! Te hemos mandado un enlace a ${resetEmail.trim()} para restablecer tu contraseña. Revisa también tu carpeta de spam.`);
    } catch (err) {
      if (err.code === "auth/user-not-found") {
        setResetError("No existe ninguna cuenta registrada con este correo.");
      } else if (err.code === "auth/invalid-email") {
        setResetError("El formato del correo no es válido.");
      } else {
        setResetError("No se pudo enviar el correo: " + err.message);
      }
    } finally {
      setResetLoading(false);
    }
  }

  const GOOGLE_CLIENT_ID = "375224774909-s80kr02hq72bg0f3i5hr55b8bpjfkbet.apps.googleusercontent.com";

  // Inicio de sesión con Google: usa popup en web y el módulo nativo con idToken en Android/iOS
  async function handleGoogleSignIn() {
    setError("");
    if (Platform.OS === "web") {
      setLoadingGoogle(true);
      try {
        const provider = new GoogleAuthProvider();
        provider.addScope("profile");
        provider.addScope("email");
        const res = await signInWithPopup(auth, provider);
        const gUser = res.user;
        let u = users.find((x) => x.email.toLowerCase() === gUser.email.toLowerCase());
        if (!u) {
          u = {
            id: gUser.uid,
            nombre: gUser.displayName || gUser.email.split("@")[0],
            email: gUser.email.toLowerCase(),
            photoURL: gUser.photoURL || "",
            role: "ciudadano",
            estado: "aprobado",
          };
          onRegister(u);
        }
        onLogin(u);
      } catch (err) {
        setError("Error al conectar con Google: " + err.message);
      } finally {
        setLoadingGoogle(false);
      }
    } else {
      // 1. Si está disponible el módulo nativo de Google (Development Build / APK nativo):
      if (GoogleSigninModule) {
        setLoadingGoogle(true);
        try {
          await GoogleSigninModule.hasPlayServices({ showPlayServicesUpdateDialog: true });
          // Limpiamos la sesión previa de Google para que siempre muestre el selector de cuentas
          try {
            await GoogleSigninModule.signOut();
          } catch (signOutErr) {}
          const response = await GoogleSigninModule.signIn();
          console.log("GOOGLE SIGNIN NATIVE RESPONSE:", JSON.stringify(response));

          // Extraer los datos del usuario entregados por Google Play Services
          const gData = response.data || response;
          const gUser = gData.user || gData;
          const idToken = gData.idToken || response.idToken;

          const gEmail = gUser?.email;
          const gName = gUser?.name || gUser?.givenName || (gEmail ? gEmail.split("@")[0] : "Usuario Google");
          const gPhoto = gUser?.photo || "";

          // Sincronizar con Firebase Auth si hay idToken disponible
          if (idToken) {
            try {
              const credential = GoogleAuthProvider.credential(idToken);
              await signInWithCredential(auth, credential);
            } catch (fbErr) {
              console.log("Aviso Firebase signInWithCredential:", fbErr.message);
            }
          }

          // Si Google nos confirmó el correo, entrar a la aplicación de inmediato
          if (gEmail) {
            const cleanEmail = gEmail.trim().toLowerCase();
            let u = users.find((x) => x.email.toLowerCase() === cleanEmail);
            // Si es su primera vez con Google lo creamos como ciudadano aprobado, si ya existe actualizamos foto y nombre
            if (!u) {
              u = {
                id: gUser?.id ? "g_" + gUser.id : "g_" + Date.now(),
                nombre: gName,
                email: cleanEmail,
                photoURL: gPhoto || "https://lh3.googleusercontent.com/a/default-user=s96-c",
                role: "ciudadano",
                estado: "aprobado",
                emailVerified: true,
                lastLogin: new Date().toISOString(),
              };
              onRegister(u);
            } else {
              u = { 
                ...u, 
                photoURL: gPhoto || u.photoURL || "https://lh3.googleusercontent.com/a/default-user=s96-c", 
                nombre: gName || u.nombre,
                emailVerified: true,
                lastLogin: new Date().toISOString(),
              };
              onRegister(u);
            }
            onLogin(u);
            return;
          }
        } catch (nativeErr) {
          console.log("Aviso Google Signin nativo:", nativeErr);
        } finally {
          setLoadingGoogle(false);
        }
      }
    }
  }

  // Colores adaptados a modo claro u oscuro para las tarjetas e inputs
  const palette = {
    screenBg: isDark ? "#121212" : "#e3efe6",
    cardBg: isDark ? "#1e1e1e" : "#ffffff",
    btnPrimary: "#2f483a",
    textPrimary: isDark ? "#f1f3f4" : "#243329",
    textMuted: isDark ? "#9ca3af" : "#5d6d63",
    inputBg: isDark ? "#282a29" : "#f3f5f4",
    inputBorder: isDark ? "#383c39" : "#e6ebe8",
    accentYellow: "#f5b800",
    linkText: isDark ? "#60a5fa" : "#2f483a",
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.container, { backgroundColor: palette.screenBg }]}
    >
      {/* ========================================================
          PANTALLA 1: BIENVENIDA (ESTILO PLANTLY)
          ======================================================== */}
      {mode === "welcome" && (
        <ScrollView
          contentContainerStyle={styles.welcomeWrap}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {/* Título Superior */}
          <View style={styles.welcomeHeader}>
            <Text style={[styles.welcomeSubTitle, { color: palette.textPrimary }]}>
              Bienvenido a
            </Text>
            <View style={styles.welcomeBrandRow}>
              <Text style={[styles.welcomeBrand, { color: palette.textPrimary }]}>
                ValdiviApp.
              </Text>
              <View style={[styles.brandDot, { backgroundColor: palette.accentYellow }]} />
            </View>
          </View>

          {/* Silueta orgánica blanca con la ilustración en acuarela (Zorro y Cascada) */}
          <View style={styles.blobOuter}>
            <View style={[styles.organicBlob, isDark && { backgroundColor: "#1e1e1e" }]}>
              <Image
                source={require("../../assets/login-bg.png")}
                style={styles.blobImage}
                resizeMode="cover"
              />
            </View>
          </View>

          {/* Bloque inferior: Resumen y Botón Comenzar */}
          <View style={styles.welcomeBottom}>
            <Text style={[styles.welcomeDesc, { color: palette.textMuted }]}>
              Explora rutas seguras, reporta alertas en tiempo real y conecta con tu entorno en Valdivia.
            </Text>

            {/* Botón Principal Comenzar */}
            <Pressable
              style={({ pressed }) => [
                styles.btnPrimaryPill,
                { backgroundColor: palette.btnPrimary },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
              onPress={() => {
                setError("");
                setOkMsg("");
                setMode("login");
              }}
            >
              <Text style={styles.btnPrimaryText}>Comenzar</Text>
            </Pressable>

            {/* Enlace Explorar como invitado */}
            <Pressable onPress={onSkip} style={styles.skipBtn}>
              <Text style={[styles.skipText, { color: palette.textMuted }]}>
                Explorar como invitado
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      )}

      {/* ========================================================
          PANTALLA 2: INICIAR SESIÓN (CABECERA ACUARELA + TARJETA BLANCA)
          ======================================================== */}
      {mode === "login" && (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Cabecera Superior con la Ilustración de Acuarela (~36% altura) */}
          <View style={styles.headerBannerContainer}>
            <Image
              source={require("../../assets/login-bg.png")}
              style={styles.headerBannerImg}
              resizeMode="cover"
            />

            {/* Botón Volver a Bienvenida (Arriba a la izquierda) */}
            <Pressable
              style={styles.glassFloatingBtnLeft}
              onPress={() => {
                setError("");
                setOkMsg("");
                setMode("welcome");
              }}
            >
              <MaterialIcons name="arrow-back" size={20} color="#293830" />
            </Pressable>

            {/* Badge Flotante con Logo de ValdiviApp (Arriba a la derecha) */}
            <View style={styles.glassFloatingBadge}>
              <Image
                source={require("../../assets/logo.png")}
                style={styles.floatingLogoImg}
                resizeMode="contain"
              />
            </View>
          </View>

          {/* Tarjeta Blanca Inferior Redondeada (Estilo Plantly Sign In) */}
          <View style={[styles.bottomCard, { backgroundColor: palette.cardBg }]}>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Iniciar sesión
            </Text>
            <Text style={[styles.cardSubTitle, { color: palette.textMuted }]}>
              Ingresa tus credenciales para continuar
            </Text>

            {/* Campo: Usuario o Correo */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textMuted }]}>
                Usuario o Correo
              </Text>
              <View
                style={[
                  styles.pillInputContainer,
                  { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                ]}
              >
                <MaterialIcons name="mail-outline" size={18} color="#8a9a8f" style={styles.inputIcon} />
                <TextInput
                  style={[styles.pillTextInput, { color: palette.textPrimary }]}
                  placeholder="tu@correo.cl"
                  placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={(val) => {
                    setEmail(val);
                    setError("");
                  }}
                />
              </View>
            </View>

            {/* Campo: Contraseña */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textMuted }]}>
                Contraseña
              </Text>
              <View
                style={[
                  styles.pillInputContainer,
                  { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                ]}
              >
                <MaterialIcons name="lock-outline" size={18} color="#8a9a8f" style={styles.inputIcon} />
                <TextInput
                  style={[styles.pillTextInput, { color: palette.textPrimary }]}
                  placeholder="••••••••••••"
                  placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    setError("");
                  }}
                />
                <Pressable
                  onPress={() => setShowPassword(!showPassword)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <MaterialIcons
                    name={showPassword ? "visibility-off" : "visibility"}
                    size={18}
                    color="#8a9a8f"
                  />
                </Pressable>
              </View>
            </View>

            {/* Opciones: Recordarme & Olvidaste tu clave */}
            <View style={styles.optionsRow}>
              <Pressable
                style={styles.rememberMeRow}
                onPress={() => setRememberMe(!rememberMe)}
              >
                <MaterialIcons
                  name={rememberMe ? "check-box" : "check-box-outline-blank"}
                  size={19}
                  color={rememberMe ? palette.btnPrimary : "#9ca3af"}
                />
                <Text style={[styles.rememberMeText, { color: palette.textMuted }]}>
                  Recordarme
                </Text>
              </Pressable>

              <Pressable onPress={handleForgotPassword}>
                <Text style={[styles.forgotPasswordText, { color: palette.textMuted }]}>
                  ¿Olvidaste tu clave?
                </Text>
              </Pressable>
            </View>

            {/* Mensajes de Alerta / Éxito */}
            {error ? (
              <View style={styles.alertError}>
                <MaterialIcons name="error-outline" size={16} color="#dc2626" />
                <Text style={styles.alertErrorText}>{error}</Text>
              </View>
            ) : null}

            {okMsg ? (
              <View style={styles.alertSuccess}>
                <MaterialIcons name="check-circle" size={16} color="#16a34a" />
                <Text style={styles.alertSuccessText}>{okMsg}</Text>
              </View>
            ) : null}

            {/* Botón Principal: Ingresar */}
            <Pressable
              style={({ pressed }) => [
                styles.btnPrimaryPill,
                { backgroundColor: palette.btnPrimary, marginTop: 12 },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
                loading && { opacity: 0.6 },
              ]}
              onPress={handleLogin}
              disabled={loading}
            >
              <Text style={styles.btnPrimaryText}>
                {loading ? "Iniciando sesión..." : "Ingresar"}
              </Text>
            </Pressable>

            {/* Separador Google */}
            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: palette.inputBorder }]} />
              <Text style={[styles.dividerText, { color: palette.textMuted }]}>o continuar con</Text>
              <View style={[styles.dividerLine, { backgroundColor: palette.inputBorder }]} />
            </View>

            {/* Botón Continuar con Google */}
            <Pressable
              style={({ pressed }) => [
                styles.btnGooglePill,
                { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
                loadingGoogle && { opacity: 0.6 },
              ]}
              onPress={handleGoogleSignIn}
              disabled={loadingGoogle}
            >
              <FontAwesome5 name="google" size={16} color="#ea4335" style={{ marginRight: 8 }} />
              <Text style={[styles.btnGoogleText, { color: palette.textPrimary }]}>
                {loadingGoogle ? "Conectando con Google..." : "Continuar con Google"}
              </Text>
            </Pressable>

            {/* Pie: Enlace a Registro y Modo Invitado */}
            <View style={styles.cardFooter}>
              <Text style={[styles.footerText, { color: palette.textMuted }]}>
                ¿No tienes una cuenta?{" "}
                <Text
                  style={[styles.footerLink, { color: palette.linkText }]}
                  onPress={() => {
                    setError("");
                    setOkMsg("");
                    setMode("register");
                  }}
                >
                  Regístrate
                </Text>
              </Text>

              <Pressable onPress={onSkip} style={{ marginTop: 12 }}>
                <Text style={[styles.skipText, { color: palette.textMuted }]}>
                  Continuar como invitado
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      )}

      {/* ========================================================
          PANTALLA 3: CREAR CUENTA / REGISTRO
          ======================================================== */}
      {mode === "register" && (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Cabecera Superior */}
          <View style={styles.headerBannerContainer}>
            <Image
              source={require("../../assets/login-bg.png")}
              style={styles.headerBannerImg}
              resizeMode="cover"
            />
            <Pressable
              style={styles.glassFloatingBtnLeft}
              onPress={() => {
                setError("");
                setOkMsg("");
                setMode("login");
              }}
            >
              <MaterialIcons name="arrow-back" size={20} color="#293830" />
            </Pressable>

            <View style={styles.glassFloatingBadge}>
              <Image
                source={require("../../assets/logo.png")}
                style={styles.floatingLogoImg}
                resizeMode="contain"
              />
            </View>
          </View>

          {/* Tarjeta Redondeada */}
          <View style={[styles.bottomCard, { backgroundColor: palette.cardBg }]}>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Crear cuenta
            </Text>
            <Text style={[styles.cardSubTitle, { color: palette.textMuted }]}>
              Únete a la red comunitaria de Valdivia
            </Text>

            {/* Nombre */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textMuted }]}>
                Nombre completo
              </Text>
              <View
                style={[
                  styles.pillInputContainer,
                  { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                ]}
              >
                <MaterialIcons name="person-outline" size={18} color="#8a9a8f" style={styles.inputIcon} />
                <TextInput
                  style={[styles.pillTextInput, { color: palette.textPrimary }]}
                  placeholder="Ej. Pablo Soto"
                  placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                  value={nombre}
                  onChangeText={setNombre}
                />
              </View>
            </View>

            {/* Correo */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textMuted }]}>
                Correo electrónico
              </Text>
              <View
                style={[
                  styles.pillInputContainer,
                  { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                ]}
              >
                <MaterialIcons name="mail-outline" size={18} color="#8a9a8f" style={styles.inputIcon} />
                <TextInput
                  style={[styles.pillTextInput, { color: palette.textPrimary }]}
                  placeholder="tu@gmail.com"
                  placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>
            </View>

            {/* Teléfono */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textMuted }]}>
                Teléfono de contacto (opcional)
              </Text>
              <View
                style={[
                  styles.pillInputContainer,
                  { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                ]}
              >
                <MaterialIcons name="phone" size={18} color="#8a9a8f" style={styles.inputIcon} />
                <TextInput
                  style={[styles.pillTextInput, { color: palette.textPrimary }]}
                  placeholder="+56912345678"
                  placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                  keyboardType="phone-pad"
                  value={telefono}
                  onChangeText={setTelefono}
                />
              </View>
            </View>

            {/* Contraseña */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: palette.textMuted }]}>
                Contraseña
              </Text>
              <View
                style={[
                  styles.pillInputContainer,
                  { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                ]}
              >
                <MaterialIcons name="lock-outline" size={18} color="#8a9a8f" style={styles.inputIcon} />
                <TextInput
                  style={[styles.pillTextInput, { color: palette.textPrimary }]}
                  placeholder="Mínimo 6 caracteres"
                  placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={setPassword}
                />
                <Pressable
                  onPress={() => setShowPassword(!showPassword)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <MaterialIcons
                    name={showPassword ? "visibility-off" : "visibility"}
                    size={18}
                    color="#8a9a8f"
                  />
                </Pressable>
              </View>
            </View>

            {/* Alertas */}
            {error ? (
              <View style={styles.alertError}>
                <MaterialIcons name="error-outline" size={16} color="#dc2626" />
                <Text style={styles.alertErrorText}>{error}</Text>
              </View>
            ) : null}

            {okMsg ? (
              <View style={styles.alertSuccess}>
                <MaterialIcons name="check-circle" size={16} color="#16a34a" />
                <Text style={styles.alertSuccessText}>{okMsg}</Text>
              </View>
            ) : null}

            {/* Botón Principal: Registrarse */}
            <Pressable
              style={({ pressed }) => [
                styles.btnPrimaryPill,
                { backgroundColor: palette.btnPrimary, marginTop: 14 },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
                loading && { opacity: 0.6 },
              ]}
              onPress={handleRegister}
              disabled={loading}
            >
              <Text style={styles.btnPrimaryText}>
                {loading ? "Creando cuenta..." : "Crear cuenta"}
              </Text>
            </Pressable>

            {/* Separador Google */}
            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: palette.inputBorder }]} />
              <Text style={[styles.dividerText, { color: palette.textMuted }]}>o registrarse con</Text>
              <View style={[styles.dividerLine, { backgroundColor: palette.inputBorder }]} />
            </View>

            {/* Botón Google */}
            <Pressable
              style={({ pressed }) => [
                styles.btnGooglePill,
                { backgroundColor: palette.inputBg, borderColor: palette.inputBorder },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
                loadingGoogle && { opacity: 0.6 },
              ]}
              onPress={handleGoogleSignIn}
              disabled={loadingGoogle}
            >
              <FontAwesome5 name="google" size={16} color="#ea4335" style={{ marginRight: 8 }} />
              <Text style={[styles.btnGoogleText, { color: palette.textPrimary }]}>
                {loadingGoogle ? "Conectando con Google..." : "Registrarse con Google"}
              </Text>
            </Pressable>

            <View style={styles.cardFooter}>
              <Text style={[styles.footerText, { color: palette.textMuted }]}>
                ¿Ya tienes una cuenta?{" "}
                <Text
                  style={[styles.footerLink, { color: palette.linkText }]}
                  onPress={() => {
                    setError("");
                    setOkMsg("");
                    setMode("login");
                  }}
                >
                  Inicia sesión
                </Text>
              </Text>
            </View>
          </View>
        </ScrollView>
      )}

      {/* ========================================================
          MODAL: RECUPERAR CONTRASEÑA POR CORREO (FIREBASE AUTH)
          ======================================================== */}
      <Modal
        visible={showResetModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowResetModal(false)}
      >
        <View style={styles.resetModalOverlay}>
          <View style={[styles.resetModalBox, { backgroundColor: palette.cardBg }]}>
            <View style={styles.resetModalHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <MaterialIcons name="lock-reset" size={22} color={palette.btnPrimary} />
                <Text style={[styles.resetModalTitle, { color: palette.textPrimary }]}>
                  Recuperar Contraseña
                </Text>
              </View>
              <Pressable
                onPress={() => setShowResetModal(false)}
                style={styles.closeBtn}
              >
                <MaterialIcons name="close" size={20} color={palette.textMuted} />
              </Pressable>
            </View>

            <Text style={[styles.resetModalDesc, { color: palette.textMuted }]}>
              Ingresa tu correo electrónico registrado y te enviaremos un enlace oficial de Firebase para restablecer tu contraseña.
            </Text>

            <View
              style={[
                styles.pillInputContainer,
                { backgroundColor: palette.inputBg, borderColor: palette.inputBorder, marginVertical: 14 },
              ]}
            >
              <MaterialIcons name="mail-outline" size={18} color="#8a9a8f" style={styles.inputIcon} />
              <TextInput
                style={[styles.pillTextInput, { color: palette.textPrimary }]}
                placeholder="tu@correo.cl"
                placeholderTextColor={isDark ? "#6b7280" : "#9ca3af"}
                autoCapitalize="none"
                keyboardType="email-address"
                value={resetEmail}
                onChangeText={(val) => {
                  setResetEmail(val);
                  setResetError("");
                }}
              />
            </View>

            {resetError ? (
              <View style={styles.alertError}>
                <MaterialIcons name="error-outline" size={16} color="#dc2626" />
                <Text style={styles.alertErrorText}>{resetError}</Text>
              </View>
            ) : null}

            {resetMsg ? (
              <View style={styles.alertSuccess}>
                <MaterialIcons name="check-circle" size={16} color="#16a34a" />
                <Text style={styles.alertSuccessText}>{resetMsg}</Text>
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.btnPrimaryPill,
                { backgroundColor: palette.btnPrimary, marginTop: 10 },
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
                resetLoading && { opacity: 0.6 },
              ]}
              onPress={handleSendPasswordReset}
              disabled={resetLoading}
            >
              <Text style={styles.btnPrimaryText}>
                {resetLoading ? "Enviando enlace..." : "Enviar enlace de recuperación"}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },

  // ==========================================
  // ESTILOS PANTALLA 1: BIENVENIDA
  // ==========================================
  welcomeWrap: {
    flexGrow: 1,
    paddingHorizontal: 28,
    paddingTop: 16,
    paddingBottom: 28,
    justifyContent: "space-between",
  },
  welcomeHeader: {
    marginTop: 4,
  },
  welcomeSubTitle: {
    fontSize: 24,
    fontWeight: "400",
    letterSpacing: -0.3,
  },
  welcomeBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  welcomeBrand: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  brandDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    marginLeft: 7,
    marginTop: 6,
  },

  // Contenedor orgánico central (Plantly Organic Blob)
  blobOuter: {
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 18,
  },
  organicBlob: {
    width: SCREEN_HEIGHT < 680 ? 210 : 250,
    height: SCREEN_HEIGHT < 680 ? 200 : 240,
    backgroundColor: "#ffffff",
    borderRadius: 44,
    overflow: "hidden",
    shadowColor: "#1e3328",
    shadowOpacity: 0.12,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 24,
    elevation: 8,
  },
  blobImage: {
    width: "100%",
    height: "100%",
  },

  // Parte inferior de bienvenida
  welcomeBottom: {
    alignItems: "center",
    width: "100%",
  },
  welcomeDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    paddingHorizontal: 8,
    marginBottom: 28,
    opacity: 0.9,
  },

  // ==========================================
  // ESTILOS PANTALLA 2 & 3: LOGIN / REGISTRO
  // ==========================================
  headerBannerContainer: {
    width: "100%",
    height: SCREEN_HEIGHT < 680 ? 200 : 235,
    position: "relative",
    overflow: "hidden",
  },
  headerBannerImg: {
    width: "100%",
    height: "100%",
  },
  glassFloatingBtnLeft: {
    position: "absolute",
    top: 14,
    left: 18,
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    padding: 8,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
    zIndex: 10,
  },
  glassFloatingBadge: {
    position: "absolute",
    top: 14,
    right: 18,
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    padding: 7,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
    zIndex: 10,
  },
  floatingLogoImg: {
    width: 28,
    height: 28,
  },

  // Tarjeta Blanca Redondeada
  bottomCard: {
    flex: 1,
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    paddingHorizontal: 28,
    paddingTop: 24,
    paddingBottom: 32,
    marginTop: -22,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.06,
    shadowRadius: 18,
    elevation: 10,
  },
  cardTitle: {
    fontSize: 23,
    fontWeight: "800",
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  cardSubTitle: {
    fontSize: 12,
    marginBottom: 18,
    opacity: 0.85,
  },

  // Inputs estilo Píldora
  fieldGroup: {
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: "600",
    marginBottom: 6,
    marginLeft: 4,
  },
  pillInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 9999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === "ios" ? 12 : 9,
  },
  inputIcon: {
    marginRight: 10,
  },
  pillTextInput: {
    flex: 1,
    fontSize: 13.5,
    padding: 0,
  },

  // Opciones: Recordarme & Olvidaste
  optionsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 2,
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  rememberMeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rememberMeText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  forgotPasswordText: {
    fontSize: 11.5,
    fontWeight: "500",
    textDecorationLine: "underline",
  },

  // Botón Principal Píldora
  btnPrimaryPill: {
    width: "100%",
    borderRadius: 9999,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#2f483a",
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
    elevation: 4,
  },
  btnPrimaryText: {
    color: "#ffffff",
    fontSize: 14.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },

  // Feedback de Alerta / Éxito
  alertError: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fef2f2",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 10,
    gap: 6,
  },
  alertErrorText: {
    color: "#dc2626",
    fontSize: 12,
    flex: 1,
  },
  alertSuccess: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#bbf7d0",
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 10,
    gap: 6,
  },
  alertSuccessText: {
    color: "#16a34a",
    fontSize: 12,
    flex: 1,
  },

  // Footer
  cardFooter: {
    marginTop: 18,
    alignItems: "center",
  },
  footerText: {
    fontSize: 11.5,
  },
  footerLink: {
    fontWeight: "800",
    textDecorationLine: "underline",
  },
  skipBtn: {
    marginTop: 14,
    paddingVertical: 4,
  },
  skipText: {
    fontSize: 12,
    fontWeight: "600",
    textDecorationLine: "underline",
    textAlign: "center",
  },

  // Separador Google
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 14,
    paddingHorizontal: 8,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 11.5,
    marginHorizontal: 10,
    fontWeight: "500",
  },

  // Botón Google
  btnGooglePill: {
    width: "100%",
    borderRadius: 9999,
    paddingVertical: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  btnGoogleText: {
    fontSize: 13.5,
    fontWeight: "700",
  },

  // Modal Recuperar Contraseña
  resetModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  resetModalBox: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 28,
    padding: 24,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  resetModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  resetModalTitle: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  resetModalDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 4,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.05)",
    alignItems: "center",
    justifyContent: "center",
  },
});
