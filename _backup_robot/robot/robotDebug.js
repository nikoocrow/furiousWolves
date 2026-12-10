import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js';
import Stats from 'three/examples/jsm/libs/stats.module.js';
import { TONE_MAPPINGS } from './robotScene.js';

/*
 * Panel de depuración del robot. Solo se carga con #debug en la URL.
 * Los ajustes también se pueden pasar por la URL, por ejemplo:
 *   /#debug&bloomStrength=1.2&bloomThreshold=0.6&eyeColor=ff8f86
 */
export function mountDebug(debug) {
  const { params, defaults, apply } = debug;

  const gui = new GUI({ title: 'Robot · debug' });
  gui.domElement.style.zIndex = '20';

  const stats = new Stats();
  stats.dom.style.cssText = 'position:fixed;left:0;bottom:0;z-index:20;';
  document.body.appendChild(stats.dom);
  const offFrame = debug.onFrame((phase) => (phase === 'begin' ? stats.begin() : stats.end()));

  const onChange = () => apply();

  const post = gui.addFolder('Post-procesado');
  post.add(params, 'bloom').name('Bloom (ojos)').onChange(onChange);
  post.add(params, 'bloomStrength', 0, 3, 0.01).name('Intensidad').onChange(onChange);
  post.add(params, 'bloomRadius', 0, 1, 0.01).name('Radio').onChange(onChange);
  post.add(params, 'bloomThreshold', 0, 1.5, 0.01).name('Umbral').onChange(onChange);
  post.add(params, 'toneMapping', Object.keys(TONE_MAPPINGS)).name('Tone mapping').onChange(onChange);
  post.add(params, 'exposure', 0.3, 2.5, 0.01).name('Exposición').onChange(onChange);

  const lights = gui.addFolder('Luces');
  lights.add(params, 'envIntensity', 0, 2, 0.01).name('Entorno').onChange(onChange);
  lights.add(params, 'keyLight', 0, 6, 0.05).name('Principal').onChange(onChange);
  lights.add(params, 'rimLight', 0, 6, 0.05).name('Contraluz').onChange(onChange);
  lights.add(params, 'fillLight', 0, 3, 0.05).name('Relleno').onChange(onChange);

  const screen = gui.addFolder('Pantalla');
  screen.addColor(params, 'eyeColor').name('Color ojos').onChange(onChange);
  screen.add(params, 'eyeIntensity', 0, 3, 0.01).name('Brillo ojos').onChange(onChange);
  screen.add(params, 'scanlines', 0, 1, 0.01).name('Scanlines').onChange(onChange);
  const expr = { expresion: 'open' };
  screen
    .add(expr, 'expresion', debug.expressions)
    .name('Expresión')
    .onChange((v) => debug.setExpression(v));
  screen.add({ parpadear: () => debug.blink() }, 'parpadear').name('Parpadear');
  screen.add({ glitch: () => debug.glitch() }, 'glitch').name('Glitch');

  const anim = gui.addFolder('Animación');
  anim.add({ saludar: () => debug.wave() }, 'saludar').name('Saludar');
  anim.add({ intro: () => debug.replayIntro() }, 'intro').name('Repetir entrada');
  anim.add(params, 'autoWave').name('Saludo automático').onChange(onChange);
  anim.add(params, 'timeScale', 0.1, 2, 0.05).name('Velocidad').onChange(onChange);
  anim.add(params, 'paused').name('Pausa').onChange(onChange);

  const render = gui.addFolder('Render');
  render
    .add(params, 'maxPixelRatio', 0.5, 3, 0.25)
    .name('Pixel ratio máx.')
    .onChange(() => debug.relayout());
  render.add(params, 'showOccluder').name('Ver muro invisible').onChange(onChange);
  const info = { drawCalls: 0, triangulos: 0 };
  render.add(info, 'drawCalls').name('Draw calls').disable().listen();
  render.add(info, 'triangulos').name('Triángulos').disable().listen();
  const infoTimer = setInterval(() => {
    const r = debug.info().render;
    info.drawCalls = r.calls;
    info.triangulos = r.triangles;
  }, 500);

  // Comparte los ajustes actuales como URL (solo los que difieren de los valores por defecto)
  const urlOf = () => {
    const qs = new URLSearchParams();
    for (const k of Object.keys(defaults)) {
      if (k === 'paused') continue;
      const v = params[k];
      if (v === defaults[k]) continue;
      if (typeof v === 'boolean') qs.set(k, v ? '1' : '0');
      else if (k === 'eyeColor') qs.set(k, String(v).replace('#', ''));
      else if (typeof v === 'number') qs.set(k, String(Math.round(v * 1000) / 1000));
      else qs.set(k, String(v));
    }
    const s = qs.toString();
    return `${location.origin}${location.pathname}#debug${s ? '&' + s : ''}`;
  };
  gui
    .add(
      {
        copiar: async () => {
          const url = urlOf();
          history.replaceState(null, '', url);
          try {
            await navigator.clipboard.writeText(url);
          } catch {
            /* sin permiso de portapapeles: la URL ya quedó en la barra */
          }
        },
      },
      'copiar'
    )
    .name('Copiar URL con ajustes');
  gui
    .add(
      {
        reset: () => {
          Object.assign(params, defaults);
          gui.controllersRecursive().forEach((c) => c.updateDisplay());
          apply();
          debug.relayout();
        },
      },
      'reset'
    )
    .name('Restablecer');

  return () => {
    offFrame();
    clearInterval(infoTimer);
    gui.destroy();
    stats.dom.remove();
  };
}
