import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { createToastMaterial, toastBurn } from './toastMaterial.js';
import { TriangleEmitter, ParticleSystem } from './particles.js';
import { createSmokeMaterial } from './smokeMaterial.js';
import { createLightBeam } from './lightBeam.js';
import { createScreen } from './screen.js';

/*
 * Escena "Barra de Tostadas" (proyecto ToastBar) adaptada para vivir dentro de una sección:
 * toma el tamaño del contenedor, se pausa fuera de pantalla y no atrapa la rueda del mouse.
 */

const FPS = 24;
const LOOP_FRAMES = 200;
const LOOP = LOOP_FRAMES / FPS;
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const fract = (x) => x - Math.floor(x);

export async function createToastBar(canvas, { baseUrl = '/models/toastbar/', onProgress, reducedMotion = false, screenMessages } = {}) {
  const host = canvas.parentElement;
  const params = { speed: 1, paused: false, lightScale: 1, particles: true, toastSmoke: true, autoRotate: false };
  let width = Math.max(host.clientWidth, 1);
  let height = Math.max(host.clientHeight, 1);

  // ---------- Renderer ----------
  // Rendimiento: el antialias nativo no aplica con post-proceso (se usa FXAA al final)
  const small = width < 700;
  const pixelRatio = Math.min(window.devicePixelRatio, small ? 1.25 : 1.5);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // más contraste y color que AgX en esta escena
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  RectAreaLightUniformsLib.init();

  const scene = new THREE.Scene();
  const WORLD = lin(0.479, 0.332, 0.117);
  scene.background = WORLD.clone();

  // ---------- Environment ----------
  const envScene = new THREE.Scene();
  envScene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(50, 64, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { top: { value: WORLD.clone() }, bottom: { value: lin(0.3, 0.09, 0.03) } },
        vertexShader: `varying vec3 vP;
          void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec3 vP;
          void main(){ float h = smoothstep(-0.25, 0.35, vP.y); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }`,
      }),
    ),
  );
  const panelMat = new THREE.MeshBasicMaterial({ color: lin(2.5, 2.4, 2.2), side: THREE.DoubleSide });
  for (const [x, y, z] of [[2.5, 2.8, 2.4], [-2.0, 2.9, -5.4]]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(10, 6), panelMat);
    panel.position.set(x, y, z).normalize().multiplyScalar(30);
    panel.lookAt(0, 0, 0);
    envScene.add(panel);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  scene.environmentIntensity = 0.9;

  // ---------- Cámara ----------
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 200);
  let BASE_FOV = 39.6;
  const fitFov = () => {
    const a = width / height;
    camera.aspect = a;
    camera.fov = a >= 1
      ? BASE_FOV
      : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) / a));
    camera.updateProjectionMatrix();
  };
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 5;
  controls.maxDistance = 19;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.autoRotateSpeed = 0.6;
  controls.enableZoom = false; // la rueda sigue haciendo scroll de la página
  controls.enablePan = false;

  // Zoom opt-in: Ctrl/Cmd + rueda
  const onWheel = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const k = Math.exp(e.deltaY * 0.0015);
    const off = camera.position.clone().sub(controls.target);
    off.setLength(THREE.MathUtils.clamp(off.length() * k, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(off);
  };
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // ---------- Post-procesado ----------
  // Render target por defecto del composer (sin MSAA: el multisample con coma flotante falla en algunas GPU)
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.05, 0.55, 1.5);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(new FXAAPass()); // antialias ligero sobre la imagen final

  // ---------- Luces ----------
  const lights = [];
  const addLights = (data) => {
    for (const L of data.lights) {
      const color = lin(...L.color);
      const pos = new THREE.Vector3(...L.position);
      const dir = new THREE.Vector3(...L.dir);
      let light;
      let base;
      if (L.type === 'POINT') {
        base = L.energy / (4 * Math.PI);
        light = new THREE.PointLight(color, base, 0, 2);
        light.position.copy(pos);
      } else if (L.type === 'SUN') {
        base = L.energy;
        light = new THREE.DirectionalLight(color, base);
        light.position.copy(dir).multiplyScalar(-25);
        light.castShadow = true;
        light.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
        const c = light.shadow.camera;
        c.left = -10; c.right = 10; c.top = 10; c.bottom = -10; c.near = 1; c.far = 60;
        light.shadow.bias = -0.0005;
        light.shadow.normalBias = 0.02;
        light.shadow.radius = 3;
        scene.add(light.target);
      } else if (L.type === 'AREA') {
        base = L.energy / (4 * Math.PI);
        light = new THREE.RectAreaLight(color, base, 1, 1);
        light.position.copy(pos);
        light.lookAt(pos.clone().add(dir));
      }
      if (!light) continue;
      light.name = L.name;
      light.userData.base = base;
      scene.add(light);
      lights.push(light);
    }
  };
  const applyLightScale = () => {
    for (const l of lights) l.intensity = l.userData.base * params.lightScale;
  };

  // ---------- Carga ----------
  const monitorMat = new THREE.MeshStandardMaterial({ color: 0x030303, roughness: 0.15, metalness: 0 });
  const toasts = [];
  let bowl = null;
  let mixer;
  let screen;

  const toastSmokeEmitter = {
    point: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    sample(pos, nrm) {
      pos.copy(this.point);
      pos.x += (Math.random() - 0.5) * 0.3; pos.y += (Math.random() - 0.5) * 0.3; pos.z += (Math.random() - 0.5) * 0.3;
      nrm.copy(this.dir);
    },
  };

  const data = await fetch(`${baseUrl}scene-data.json`).then((r) => r.json());
  BASE_FOV = THREE.MathUtils.radToDeg(2 * Math.atan(data.camera.sensor / 2 / data.camera.lens));
  camera.position.set(...data.camera.position);
  controls.target.set(...data.camera.target);
  fitFov();
  controls.update();
  addLights(data);

  const beam = createLightBeam({
    origin: new THREE.Vector3(-4.624, 0.835, -1.2406),
    direction: new THREE.Vector3(-1, 0, 0),
    color: lin(1.0, 0.45, 0.15),
    intensity: 2.2,
    spotIntensity: 80,
  });
  scene.add(beam.mesh, beam.spot, beam.spot.target);

  const gltf = await new GLTFLoader().loadAsync(`${baseUrl}toastbar.glb`, (e) => {
    if (e.total) onProgress?.(e.loaded / e.total);
  });
  const model = gltf.scene;
  let monitorScreen = null;
  let monitorText = null;

  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const name = o.material?.name;
    if (name === 'Monitor') o.material = monitorMat;
    if (o.name === 'EX_Cube002_1') monitorScreen = o;
    if (o.name === 'EX_Text') { monitorText = o; o.visible = false; }
    if (name === 'floor') {
      bowl = o;
      o.material.side = THREE.DoubleSide;
      o.castShadow = false;
    }
    if (name === 'Light Blue' || name === 'LightOrange') {
      o.castShadow = false;
      o.material.side = THREE.DoubleSide;
    }
    const m = /^Toast_(\d+)$/.exec(o.name);
    if (m) {
      o.material = createToastMaterial(Math.random() * 10);
      o.material.shadowSide = THREE.DoubleSide;
      toasts.push({ index: parseInt(m[1], 10), uniforms: o.material.userData.uniforms, mesh: o, inBeam: false, smokeT: 0, smokeAcc: 0 });
    }
  });
  scene.add(model);

  model.updateMatrixWorld(true);
  const screenBox = new THREE.Box3().setFromObject(monitorScreen ?? monitorText ?? model);
  const screenSize = screenBox.getSize(new THREE.Vector3());
  const screenCenter = screenBox.getCenter(new THREE.Vector3());
  screenCenter.x = (monitorText ? new THREE.Box3().setFromObject(monitorText).min.x : screenBox.min.x) - 0.004;
  screen = createScreen({
    center: screenCenter,
    width: monitorScreen ? screenSize.z * 0.94 : 1.5,
    height: monitorScreen ? screenSize.y * 0.94 : 1.18,
    color: lin(0.04, 0.32, 1.0),
    intensity: 12,
    messages: screenMessages,
  });
  scene.add(screen.mesh);

  mixer = new THREE.AnimationMixer(model);
  const shifted = new Set();
  for (const clip of gltf.animations) {
    for (const track of clip.tracks) {
      if (shifted.has(track.times)) continue;
      shifted.add(track.times);
      for (let i = 0; i < track.times.length; i++) track.times[i] = Math.max(0, track.times[i] - 1 / FPS);
    }
    clip.duration = LOOP;
    mixer.clipAction(clip).play();
  }

  const wind = new THREE.Vector3(0, 3, 0);
  const sparks = new ParticleSystem({
    emitter: new TriangleEmitter(data.emitters['Plane.002']),
    max: 600,
    rate: 2000 / (120 / FPS),
    life: 10 / FPS,
    lifeRandom: 1,
    normalVelocity: 2,
    randomVelocity: 0.75,
    acceleration: wind.clone().add(new THREE.Vector3(0, -9.81 * 0.0357, 0)),
    size: 0.034,
    sizeRandom: 1,
    fadeOut: 0.3,
    geometry: new THREE.IcosahedronGeometry(1, 1),
    material: new THREE.MeshBasicMaterial({ color: lin(0, 0.506, 1).multiplyScalar(10) }),
  });
  scene.add(sparks.mesh);

  const smoke = new ParticleSystem({
    emitter: new TriangleEmitter(data.emitters['Cube.005']),
    max: 1600,
    rate: 55,
    clusterSize: 6,
    clusterSpread: 0.2,
    clusterLifeJitter: 0.25,
    life: 50 / FPS,
    lifeRandom: 0.6,
    normalVelocity: 1,
    randomVelocity: 0.15,
    acceleration: new THREE.Vector3(0, 2.2, 0),
    size: 0.24,
    sizeRandom: 0.45,
    grow: 0.7,
    fadeIn: 0.12,
    fadeOut: 0.35,
    geometry: new THREE.IcosahedronGeometry(1, 2),
    material: createSmokeMaterial(),
  });
  scene.add(smoke.mesh);

  const toastSmoke = new ParticleSystem({
    emitter: toastSmokeEmitter,
    max: 900,
    rate: 0,
    clusterSize: 5,
    clusterSpread: 0.14,
    clusterLifeJitter: 0.3,
    life: 40 / FPS,
    lifeRandom: 0.5,
    normalVelocity: 1.4,
    randomVelocity: 0.2,
    acceleration: beam.direction.clone().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.25, 0)),
    size: 0.16,
    sizeRandom: 0.45,
    grow: 1.1,
    fadeIn: 0.1,
    fadeOut: 0.4,
    geometry: new THREE.IcosahedronGeometry(1, 2),
    material: smoke.mesh.material,
  });
  scene.add(toastSmoke.mesh);

  // ---------- GUI (etiquetas traducibles; se reconstruye al cambiar de idioma) ----------
  let gui = null;
  let guiToken = 0;
  const destroyGUI = () => {
    guiToken++;
    gui?.destroy();
    gui = null;
  };
  // lil-gui se descarga solo cuando se activa el modo #debug
  const buildGUI = async (L) => {
    const token = ++guiToken;
    const { default: GUI } = await import('lil-gui');
    if (token !== guiToken) return;
    const wasClosed = gui ? gui._closed : false;
    gui?.destroy();
    gui = new GUI({ title: L.title, container: host });
    gui.add(params, 'speed', 0, 3, 0.01).name(L.speed);
    gui.add(params, 'paused').name(L.pause);
    gui.add(params, 'autoRotate').name(L.autoRotate).onChange((v) => { controls.autoRotate = v; });
    gui.add(renderer, 'toneMappingExposure', 0.2, 3, 0.01).name(L.exposure);
    gui.add(toastBurn, 'value', 0, 1, 0.01).name(L.toast);
    gui.add(params, 'lightScale', 0.1, 4, 0.01).name(L.lights).onChange(applyLightScale);
    gui.add(scene, 'environmentIntensity', 0, 3, 0.01).name(L.ambient);
    gui.add(smoke.mesh.material.userData.uniforms.uOpacity, 'value', 0, 1, 0.01).name(L.smokeDensity);
    gui.add(smoke.mesh.material, 'emissiveIntensity', 0, 8, 0.01).name(L.smokeGlow);
    gui.add(params, 'particles').name(L.particles).onChange((v) => {
      sparks.mesh.visible = v;
      smoke.mesh.visible = v;
      toastSmoke.mesh.visible = v;
    });
    gui.add(params, 'toastSmoke').name(L.toastSmoke);
    const fbeam = gui.addFolder(L.beam);
    fbeam.add(beam.uniforms.uIntensity, 'value', 0, 3, 0.01).name(L.beamIntensity);
    fbeam.add(beam.spot, 'intensity', 0, 100, 0.1).name(L.beamSpot);
    fbeam.addColor({ c: '#' + beam.uniforms.uColor.value.getHexString() }, 'c').name(L.color).onChange((v) => {
      beam.uniforms.uColor.value.set(v);
      beam.spot.color.set(v);
    });
    const fscreen = gui.addFolder(L.screen);
    fscreen.add(screen.uniforms.uIntensity, 'value', 0, 30, 0.1).name(L.screenGlow);
    fscreen.addColor(screen.uniforms.uColor, 'value').name(L.screenColor);
    const fb = gui.addFolder('Bloom');
    fb.add(bloom, 'strength', 0, 3, 0.01);
    fb.add(bloom, 'threshold', 0, 5, 0.01);
    fb.add(bloom, 'radius', 0, 1.5, 0.01);
    if (wasClosed) gui.close();
    if (small) gui.close();
  };

  // ---------- Límites de cámara ----------
  const camRay = new THREE.Raycaster();
  const _dir = new THREE.Vector3();
  const _origin = new THREE.Vector3();
  const DOWN = new THREE.Vector3(0, -1, 0);
  const CAM_MARGIN = 0.8;
  const constrainCamera = () => {
    if (!bowl) return;
    const t = controls.target;
    t.y = Math.max(t.y, 0.3);
    const r = Math.hypot(t.x, t.z);
    if (r > 10) { t.x *= 10 / r; t.z *= 10 / r; }
    _dir.subVectors(camera.position, t);
    const dist = _dir.length();
    _dir.normalize();
    camRay.set(t, _dir);
    camRay.far = dist + CAM_MARGIN;
    let hit = camRay.intersectObject(bowl, false)[0];
    if (hit) camera.position.copy(t).addScaledVector(_dir, Math.max(hit.distance - CAM_MARGIN, controls.minDistance * 0.5));
    _origin.set(camera.position.x, camera.position.y + 50, camera.position.z);
    camRay.set(_origin, DOWN);
    camRay.far = 200;
    hit = camRay.intersectObject(bowl, false)[0];
    if (hit && camera.position.y < hit.point.y + CAM_MARGIN) camera.position.y = hit.point.y + CAM_MARGIN;
  };

  // ---------- Bucle ----------
  let lastT = performance.now();
  const delta = () => {
    const n = performance.now();
    const d = (n - lastT) / 1000;
    lastT = n;
    return d;
  };
  let loopT = 0;
  const _toastPos = new THREE.Vector3();

  const updateToasts = () => {
    const frame = 1 + loopT * FPS;
    for (const t of toasts) {
      const f = fract(t.index / 16 + frame / LOOP_FRAMES);
      t.uniforms.uToast.value = THREE.MathUtils.clamp((f - 0.536) / (0.591 - 0.536), 0, 1);
    }
  };
  const updateToastSmoke = (dt) => {
    toastSmokeEmitter.dir.copy(beam.direction);
    for (const t of toasts) {
      t.mesh.getWorldPosition(_toastPos);
      const inside = beam.contains(_toastPos, 0.25);
      if (inside && !t.inBeam) t.smokeT = 0.6;
      t.inBeam = inside;
      if (inside) t.smokeT = Math.max(t.smokeT, 0.1);
      if (t.smokeT <= 0 || !params.toastSmoke) continue;
      t.smokeT -= dt;
      t.smokeAcc += 30 * dt;
      toastSmokeEmitter.point.copy(_toastPos);
      while (t.smokeAcc >= 1) { toastSmoke.spawn(); t.smokeAcc -= 1; }
    }
    toastSmoke.update(dt);
  };

  const renderFrame = (raw) => {
    const dt = Math.min(raw, 0.1) * (params.paused ? 0 : params.speed);
    if (dt > 0) {
      loopT = (loopT + dt) % LOOP;
      mixer.update(dt);
      updateToasts();
      sparks.update(dt);
      smoke.update(dt);
      updateToastSmoke(dt);
      smoke.mesh.material.userData.uniforms.uTime.value += dt;
      beam.uniforms.uTime.value += dt;
      screen.update(dt);
    }
    controls.update();
    constrainCamera();
    composer.render();
  };

  let raf = 0;
  let running = false;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    renderFrame(delta());
  };
  const start = () => {
    if (running || reducedMotion) return;
    running = true;
    delta();
    raf = requestAnimationFrame(loop);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const resize = (w, h) => {
    width = Math.max(w, 1);
    height = Math.max(h, 1);
    fitFov();
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    if (reducedMotion) renderFrame(0);
  };

  // Con movimiento reducido: un cuadro con la escena a mitad del ciclo y sin bucle
  if (reducedMotion) {
    for (let i = 0; i < 60; i++) renderFrame(1 / 30);
  }

  return {
    start,
    stop,
    resize,
    buildGUI,
    destroyGUI,
    setScreenMessages: (list) => screen.setMessages(list),
    dispose() {
      stop();
      canvas.removeEventListener('wheel', onWheel);
      destroyGUI();
      controls.dispose();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => m.dispose?.());
      });
      composer.dispose();
      renderer.dispose();
    },
  };
}
