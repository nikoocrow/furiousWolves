import {
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Color,
  Vector2,
  TextureLoader,
  NoColorSpace,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
} from 'three';

/*
 * Pantalla de la cara del robot: un shader con los ojos del atlas (decals),
 * brillo, líneas de escaneo, ruido, reflejo y glitch al cambiar de expresión.
 * La superficie copia la curvatura de la pantalla del modelo y va pegada al hueso de la cabeza.
 */

// Orden del atlas (4 columnas x 3 filas, igual que la hoja de sprites)
export const EXPR = {
  open: 0, // ojos normales
  happy: 1, // ^^
  content: 2, // arcos finos
  sleepy: 3, // medias lunas
  pout: 4,
  surprised: 5, // círculos
  angry: 6,
  narrow: 7,
  curious: 8,
  wink: 9,
  stars: 10,
  puppy: 11,
};

// Medidas de la pantalla en el modelo (espacio de three.js: x, y arriba, z hacia la cámara)
const SCREEN = {
  cx: 0.01,
  cy: 3.33,
  w: 1.34,
  h: 1.22,
  z: 0.676, // profundidad del centro de la pantalla
  bulgeX: 0.072, // curvatura horizontal (a 0.6 del centro)
  bulgeY: 0.04, // curvatura vertical (a 0.45 del centro)
  curveCy: 3.465,
  lift: 0.018, // separación para evitar z-fighting y que asomen detalles del modelo
};

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uEyes;
  uniform float uTime;
  uniform float uExprA;
  uniform float uExprB;
  uniform float uMix;
  uniform float uOpen;
  uniform float uGlitch;
  uniform vec2 uLook;
  uniform vec3 uColor;
  uniform float uAspect;
  uniform float uIntensity;
  uniform float uScan;
  uniform float uBloomOnly;
  uniform float uLinearOut; // 1 cuando pasa por el post-procesado (que convierte a sRGB al final)
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  // UV dentro de una celda del atlas (fila 0 = arriba de la imagen)
  vec2 cellUv(float idx, vec2 uv) {
    float c = mod(idx, 4.0);
    float r = floor(idx / 4.0);
    return vec2((c + uv.x) / 4.0, 1.0 - (r + 1.0 - uv.y) / 3.0);
  }

  float eyes(float idx, vec2 uv, float bias) {
    vec2 m = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    return texture2D(uEyes, cellUv(idx, clamp(uv, 0.0, 1.0)), bias).r * m.x * m.y;
  }

  float layer(vec2 uv, float bias) {
    return mix(eyes(uExprA, uv, bias), eyes(uExprB, uv, bias), uMix);
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    p.x *= uAspect;

    // Borde redondeado de la pantalla
    float d = sdRoundBox(p, vec2(uAspect, 1.0) * 0.99, 0.2);
    float edge = 1.0 - smoothstep(-0.015, 0.0, d);
    if (edge <= 0.0) discard;

    // Glitch: franjas horizontales desplazadas durante los cambios de expresión
    float band = floor(vUv.y * 22.0);
    float jitter = (hash(vec2(band, floor(uTime * 24.0))) - 0.5) * uGlitch * 0.35;

    // Coordenadas de los ojos: mirada, glitch y parpadeo (aplasta hacia el centro)
    vec2 e = p - uLook * vec2(0.14, 0.08);
    e.x += jitter;
    e.y /= max(uOpen, 0.06);
    vec2 uv = vec2(e.x / 2.5 + 0.5, (e.y + 0.04) / 1.25 + 0.5);

    // Aberración cromática leve
    float ca = 0.0012 + uGlitch * 0.02;
    float coreR = layer(uv + vec2(ca, 0.0), 0.0);
    float core = layer(uv, 0.0);
    float coreB = layer(uv - vec2(ca, 0.0), 0.0);
    float glow = layer(uv, 3.5);
    float halo = layer(uv, 5.0);

    // Líneas de escaneo y rejilla de píxeles
    float scan = 1.0 - uScan * (0.18 - 0.18 * sin(vUv.y * 260.0 - uTime * 6.0));
    float grid = 1.0 - uScan * 0.1 * step(0.5, fract(vUv.x * 180.0));

    // Fondo de la pantalla: casi negro con un leve degradado
    vec3 bg = vec3(0.012, 0.016, 0.024) + vec3(0.02, 0.03, 0.045) * (1.0 - length(p) * 0.55);

    vec3 hot = mix(uColor, vec3(1.0), 0.3);
    vec3 eyeCol = vec3(coreR * hot.r, core * hot.g, coreB * hot.b) * 1.3;
    vec3 emissive = (eyeCol + uColor * (glow * 0.9 + halo * 0.55)) * scan * grid * uIntensity;
    // Pasada de bloom: solo la luz de los ojos (sin fondo, ruido ni reflejo)
    if (uBloomOnly > 0.5) {
      vec3 b = eyeCol * scan * uIntensity;
      gl_FragColor = vec4(mix(b, pow(max(b, 0.0), vec3(2.2)), uLinearOut), edge);
      return;
    }
    vec3 col = bg + emissive;

    // Ruido, parpadeo de la luz y viñeta
    col += (hash(vUv * 640.0 + fract(uTime)) - 0.5) * 0.03;
    col *= 0.975 + 0.025 * sin(uTime * 47.0);
    col *= 1.0 - smoothstep(0.55, 1.25, length(p / vec2(uAspect, 1.0))) * 0.45;

    // Reflejo diagonal del cristal
    float glint = smoothstep(0.09, 0.0, abs(p.x * 0.55 + p.y - 0.75)) * 0.06;
    col += glint * smoothstep(-0.2, -0.05, -d);

    // Los colores están pensados en sRGB: se linealizan si después se aplica la conversión de salida
    col = mix(col, pow(max(col, 0.0), vec3(2.2)), uLinearOut);
    gl_FragColor = vec4(col, edge);
  }
`;

function buildGeometry() {
  const { w, h, cx, cy, z, bulgeX, bulgeY, curveCy, lift } = SCREEN;
  const geo = new PlaneGeometry(w, h, 28, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const y = pos.getY(i) + cy;
    const depth = z - bulgeX * (x / 0.6) ** 2 - bulgeY * ((y - curveCy) / 0.45) ** 2 + lift;
    pos.setXYZ(i, x, y, depth);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export async function createRobotFace({ eyesUrl, color = '#ff8f86' }) {
  const tex = await new TextureLoader().loadAsync(eyesUrl);
  tex.colorSpace = NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 4;

  const uniforms = {
    uEyes: { value: tex },
    uTime: { value: 0 },
    uExprA: { value: EXPR.open },
    uExprB: { value: EXPR.open },
    uMix: { value: 0 },
    uOpen: { value: 1 },
    uGlitch: { value: 0 },
    uLook: { value: new Vector2() },
    uColor: { value: new Color(color) },
    uAspect: { value: SCREEN.w / SCREEN.h },
    uIntensity: { value: 1 },
    uScan: { value: 1 },
    uBloomOnly: { value: 0 },
    uLinearOut: { value: 0 },
  };

  const material = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    toneMapped: false,
  });

  const mesh = new Mesh(buildGeometry(), material);
  mesh.name = 'RobotFaceScreen';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  // --- Estado de la cara ---
  let current = EXPR.open;
  let transition = 1; // 0 → 1 mientras cambia de expresión
  let glitch = 0;
  let blinkT = -1; // <0: sin parpadeo
  let nextBlink = 2 + Math.random() * 2;
  let holdUntil = 0; // expresión temporal
  let holdReturn = EXPR.open;
  let time = 0;
  const look = new Vector2();
  const lookTarget = new Vector2();

  const canBlink = (e) => [EXPR.open, EXPR.narrow, EXPR.curious, EXPR.surprised, EXPR.puppy, EXPR.pout].includes(e);

  const set = (name, { glitchAmount = 0.6, hold = 0, then = 'open' } = {}) => {
    const idx = typeof name === 'number' ? name : EXPR[name];
    if (idx === undefined) return;
    holdUntil = hold ? time + hold : 0;
    holdReturn = EXPR[then] ?? EXPR.open;
    if (idx === current && transition >= 1) return;
    uniforms.uExprA.value = current;
    uniforms.uExprB.value = idx;
    current = idx;
    transition = 0;
    glitch = Math.max(glitch, glitchAmount);
  };

  const update = (dt) => {
    time += dt;
    uniforms.uTime.value = time;

    // Mezcla entre expresiones
    if (transition < 1) {
      transition = Math.min(1, transition + dt / 0.16);
      uniforms.uMix.value = transition;
      if (transition >= 1) {
        uniforms.uExprA.value = current;
        uniforms.uMix.value = 0;
      }
    }
    glitch = Math.max(0, glitch - dt * 3.2);
    // Pequeños glitches espontáneos
    if (Math.random() < dt * 0.08) glitch = Math.max(glitch, 0.25);
    uniforms.uGlitch.value = glitch;

    // Volver de una expresión temporal
    if (holdUntil && time > holdUntil) {
      holdUntil = 0;
      set(holdReturn, { glitchAmount: 0.3 });
    }

    // Parpadeo
    if (blinkT < 0) {
      nextBlink -= dt;
      if (nextBlink <= 0 && canBlink(current) && transition >= 1) {
        blinkT = 0;
        nextBlink = 2.2 + Math.random() * 3.5;
        if (Math.random() < 0.2) nextBlink = 0.25; // doble parpadeo ocasional
      }
      uniforms.uOpen.value = 1;
    } else {
      blinkT += dt;
      const close = 0.06;
      const shut = 0.04;
      const open = 0.1;
      let o;
      if (blinkT < close) o = 1 - blinkT / close;
      else if (blinkT < close + shut) o = 0;
      else if (blinkT < close + shut + open) o = (blinkT - close - shut) / open;
      else {
        o = 1;
        blinkT = -1;
      }
      uniforms.uOpen.value = MathUtils.clamp(o, 0.02, 1);
    }

    // Mirada suave
    look.lerp(lookTarget, Math.min(1, dt * 4));
    uniforms.uLook.value.copy(look);
  };

  return {
    mesh,
    uniforms,
    set,
    update,
    blink() {
      if (blinkT < 0) blinkT = 0;
    },
    glitch(amount = 1) {
      glitch = Math.max(glitch, amount);
    },
    lookAt(x, y) {
      lookTarget.set(MathUtils.clamp(x, -1, 1), MathUtils.clamp(-y, -1, 1));
    },
    get expression() {
      return current;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
      tex.dispose();
    },
  };
}
