import { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n/index.js';

/**
 * Sección "Strengths": escena 3D interactiva del proyecto ToastBar.
 * Se carga solo cuando la sección está por entrar en pantalla y se pausa al salir de ella.
 */
export default function ToastBarSection() {
  const { lang, t } = useLang();
  const sectionRef = useRef(null);
  const canvasRef = useRef(null);
  const apiRef = useRef(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    const stage = canvas.parentElement;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let disposed = false;
    let booting = false;
    let visible = false;
    let ro;
    let ioRun;

    const onVis = () => {
      const api = apiRef.current;
      if (!api) return;
      document.hidden ? api.stop() : visible && api.start();
    };

    const boot = async () => {
      if (booting) return;
      booting = true;
      setStatus('loading');
      try {
        const { createToastBar } = await import('./toastbar/createToastBar.js');
        if (disposed) return;
        const api = await createToastBar(canvas, { onProgress: setProgress, reducedMotion, screenMessages: t('skills.screenMessages') });
        if (disposed) {
          api.dispose();
          return;
        }
        apiRef.current = api;
        ro = new ResizeObserver(([entry]) => {
          const { width, height } = entry.contentRect;
          if (width && height) api.resize(width, height);
        });
        ro.observe(stage);
        visible && !document.hidden && api.start();
        document.addEventListener('visibilitychange', onVis);
        setStatus('ready');
      } catch (err) {
        console.error('[ToastBar]', err);
        if (!disposed) setStatus('error');
      }
    };

    // Carga diferida: nada se descarga hasta que el scroll acerca la sección (~media pantalla)
    const ioLoad = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          ioLoad.disconnect();
          boot();
        }
      },
      { rootMargin: '50% 0px' },
    );
    ioLoad.observe(section);

    // Solo anima mientras se ve
    ioRun = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      const api = apiRef.current;
      if (api) visible && !document.hidden ? api.start() : api.stop();
    });
    ioRun.observe(section);

    return () => {
      disposed = true;
      ioLoad.disconnect();
      ioRun.disconnect();
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      apiRef.current?.dispose();
      apiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Etiquetas del panel de ajustes: se reconstruye al cambiar de idioma (sin tocar la escena)
  const guiLabels = () => ({
    title: t('skills.gui.title'),
    speed: t('skills.gui.speed'),
    pause: t('skills.gui.pause'),
    autoRotate: t('skills.gui.autoRotate'),
    exposure: t('skills.gui.exposure'),
    toast: t('skills.gui.toast'),
    lights: t('skills.gui.lights'),
    ambient: t('skills.gui.ambient'),
    smokeDensity: t('skills.gui.smokeDensity'),
    smokeGlow: t('skills.gui.smokeGlow'),
    particles: t('skills.gui.particles'),
    toastSmoke: t('skills.gui.toastSmoke'),
    beam: t('skills.gui.beam'),
    beamIntensity: t('skills.gui.beamIntensity'),
    beamSpot: t('skills.gui.beamSpot'),
    color: t('skills.gui.color'),
    screen: t('skills.gui.screen'),
    screenGlow: t('skills.gui.screenGlow'),
    screenColor: t('skills.gui.screenColor'),
  });
  // Textos del monitor: siguen al idioma sin reiniciar la escena
  useEffect(() => {
    apiRef.current?.setScreenMessages(t('skills.screenMessages'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // Controles solo con /#debug (se puede activar/desactivar sin recargar)
  const [debug, setDebug] = useState(() => window.location.hash.startsWith('#debug'));
  useEffect(() => {
    const onHash = () => setDebug(window.location.hash.startsWith('#debug'));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    debug ? api.buildGUI(guiLabels()) : api.destroyGUI();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, status, debug]);

  return (
    <section id="skills" className="skills" ref={sectionRef}>
      <div className="skills-stage">
        <canvas
          ref={canvasRef}
          className={`toast-canvas${status === 'ready' ? ' is-ready' : ''}`}
          role="img"
          aria-label={t('skills.canvasAlt')}
        />
        {status !== 'ready' && (
          <div className={`toast-loader${status === 'error' ? ' error' : ''}`} role="status">
            {status === 'error' ? (
              <p>{t('skills.error')}</p>
            ) : (
              <>
                <div className="toast-bar">
                  <span style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
                <p>{t('skills.loading')}</p>
              </>
            )}
          </div>
        )}
      </div>
      <h2 className="skills-title">{t('skills.title')}</h2>
      <div className="skills-info">
        <h3>{t('skills.projectName')}</h3>
        <p>{t('skills.hint')}</p>
      </div>
    </section>
  );
}
