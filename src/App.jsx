import { useEffect, useState } from 'react';
import Marquee from './Marquee.jsx';
import ParticlesHero from './ParticlesHero.jsx';
import HeroTitle from './HeroTitle.jsx';
import ToastBarSection from './ToastBarSection.jsx';
import ProjectsSection from './ProjectsSection.jsx';
import PerformanceSection from './PerformanceSection.jsx';
import { useLang, LANGS } from './i18n/index.js';
import { initScrollAnimations } from './scrollAnimations.js';

const NAV_IDS = ['home', 'about', 'skills', 'projects', 'contact'];

export default function App() {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  const { lang, t, setLang } = useLang();

  // Animaciones de scroll (GSAP), cargadas cuando el navegador está libre
  useEffect(() => {
    let cleanup = () => {};
    let cancelled = false;
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 300));
    const cancelIdle = window.cancelIdleCallback || clearTimeout;
    const id = idle(() => {
      initScrollAnimations().then((fn) => (cancelled ? fn() : (cleanup = fn)));
    });
    return () => {
      cancelled = true;
      cancelIdle(id);
      cleanup();
    };
  }, []);

  return (
    <>
      {/* Menu overlay */}
      <div className={`overlay ${open ? 'overlay-active overlay-slide-right' : 'overlay-slide-left'}`}>
        <nav aria-label={t('nav.menu')}>
          <ul>
            {NAV_IDS.map((id, i) => (
              <li key={id} className={`slide-${open ? 'in' : 'out'}-${i + 1}`} onClick={toggle}>
                <a href={`#${id}`}>{t(`nav.${id}`)}</a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {/* Selector de idioma */}
      <div className="lang-toggle" role="group" aria-label={t('nav.language')}>
        {LANGS.map((l, i) => (
          <span key={l}>
            {i > 0 && (
              <span className="lang-sep" aria-hidden="true">
                {' | '}
              </span>
            )}
            <button type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
              {l.toUpperCase()}
            </button>
          </span>
        ))}
      </div>

      {/* Menu bars */}
      <div
        className={`menu-bars ${open ? 'change' : ''}`}
        onClick={toggle}
        role="button"
        aria-label={t('nav.menu')}
        aria-expanded={open}
      >
        <div className="bar1" />
        <div className="bar2" />
        <div className="bar3" />
      </div>

      {/* Sections */}
      <main>
      <section id="home">
        <a href="https://nikocrow.com.co" target="_blank" rel="noreferrer">
          {t('hero.credit')}
        </a>
        <HeroTitle>FuriousWolves</HeroTitle>
        <ParticlesHero />
      </section>
      <Marquee />
      <section id="about">
        <div className="about-inner">
          <div className="about-copy">
            <h2 className="about-title">{t('about.title')}</h2>
            <p className="about-tagline">{t('about.tagline')}</p>
            <p className="about-text">{t('about.p1')}</p>
            <p className="about-text about-years">{t('about.p2')}</p>
          </div>
          <span className="about-divider" aria-hidden="true" />
          <img
            className="about-logo"
            src="/logo-furiouswolves.svg"
            alt={t('about.logoAlt')}
            width="397"
            height="444"
            loading="lazy"
            decoding="async"
          />
        </div>
      </section>
      <ToastBarSection />
      <ProjectsSection />
      <PerformanceSection />
      </main>
    </>
  );
}
