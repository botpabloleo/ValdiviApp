// Punto de entrada del panel web (backoffice).
// Monta la aplicación en el DOM e importa los estilos base de Leaflet
// para que los mapas del panel se vean bien desde el primer render.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import 'leaflet/dist/leaflet.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
