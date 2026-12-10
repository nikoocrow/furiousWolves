import * as THREE from 'three';

/**
 * Escena de la sección de performance (un solo canvas, un solo contexto WebGL):
 *  1) Fondo de partículas: caóticas y lentas -> líneas rápidas y ordenadas (warp) cuando shared.warp = 1.
 *  2) Velocímetro low-poly renderizado en el rectángulo del "slot" del DOM (viewport + scissor).
 * Geometrías simples, sin texturas, pixelRatio <= 2. El render lo para/arranca el componente.
 *
 * shared = { needle: 0..1 (0 = zona roja, 1 = zona verde), warp: 0|1 }
 */

const N = 650; // partículas
const Z_FAR = -50;
const Z_NEAR = 8;

const A0 = (210 * Math.PI) / 180; // ángulo del 0 del dial
const SWEEP = (240 * Math.PI) / 180; // recorrido total del dial
const angleOf = (v) => A0 - v * SWEEP;
const smooth = (a, b, k) => a + (b - a) * k;

export function createPerfScene(canvas, slot, shared, { reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;

  let W = 1;
  let H = 1;
  let rect = { x: 0, y: 0, w: 0, h: 0 };

  /* ---------------- Partículas / warp ---------------- */
  const bgScene = new THREE.Scene();
  const bgCam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  bgCam.position.z = 10;

  const bx = new Float32Array(N);
  const by = new Float32Array(N);
  const bz = new Float32Array(N);
  const ph = new Float32Array(N * 2);
  const fr = new Float32Array(N * 2);
  const sp = new Float32Array(N);
  const warm = new Float32Array(N); // 0..1 tinte
  for (let i = 0; i < N; i++) {
    const r = 0.6 + Math.pow(Math.random(), 0.7) * 15;
    const a = Math.random() * Math.PI * 2;
    bx[i] = Math.cos(a) * r;
    by[i] = Math.sin(a) * r;
    bz[i] = Z_FAR + Math.random() * (Z_NEAR - Z_FAR);
    ph[i * 2] = Math.random() * 6.283;
    ph[i * 2 + 1] = Math.random() * 6.283;
    fr[i * 2] = 0.15 + Math.random() * 0.5;
    fr[i * 2 + 1] = 0.15 + Math.random() * 0.5;
    sp[i] = 0.6 + Math.random() * 0.8;
    warm[i] = Math.random();
  }

  const ptsPos = new Float32Array(N * 3);
  const ptsGeo = new THREE.BufferGeometry();
  ptsGeo.setAttribute('position', new THREE.BufferAttribute(ptsPos, 3));
  const ptsMat = new THREE.PointsMaterial({
    color: 0xffc9a0,
    size: 2.2,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(ptsGeo, ptsMat);
  points.frustumCulled = false;
  bgScene.add(points);

  const linePos = new Float32Array(N * 6);
  const lineCol = new Float32Array(N * 6);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lineCol, 3));
  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false;
  bgScene.add(lines);

  let w = shared.warp; // mezcla suavizada caos(0) -> warp(1)

  const updateParticles = (dt, t) => {
    w = smooth(w, shared.warp, Math.min(1, dt * 1.8));
    const speed = 0.35 + Math.pow(w, 1.6) * 40; // unidades de z por segundo
    const wob = 1 - w; // el desorden se apaga al ordenarse
    const len = w * 2.2; // largo del trazo (z)
    for (let i = 0; i < N; i++) {
      let z = bz[i] + speed * sp[i] * dt;
      if (z > Z_NEAR) z = Z_FAR + (z - Z_NEAR) * 0.0 - Math.random() * 4;
      bz[i] = z;
      const x = bx[i] + Math.sin(t * fr[i * 2] + ph[i * 2]) * 2.6 * wob;
      const y = by[i] + Math.cos(t * fr[i * 2 + 1] + ph[i * 2 + 1]) * 2.6 * wob;
      const k = i * 3;
      ptsPos[k] = x;
      ptsPos[k + 1] = y;
      ptsPos[k + 2] = z;

      const fade = Math.min(1, Math.max(0, (z - Z_FAR) / 14));
      const L = len * sp[i] * (0.6 + warm[i] * 0.8);
      const j = i * 6;
      linePos[j] = x;
      linePos[j + 1] = y;
      linePos[j + 2] = z;
      linePos[j + 3] = x;
      linePos[j + 4] = y;
      linePos[j + 5] = z - L;
      // cabeza brillante, cola negra (aditivo = degradado); naranja/azulado
      const hr = (warm[i] > 0.35 ? 1 : 0.55) * fade * w;
      const hg = (warm[i] > 0.35 ? 0.5 : 0.75) * fade * w;
      const hb = (warm[i] > 0.35 ? 0.2 : 1) * fade * w;
      lineCol[j] = hr;
      lineCol[j + 1] = hg;
      lineCol[j + 2] = hb;
      // cola = 0 (negro)
    }
    ptsGeo.attributes.position.needsUpdate = true;
    lineGeo.attributes.position.needsUpdate = true;
    lineGeo.attributes.color.needsUpdate = true;
    ptsMat.opacity = 0.7 * (1 - w) + 0.05;
  };

  /* ---------------- Velocímetro low-poly ---------------- */
  const gScene = new THREE.Scene();
  const gCam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  gCam.position.set(0, 0, 5.8);
  gScene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2, 3, 4);
  gScene.add(key);

  const gauge = new THREE.Group();
  gScene.add(gauge);
  const disposables = [ptsGeo, ptsMat, lineGeo, lineMat];
  const std = (color, extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.55, metalness: 0.15, ...extra });
    disposables.push(m);
    return m;
  };
  // cilindros con eje Z (mirando a cámara); cz = centro en z
  const disc = (r, h, seg, cz, mat, thetaStart = 0, thetaLength = Math.PI * 2) => {
    const g = new THREE.CylinderGeometry(r, r, h, seg, 1, false, thetaStart, thetaLength);
    g.rotateX(Math.PI / 2);
    disposables.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.z = cz;
    gauge.add(m);
    return m;
  };

  disc(1.22, 0.3, 10, 0, std(0x1b2328)); // cuerpo
  const bezelGeo = new THREE.TorusGeometry(1.17, 0.08, 5, 10);
  disposables.push(bezelGeo);
  const bezel = new THREE.Mesh(bezelGeo, std(0x9aa3ab, { metalness: 0.5 }));
  bezel.position.z = 0.15;
  gauge.add(bezel);
  disc(1.05, 0.02, 10, 0.16, std(0x0b0f12)); // fondo del dial

  // zonas: rojo / naranja / verde (colores del sitio)
  const zone = (v1, v2, color) => {
    const lo = angleOf(v2);
    const hi = angleOf(v1);
    disc(0.98, 0.06, 5, 0.18, std(color, { emissive: color, emissiveIntensity: 0.3 }), lo + Math.PI / 2 + 0.012, hi - lo - 0.024);
  };
  zone(0, 0.34, 0xaa3e39);
  zone(0.34, 0.66, 0xc98a2b);
  zone(0.66, 1, 0x2c8437);
  disc(0.74, 0.08, 10, 0.185, std(0x0b0f12)); // tapa interior => anillo

  // marcas
  const tickGeo = new THREE.BoxGeometry(0.035, 0.11, 0.04);
  disposables.push(tickGeo);
  const tickMat = std(0xe8eef2);
  for (let i = 0; i <= 8; i++) {
    const a = angleOf(i / 8);
    const tk = new THREE.Mesh(tickGeo, tickMat);
    tk.position.set(Math.cos(a) * 0.87, Math.sin(a) * 0.87, 0.215);
    tk.rotation.z = a - Math.PI / 2;
    gauge.add(tk);
  }

  // aguja
  const needle = new THREE.Group();
  needle.position.z = 0.27;
  const coneGeo = new THREE.ConeGeometry(0.06, 0.92, 4);
  coneGeo.translate(0, 0.46, 0);
  disposables.push(coneGeo);
  needle.add(new THREE.Mesh(coneGeo, std(0xfff3e6, { emissive: 0xff5a1f, emissiveIntensity: 0.35 })));
  gauge.add(needle);
  const hubGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.1, 6);
  hubGeo.rotateX(Math.PI / 2);
  disposables.push(hubGeo);
  const hub = new THREE.Mesh(hubGeo, std(0x9aa3ab, { metalness: 0.6 }));
  hub.position.z = 0.27;
  gauge.add(hub);

  const NEEDLE_START = 0.05;
  const NEEDLE_END = 0.9;
  const updateGauge = (t) => {
    const v = NEEDLE_START + (NEEDLE_END - NEEDLE_START) * shared.needle;
    let a = angleOf(v);
    if (!reducedMotion && shared.needle < 0.02) a += Math.sin(t * 38) * 0.012; // tiembla en zona roja
    needle.rotation.z = a - Math.PI / 2;
    if (!reducedMotion) {
      gauge.rotation.y = Math.sin(t * 0.6) * 0.2;
      gauge.rotation.x = -0.06 + Math.cos(t * 0.45) * 0.05;
    }
  };

  /* ---------------- Render ---------------- */
  const measure = () => {
    const c = canvas.getBoundingClientRect();
    const s = slot.getBoundingClientRect();
    rect = { x: s.left - c.left, y: s.top - c.top, w: s.width, h: s.height };
  };

  const draw = (dt, t) => {
    updateParticles(dt, t);
    updateGauge(t);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.clear();
    renderer.render(bgScene, bgCam);
    if (rect.w > 2 && rect.h > 2) {
      const y = H - rect.y - rect.h;
      renderer.setScissorTest(true);
      renderer.setViewport(rect.x, y, rect.w, rect.h);
      renderer.setScissor(rect.x, y, rect.w, rect.h);
      renderer.clearDepth();
      renderer.render(gScene, gCam);
    }
  };

  let raf = 0;
  let last = 0;
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    draw(dt, now / 1000);
  };

  return {
    start() {
      if (raf || reducedMotion) return;
      measure();
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    resize(width, height) {
      W = Math.max(1, Math.round(width));
      H = Math.max(1, Math.round(height));
      renderer.setSize(W, H, false);
      bgCam.aspect = W / H;
      bgCam.updateProjectionMatrix();
      measure();
      if (rect.w > 0) {
        gCam.aspect = rect.w / rect.h;
        gCam.updateProjectionMatrix();
      }
      // Sin animación: un único fotograma con el estado final (aguja verde, líneas ordenadas)
      if (reducedMotion) {
        shared.warp = 1;
        w = 1;
        draw(0.016, 0);
      }
    },
    /** Un fotograma estático (reduced motion, o tras cambios de estado). */
    renderOnce() {
      measure();
      draw(0.016, 0);
    },
    dispose() {
      cancelAnimationFrame(raf);
      raf = 0;
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    },
  };
}
