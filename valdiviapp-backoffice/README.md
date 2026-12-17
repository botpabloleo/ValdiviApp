# ValdiviApp Backoffice y Portada Web

Aplicación web en React 19 y Vite 8 que incluye la portada pública de descarga (`/`) y el panel administrativo de moderación, eventos, campañas solidarias, grifos, usuarios y analítica territorial (`/admin`), sincronizados en tiempo real con Cloud Firestore.

## Configuración

1. Copia el archivo de variables de entorno:
   ```bash
   cp .env.example .env
   ```
2. Completa tus credenciales de Firebase en `.env`.
3. Instala las dependencias e inicia el servidor de desarrollo:
   ```bash
   npm install
   npm run dev
   ```

## Scripts disponibles

- `npm run dev`: inicia el entorno local con Vite (`http://localhost:5173/` y `/admin`).
- `npm run lint`: ejecuta el análisis estático con Oxlint.
- `npm run build`: genera la compilación de producción en `dist/`.
- `npm run preview`: previsualiza localmente el build de producción.
