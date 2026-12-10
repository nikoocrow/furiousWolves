import { Suspense, lazy, useState } from 'react';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './scooter.css';
import { COLORWAYS } from './data/colors';
import { HOTSPOTS } from './data/hotspots';
import { INFO, UI } from './i18n';
import { InfoPanel } from './InfoPanel';
import { PoseSwitch } from './PoseSwitch';
import { Toggle } from './Toggle';

// Three.js + R3F ya viajan en este chunk; la escena se separa para pintar la UI primero.
const ScooterScene = lazy(() => import('./ScooterScene').then((m) => ({ default: m.ScooterScene })));

const POSES = ['static', 'ride', 'park', 'fold'];

// Texto de la columna derecha: un hotspot enfocado gana, luego la pose elegida, luego la intro.
function infoFor({ focusId, pose, poseChosen, lang }) {
  const h = HOTSPOTS.find((x) => x.id === focusId);
  if (h) return { id: `${h.id}:${lang}`, title: h.label[lang], body: [h.body[lang]] };
  const key = poseChosen && INFO[pose] ? pose : 'intro';
  return { id: `${key}:${lang}`, ...INFO[key][lang] };
}

/**
 * Demo interactiva del scooter (proyecto SccoterProject) dentro de la sección "Results".
 * `host` es el <section> que recibe los eventos de puntero; `lang` viene del selector global.
 */
export default function ScooterApp({ host, lang, active }) {
  const [showHotspots, setShowHotspots] = useState(false);
  const [focusId, setFocusId] = useState(null);
  const [colorIndex, setColorIndex] = useState(0);
  const [pose, setPoseState] = useState('park');
  const [poseChosen, setPoseChosen] = useState(false);
  const colorway = COLORWAYS[colorIndex];
  const t = UI[lang];
  const isStatic = pose === 'static';

  const setPose = (next) => {
    setPoseState(next);
    setPoseChosen(true);
    if (next !== 'static') setShowHotspots(false);
  };

  // Doble click sobre el scooter: siguiente pose
  const handleDoubleClick = (e) => {
    if (e.target.closest('a, button, label, .sc-left, .sc-right, .skills-title')) return;
    setPose(POSES[(POSES.indexOf(pose) + 1) % POSES.length]);
  };

  // El host es el <section>; escuchamos el doble click directamente ahí
  useDoubleClick(host, handleDoubleClick);

  return (
    <>
      <p className="sc-word" aria-hidden="true">{t.word}</p>

      <div className="sc-canvas">
        <Suspense fallback={null}>
          <ScooterScene
            tint={colorway.tint}
            pose={pose}
            lang={lang}
            hotspotsEnabled={showHotspots && isStatic}
            onFocusChange={setFocusId}
            eventSource={host}
            active={active}
          />
        </Suspense>
      </div>

      <aside className="sc-left">
        <p className="sc-meta">
          {t.year} <span className="sc-line" /> <strong>2026</strong>
        </p>
        <PoseSwitch
          label={t.pose}
          options={POSES.map((id) => ({ id, label: t.poses[id] }))}
          value={pose}
          onChange={setPose}
        />
        {isStatic && <Toggle label={t.details} checked={showHotspots} onChange={setShowHotspots} />}
      </aside>

      <div className="sc-right">
        <div className="colors">
          <ul className="dots" aria-label={t.colors}>
            {COLORWAYS.map((c, i) => (
              <li key={c.id}>
                <button
                  className={`dot${i === colorIndex ? ' is-active' : ''}`}
                  style={{ '--c': c.swatch }}
                  aria-label={c.name[lang]}
                  aria-pressed={i === colorIndex}
                  title={c.name[lang]}
                  onClick={() => setColorIndex(i)}
                />
              </li>
            ))}
          </ul>
          <p key={`${colorway.id}:${lang}`} className="colors__name">{colorway.name[lang]}</p>
        </div>
        <InfoPanel content={infoFor({ focusId, pose, poseChosen, lang })} />
      </div>
    </>
  );
}

import { useEffect, useRef } from 'react';
function useDoubleClick(el, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!el) return;
    const fn = (e) => ref.current(e);
    el.addEventListener('dblclick', fn);
    return () => el.removeEventListener('dblclick', fn);
  }, [el]);
}
