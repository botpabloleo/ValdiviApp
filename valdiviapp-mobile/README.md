# ValdiviApp Mobile

Cliente móvil multiplataforma construido con React Native y Expo para la gestión comunitaria de emergencias, eventos locales, campañas de ayuda solidaria y consulta offline de grifos urbanos en Valdivia.

## Configuración

1. Copia el archivo de variables de entorno:
   ```bash
   cp .env.example .env
   ```
2. Completa tus credenciales de Firebase y Google OAuth en `.env`.
3. Instala las dependencias e inicia Expo:
   ```bash
   npm install
   npm start
   ```

## Scripts disponibles

- `npm start`: inicia el servidor de desarrollo de Expo.
- `npm run android`: compila y ejecuta en emulador o dispositivo Android conectado.
- `npm run web`: abre la vista web de Expo.
- `npm run ota`: publica una actualización Over-The-Air mediante EAS Updates.
