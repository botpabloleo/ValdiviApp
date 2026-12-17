// Pantalla de acceso al panel administrativo mediante Firebase Auth.
// Gestiona la persistencia de sesión, bloqueo temporal por intentos fallidos,
// recuperación de contraseña por correo y descarga directa del APK Android.

import { useState } from 'react';
import { Eye, EyeOff, Download, ArrowLeft } from 'lucide-react';
import { signInWithEmailAndPassword, sendPasswordResetEmail, setPersistence, browserSessionPersistence } from 'firebase/auth';
import { auth } from '../firebase';

// Formulario de acceso para administradores de ValdiviApp.
export default function Login({ onBack }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  // Estado local para frenar intentos repetidos bloqueando 60 segundos tras 5 fallos
  const [failCount, setFailCount] = useState(0);
  const [lockoutTime, setLockoutTime] = useState(0);

  // Inicia sesión en Firebase Auth y restringe la persistencia a la sesión actual del navegador
  const submit = async (e) => {
    e.preventDefault();
    if (lockoutTime > Date.now()) {
      const waitSec = Math.ceil((lockoutTime - Date.now()) / 1000);
      setError(`Demasiados intentos fallidos. Por seguridad, espera ${waitSec} segundos.`);
      return;
    }
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const cleanUser = email.trim();
      // Si se ingresa solo el nombre de usuario sin dominio, completamos con @valdivia.cl
      const loginEmail = cleanUser.includes('@') ? cleanUser : `${cleanUser}@valdivia.cl`;
      await setPersistence(auth, browserSessionPersistence);
      await signInWithEmailAndPassword(auth, loginEmail, password);
      setFailCount(0);
    } catch (err) {
      console.error(err);
      const nextFails = failCount + 1;
      setFailCount(nextFails);
      // Bloquea el formulario por 60 segundos si Firebase limita la cuenta o al llegar a 5 errores
      if (err.code === 'auth/too-many-requests' || nextFails >= 5) {
        setLockoutTime(Date.now() + 60000);
        setError('Demasiados intentos fallidos. Acceso bloqueado temporalmente por 60 segundos por seguridad.');
      } else {
        setError('Usuario o contraseña incorrectos.');
      }
      setLoading(false);
    }
  };

  // Envía el enlace de recuperación usando la misma regla de usuario o correo completo
  const handleResetPassword = async () => {
    setError('');
    setInfo('');
    const cleanUser = email.trim();
    if (!cleanUser) {
      setError('Ingresa tu correo en el campo Usuario para recuperar tu contraseña.');
      return;
    }
    const loginEmail = cleanUser.includes('@') ? cleanUser : `${cleanUser}@valdivia.cl`;
    try {
      await sendPasswordResetEmail(auth, loginEmail);
      setInfo('Se envió un enlace de recuperación a tu correo.');
    } catch (err) {
      setError('No se pudo enviar el correo de recuperación.');
    }
  };

  // Incluye botón opcional para volver a la portada, toggle de contraseña y descarga directa del APK
  return (
    <div className="vlogin-screen">
      {/* Ilustración de fondo (cascada, bosque y zorro) */}
      <div className="vlogin-bg" aria-hidden="true" />

      {/* Tarjeta blanca de inicio de sesión */}
      <form className="vlogin-card" onSubmit={submit}>
        {onBack && (
          <div style={{ marginBottom: 8 }}>
            <button
              type="button"
              onClick={onBack}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'none',
                border: 'none',
                padding: '4px 0',
                fontSize: 12.5,
                fontWeight: 600,
                color: '#64748b',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={14} /> Volver a página principal
            </button>
          </div>
        )}
        <div className="vlogin-card-head">
          <img src="/logo.png" alt="ValdiviApp" className="vlogin-logo" />
          <h1>Iniciar sesión</h1>
        </div>

        <div className="vlogin-field">
          <label htmlFor="login-email">USUARIO</label>
          <input
            id="login-email"
            type="text"
            autoComplete="username"
            placeholder="usuario"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="vlogin-field">
          <label htmlFor="login-password">CONTRASEÑA</label>
          <div className="vlogin-pass-wrap">
            <input
              id="login-password"
              type={showPass ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="**********"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="vlogin-eye"
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            >
              {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        <div className="vlogin-forgot-row">
          <button type="button" className="vlogin-forgot-link" onClick={handleResetPassword}>
            Olvidaste tu<br />contraseña?
          </button>
        </div>

        {error && <div className="vlogin-msg error">{error}</div>}
        {info && <div className="vlogin-msg info">{info}</div>}

        <div className="vlogin-submit-row">
          <button id="login-submit" type="submit" className="vlogin-btn" disabled={loading}>
            {loading ? 'Iniciando…' : 'Iniciar'}
          </button>
        </div>

        <div style={{ marginTop: 14, textAlign: 'center' }}>
          <a
            href="https://github.com/botpabloleo/valdiviapp-downloads/releases/download/v2.0.0/ValdiviApp.apk"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              fontWeight: 700,
              color: '#0284c7',
              textDecoration: 'none',
              padding: '7px 14px',
              borderRadius: 999,
              background: 'rgba(2, 132, 199, 0.09)',
              border: '1px solid rgba(2, 132, 199, 0.25)',
            }}
          >
            <Download size={14} /> Descargar App Android (.apk)
          </a>
        </div>

        <div className="vlogin-brand-foot">
          <span>Valdivi</span><b>App</b>
        </div>
      </form>
    </div>
  );
}
