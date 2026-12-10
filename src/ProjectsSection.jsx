import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useLang } from './i18n/index.js';

// Todo el bundle del scooter (React Three Fiber, modelo, estilos) se descarga solo al acercarse a la sección.
const ScooterApp = lazy(() => import('./scooter/ScooterApp.jsx'));

/**
 * Sección "Results": demo 3D interactiva del proyecto Scooter.
 * El título queda en el HTML inicial (SEO); la escena carga al acercarse y se pausa fuera de pantalla.
 */
export default function ProjectsSection() {
  const { lang, t } = useLang();
  const ref = useRef(null);
  const [host, setHost] = useState(null);
  const [near, setNear] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    setHost(el);
    const ioLoad = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setNear(true);
          ioLoad.disconnect();
        }
      },
      { rootMargin: '50% 0px' },
    );
    const ioRun = new IntersectionObserver(([e]) => setActive(e.isIntersecting));
    ioLoad.observe(el);
    ioRun.observe(el);
    const onVis = () => !document.hidden || setActive(false);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      ioLoad.disconnect();
      ioRun.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return (
    <section id="projects" ref={ref} className="projects">
      <h2 className="projects-title">{t('projects.title')}</h2>
      {near && host && (
        <Suspense fallback={null}>
          <ScooterApp host={host} lang={lang} active={active} />
        </Suspense>
      )}
    </section>
  );
}
