import { useEffect, useRef, useState } from 'react';

/**
 * Campo de partículas del hero (GPU, Three.js cargado de forma diferida).
 * - Ruido 3D en el vertex shader: deriva orgánica y ascenso tipo brasas/polvo.
 * - Profundidad de campo falsa: lejos/cerca del foco = más grandes, suaves y tenues.
 * - El cursor empuja y arremolina las partículas y las ilumina; el click lanza una onda.
 * - Parallax de cámara, pausa fuera de pantalla y soporte para reduced-motion.
 */

const VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPx;
  uniform float uScale;
  uniform vec3 uMouse;      // xy = mundo (plano z=0), z = intensidad 0..1
  uniform vec4 uClick;      // xy = origen, z = edad (s), w = activo
  uniform float uFocus;

  attribute vec4 aRand;     // x: tamaño, y: fase, z: color, w: velocidad

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoft;

  // Simplex 3D (Ashima / Ian McEwan)
  vec3 mod289(vec3 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
  vec4 mod289(vec4 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
  vec4 permute(vec4 x){ return mod289(((x*34.0)+1.0)*x); }
  vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
  float snoise(vec3 v){
    const vec2 C = vec2(1.0/6.0, 1.0/3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0)*2.0 + 1.0;
    vec4 s1 = floor(b1)*2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
  }

  void main() {
    vec3 base = position;
    float H = 12.0;

    // Ascenso continuo con salto (la partícula está invisible en el borde)
    float rise = uTime * (0.55 + 1.1 * aRand.w * aRand.w);
    float y = mod(base.y + rise + H * 0.5, H) - H * 0.5;
    vec3 pos = vec3(base.x, y, base.z);

    // Deriva orgánica con ruido 3D
    vec3 q = vec3(pos.x * 0.30, pos.y * 0.22 - uTime * 0.25, pos.z * 0.30 + uTime * 0.12);
    vec3 flow = vec3(
      snoise(q),
      snoise(q + vec3(31.4, 17.1, 5.3)),
      snoise(q + vec3(71.7, 3.9, 44.2))
    );
    pos += flow * vec3(1.6, 0.5, 1.0);
    // viento: las chispas se curvan al subir
    float age = (y + H * 0.5) / H; // 0 abajo (caliente) … 1 arriba (frío)
    pos.x += sin(age * 7.0 + aRand.y * 6.2831 + uTime * 0.6) * 0.5 * age + age * age * 1.2;
    // micro-vaivén individual
    pos.xy += 0.06 * vec2(sin(uTime * 0.9 + aRand.y * 6.2831), cos(uTime * 0.7 + aRand.y * 12.566));

    // Cursor: repulsión suave + remolino
    vec2 d = pos.xy - uMouse.xy;
    float r2 = dot(d, d);
    float fall = exp(-r2 / 2.6) * uMouse.z;
    vec2 dir = d / (sqrt(r2) + 0.0001);
    pos.xy += dir * fall * 0.9;
    pos.xy += vec2(-dir.y, dir.x) * fall * 0.45;
    pos.z += fall * 0.6;

    // Onda de click
    if (uClick.w > 0.5) {
      vec2 cd = pos.xy - uClick.xy;
      float cl = length(cd);
      float ring = uClick.z * 7.5;
      float w = exp(-pow((cl - ring) / 0.9, 2.0)) * exp(-uClick.z * 1.4);
      pos.xy += cd / (cl + 0.0001) * w * 1.6;
      pos.z += w * 0.8;
      fall = max(fall, w * 0.8);
    }

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float depth = -mv.z;

    // Profundidad de campo falsa
    float coc = clamp(abs(depth - uFocus) / 9.0, 0.0, 1.0);
    vSoft = coc;

    // Parpadeo suave
    float tw = 0.45 + 0.55 * abs(sin(uTime * (4.0 + aRand.x * 9.0) + aRand.y * 40.0));
    tw *= 0.8 + 0.2 * sin(uTime * 23.0 + aRand.y * 90.0);

    // Fundido en los extremos verticales del volumen
    float edge = smoothstep(0.0, 1.6, H * 0.5 - abs(y));

    // Se enfrían al subir: blanco-amarillo → naranja → rojo brasa
    vec3 hot  = vec3(1.00, 0.93, 0.62);
    vec3 mid  = vec3(1.00, 0.50, 0.10);
    vec3 cold = vec3(0.75, 0.10, 0.02);
    float heat = clamp(1.0 - age * 1.15 + (aRand.z - 0.5) * 0.35, 0.0, 1.0);
    vColor = heat > 0.5 ? mix(mid, hot, (heat - 0.5) * 2.0) : mix(cold, mid, heat * 2.0);
    vColor *= 0.8 + heat * 1.3;
    vColor += vec3(1.0, 0.6, 0.2) * fall * 1.1; // avivan cerca del cursor / onda

    float size = (0.22 + pow(aRand.x, 3.0) * 4.2) * (1.0 + coc * 1.8) * (1.0 + fall * 0.8) * (1.0 - age * 0.55);
    gl_PointSize = size * uPx * uScale / depth;
    vAlpha = tw * edge * smoothstep(1.0, 0.55, age) * mix(1.0, 0.4, coc) * (0.7 + aRand.x * 0.7);

    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoft;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;
    float r = sqrt(r2);

    // Enfocadas: núcleo brillante + halo. Desenfocadas: disco bokeh con borde.
    float core = exp(-r2 * mix(22.0, 3.5, vSoft));
    float halo = exp(-r * 3.6) * 0.6 * (1.0 - vSoft);
    float bokeh = smoothstep(1.0, 0.82, r) * (0.35 + 0.65 * smoothstep(0.35, 0.95, r)) * vSoft;
    float a = (core + halo + bokeh * 0.7) * vAlpha;
    a *= smoothstep(1.0, 0.7, r);

    gl_FragColor = vec4(vColor * a, a * 0.25);
  }
`;

export default function ParticlesHero() {
  const canvasRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas.parentElement;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let disposed = false;
    let cleanup = () => {};

    const boot = async () => {
      const THREE = await import('three');
      if (disposed) return;

      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
      });
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pr);
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);
      const CAM_Z = 9;
      camera.position.set(0, 0, CAM_Z);

      // Volumen de partículas
      const small = window.innerWidth < 700;
      const COUNT = small ? 4500 : 11000;
      const pos = new Float32Array(COUNT * 3);
      const rnd = new Float32Array(COUNT * 4);
      for (let i = 0; i < COUNT; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 30;
        pos[i * 3 + 1] = (Math.random() - 0.5) * 12;
        pos[i * 3 + 2] = -9 + Math.random() * 13; // -9 … 4
        rnd[i * 4] = Math.random();
        rnd[i * 4 + 1] = Math.random();
        rnd[i * 4 + 2] = Math.random();
        rnd[i * 4 + 3] = Math.random();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));

      const uniforms = {
        uTime: { value: 0 },
        uPx: { value: pr },
        uScale: { value: 400 },
        uMouse: { value: new THREE.Vector3(0, 0, 0) },
        uClick: { value: new THREE.Vector4(0, 0, 0, 0) },
        uFocus: { value: CAM_Z },
      };
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneFactor,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      scene.add(points);

      // Estado del puntero
      const ndc = new THREE.Vector2(0, 0); // -1…1
      const ndcSmooth = new THREE.Vector2(0, 0);
      const mouseWorld = new THREE.Vector2(0, 0);
      let mouseStrength = 0;
      let mouseTarget = 0;
      let clickAge = -1;

      const toWorld = (nx, ny, out) => {
        // Intersección con el plano z=0 (sin parallax de cámara)
        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * CAM_Z;
        out.set(nx * halfH * camera.aspect, ny * halfH);
      };

      const setFromEvent = (e) => {
        const rect = host.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        ndc.set(nx, ny);
        return rect;
      };
      const inside = (e, rect) =>
        e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;

      const onMove = (e) => {
        const rect = setFromEvent(e);
        mouseTarget = inside(e, rect) ? 1 : 0;
      };
      const onLeave = () => (mouseTarget = 0);
      const onDown = (e) => {
        const rect = setFromEvent(e);
        if (!inside(e, rect)) return;
        toWorld(ndc.x, ndc.y, mouseWorld);
        uniforms.uClick.value.set(mouseWorld.x, mouseWorld.y, 0, 1);
        clickAge = 0;
      };

      if (!reducedMotion) {
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerdown', onDown, { passive: true });
        document.documentElement.addEventListener('pointerleave', onLeave);
      }

      const resize = (w, h) => {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        // tamaño de punto en píxeles proporcional a la altura del lienzo
        uniforms.uScale.value = (h * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.012;
        if (reducedMotion) renderOnce();
      };

      // Bucle
      let raf = 0;
      let last = 0;
      let running = false;
      let time = 12; // arranca con el campo ya "en marcha"

      const frame = (now) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min((now - last) / 1000 || 0.016, 0.05);
        last = now;
        time += dt;
        uniforms.uTime.value = time;

        // Suavizado del puntero
        ndcSmooth.lerp(ndc, 1 - Math.pow(0.002, dt));
        mouseStrength += (mouseTarget - mouseStrength) * (1 - Math.pow(0.01, dt));
        toWorld(ndcSmooth.x, ndcSmooth.y, mouseWorld);
        uniforms.uMouse.value.set(mouseWorld.x, mouseWorld.y, mouseStrength);

        // Parallax de cámara
        camera.position.x += (ndcSmooth.x * 0.5 - camera.position.x) * (1 - Math.pow(0.03, dt));
        camera.position.y += (ndcSmooth.y * 0.3 - camera.position.y) * (1 - Math.pow(0.03, dt));
        camera.lookAt(0, 0, 0);

        if (clickAge >= 0) {
          clickAge += dt;
          uniforms.uClick.value.z = clickAge;
          if (clickAge > 3.2) {
            clickAge = -1;
            uniforms.uClick.value.w = 0;
          }
        }
        renderer.render(scene, camera);
      };
      const start = () => {
        if (running || reducedMotion) return;
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      };
      const stop = () => {
        running = false;
        cancelAnimationFrame(raf);
      };
      function renderOnce() {
        uniforms.uTime.value = time;
        renderer.render(scene, camera);
      }

      const { width, height } = host.getBoundingClientRect();
      resize(width || 1, height || 1);

      const ro = new ResizeObserver(([entry]) => {
        const { width: w, height: h } = entry.contentRect;
        if (w && h) resize(w, h);
      });
      ro.observe(host);

      let visible = true;
      const io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        visible && !document.hidden ? start() : stop();
      });
      io.observe(host);
      const onVis = () => (document.hidden ? stop() : visible && start());
      document.addEventListener('visibilitychange', onVis);

      if (reducedMotion) renderOnce();
      else start();
      setReady(true);

      cleanup = () => {
        stop();
        ro.disconnect();
        io.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerdown', onDown);
        document.documentElement.removeEventListener('pointerleave', onLeave);
        geo.dispose();
        mat.dispose();
        renderer.dispose();
      };
    };

    // Espera a que la página esté libre antes de cargar Three.js
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 200));
    const cancelIdle = window.cancelIdleCallback || clearTimeout;
    const idleId = idle(() => boot().catch((err) => console.error('[ParticlesHero]', err)), { timeout: 1500 });

    return () => {
      disposed = true;
      cancelIdle(idleId);
      cleanup();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`hero-canvas${ready ? ' is-ready' : ''}`}
      aria-hidden="true"
    />
  );
}
