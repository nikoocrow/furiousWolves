import { useEffect, useRef, useState } from 'react';

// Cambia la versión cada vez que se re-exporte el modelo (evita usar uno viejo en caché)
const MODEL_URL = '/models/robot.glb?v=7';
const EYES_URL = '/models/eyes.webp?v=1';

// Panel de depuración y ajustes por URL: /#debug  o  /#debug&bloomStrength=1.2&eyeColor=ff8f86
const isDebug = () => window.location.hash.startsWith('#debug');

/**
 * Canvas 3D del hero. Three.js se carga de forma diferida para no
 * bloquear el primer pintado de la página (fondo y título salen al instante).
 */
export default function RobotHero() {
  const canvasRef = useRef(null);
  const apiRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas.parentElement;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let api = null;
    let disposed = false;
    let ro;
    let io;
    let visible = true;
    let unmountDebug = null;
    let mountingDebug = false;

    // Monta/desmonta el panel según el hash (sin recargar la página)
    const syncDebug = async () => {
      if (!api) return;
      if (isDebug() && !unmountDebug && !mountingDebug) {
        mountingDebug = true;
        const { mountDebug } = await import('./robot/robotDebug.js');
        mountingDebug = false;
        if (!disposed && isDebug() && !unmountDebug) unmountDebug = mountDebug(api.debug);
      } else if (!isDebug() && unmountDebug) {
        unmountDebug();
        unmountDebug = null;
      }
    };

    const onVisibility = () => {
      if (!api) return;
      document.hidden ? api.stop() : visible && api.start();
    };

    const boot = async () => {
      const { createRobotScene, paramsFromHash } = await import('./robot/robotScene.js');
      if (disposed) return;
      api = await createRobotScene(canvas, {
        modelUrl: MODEL_URL,
        eyesUrl: EYES_URL,
        reducedMotion,
        params: isDebug() ? paramsFromHash() : {},
        onReady: () => !disposed && setReady(true),
      });
      if (disposed) {
        api.dispose();
        return;
      }
      apiRef.current = api;
      const { width, height } = host.getBoundingClientRect();
      api.resize(width, height);

      ro = new ResizeObserver(([entry]) => {
        const { width: w, height: h } = entry.contentRect;
        if (w && h) api.resize(w, h);
      });
      ro.observe(host);

      // Solo anima mientras el hero está en pantalla
      io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        visible && !document.hidden ? api.start() : api.stop();
      });
      io.observe(host);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('hashchange', syncDebug);
      syncDebug();
    };

    // Espera a que la página esté libre antes de cargar Three.js
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 200));
    const cancelIdle = window.cancelIdleCallback || clearTimeout;
    const idleId = idle(() => boot().catch((err) => console.error('[RobotHero]', err)), { timeout: 1500 });

    return () => {
      disposed = true;
      cancelIdle(idleId);
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('hashchange', syncDebug);
      unmountDebug?.();
      api?.dispose();
      apiRef.current = null;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`hero-canvas${ready ? ' is-ready' : ''}`}
      aria-label="Robot de FuriousWolves apoyado sobre la franja de servicios"
      role="img"
      onPointerDown={() => apiRef.current?.wave()}
    />
  );
}
