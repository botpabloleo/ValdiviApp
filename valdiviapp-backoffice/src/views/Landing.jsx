/*
 * Página pública principal de ValdiviApp en el sitio web del proyecto.
 * Presenta las funciones de la app móvil, los datos del diagnóstico en Valdivia
 * y la descarga directa del instalador Android (.apk) con código QR.
 */
import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Copy,
  Download,
  Flame,
  HeartHandshake,
  List,
  MapPin,
  QrCode,
  Share2,
  Volume2,
  X,
} from 'lucide-react';
import '../landing.css';

// URL fija del release en GitHub donde alojamos el APK firmado para descarga directa
export const APK_DOWNLOAD_URL =
  'https://github.com/botpabloleo/valdiviapp-downloads/releases/download/v2.0.0/ValdiviApp.apk';

// Lista de capítulos compartida entre el menú, el riel lateral y el contador inferior
const CHAPTERS = [
  { id: 'capitulo-01', num: '01', title: 'Portada · Territorio y Comunidad' },
  { id: 'capitulo-02', num: '02', title: 'Evidencia Local en Valdivia' },
  { id: 'capitulo-03', num: '03', title: 'Red Barrial en Tiempo Real' },
  { id: 'capitulo-04', num: '04', title: 'Resiliencia Offline y Grifos' },
  { id: 'capitulo-05', num: '05', title: 'Descarga Directa y Código QR' },
];

export default function Landing() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isDarkZone, setIsDarkZone] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharedOk, setSharedOk] = useState(false);
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [heroScroll, setHeroScroll] = useState(0);

  // Activamos el scroll de página completa al entrar a esta vista y lo quitamos al desmontar
  useEffect(() => {
    document.documentElement.classList.add('agy-scroll-enabled');
    document.body.classList.add('agy-scroll-enabled');
    return () => {
      document.documentElement.classList.remove('agy-scroll-enabled');
      document.body.classList.remove('agy-scroll-enabled');
    };
  }, []);

  // Seguimos el scroll para animar la portada, marcar el capítulo activo y adaptar la barra superior
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      // Normalizamos el primer tramo de scroll (0 a 560 px) para mover las fotos de portada
      setIsScrolled(y > 40);
      setHeroScroll(Math.min(1, Math.max(0, y / 560)));

      // Tomamos como referencia el 42% de la pantalla para decidir qué capítulo está leyendo el usuario
      const probeY = window.innerHeight * 0.42;
      let current = 0;
      CHAPTERS.forEach((ch, idx) => {
        const el = document.getElementById(ch.id);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= probeY) {
            current = idx;
          }
        }
      });
      setActiveIdx(current);

      // Cambiamos la barra superior a modo oscuro cuando pasa sobre secciones con fondo oscuro
      const darkZones = document.querySelectorAll('[data-dark-surface="true"]');
      let overDark = false;
      darkZones.forEach((z) => {
        const r = z.getBoundingClientRect();
        if (r.top <= 72 && r.bottom >= 54) {
          overDark = true;
        }
      });
      setIsDarkZone(overDark);
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Convertimos la posición del cursor a un rango entre -1 y 1 para el efecto parallax de la portada
  const handleMouseMove = (e) => {
    const nx = (e.clientX / window.innerWidth - 0.5) * 2;
    const ny = (e.clientY / window.innerHeight - 0.5) * 2;
    setParallax({ x: nx, y: ny });
  };

  // Cierra el menú lateral si estaba abierto y baja suave hasta el capítulo elegido
  const goToChapter = (id) => {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Copia el link del APK al portapapeles y si el navegador bloquea la API abre un prompt manual
  const copyDownloadLink = async () => {
    try {
      await navigator.clipboard.writeText(APK_DOWNLOAD_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Copia este enlace directo de descarga:', APK_DOWNLOAD_URL);
    }
  };

  // Usa el menú nativo para compartir en celulares y en escritorio copia la URL del sitio
  const handleShare = async () => {
    const url = window.location.origin;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'ValdiviApp · Red Comunitaria y Emergencias en Valdivia',
          text: 'Descarga ValdiviApp para alertas barriales verificadas, ayuda solidaria y red de emergencias en Valdivia.',
          url,
        });
        return;
      } catch {
        // Si el usuario cierra el diálogo nativo sin compartir, seguimos con el copiado
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setSharedOk(true);
      setTimeout(() => setSharedOk(false), 2200);
    } catch {
      // Ignoramos si el navegador no da permiso de portapapeles
    }
  };

  const currentChapterNum = CHAPTERS[activeIdx]?.num || '01';

  return (
    <div className="wff-root" onMouseMove={handleMouseMove}>
      <div className="wff-paper-grain" aria-hidden="true" />

      {/* Barra fija superior editorial (inspirada en Walton Opportunity) */}
      <header
        className={`wff-topbar ${isScrolled ? 'is-scrolled' : ''} ${isDarkZone ? 'is-dark' : ''}`}
      >
        <div className="wff-topbar-left">
          <button type="button" className="wff-share-btn" onClick={handleShare}>
            {sharedOk ? <Check size={14} /> : <Share2 size={14} />}
            <span>{sharedOk ? 'Enlace copiado' : 'Compartir'}</span>
          </button>
        </div>

        <a
          href="#capitulo-01"
          className="wff-crest"
          onClick={(e) => {
            e.preventDefault();
            goToChapter('capitulo-01');
          }}
          aria-label="ValdiviApp Inicio"
        >
          <div className="wff-crest-top">
            <img src="/logo.png" alt="ValdiviApp" className="wff-crest-logo" />
            <span className="wff-crest-letter">ValdiviApp</span>
          </div>
          <div className="wff-crest-squares" aria-hidden="true">
            <span style={{ background: '#d9a345' }} />
            <span style={{ background: '#5f8763' }} />
            <span style={{ background: '#005b94' }} />
          </div>
        </a>

        <div className="wff-topbar-right">
          <button
            type="button"
            className="wff-menu-trigger"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir índice de capítulos"
          >
            <span className="wff-menu-word">Menú</span>
            <span className="wff-menu-circle">
              <span className="wff-menu-line" />
              <span className="wff-menu-line" />
            </span>
          </button>
        </div>
      </header>

      {/* Menú editorial lateral desplegable */}
      {menuOpen && (
        <div className="wff-drawer-backdrop" onClick={() => setMenuOpen(false)}>
          <aside className="wff-drawer" onClick={(e) => e.stopPropagation()}>
            <div>
              <div className="wff-drawer-head">
                <span className="wff-drawer-kicker">ValdiviApp · Edición v2.0 Android</span>
                <button
                  type="button"
                  className="wff-drawer-close"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Cerrar menú"
                >
                  <X size={18} />
                </button>
              </div>

              <ul className="wff-drawer-list">
                {CHAPTERS.map((ch) => (
                  <li key={ch.id} className="wff-drawer-item">
                    <button
                      type="button"
                      className="wff-drawer-link"
                      onClick={() => goToChapter(ch.id)}
                    >
                      <span className="wff-drawer-num">( {ch.num} )</span>
                      <span className="wff-drawer-title">{ch.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="wff-drawer-foot">
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="wff-dual-cta"
                style={{ justifyContent: 'space-between', width: '100%' }}
              >
                <span className="wff-dual-cta-label" style={{ flex: 1, justifyContent: 'center' }}>
                  <Download size={15} /> Descargar ValdiviApp (.apk)
                </span>
                <span className="wff-dual-cta-circle">
                  <ArrowUpRight size={17} />
                </span>
              </a>

              <button
                type="button"
                className="wff-outline-pill"
                style={{ justifyContent: 'center', width: '100%' }}
                onClick={() => goToChapter('capitulo-05')}
              >
                <QrCode size={15} /> Ver Código QR de Instalación
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Riel vertical derecho de progreso por capítulos */}
      <nav className="wff-progress-rail" aria-label="Progreso de lectura">
        <button
          type="button"
          className="wff-rail-menu-btn"
          onClick={() => setMenuOpen(true)}
          title="Ver capítulos"
        >
          <List size={15} />
        </button>
        <div className="wff-rail-dots">
          {CHAPTERS.map((ch, idx) => (
            <button
              key={ch.id}
              type="button"
              className={`wff-rail-dot ${activeIdx === idx ? 'is-active' : ''}`}
              onClick={() => goToChapter(ch.id)}
              title={`${ch.num} · ${ch.title}`}
              aria-label={`Ir al capítulo ${ch.num}`}
            />
          ))}
        </div>
      </nav>

      {/* Cápsula flotante inferior con el capítulo actual y acceso al APK, aparece al hacer scroll */}
      <div className={`wff-bottom-dock ${isScrolled ? 'is-visible' : ''}`}>
        <span className="wff-dock-counter">{currentChapterNum} / 05</span>
        <a
          href={APK_DOWNLOAD_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="wff-dock-pill"
        >
          Descargar APK
        </a>
        <button
          type="button"
          className="wff-dock-qr"
          onClick={() => goToChapter('capitulo-05')}
          title="Ver código QR de instalación"
          aria-label="Ir al código QR"
        >
          <QrCode size={15} />
        </button>
        <a
          href={APK_DOWNLOAD_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="wff-dock-arrow"
          title="Descarga directa ValdiviApp.apk"
          aria-label="Descargar archivo APK"
        >
          <ArrowUpRight size={16} />
        </a>
      </div>

      <main>
        {/* ================================================================
            CAPÍTULO 01: PORTADA EDITORIAL CON FOTOS REALES DE VALDIVIA
            ================================================================ */}
        <section id="capitulo-01" className="wff-hero">
          <div className="wff-hero-stage">
            <span
              className="wff-pixel p1"
              aria-hidden="true"
              style={{ transform: `translate3d(${heroScroll * -28}px, ${heroScroll * -18}px, 0)` }}
            />
            <span
              className="wff-pixel p2"
              aria-hidden="true"
              style={{ transform: `translate3d(${heroScroll * 32}px, ${heroScroll * 16}px, 0)` }}
            />
            <span
              className="wff-pixel p3"
              aria-hidden="true"
              style={{ transform: `translate3d(${heroScroll * -16}px, ${heroScroll * -26}px, 0)` }}
            />

            <h1 className="wff-hero-headline">
              <span className="wff-line-mask">
                <span className="wff-hero-line">Donde</span>
              </span>
              <span className="wff-line-mask">
                <span className="wff-hero-line is-italic">la comunidad</span>
              </span>
              <span className="wff-line-mask">
                <span className="wff-hero-line">protege</span>
              </span>
              <span className="wff-line-mask">
                <span className="wff-hero-line">Valdivia</span>
              </span>
            </h1>

            {/* Collage de fotos de Valdivia que se desplazan con el mouse y el scroll */}
            <div className="wff-mobile-photo-strip">
              <div className="wff-collage-slot s1 wff-slot-topleft">
                <figure
                  className="wff-collage-photo"
                  style={{
                    transform: `translate3d(${parallax.x * -10 - heroScroll * 54}px, ${parallax.y * -7 - heroScroll * 32}px, 0)`,
                  }}
                >
                  <img
                    src="/editorial/valdivia-rio.jpg"
                    alt="Río Calle-Calle y Puente Pedro de Valdivia"
                  />
                  <figcaption className="wff-collage-caption">Río Calle-Calle</figcaption>
                </figure>
              </div>

              <div className="wff-collage-slot s2 wff-slot-topright">
                <figure
                  className="wff-collage-photo"
                  style={{
                    transform: `translate3d(${parallax.x * 11 + heroScroll * 54}px, ${parallax.y * -8 - heroScroll * 30}px, 0)`,
                  }}
                >
                  <img
                    src="/editorial/valdivia-casas.jpg"
                    alt="Casona patrimonial de calle General Lagos en Valdivia"
                  />
                  <figcaption className="wff-collage-caption">C. General Lagos</figcaption>
                </figure>
              </div>

              <div className="wff-collage-slot s3 wff-slot-bottomleft">
                <figure
                  className="wff-collage-photo"
                  style={{
                    transform: `translate3d(${parallax.x * -12 - heroScroll * 48}px, ${parallax.y * 8 + heroScroll * 22}px, 0)`,
                  }}
                >
                  <img
                    src="/editorial/valdivia-vecinos.jpg"
                    alt="Feria Fluvial y Costanera de Valdivia"
                  />
                  <figcaption className="wff-collage-caption">Feria Fluvial</figcaption>
                </figure>
              </div>

              <div className="wff-collage-slot s4 wff-slot-bottomright">
                <figure
                  className="wff-collage-photo"
                  style={{
                    transform: `translate3d(${parallax.x * 12 + heroScroll * 48}px, ${parallax.y * 7 + heroScroll * 24}px, 0)`,
                  }}
                >
                  <img
                    src="/editorial/valdivia-bosque.jpg"
                    alt="Jardín Botánico en Isla Teja, Valdivia"
                  />
                  <figcaption className="wff-collage-caption">Jardín Botánico · Isla Teja</figcaption>
                </figure>
              </div>
            </div>
          </div>

          <div className="wff-hero-deck">
            <div className="wff-kicker-coords">
              <span className="wff-live-indicator" />
              <span>Valdivia, Región de Los Ríos · 39°48&apos;51&quot; S · Android v2.0</span>
            </div>

            <p className="wff-hero-lead">
              Alertas barriales verificadas con fotografía en la nube, campañas solidarias para
              familias damnificadas y red offline de 989 grifos en apoyo a nuestros voluntarios.
            </p>

            <div className="wff-action-group">
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="wff-dual-cta"
              >
                <span className="wff-dual-cta-label">
                  <Download size={15} /> Descargar para Android (.apk)
                </span>
                <span className="wff-dual-cta-circle">
                  <ArrowUpRight size={17} />
                </span>
              </a>

              <button
                type="button"
                className="wff-outline-pill"
                onClick={() => goToChapter('capitulo-05')}
              >
                <QrCode size={15} /> Escanear QR
              </button>
            </div>

            <div className="wff-stem-wrap" aria-hidden="true">
              <div className="wff-stem-line" />
            </div>
          </div>
        </section>

        {/* ================================================================
            CAPÍTULO 02: NARRATIVA TERRITORIAL + VISUALIZACIÓN SOBRE BOSQUE
            ================================================================ */}
        <section id="capitulo-02">
          <div className="wff-editorial-bridge">
            <div className="wff-chapter-tag">( · 02 · )</div>
            <h2 className="wff-serif-statement">
              Las condiciones que moldean una emergencia en el sur cambian minuto a minuto. Por eso
              partimos escuchando a <em>quienes viven el barrio</em> y a quienes salen al llamado.
            </h2>
            <p className="wff-serif-sub">
              Antes de escribir una sola línea de código, encuestamos a residentes de distintos
              sectores urbanos de Valdivia y conversamos con voluntarios activos de la Compañía de
              Bomberos.
            </p>
          </div>

          <div className="wff-forest-dataviz" data-dark-surface="true">
            <img
              src="/editorial/valdivia-bosque.jpg"
              alt=""
              className="wff-forest-bg"
              aria-hidden="true"
            />
            <div className="wff-forest-veil" aria-hidden="true" />

            <div className="wff-dataviz-inner">
              <div className="wff-dataviz-header">
                <div className="wff-chapter-tag is-light">Diagnóstico Comunal · Valdivia 2026</div>
                <h2>Del aviso disperso a la evidencia coordinada</h2>
                <p>
                  Contraste entre el escenario tradicional sin filtro previo y el respaldo ciudadano
                  medido en Valdivia (n = 57 residentes encuestados y registro pluviométrico DMC).
                </p>
              </div>

              {/* Comparativa entre datos históricos de lluvia y resultados de la encuesta vecinal */}
              <div className="wff-compare-board">
                <div className="wff-compare-col is-left">
                  <div className="wff-compare-col-head">Escenario Base</div>
                  <div className="wff-compare-rows">
                    <div className="wff-bar-box is-dashed" style={{ width: '82%' }}>
                      <span className="wff-lime-pill">1.722 mm</span>
                      <div className="wff-bar-caption">
                        Promedio anual histórico
                        <small>Lluvia normal de referencia en Valdivia</small>
                      </div>
                    </div>

                    <div className="wff-bar-box is-dashed" style={{ width: '74%' }}>
                      <span className="wff-lime-pill">60,0%</span>
                      <div className="wff-bar-caption">
                        Umbral mínimo esperado
                        <small>Meta base de intención de adopción</small>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="wff-compare-divider" aria-hidden="true" />

                <div className="wff-compare-col is-right">
                  <div className="wff-compare-col-head">Realidad y Respaldo en Valdivia</div>
                  <div className="wff-compare-rows">
                    <div className="wff-bar-box is-solid" style={{ width: '96%' }}>
                      <div className="wff-bar-caption">
                        Precipitación acumulada en 7 meses (2026)
                        <small>Anegamientos simultáneos y presión sobre el despacho</small>
                      </div>
                      <span className="wff-lime-pill">2.587 mm</span>
                    </div>

                    <div className="wff-bar-box is-solid" style={{ width: '100%' }}>
                      <div className="wff-bar-caption">
                        Vecinos que valoran un mapa validado en vivo
                        <small>54 de 57 residentes calificaron con nota 4 o 5</small>
                      </div>
                      <span className="wff-lime-pill">94,7%</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            CAPÍTULO 03: LOS 4 PILARES COMUNITARIOS + MOCKUP Y ANILLO RADIAL
            ================================================================ */}
        <section id="capitulo-03" className="wff-community-section">
          <div className="wff-section-intro">
            <div className="wff-chapter-tag">( · 03 · )</div>
            <h2 className="wff-display-h2">
              Una plataforma hecha para la <em>vida real</em> del barrio
            </h2>
            <p className="wff-serif-sub">
              Diseñada para tocar y reportar en segundos bajo la lluvia, filtrando el ruido mediante
              cercanía GPS y poniendo el foco en la ayuda mutua sin intermediarios monetarios.
            </p>
          </div>

          <div className="wff-showcase-grid">
            <div className="wff-visual-column">
              {/* Tarjeta oscura con anillo circular estilo Walton Chapter 05 */}
              <div className="wff-radial-card">
                <div className="wff-radial-ring-wrap">
                  {/* Anillo SVG proporcional al 89,5% de intención de descarga (51 de 57 vecinos) */}
                  <svg className="wff-radial-svg" viewBox="0 0 120 120" aria-hidden="true">
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="rgba(255,252,248,0.18)"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="#fffcf8"
                      strokeWidth="2.2"
                      strokeDasharray="326.7"
                      strokeDashoffset="34.3"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="wff-radial-center-pill">89,5%</span>
                </div>

                <h3 className="wff-radial-stat">
                  51 <em>de cada</em> 57 vecinos
                </h3>
                <p className="wff-radial-desc">
                  encuestados en barrios de Valdivia declararon que descargarían esta aplicación
                  gratuita para informarse, alertar y colaborar en su sector.
                </p>
              </div>

              {/* Vista previa editorial del teléfono */}
              <div className="wff-phone-editorial">
                <div className="wff-phone-editorial-caption">
                  <span>Vista Móvil · Android</span>
                  <span>Sincronización &lt; 1,5 s</span>
                </div>

                <div className="wff-device-chassis" aria-hidden="true">
                  <div className="wff-device-screen">
                    <div className="wff-device-river" />
                    <div className="wff-device-bar">
                      <div className="wff-device-bar-left">
                        <img src="/logo.png" alt="" />
                        <span>ValdiviApp</span>
                      </div>
                      <span className="wff-device-tag">En línea · GPS</span>
                    </div>

                    <div className="wff-device-feed">
                      <div className="wff-feed-card">
                        <div className="wff-feed-icon" style={{ background: '#005b94' }}>
                          <MapPin size={14} />
                        </div>
                        <div>
                          <strong>Anegamiento en Av. Alemania</strong>
                          <span>Confirmado por vecinos (&lt; 500 m) · Foto en vivo</span>
                        </div>
                      </div>

                      <div className="wff-feed-card">
                        <div className="wff-feed-icon" style={{ background: '#5f8763' }}>
                          <HeartHandshake size={14} />
                        </div>
                        <div>
                          <strong>Acopio solidario verificado</strong>
                          <span>Sede Vecinal · Abrigo e insumos por talla</span>
                        </div>
                      </div>

                      <div className="wff-feed-card">
                        <div className="wff-feed-icon" style={{ background: '#b91c1c' }}>
                          <Flame size={14} />
                        </div>
                        <div>
                          <strong>Capa táctica · 989 grifos NCh 691</strong>
                          <span>Lectura por voz TTS activa sin conexión</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Columna derecha: 4 filas editoriales numeradas */}
            <div className="wff-pillars-list">
              <article className="wff-pillar-row">
                <span className="wff-pillar-idx">( 01 )</span>
                <div>
                  <div className="wff-pillar-head">
                    <h3>Reportes con visual directa y CloudPhotos</h3>
                    <span className="wff-pillar-chip">Radio 300 m · ~58 KB</span>
                  </div>
                  <p>
                    Exige estar a menos de 300 metros del incidente al marcar el pin, agrupa avisos
                    repetidos en 200 metros mediante Haversine y sincroniza evidencia fotográfica
                    ultraliviana con sello de cámara en directo o galería.
                  </p>
                </div>
              </article>

              <article className="wff-pillar-row">
                <span className="wff-pillar-idx">( 02 )</span>
                <div>
                  <div className="wff-pillar-head">
                    <h3>Validación vecinal contra falsas alarmas</h3>
                    <span className="wff-pillar-chip">Voto &lt; 500 m · 3 rechazos</span>
                  </div>
                  <p>
                    Solo residentes ubicados físicamente en un radio de 500 metros pueden confirmar
                    o desmentir un aviso. Al tercer voto negativo se oculta preventivamente del mapa
                    público para mantener las alertas limpias y confiables.
                  </p>
                </div>
              </article>

              <article className="wff-pillar-row">
                <span className="wff-pillar-idx">( 03 )</span>
                <div>
                  <div className="wff-pillar-head">
                    <h3>Ayuda solidaria en especies verificada</h3>
                    <span className="wff-pillar-chip">0% dinero · Acopio real</span>
                  </div>
                  <p>
                    Conecta a familias damnificadas con puntos de acopio barriales detallando
                    prendas, tallas e insumos exactos revisados por administración, evitando fraudes
                    o transferencias informales.
                  </p>
                </div>
              </article>

              <article className="wff-pillar-row">
                <span className="wff-pillar-idx">( 04 )</span>
                <div>
                  <div className="wff-pillar-head">
                    <h3>Vida de barrio, clima local y buzón anónimo</h3>
                    <span className="wff-pillar-chip">Open-Meteo · WCAG AA</span>
                  </div>
                  <p>
                    Reúne eventos comunitarios, pronóstico meteorológico de Valdivia, Modo Lectura
                    Cómoda para personas mayores y un buzón ciudadano con opción anónima y
                    compromiso de respuesta bajo 48 horas hábiles.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ================================================================
            CAPÍTULO 04: SECCIÓN OSCURA #12110E - APOYO TÁCTICO Y 989 GRIFOS
            ================================================================ */}
        <section id="capitulo-04" className="wff-dark-chapter" data-dark-surface="true">
          <div className="wff-dark-inner">
            <div>
              <div className="wff-dark-eyebrow">( · 04 · ) Continuidad Operativa y Gobernanza</div>
              <h2 className="wff-dark-quote">
                Ningún corte de señal en medio de un temporal debería dejar sin mapa de agua a
                quienes salen a proteger la ciudad.{' '}
                <span className="is-dim">
                  ValdiviApp complementa la primera respuesta sin intervenir jamás el despacho
                  oficial del 132.
                </span>
              </h2>
              <p className="wff-dark-body">
                Mediante acreditación con Tarjeta de Identificación Bomberil (TIB), cuya fotografía
                se elimina tras validarse conforme a los principios de la Ley N° 21.719, los
                voluntarios desbloquean el catastro completo de grifos precargado en memoria local y
                guiado por síntesis de voz manos libres.
              </p>

              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="wff-dual-cta is-light"
              >
                <span className="wff-dual-cta-label">
                  <Download size={15} /> Descargar ValdiviApp (.apk)
                </span>
                <span className="wff-dual-cta-circle">
                  <ArrowUpRight size={17} />
                </span>
              </a>
            </div>

            {/* Métricas del modo offline para Bomberos y accesos directos de emergencia */}
            <div className="wff-dark-metrics">
              <div className="wff-dark-metric-box">
                <span className="wff-dark-metric-num">989</span>
                <div className="wff-dark-metric-text">
                  <strong>Grifos urbanos NCh 691</strong>
                  <span>Precargados 100 % offline en AsyncStorage</span>
                </div>
              </div>

              <div className="wff-dark-metric-box">
                <span className="wff-dark-metric-num">&lt; 50 ms</span>
                <div className="wff-dark-metric-text">
                  <strong>Cálculo del grifo operativo más cercano</strong>
                  <span>Con lectura por voz TTS (expo-speech) en ruta</span>
                </div>
              </div>

              <div className="wff-dark-metric-box">
                <span className="wff-dark-metric-num">132 · 133 · 131</span>
                <div className="wff-dark-metric-text">
                  <strong>Botonera directa de emergencia</strong>
                  <span>Canal complementario respetuoso de la Ley N° 20.564</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================
            CAPÍTULO 05: LÁMINA EDITORIAL DE DESCARGA QR E INSTALACIÓN OTA
            ================================================================ */}
        <section id="capitulo-05" className="wff-download-section">
          <div className="wff-section-intro">
            <div className="wff-chapter-tag">( · 05 · )</div>
            <h2 className="wff-display-h2">
              Instálala hoy en tu teléfono <em>Android</em>
            </h2>
            <p className="wff-serif-sub">
              Distribución directa, gratuita y sin publicidad. Gracias al canal Over-The-Air, cada
              mejora futura llega automáticamente sin volver a descargar el instalador.
            </p>
          </div>

          {/* Bloque con QR estático hacia el APK y guía de instalación en tres pasos */}
          <div className="wff-qr-monograph" id="qr-descarga">
            <div className="wff-qr-panel">
              <div className="wff-qr-frame">
                <img
                  src="/qr-valdiviapp-v2.svg"
                  alt="Código QR oficial para descargar ValdiviApp.apk"
                />
              </div>
              <div className="wff-qr-meta">
                Escanea con la cámara · ValdiviApp.apk (v2.0.0)
              </div>

              <div className="wff-qr-buttons">
                <button type="button" className="wff-outline-pill" onClick={copyDownloadLink}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copied ? 'Enlace copiado' : 'Copiar enlace'}</span>
                </button>
              </div>
            </div>

            <div className="wff-install-panel">
              <div>
                <h3>Lista para usar en tres pasos</h3>
                <p className="wff-install-lead">
                  Compatible con cualquier teléfono Android 8.0 o superior con GPS activo.
                </p>

                <div className="wff-steps-editorial">
                  <div className="wff-step-row">
                    <span className="wff-step-tag">PASO 01</span>
                    <div>
                      <strong>Descarga el instalador firmado</strong>
                      <span>
                        Pulsa el botón de descarga directa desde tu celular o apunta la cámara al
                        código QR de la izquierda.
                      </span>
                    </div>
                  </div>

                  <div className="wff-step-row">
                    <span className="wff-step-tag">PASO 02</span>
                    <div>
                      <strong>Abre ValdiviApp.apk e instala</strong>
                      <span>
                        Si es tu primera instalación directa en el navegador, confirma el permiso
                        estándar de Android para continuar.
                      </span>
                    </div>
                  </div>

                  <div className="wff-step-row">
                    <span className="wff-step-tag">PASO 03</span>
                    <div>
                      <strong>Ingresa y recibe mejoras vía OTA</strong>
                      <span>
                        Inicia sesión con Google o correo electrónico. Las actualizaciones llegan
                        solas al abrir la aplicación.
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <a
                  href={APK_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="wff-dual-cta"
                >
                  <span className="wff-dual-cta-label">
                    <Download size={15} /> Bajar ValdiviApp.apk ahora
                  </span>
                  <span className="wff-dual-cta-circle">
                    <ArrowUpRight size={17} />
                  </span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Pie de página editorial inspirado en el bloque final de Walton */}
      <footer className="wff-footer">
        <div className="wff-footer-inner">
          <div className="wff-footer-top">
            <div>
              <h2>Explora los frentes de la plataforma</h2>
              <p>
                Construida desde Valdivia para articular prevención vecinal, solidaridad verificada
                y apoyo táctico en terreno.
              </p>
            </div>
          </div>

          <div className="wff-footer-cards">
            <button
              type="button"
              className="wff-footer-card"
              onClick={() => goToChapter('capitulo-03')}
            >
              <img
                src="/editorial/valdivia-rio.jpg"
                alt="Ríos y territorio de Valdivia"
                className="wff-footer-card-img"
              />
              <div className="wff-footer-card-body">
                <div className="wff-footer-card-kicker">Módulo Ciudadano</div>
                <h3>Alertas georreferenciadas y validación en 500 metros</h3>
              </div>
            </button>

            <button
              type="button"
              className="wff-footer-card"
              onClick={() => goToChapter('capitulo-03')}
            >
              <img
                src="/editorial/valdivia-vecinos.jpg"
                alt="Vecinos y ayuda comunitaria en Valdivia"
                className="wff-footer-card-img"
              />
              <div className="wff-footer-card-body">
                <div className="wff-footer-card-kicker">Red Solidaria</div>
                <h3>Acopio verificado para familias damnificadas y vida barrial</h3>
              </div>
            </button>

            <button
              type="button"
              className="wff-footer-card"
              onClick={() => goToChapter('capitulo-04')}
            >
              <img
                src="/editorial/valdivia-casas.jpg"
                alt="Barrios patrimoniales de Valdivia"
                className="wff-footer-card-img"
              />
              <div className="wff-footer-card-body">
                <div className="wff-footer-card-kicker">Continuidad Offline</div>
                <h3>Catastro local de 989 grifos urbanos y lectura por voz sin señal</h3>
              </div>
            </button>
          </div>

          <div className="wff-footer-bottom">
            <div>
              © 2026 <strong>ValdiviApp</strong> · Plataforma Cívica y Gestión de Emergencias ·
              Valdivia, Chile
            </div>
            <div className="wff-footer-links">
              <a href="mailto:valdiviapp26@gmail.com">
                <CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                valdiviapp26@gmail.com
              </a>
              <a href={APK_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
                <Volume2 size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Descargar APK v2.0
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
