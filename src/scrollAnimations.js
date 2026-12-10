/*
 * Animaciones de scroll con GSAP + ScrollTrigger.
 * Se cargan de forma diferida (no bloquean el primer pintado) y se omiten con prefers-reduced-motion.
 * Solo se animan transform/opacity/clip-path para no provocar reflows.
 */
export async function initScrollAnimations() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};

  const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
  gsap.registerPlugin(ScrollTrigger);

  const ctx = gsap.context(() => {
    const q = (sel) => gsap.utils.toArray(sel);
    const has = (sel) => document.querySelector(sel);

    // ---------- Hero: al salir, las partículas se alejan y se apagan ----------
    if (has('#home .hero-canvas')) {
      gsap.to('#home .hero-canvas', {
        yPercent: 12,
        opacity: 0.15,
        ease: 'none',
        scrollTrigger: { trigger: '#home', start: 'top top', end: 'bottom top', scrub: true },
      });
    }

    // ---------- Marquee: las letras aceleran con la velocidad del scroll y vuelven a su ritmo al parar ----------
    const track = document.querySelector('.marquee-track');
    const marqueeAnim = track?.getAnimations()[0];
    if (marqueeAnim) {
      const state = { rate: 1 };
      const apply = () => marqueeAnim.updatePlaybackRate(state.rate);
      // Si no llegan más eventos de scroll, el ritmo vuelve a la normalidad
      const settle = gsap.delayedCall(0.15, () => {
        gsap.to(state, { rate: 1, duration: 1.2, ease: 'power2.out', overwrite: true, onUpdate: apply });
      }).pause();
      ScrollTrigger.create({
        start: 0,
        end: 'max',
        onUpdate: (self) => {
          const boost = 1 + Math.min(Math.abs(self.getVelocity()) / 250, 10);
          gsap.to(state, { rate: boost, duration: 0.25, ease: 'power2.out', overwrite: true, onUpdate: apply });
          settle.restart(true);
        },
      });
    }

    // ---------- About ----------
    if (has('#about .about-inner')) {
      const tl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        scrollTrigger: { trigger: '#about', start: 'top 65%', toggleActions: 'play none none reverse' },
      });
      tl.from('.about-title', { clipPath: 'inset(0 100% 0 0)', x: -40, opacity: 0, duration: 1.1, ease: 'power4.out' })
        .from('.about-tagline', { y: 40, opacity: 0, duration: 0.8 }, '-=0.6')
        .from('.about-text', { y: 30, opacity: 0, duration: 0.7, stagger: 0.15 }, '-=0.5')
        .from('.about-divider', { scaleY: 0, transformOrigin: 'top center', duration: 1, ease: 'power2.inOut' }, 0.2)
        .from('.about-logo', { scale: 0.7, rotate: -8, opacity: 0, duration: 1.2, ease: 'back.out(1.6)' }, 0.4);

      // Parallax suave del logo mientras se recorre la sección
      gsap.to('.about-logo', {
        yPercent: -12,
        ease: 'none',
        scrollTrigger: { trigger: '#about', start: 'top bottom', end: 'bottom top', scrub: 0.6 },
      });
    }

    // ---------- Skills (ToastBar) ----------
    if (has('#skills .skills-stage')) {
      // La escena "aterriza": empieza ampliada y se asienta al entrar en pantalla
      gsap.fromTo(
        '#skills .skills-stage',
        { scale: 1.15 },
        {
          scale: 1,
          ease: 'none',
          scrollTrigger: { trigger: '#skills', start: 'top bottom', end: 'top top', scrub: true },
        },
      );
      gsap.from('.skills-title', {
        y: -50,
        opacity: 0,
        letterSpacing: '0.35em',
        duration: 1.1,
        ease: 'power3.out',
        scrollTrigger: { trigger: '#skills', start: 'top 40%', toggleActions: 'play none none reverse' },
      });
      gsap.from('.skills-info', {
        x: -40,
        opacity: 0,
        duration: 0.9,
        delay: 0.25,
        ease: 'power3.out',
        scrollTrigger: { trigger: '#skills', start: 'top 40%', toggleActions: 'play none none reverse' },
      });
    }

    // ---------- Projects / Contact ----------
    q('#projects > h2').forEach((el) => {
      gsap.from(el, {
        y: 70,
        scale: 0.9,
        opacity: 0,
        duration: 1,
        ease: 'power3.out',
        scrollTrigger: { trigger: el, start: 'top 80%', toggleActions: 'play none none reverse' },
      });
    });
  });

  // Recalcula posiciones cuando cargan las fuentes (cambian las alturas del texto)
  document.fonts?.ready.then(() => ScrollTrigger.refresh());

  return () => ctx.revert();
}
