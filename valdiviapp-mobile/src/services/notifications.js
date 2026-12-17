/**
 * Servicio de notificaciones push para ValdiviApp.
 * Registra el token Expo/FCM del dispositivo, configura el canal prioritario en Android
 * y envía avisos de emergencia usando la API de Expo Notifications.
 */
import { Platform } from 'react-native';

// Pide permisos al usuario y obtiene el token push del dispositivo físico (en emulador no funciona)
export async function registerForPushNotificationsAsync() {
  let token = null;

  try {
    // Importación dinámica para prevenir errores en entornos sin expo-notifications instalado aún
    const Notifications = await import('expo-notifications');
    const Device = await import('expo-device');

    // Configurar el comportamiento cuando la app está abierta (foreground)
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      
      if (finalStatus !== 'granted') {
        console.warn('Permiso de notificaciones push no concedido por el usuario.');
        return null;
      }

      // Obtener el token de push (FCM / Expo)
      const tokenData = await Notifications.getExpoPushTokenAsync();
      token = tokenData.data;
      console.log('Push Token registrado:', token);
    } else {
      console.log('Se requiere un dispositivo físico para recibir notificaciones push reales.');
    }

    // Canal prioritario para emergencias en Android
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('emergencias-valdivia', {
        name: 'Emergencias Comunales Valdivia',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#dc2626',
        sound: 'default',
        enableVibrate: true,
      });
    }
  } catch (error) {
    console.warn('Expo Notifications no está instalado o requiere configuración nativa:', error.message);
  }

  return token;
}

// Envía una notificación push puntual a través del servicio de Expo usando el canal de emergencias
export async function sendPushNotification(pushToken, titulo, cuerpo, data = {}) {
  const message = {
    to: pushToken,
    sound: 'default',
    title: titulo,
    body: cuerpo,
    data: data,
    channelId: 'emergencias-valdivia',
    priority: 'high',
  };

  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(message),
    });
    return await response.json();
  } catch (error) {
    console.error('Error enviando notificación push:', error);
    return null;
  }
}
