import { useEffect, useRef } from 'react';

const MAX_SHIFT = 18; // píxeles máximos de desplazamiento en cada eje
const EASE = 0.08; // suavizado (más bajo = más lento)

/**
 * Título gigante del hero con parallax: se mueve un poco en sentido
 * contrario al mouse (mouse a la derecha → letras a la izquierda, etc.).
 */
export default function HeroTitle({ children }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!window.matchMedia('(pointer: fine)').matches) return; // sin efecto en táctiles

    const target = { x: 0, y: 0 };
    const pos = { x: 0, y: 0 };
    let raf = 0;

    const tick = () => {
      pos.x += (target.x - pos.x) * EASE;
      pos.y += (target.y - pos.y) * EASE;
      el.style.setProperty('--px', `${pos.x.toFixed(2)}px`);
      el.style.setProperty('--py', `${pos.y.toFixed(2)}px`);
      // Sigue animando solo mientras quede distancia por recorrer
      if (Math.abs(target.x - pos.x) > 0.05 || Math.abs(target.y - pos.y) > 0.05) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = 0;
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const onMove = (e) => {
      // -1 … 1 desde el centro de la ventana, invertido
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      target.x = -nx * MAX_SHIFT;
      target.y = -ny * MAX_SHIFT;
      kick();
    };
    const onLeave = () => {
      target.x = 0;
      target.y = 0;
      kick();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <h1 ref={ref} className="hero-title">
      {children}
    </h1>
  );
}
