import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  AnimationMixer,
  AnimationUtils,
  LoopOnce,
  LoopRepeat,
  DirectionalLight,
  HemisphereLight,
  PMREMGenerator,
  Mesh,
  BoxGeometry,
  MeshBasicMaterial,
  FrontSide,
  SRGBColorSpace,
  NeutralToneMapping,
  ACESFilmicToneMapping,
  AgXToneMapping,
  NoToneMapping,
  MathUtils,
  Vector2,
  ShaderMaterial,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createRobotFace, EXPR } from './robotFace.js';

/*
 * Escena del robot del hero.
 * El borde superior del marquee es la "mesa": en el modelo es el plano Y = EDGE_Y,
 * y la cámara se ajusta para que ese plano caiga justo en el borde inferior del canvas.
 */

const FPS = 24; // fps con los que se animó en Blender
const EDGE_Y = 1.857; // altura de la superficie donde apoya las manos
const EDGE_Z_BACK = 2.893; // cara del "muro" del lado del robot
const EDGE_Z_FRONT = 3.516; // cara del "muro" del lado de la cámara
const TOP_Y = 4.5; // punto más alto del robot que debe verse
const TOP_NDC = 0.45; // dónde cae TOP_Y en pantalla (-1 abajo, 1 arriba)
const FOV = 28;
const ROBOT_WIDTH = 3.6; // ancho mínimo visible (incluye la mano que saluda)

// Rangos de la animación horneada (fotogramas de Blender - 1, fin exclusivo)
const CLIPS = {
  intro: [0, 131], // entra caminando de lado, gira a cámara, apoya las manos y las gira
  idle: [130, 190], // idle en bucle (el fotograma 190 es igual al 130)
  wave: [190, 253], // saludo con la mano izquierda
};
const FADE = 0.35; // segundos de mezcla entre clips

export const TONE_MAPPINGS = {
  Neutral: NeutralToneMapping,
  ACES: ACESFilmicToneMapping,
  AgX: AgXToneMapping,
  Ninguno: NoToneMapping,
};

// Valores por defecto (se pueden sobrescribir desde la URL: #debug&bloomStrength=1.2)
export const DEFAULT_PARAMS = {
  // Post-procesado
  bloom: true,
  bloomStrength: 0.16,
  bloomRadius: 0,
  bloomThreshold: 0,
  toneMapping: 'Neutral',
  exposure: 1.05,
  // Luces
  envIntensity: 0.55,
  keyLight: 2.2,
  rimLight: 1.1,
  fillLight: 0.6,
  // Pantalla de la cara
  eyeColor: '#ff8f86',
  eyeIntensity: 1.15,
  scanlines: 1,
  // Animación
  timeScale: 1,
  autoWave: true,
  paused: false,
  // Render
  maxPixelRatio: 1.5,
  showOccluder: false,
};

const NUMERIC = new Set(
  Object.keys(DEFAULT_PARAMS).filter((k) => typeof DEFAULT_PARAMS[k] === 'number')
);
const BOOLEAN = new Set(
  Object.keys(DEFAULT_PARAMS).filter((k) => typeof DEFAULT_PARAMS[k] === 'boolean')
);

/** Lee ajustes del hash: #debug&bloom=0&bloomStrength=1.2&eyeColor=ff8f86 */
export function paramsFromHash(hash = window.location.hash) {
  const out = {};
  const qs = new URLSearchParams(hash.replace(/^#/, '').replace(/^debug&?/, ''));
  for (const [k, raw] of qs) {
    if (!(k in DEFAULT_PARAMS)) continue;
    if (NUMERIC.has(k)) {
      const n = parseFloat(raw);
      if (Number.isFinite(n)) out[k] = n;
    } else if (BOOLEAN.has(k)) {
      out[k] = raw !== '0' && raw !== 'false';
    } else if (k === 'eyeColor') {
      out[k] = raw.startsWith('#') ? raw : `#${raw}`;
    } else {
      out[k] = raw;
    }
  }
  return out;
}

export async function createRobotScene(
  canvas,
  { modelUrl, eyesUrl, reducedMotion = false, onReady, params: initial = {} } = {}
) {
  const params = { ...DEFAULT_PARAMS, ...initial };

  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.info.autoReset = false; // se reinicia una vez por fotograma (cuenta todas las pasadas)

  const scene = new Scene();

  // Luz: entorno suave generado una sola vez + clave y relleno
  const pmrem = new PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const key = new DirectionalLight(0xfff4ea, 2.2);
  key.position.set(-4, 7, 9);
  scene.add(key);
  const rim = new DirectionalLight(0xbfd4ff, 1.1);
  rim.position.set(5, 4, -4);
  scene.add(rim);
  const fill = new HemisphereLight(0xdfe6f0, 0x3a424d, 0.6);
  scene.add(fill);

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 60);

  // Muro invisible: oculta la parte del robot que está "detrás" del marquee
  const occluderMat = new MeshBasicMaterial({ colorWrite: false, color: 0xff2255, transparent: true, opacity: 0.35 });
  const occluder = new Mesh(new BoxGeometry(200, 40, EDGE_Z_FRONT - EDGE_Z_BACK), occluderMat);
  occluder.position.set(0, EDGE_Y - 20, (EDGE_Z_FRONT + EDGE_Z_BACK) / 2);
  occluder.renderOrder = -1;
  scene.add(occluder);

  // Modelo
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const [gltf, face] = await Promise.all([loader.loadAsync(modelUrl), createRobotFace({ eyesUrl })]);
  const robot = gltf.scene;
  robot.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false; // el root se desplaza; evita que desaparezca por bounds viejos
      o.material.side = FrontSide;
      o.material.envMapIntensity = 1;
    }
  });
  scene.add(robot);

  // Pantalla de la cara: se coloca en pose de reposo y se pega al hueso de la cabeza
  robot.updateMatrixWorld(true);
  let headBone = null;
  robot.traverse((o) => {
    if (o.isBone && o.name === 'head') headBone = o;
  });
  robot.add(face.mesh);
  robot.updateMatrixWorld(true);
  (headBone || robot).attach(face.mesh);

  // Post-procesado con bloom selectivo: solo la pantalla de la cara (capa 1) genera brillo,
  // así el cuerpo blanco del robot no se "lava".
  const BLOOM_LAYER = 1;
  face.mesh.layers.enable(BLOOM_LAYER);

  const bloomComposer = new EffectComposer(renderer);
  bloomComposer.renderToScreen = false;
  bloomComposer.addPass(new RenderPass(scene, camera, null, 0x000000, 0));
  const bloomPass = new UnrealBloomPass(new Vector2(256, 256), params.bloomStrength, params.bloomRadius, params.bloomThreshold);
  // Menos peso en los niveles más borrosos: brillo pegado a los ojos, sin neblina en todo el hero
  bloomPass.compositeMaterial.uniforms.bloomFactors.value = [1.0, 0.75, 0.35, 0.08, 0.0];
  bloomComposer.addPass(bloomPass);

  const mixPass = new ShaderPass(
    new ShaderMaterial({
      uniforms: { baseTexture: { value: null }, bloomTexture: { value: null } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D baseTexture;
        uniform sampler2D bloomTexture;
        varying vec2 vUv;
        void main() {
          vec4 base = texture2D(baseTexture, vUv);
          vec3 bloom = texture2D(bloomTexture, vUv).rgb;
          // El brillo también cuenta como opacidad para verse sobre el fondo HTML
          float a = max(base.a, max(bloom.r, max(bloom.g, bloom.b)));
          gl_FragColor = vec4(base.rgb + bloom, a);
        }
      `,
    }),
    'baseTexture'
  );
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera, null, 0x000000, 0));
  composer.addPass(mixPass);
  composer.addPass(new OutputPass());

  // Animaciones
  const mixer = new AnimationMixer(robot);
  const full = gltf.animations[0];
  const make = (name, [a, b]) => AnimationUtils.subclip(full, name, a, b, FPS);
  const actions = {
    intro: mixer.clipAction(make('intro', CLIPS.intro)),
    idle: mixer.clipAction(make('idle', CLIPS.idle)),
    wave: mixer.clipAction(make('wave', CLIPS.wave)),
  };
  actions.intro.setLoop(LoopOnce, 1);
  actions.intro.clampWhenFinished = true;
  actions.wave.setLoop(LoopOnce, 1);
  actions.wave.clampWhenFinished = true;
  actions.idle.setLoop(LoopRepeat, Infinity);

  let current = null;
  let state = 'intro';
  let cues = {}; // expresiones ya disparadas en el clip actual
  let moodTimer = 6 + Math.random() * 4;
  let waveTimer = 0;
  const nextWaveIn = () => 9 + Math.random() * 6; // segundos entre saludos automáticos
  let waveDue = 2.5; // primer saludo poco después de terminar la entrada

  // Cambio de clip con mezcla suave (sin saltos de pose)
  const play = (name, fade = FADE) => {
    const next = actions[name];
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (current && current !== next) current.crossFadeTo(next, fade, false);
    current = next;
    state = name;
    cues = {};
  };

  // Expresiones sincronizadas con la animación
  const cue = (key, when, fn) => {
    if (!cues[key] && when) {
      cues[key] = true;
      fn();
    }
  };
  const updateFace = (dt) => {
    const t = current ? current.time : 0;
    if (state === 'intro') {
      cue('walk', true, () => face.set('open', { glitchAmount: 0 }));
      cue('turn', t > 2.2, () => face.set('surprised', { glitchAmount: 0.8 }));
      cue('lean', t > 2.8, () => face.set('happy'));
      cue('rest', t > 4.6, () => face.set('open'));
    } else if (state === 'wave') {
      cue('hi', true, () => face.set('happy'));
      cue('wink', t > 1.9, () => face.set('wink', { hold: 0.7, then: 'open' }));
    } else if (state === 'idle') {
      moodTimer -= dt;
      if (moodTimer <= 0) {
        moodTimer = 7 + Math.random() * 6;
        const moods = ['content', 'narrow', 'curious', 'happy'];
        face.set(moods[(Math.random() * moods.length) | 0], { hold: 1.6, then: 'open' });
      }
    }
    face.update(dt);
  };

  mixer.addEventListener('finished', (e) => {
    if (e.action === actions.intro || e.action === actions.wave) {
      play('idle');
      waveTimer = 0;
      if (e.action === actions.wave) waveDue = nextWaveIn();
    }
  });

  if (reducedMotion) {
    // Sin movimiento: pose final apoyado, un único render
    actions.idle.play();
    current = actions.idle;
    state = 'idle';
    mixer.update(0);
    face.update(0);
  } else {
    play('intro');
  }

  const wave = () => {
    if (state !== 'idle') return;
    play('wave');
    cues.hi = true;
    face.set('stars', { glitchAmount: 0.9, hold: 1.1, then: 'happy' });
  };

  // Cámara: horizontal a la altura del borde y con desplazamiento óptico
  // para que el borde quede exactamente en la parte inferior del canvas.
  const tanHalf = Math.tan(MathUtils.degToRad(FOV / 2));
  const size = { w: 1, h: 1 };
  const layout = (w, h) => {
    size.w = w;
    size.h = h;
    const aspect = w / h;
    // Altura visible necesaria para que el robot entre de alto…
    let visibleH = ((TOP_Y - EDGE_Y) / (TOP_NDC + 1)) * 2;
    // …y de ancho en pantallas verticales
    const minW = ROBOT_WIDTH / (aspect < 1 ? 0.92 : 0.6);
    if (visibleH * aspect < minW) visibleH = minW / aspect;
    const dist = visibleH / (2 * tanHalf);

    camera.aspect = aspect;
    camera.position.set(0, EDGE_Y, EDGE_Z_FRONT + dist);
    camera.lookAt(0, EDGE_Y, EDGE_Z_FRONT);
    camera.updateProjectionMatrix();
    // Desplaza la imagen hacia arriba: el borde (centro óptico) pasa a NDC -1
    camera.projectionMatrix.elements[9] = 1;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // Robot a la izquierda en escritorio, centrado en vertical/móvil
    const halfW = (visibleH * aspect) / 2;
    const ndcX = aspect < 1 ? 0 : aspect < 1.4 ? -0.35 : -0.5;
    robot.position.x = ndcX * halfW;

    const cap = aspect < 1 ? Math.max(params.maxPixelRatio, 2) : params.maxPixelRatio;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloomComposer.setPixelRatio(dpr);
    bloomComposer.setSize(w, h);
  };

  // Aplica `params` a la escena (al inicio y cada vez que cambian en el panel)
  const apply = () => {
    renderer.toneMapping = TONE_MAPPINGS[params.toneMapping] ?? NeutralToneMapping;
    renderer.toneMappingExposure = params.exposure;
    scene.environmentIntensity = params.envIntensity;
    key.intensity = params.keyLight;
    rim.intensity = params.rimLight;
    fill.intensity = params.fillLight;
    bloomPass.strength = params.bloomStrength;
    bloomPass.radius = params.bloomRadius;
    bloomPass.threshold = params.bloomThreshold;
    face.uniforms.uColor.value.set(params.eyeColor);
    face.uniforms.uIntensity.value = params.eyeIntensity;
    face.uniforms.uScan.value = params.scanlines;
    mixer.timeScale = params.paused ? 0 : params.timeScale;
    occluderMat.colorWrite = params.showOccluder;
    // Sin post-procesado la pantalla no pasa por el tone mapping del OutputPass
    face.mesh.material.toneMapped = false;
    if (!running) renderOnce();
  };

  // Los ojos (solo en el shader) siguen el puntero
  const onPointer = (e) => {
    const r = canvas.getBoundingClientRect();
    const sp = face.mesh.getWorldPosition(face.mesh.position.clone()).project(camera);
    const hx = ((sp.x + 1) / 2) * r.width + r.left;
    const hy = ((1 - sp.y) / 2) * r.height + r.top;
    face.lookAt((e.clientX - hx) / (r.width * 0.35), (e.clientY - hy) / (r.height * 0.5));
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  const draw = (dt) => {
    face.uniforms.uLinearOut.value = params.bloom ? 1 : 0;
    if (!params.bloom) {
      renderer.render(scene, camera);
      return;
    }
    // 1) brillo solo de la capa de la pantalla  2) escena completa + brillo
    camera.layers.set(BLOOM_LAYER);
    face.uniforms.uBloomOnly.value = 1;
    bloomComposer.render(dt);
    face.uniforms.uBloomOnly.value = 0;
    camera.layers.set(0);
    mixPass.uniforms.bloomTexture.value = bloomComposer.readBuffer.texture;
    composer.render(dt);
  };

  // Bucle con pausa cuando no se ve
  let raf = 0;
  let running = false;
  let last = 0;
  const frameHooks = new Set();
  const tick = (t) => {
    raf = requestAnimationFrame(tick);
    // El timestamp de rAF puede ser anterior a performance.now(): nunca dejar dt negativo
    const dt = MathUtils.clamp((t - last) / 1000, 0, 1 / 30);
    last = t;
    renderer.info.reset();
    frameHooks.forEach((fn) => fn('begin'));

    mixer.update(dt);
    updateFace(params.paused ? 0 : dt * params.timeScale);

    if (state === 'idle' && params.autoWave && !params.paused) {
      waveTimer += dt;
      if (waveTimer > waveDue) wave();
    }
    draw(dt);
    frameHooks.forEach((fn) => fn('end'));
  };
  const start = () => {
    if (running || reducedMotion) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  // Primer render (necesario también en movimiento reducido)
  const renderOnce = () => draw(0);

  apply();
  // Compila shaders y sube texturas antes de mostrar
  renderer.compile(scene, camera);
  onReady?.();

  return {
    resize(w, h) {
      layout(w, h);
      if (!running) renderOnce();
    },
    start,
    stop,
    wave,
    // Herramientas para el panel #debug
    debug: {
      params,
      defaults: DEFAULT_PARAMS,
      apply,
      relayout: () => layout(size.w, size.h),
      expressions: Object.keys(EXPR),
      setExpression: (name) => face.set(name, { hold: 2.5, then: 'open' }),
      blink: () => face.blink(),
      glitch: () => face.glitch(1),
      replayIntro: () => play('intro', 0.01),
      wave: () => {
        if (state === 'intro') return;
        if (state === 'wave') play('idle', 0.1);
        wave();
      },
      get state() {
        return state;
      },
      onFrame(fn) {
        frameHooks.add(fn);
        return () => frameHooks.delete(fn);
      },
      info: () => renderer.info,
    },
    dispose() {
      stop();
      window.removeEventListener('pointermove', onPointer);
      face.dispose();
      mixer.stopAllAction();
      composer.dispose();
      bloomComposer.dispose();
      scene.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            m.map?.dispose();
            m.dispose();
          });
        }
      });
      envTex.dispose();
      renderer.dispose();
    },
  };
}
