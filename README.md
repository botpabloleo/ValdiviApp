# ValdiviApp

Plataforma móvil y web para la gestión comunitaria de emergencias, coordinación vecinal y apoyo operativo en Valdivia, Chile.

Reúne una aplicación Android desarrollada con React Native y Expo, una portada pública de descarga y un panel web de administración (backoffice) en React + Vite sincronizados en tiempo real sobre Firebase.

- **Sitio en producción:** [https://valdiviapp.web.app](https://valdiviapp.web.app)

## Capturas del sistema

### Panel web de administración (`/admin`)
Mapa en vivo de alertas ciudadanas, red de 989 grifos georreferenciados, métricas semanales y control de moderación por roles.

![Panel web de administración ValdiviApp](docs/images/backoffice-dashboard.png)

### Portal público de descarga
Portada web responsiva con acceso directo al instalador Android (`.apk`) y código QR.

<img width="1917" height="913" alt="image" src="https://github.com/user-attachments/assets/c3882056-5310-4bc4-bfb6-4937e08a302a" />


## Arquitectura general

![Diagrama de arquitectura de ValdiviApp](docs/images/arquitectura.png)

## Funcionalidades principales

- **Reportes ciudadanos georreferenciados:** envío de alertas urbanas (incendios, inundaciones, cortes de tránsito y otras contingencias) con validación GPS de proximidad en un radio de 300 m, agrupación automática de reportes duplicados en 200 m mediante la fórmula de Haversine y votación comunitaria en 500 m (ocultamiento automático al acumular 3 votos negativos).
- **Gestión de evidencia fotográfica:** soporte para imágenes de hasta 20 MB con compresión en el dispositivo a JPEG (~60–90 KB) y sincronización distribuida en Firestore (`/cloudPhotos`).
- **Módulos comunitarios:** agenda de eventos locales con caducidad automática al cumplirse la fecha y hora de término, campañas verificadas de ayuda solidaria por familia y buzón ciudadano con opción de envío anónimo.
- **Capa offline de infraestructura hídrica:** consulta sin conexión a internet de 989 grifos urbanos almacenados localmente en `AsyncStorage`, cálculo del punto más cercano y lectura por síntesis de voz (TTS) para personal acreditado.
- **Panel web de administración (`/admin`):** moderación de reportes, gestión de usuarios y roles, validación de credenciales con eliminación de fotografía tras revisión, analítica territorial con gráficos y bitácora de auditoría inmutable.
- **Seguridad y distribución:** reglas declarativas de seguridad RBAC en Cloud Firestore (`firestore.rules`), portada web alojada en Firebase Hosting y actualizaciones remotas OTA mediante `expo-updates`.

## Stack tecnológico

- **App móvil (`valdiviapp-mobile`):** React Native, Expo, `expo-location`, `expo-image-picker`, `expo-updates`, `react-native-webview` (Leaflet + OpenStreetMap), `AsyncStorage`.
- **Panel web y portada (`valdiviapp-backoffice`):** React 19, Vite 8, Leaflet (`react-leaflet`), Recharts, Lucide Icons, Oxlint.
- **Backend y despliegue:** Firebase Authentication (Email + Google OAuth 2.0), Cloud Firestore, Firebase Hosting y EAS Updates (OTA).

## Estructura del proyecto

```text
.
├── valdiviapp-mobile/          # Aplicación móvil (React Native + Expo)
│   ├── App.js                  # Punto de entrada, sesión, navegación y reglas de negocio
│   ├── app.json                # Configuración de Expo y actualizaciones OTA
│   ├── eas.json                # Perfiles de compilación APK y canales EAS
│   └── src/
│       ├── firebase.js         # Inicialización de Firebase Auth y Firestore
│       ├── store.js            # Sincronización híbrida (Firestore + AsyncStorage)
│       ├── screens/            # Mapa, reportes, eventos, ayuda, validación, auth y usuarios
│       ├── services/           # Compresión de fotos (/cloudPhotos), GPS, hápticos y avisos
│       └── components/         # Componentes reutilizables y contexto de accesibilidad
├── valdiviapp-backoffice/      # Portada pública y panel web administrativo (React + Vite)
│   ├── public/                 # Recursos estáticos e imágenes editoriales
│   └── src/
│       ├── App.jsx             # Enrutamiento público (/) y acceso administrativo (/admin)
│       ├── firebase.js         # Cliente Firebase Web (sesión por pestaña)
│       ├── store.js            # Transacciones en tiempo real y normalización de estado
│       ├── views/              # Landing, Login, Overview, Reports, Events, Aid, Hydrants, Users, Audit
│       └── components/         # LiveMap, formularios, Layout y componentes UI
├── firebase.json               # Configuración de Firebase Hosting, headers de seguridad y rewrites
├── firestore.rules             # Reglas de seguridad RBAC y validación de esquemas en Firestore
└── PRIVACY_POLICY.md           # Política de privacidad
```

## Requisitos previos

- Node.js 20+ (recomendado v22 LTS) y `npm`
- Proyecto configurado en [Firebase](https://console.firebase.google.com/) con Authentication y Cloud Firestore habilitados
- Para pruebas móviles: emulador Android (Android Studio) o dispositivo físico Android

## Instalación y ejecución en local

### 1. Clonar el repositorio

```bash
git clone https://github.com/botpabloleo/ValdiviApp.git
cd ValdiviApp
```

### 2. Panel web y portada (`valdiviapp-backoffice`)

```bash
cd valdiviapp-backoffice
cp .env.example .env
# Completar .env con las variables de tu proyecto Firebase
npm install
npm run dev
```

- Portada pública: `http://localhost:5173/`
- Panel de administración: `http://localhost:5173/admin`

Scripts disponibles:
```bash
npm run lint     # Análisis estático con Oxlint
npm run build    # Compilación de producción en dist/
npm run preview  # Vista previa local del build de producción
```

### 3. Aplicación móvil (`valdiviapp-mobile`)

```bash
cd valdiviapp-mobile
cp .env.example .env
# Completar .env con las variables de Firebase y Google OAuth
npm install
npm start
```

Scripts disponibles:
```bash
npm run android  # Ejecutar en emulador o dispositivo Android conectado
npm run web      # Ejecutar vista web con Expo
npm run ota      # Publicar actualización OTA en canal preview (requiere EAS CLI)
```

### 4. Despliegue de reglas y Hosting (opcional)

Desde la raíz del proyecto con Firebase CLI autenticado:

```bash
firebase deploy --only firestore:rules
firebase deploy --only hosting
```
