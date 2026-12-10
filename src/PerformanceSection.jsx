import { useEffect, useRef } from 'react';
import { useLang } from './i18n/index.js';
import data from './data/performance.json';

/**
 * Sección "Estadísticas de performance" (id="contact", así el menú sigue funcionando).
 * - Los valores salen de src/data/performance.json (editable).
 * - Cada grupo (Holafly / anillos / Home Service Guide) arranca UNA vez al entrar al viewport.
 * - Solo se animan transform y opacity (barras: scaleX, anillos: rotate, aguja 3D: rotación).
 * - Three.js (velocímetro + partículas) se carga diferido y solo renderiza con la sección visible.
 * - prefers-reduced-motion: valores finales, aguja en verde, sin animar.
 */

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const HOLAFLY_TIME = 3.4; // s: barra "antes" (0–1.3) + pausa + barra "después" (1.7–3.4)
const RINGS_TIME = 2.2;
const COUNT_TIME = 1.8;
const BEFORE_END = 1.3;
const AFTER_START = 1.7;
const AFTER_DUR = 1.7;
const RING_STAGGER = 0.16;
const RING_DUR = 1.5;

const ringColor = (v) => (v >= 90 ? '#0cce6b' : v >= 50 ? '#ffa400' : '#ff4e42');

export default function PerformanceSection() {
  const { lang, t } = useLang();
  const sectionRef = useRef(null);
  const canvasRef = useRef(null);
  const slotRef = useRef(null);
  const renderAllRef = useRef(() => {});
  const { holafly, homeServiceGuide, lighthouse, ctaHref } = data;

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    const slot = slotRef.current;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shared = { needle: reduced ? 1 : 0, warp: reduced ? 1 : 0 };
    const progress = { holafly: reduced ? HOLAFLY_TIME : 0, rings: reduced ? RINGS_TIME : 0, hsg: reduced ? COUNT_TIME : 0 };
    const rafs = new Set();
    const observers = [];
    let disposed = false;
    let api = null;
    let booting = false;
    let visible = false;

    const $ = (sel) => section.querySelectorAll(sel);
    const nf = () => new Intl.NumberFormat(document.documentElement.lang === 'es' ? 'es-CO' : 'en-US');

    /* ---------- Pintado de cada grupo en función de su tiempo ---------- */
    const paintCounters = (group, p) => {
      const f = nf();
      $(`[data-group="${group}"][data-count]`).forEach((el) => {
        const to = Number(el.dataset.count);
        el.textContent = `${el.dataset.prefix || ''}${f.format(Math.round(to * easeOut(p)))}${el.dataset.suffix || ''}`;
      });
    };

    const paintHolafly = (time) => {
      const tb = clamp01(time / BEFORE_END);
      const ta = clamp01((time - AFTER_START) / AFTER_DUR);
      const eb = easeOut(tb);
      const ea = easeInOut(ta);
      const ratio = holafly.afterCapSeconds / holafly.beforeSeconds; // el "después" es < 1 s sobre 7 s
      const barB = section.querySelector('[data-role="bar-before"]');
      const barA = section.querySelector('[data-role="bar-after"]');
      barB.style.transform = `scaleX(${eb})`;
      barA.style.transform = `scaleX(${ea * ratio})`;
      const lb = section.querySelector('[data-role="val-before"]');
      const la = section.querySelector('[data-role="val-after"]');
      lb.style.opacity = tb > 0 ? 1 : 0;
      la.style.opacity = ta > 0.55 ? 1 : 0;
      section.querySelector('[data-role="val-before-n"]').textContent = String(Math.round(holafly.beforeSeconds * eb));
      // Lectura del velocímetro: 7.0 s -> < 1 s, sincronizada con la aguja
      const reading = section.querySelector('[data-role="reading"]');
      const secs = holafly.beforeSeconds + (holafly.afterSeconds - holafly.beforeSeconds) * ea;
      reading.textContent = ta >= 1 ? `< ${holafly.afterCapSeconds} s` : `${secs.toFixed(1)} s`;
      shared.needle = ea;
      if (time >= HOLAFLY_TIME) shared.warp = 1;
      if (reduced) api?.renderOnce();
    };

    const paintRings = (time) => {
      $('[data-role="ring"]').forEach((ring, i) => {
        const p = easeOut(clamp01((time - i * RING_STAGGER) / RING_DUR));
        const a = p * 360 * (Number(ring.dataset.value) / 100);
        ring.querySelector('[data-role="ring-r"]').style.transform = `rotate(${-180 + Math.min(a, 180)}deg)`;
        ring.querySelector('[data-role="ring-l"]').style.transform = `rotate(${-180 + Math.max(a - 180, 0)}deg)`;
        const n = ring.querySelector('[data-count]');
        n.textContent = String(Math.round(Number(n.dataset.count) * p));
      });
    };

    const renderAll = () => {
      paintHolafly(progress.holafly);
      paintRings(progress.rings);
      paintCounters('holafly', clamp01(progress.holafly / BEFORE_END));
      paintCounters('hsg', clamp01(progress.hsg / COUNT_TIME));
    };
    renderAllRef.current = renderAll;
    renderAll();

    /* ---------- Tween genérico (rAF) ---------- */
    const run = (key, duration) => {
      let t0 = null;
      const step = (now) => {
        if (disposed) return;
        if (t0 === null) t0 = now;
        progress[key] = Math.min(duration, (now - t0) / 1000);
        renderAll();
        if (progress[key] < duration) {
          const id = requestAnimationFrame(step);
          rafs.add(id);
        }
      };
      rafs.add(requestAnimationFrame(step));
    };

    /* ---------- Disparadores: una sola vez al entrar al viewport ---------- */
    const once = (selector, key, duration, threshold = 0.35) => {
      const el = section.querySelector(selector);
      if (!el || reduced) return;
      const io = new IntersectionObserver(
        ([e]) => {
          if (!e.isIntersecting) return;
          io.disconnect();
          run(key, duration);
        },
        { threshold },
      );
      io.observe(el);
      observers.push(io);
    };
    once('[data-trigger="holafly"]', 'holafly', HOLAFLY_TIME, 0.4);
    once('[data-trigger="rings"]', 'rings', RINGS_TIME);
    once('[data-trigger="hsg"]', 'hsg', COUNT_TIME, 0.5);

    /* ---------- Three.js: carga diferida, render solo con la sección visible ---------- */
    let ro;
    const onVis = () => {
      if (!api) return;
      document.hidden || !visible ? api.stop() : api.start();
    };
    const boot = async () => {
      if (booting) return;
      booting = true;
      try {
        const { createPerfScene } = await import('./perf/perfScene.js');
        if (disposed) return;
        api = createPerfScene(canvas, slot, shared, { reducedMotion: reduced });
        ro = new ResizeObserver(() => api.resize(section.clientWidth, section.clientHeight));
        ro.observe(section);
        api.resize(section.clientWidth, section.clientHeight);
        if (reduced) api.renderOnce();
        else if (visible && !document.hidden) api.start();
        document.addEventListener('visibilitychange', onVis);
        canvas.classList.add('is-ready');
      } catch (err) {
        console.error('[PerformanceSection]', err);
      }
    };
    const ioLoad = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          ioLoad.disconnect();
          boot();
        }
      },
      { rootMargin: '50% 0px' },
    );
    ioLoad.observe(section);
    const ioRun = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (api) visible && !document.hidden ? api.start() : api.stop();
    });
    ioRun.observe(section);
    observers.push(ioLoad, ioRun);

    return () => {
      disposed = true;
      rafs.forEach(cancelAnimationFrame);
      observers.forEach((o) => o.disconnect());
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      api?.dispose();
      api = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al cambiar de idioma se reformatean los números con el progreso actual
  useEffect(() => {
    renderAllRef.current();
  }, [lang]);

  const f = new Intl.NumberFormat(lang === 'es' ? 'es-CO' : 'en-US');
  const gaugeLabel = t('perf.gaugeAlt');

  return (
    <section id="contact" className="perf" ref={sectionRef} aria-labelledby="perf-title">
      <canvas ref={canvasRef} className="perf-canvas" aria-hidden="true" />
      <div className="perf-inner">
        <h2 id="perf-title" className="perf-title">
          {t('perf.title')}
        </h2>
        <p className="perf-lead">{t('perf.lead')}</p>

        {/* Caso Holafly */}
        <article className="perf-case perf-holafly" data-trigger="holafly">
          <div className="perf-gauge" role="img" aria-label={gaugeLabel}>
            <div className="perf-gauge-slot" ref={slotRef} />
            <p className="perf-reading" aria-hidden="true" data-role="reading">
              {holafly.beforeSeconds.toFixed(1)} s
            </p>
          </div>
          <div className="perf-case-body">
            <h3 className="perf-case-name perf-case-logo">
              <img src="/holafly.webp" alt="Holafly" width="260" height="72" loading="lazy" decoding="async" />
            </h3>
            <p className="perf-stat">
              <span className="perf-num" data-group="holafly" data-count={holafly.products} data-prefix="+" />
              <span className="perf-stat-label">{t('perf.holafly.products')}</span>
            </p>
            <p className="perf-desc">
              {t('perf.holafly.desc').replace('{{before}}', holafly.beforeSeconds).replace('{{after}}', holafly.afterCapSeconds)}
            </p>
            <div className="perf-compare">
              <div className="perf-row">
                <span className="perf-row-label">{t('perf.before')}</span>
                <div className="perf-track" aria-hidden="true">
                  <i className="perf-bar perf-bar-before" data-role="bar-before" />
                </div>
                <b className="perf-row-val" data-role="val-before">
                  <span data-role="val-before-n">{holafly.beforeSeconds}</span> s
                </b>
              </div>
              <div className="perf-row">
                <span className="perf-row-label">{t('perf.after')}</span>
                <div className="perf-track" aria-hidden="true">
                  <i className="perf-bar perf-bar-after" data-role="bar-after" />
                </div>
                <b className="perf-row-val perf-row-val-after" data-role="val-after">
                  {'< '}
                  {holafly.afterCapSeconds} s
                </b>
              </div>
            </div>
          </div>
        </article>

        {/* Caso Home Service Guide */}
        <article className="perf-case perf-hsg" data-trigger="hsg">
          <h3 className="perf-case-name">Home Service Guide</h3>
          <p className="perf-stat">
            <span className="perf-num" data-group="hsg" data-count={homeServiceGuide.monthlyUsers} data-prefix="+" />
            <span className="perf-stat-label">{t('perf.hsg.users')}</span>
          </p>
          <p className="perf-desc">{t('perf.hsg.desc')}</p>
        </article>

        {/* Anillos tipo Lighthouse */}
        <div className="perf-rings-wrap" data-trigger="rings">
          <h3 className="perf-rings-title">{t('perf.rings.title')}</h3>
          <ul className="perf-rings">
            {lighthouse.map(({ key, value }) => (
              <li key={key}>
                <div
                  className="perf-ring"
                  data-role="ring"
                  data-value={value}
                  role="img"
                  aria-label={`${t(`perf.rings.${key}`)}: ${f.format(value)} ${t('perf.rings.outOf')}`}
                  style={{ '--c': ringColor(value) }}
                >
                  <div className="perf-ring-dial" aria-hidden="true">
                    <span className="ring-track" />
                    <span className="ring-fill">
                      <span className="ring-half ring-half-r">
                        <i data-role="ring-r" />
                      </span>
                      <span className="ring-half ring-half-l">
                        <i data-role="ring-l" />
                      </span>
                    </span>
                    <span className="ring-val" data-count={value} />
                  </div>
                  <span className="ring-label" aria-hidden="true">
                    {t(`perf.rings.${key}`)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <a className="perf-cta" href={ctaHref}>
          {t('perf.cta')}
        </a>
      </div>
    </section>
  );
}
