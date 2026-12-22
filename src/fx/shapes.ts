import {
  type BufferGeometry, DoubleSide, FrontSide, IcosahedronGeometry, InstancedBufferGeometry, LatheGeometry, MeshLambertMaterial, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2,
} from 'three';

/** Quad shapes, drawn as distance fields in one shader. */
export const Q = { PUFF: 0, RING: 1, BURST: 2, STREAK: 3, GLINT: 4, FLY: 5, MOTE: 6, STEAM: 7, RIPPLE: 8, SWISH: 9, CLANG: 10 } as const;
/** Leaf pool shapes. */
export const LEAF = 0, PETAL = 1, STRAW = 2;

/* Per-instance data, shared by every pool:
   iA = position, size | iB = axis (or direction / normal), angle (or stretch) | iC = rgb, alpha | iD = shape, then three shape parameters */
const ATTR = /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute vec4 iD;
varying vec4 vC; varying vec4 vD; varying vec3 vL;
vec3 rotA(vec3 v, vec4 r) { float c = cos(r.w), s = sin(r.w); return v * c + cross(r.xyz, v) * s + r.xyz * dot(r.xyz, v) * (1.0 - c); }
`;

/** Lambert so chunks take the level's own light and fog, plus a little glow so they still read in dark levels. `sz` shrinks them right in front of the lens. */
function solid(key: string, vertex: string, fragment: string, glow: number, flat: boolean, twoSided = false) {
  const m = new MeshLambertMaterial({ flatShading: flat, side: twoSided ? DoubleSide : FrontSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + ATTR)
      .replace('#include <beginnormal_vertex>', `vC = iC; vD = iD; vL = position; vec3 P = position, N = normal; float sz = iA.w * smoothstep(0.8, 4.5, distance(cameraPosition, iA.xyz));\n${vertex}\nvec3 objectNormal = N;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = P;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; varying vec4 vD; varying vec3 vL;')
      .replace('#include <color_fragment>', `vec3 base = vC.rgb; vec3 extra = vec3(0.0);\n${fragment.split('//@lit')[0]}\ndiffuseColor.rgb = base;`)
      .replace('#include <emissivemap_fragment>', `${fragment.split('//@lit')[1] ?? ''}\ntotalEmissiveRadiance += base * ${glow.toFixed(2)} + extra;`);
  };
  m.customProgramCacheKey = () => 'rr-fx-' + key;
  return m;
}

export const clodMat = () => solid('clod', 'P = rotA(position * vec3(1.0, iD.y, iD.z), iB) * sz + iA.xyz;', 'base *= 0.9 + 0.2 * step(0.2, vL.y);', 0.16, true);

/** Vegetable slice: skin-coloured rim, pale face, darker core. iD.x = 1 cuts it in half. */
export const sliceMat = () => solid('slice', 'if (iD.x > 0.5) P.z = max(P.z, -0.1); P.y *= iD.y; P = rotA(P, iB) * sz + iA.xyz;', /* glsl */`
  float r = length(vL.xz), face = 1.0 - smoothstep(0.76, 0.82, r);
  vec3 flesh = mix(base, vec3(1.0, 0.9, 0.66), vD.z);
  float spoke = smoothstep(0.55, 0.95, cos(atan(vL.z, vL.x) * 7.0 + vD.w * 6.0)) * smoothstep(0.3, 0.4, r) * (1.0 - smoothstep(0.6, 0.68, r));
  flesh = mix(flesh, mix(base, flesh, 0.35), max(spoke, 1.0 - smoothstep(0.24, 0.3, r)));
  base = mix(base, flesh, face);`, 0.22, true);

/** Leaves, petals and straw share one strip; the outline comes from the vertex shader. iD = shape, curl, width, pivot (0 centre, 1 base). */
export const leafMat = () => solid('leaf', /* glsl */`
  float u = position.y, v = position.x, w;
  if (iD.x < 0.5) w = pow(max(0.0, sin(3.14159 * pow(u, 0.8))), 0.8);
  else if (iD.x < 1.5) { w = pow(u, 0.55) * (1.0 - 0.45 * pow(u, 6.0)); u -= (1.0 - abs(v)) * 0.16 * smoothstep(0.7, 1.0, u); }
  else w = smoothstep(0.0, 0.1, u) * (1.0 - 0.5 * u);
  P = vec3(v * w * iD.z * 0.5, u - 0.5 * (1.0 - iD.w), abs(v) * w * iD.z * 0.26 + iD.y * (u - 0.5) * (u - 0.5) * 1.5);
  P = rotA(P, iB) * sz + iA.xyz;`, /* glsl */`
  if (vD.x < 0.5) { base *= vL.x > 0.0 ? 1.12 : 0.84; base = mix(base, base * 1.5 + 0.05, (1.0 - smoothstep(0.06, 0.13, abs(vL.x))) * 0.75); }
  else if (vD.x < 1.5) base = mix(mix(base, vec3(1.0, 0.95, 0.8), 0.6), base, smoothstep(0.0, 0.5, vL.y));`, 0.3, true, true);

/** Teardrop pointing along its flight. iD = 0 seed / 1 water, width, stripes. iB.w = stretch. */
export const dropMat = () => solid('drop', /* glsl */`
  vec3 ay = iB.xyz, ax = normalize(cross(ay, abs(ay.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), az = cross(ax, ay);
  vec3 sc = vec3(iD.y, iB.w, iD.y); P *= sc; N = normalize(N / sc);
  P = (ax * P.x + ay * P.y + az * P.z) * sz + iA.xyz; N = ax * N.x + ay * N.y + az * N.z;`, /* glsl */`
  if (vD.x < 0.5) base = mix(base, vec3(1.0, 0.88, 0.62), step(0.62, fract(atan(vL.z, vL.x) * 0.955)) * vD.z);
  //@lit
  if (vD.x > 0.5) { base = mix(base * 0.8, vec3(0.85, 0.97, 1.0), smoothstep(0.35, 0.95, 1.0 - normal.z)); extra = base * 0.35 + vec3(1.0) * step(0.9, dot(normal, vec3(-0.4, 0.62, 0.675))); }`, 0.2, false);

export function clodGeo() {
  const g = new IcosahedronGeometry(1, 1), p = g.attributes.position; // non-indexed: jitter by position so shared corners stay together
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = Math.sin(Math.round(x * 50) * 1.7 + Math.round(y * 50) * 2.9 + Math.round(z * 50) * 4.3) * 437.5, k = 0.78 + (s - Math.floor(s)) * 0.36;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
}
export const sliceGeo = () => new LatheGeometry([new Vector2(0, -1), new Vector2(0.8, -1), new Vector2(1, -0.45), new Vector2(1, 0.45), new Vector2(0.8, 1), new Vector2(0, 1)], 11);
export function leafGeo() { const g = new PlaneGeometry(2, 1, 2, 7); g.translate(0, 0.5, 0); return g; }
export function dropGeo() {
  const pts: Vector2[] = []; for (let i = 0; i <= 7; i++) { const s = i / 7; pts.push(new Vector2(0.4 * Math.pow(s, 0.9) * Math.sqrt(Math.max(0, 1 - Math.pow(s, 5))), s - 0.55)); }
  return new LatheGeometry(pts, 8);
}
export const quadGeo = () => new PlaneGeometry(2, 2);
export function instanced(g: BufferGeometry) { const o = new InstancedBufferGeometry(); o.index = g.index; o.setAttribute('position', g.attributes.position); if (g.attributes.normal) o.setAttribute('normal', g.attributes.normal); o.instanceCount = 0; return o; }

export function quadMat() {
  return new ShaderMaterial({
    lights: true, fog: true, transparent: true, depthWrite: false, premultipliedAlpha: true, side: DoubleSide,
    uniforms: UniformsUtils.merge([UniformsLib.lights, UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: ATTR + /* glsl */`
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vC = iC; vD = iD; vec2 q = position.xy; vL = vec3(q, 0.0); float shape = iD.x, bias = 0.0; vec4 mvPosition = viewMatrix * vec4(iA.xyz, 1.0);
        if (shape > 2.5 && shape < 3.5) { // streak: long axis along iB
          vec3 d = (viewMatrix * vec4(iB.xyz, 0.0)).xyz, s = cross(d, mvPosition.xyz); s = length(s) > 1e-4 ? normalize(s) : vec3(1.0, 0.0, 0.0);
          mvPosition.xyz += d * q.y * iD.z + s * q.x * iA.w;
        } else if (dot(iB.xyz, iB.xyz) > 0.1) { // lies in the plane with normal iB
          vec3 n = iB.xyz, a = normalize(cross(n, abs(n.y) > 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0))), b = cross(n, a); float c = cos(iB.w), s = sin(iB.w);
          mvPosition = viewMatrix * vec4(iA.xyz + (a * (q.x * c - q.y * s) + b * (q.x * s + q.y * c)) * iA.w, 1.0); bias = 0.3;
        } else { float c = cos(iB.w), s = sin(iB.w); mvPosition.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * iA.w; bias = shape > 1.5 && shape < 2.5 || shape > 9.5 ? 1.1 : shape < 0.5 ? iA.w * 1.1 : shape > 6.5 && shape < 7.5 ? iA.w * 0.8 : 0.12; } // a puff is a ball: its front is one radius nearer
        // fade out near the lens so a crowd's dust never walls off the view
        vC.a *= smoothstep(1.0, 5.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        // pull only the depth toward the camera, so impact art is not buried inside the body it hits
        vec4 near = projectionMatrix * vec4(mvPosition.xyz * (1.0 - bias / max(length(mvPosition.xyz), bias * 2.0)), 1.0);
        gl_Position.z = near.z / near.w * gl_Position.w;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      #include <lights_pars_begin>
      uniform float uTime; varying vec4 vC; varying vec4 vD; varying vec3 vL;
      const vec3 INK = vec3(0.024, 0.014, 0.008);
      float h1(float x) { return fract(sin(x * 91.7) * 4373.5); }
      vec3 lightOn(vec3 n, float toon) {
        vec3 e = ambientLightColor;
        #if NUM_HEMI_LIGHTS > 0
          for (int i = 0; i < NUM_HEMI_LIGHTS; i++) e += mix(hemisphereLights[i].groundColor, hemisphereLights[i].skyColor, 0.5 + 0.5 * dot(n, hemisphereLights[i].direction));
        #endif
        #if NUM_DIR_LIGHTS > 0
          for (int i = 0; i < NUM_DIR_LIGHTS; i++) { float d = dot(n, directionalLights[i].direction); e += directionalLights[i].color * mix(max(d, 0.0), 0.15 + 0.85 * smoothstep(-0.05, 0.3, d), toon); }
        #endif
        return e * RECIPROCAL_PI + 0.12;
      }
      void main() {
        vec2 p = vL.xy; float r = length(p), a = atan(p.y, p.x), t = vD.y, k = vD.z, seed = vD.w, px = fwidth(p.x) + fwidth(p.y), aa = max(px * 0.75, 0.004), alpha = 0.0, add = 0.0; vec3 c = vC.rgb; bool lit = true;
        if (vD.x < 0.5) { // puff: a clump of balls, shaded as spheres, that shrink away unevenly
          float best = -1.0; vec2 at = vec2(0.0); float rad = 1.0, gone = smoothstep(0.35, 1.0, t);
          for (int i = 0; i < 6; i++) {
            float fi = float(i), an = fi * 1.2566 + seed * 6.28, rr = i == 5 ? 0.56 : 0.34 + 0.16 * h1(seed * 7.0 + fi); vec2 o = i == 5 ? vec2(0.0) : vec2(cos(an), sin(an)) * (0.94 - rr) * 0.88;
            rr *= 1.0 - gone * (0.7 + 0.6 * h1(fi + seed * 3.0)); if (rr < 0.02) continue;
            float hh = rr * rr - dot(p - o, p - o); if (hh > best) { best = hh; at = p - o; rad = rr; }
          }
          alpha = smoothstep(0.0, aa * 2.0 * rad + 0.012, best);
          vec3 n = normalize(vec3(at, sqrt(max(best, 0.0)) + 0.02)); c *= lightOn(n, 1.0) * mix(vec3(0.6, 0.47, 0.38), vec3(1.0), smoothstep(0.12, 0.5, n.z)); // warm dark rim keeps pale dust readable on pale floors
        } else if (vD.x < 1.5) { // ring: lumpy band that thins as it grows
          float rr = r + 0.022 * sin(a * 5.0 + seed * 40.0) + 0.016 * sin(a * 11.0 - seed * 23.0), w = k * (1.0 - t * 0.85), d = w * 0.5 - abs(rr - (0.95 - w * 0.5));
          c *= mix(vec3(0.62, 0.5, 0.4), vec3(1.0), smoothstep(0.0, 0.028 + aa, d + (d < -aa ? 1.0 : 0.0))); alpha = max(smoothstep(-aa, aa, d), 0.3 * smoothstep(0.35, 0.95, rr) * step(rr, 0.95 - w * 0.5)); if (k < 0.4) c *= lightOn((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 1.0) * 1.15; else lit = false; // wide bands are the coloured spring rings
        } else if (vD.x < 2.5) { // impact burst: rays are leaves, inked like a comic, hollowing out from the middle
          float d = 0.36 - r;
          for (int i = 0; i < 11; i++) {
            float fi = float(i), an = (fi + 0.5 * h1(fi + seed * 13.0)) * 0.5712, len = mix(0.92, 0.66, mod(fi, 2.0)) * (0.9 + 0.1 * h1(fi * 3.0 + seed)); vec2 dir = vec2(cos(an), sin(an));
            float x = dot(p, dir) / len, y = abs(p.x * dir.y - p.y * dir.x); if (x > 0.0) d = max(d, 0.165 * sin(PI * pow(min(x, 1.3), 1.25)) - y);
          }
          float hole = smoothstep(0.42, 1.0, t) * 1.05; d = min(d, r - hole); float flash = step(t, k);
          alpha = smoothstep(-0.065 - aa, -0.065 + aa, d); vec3 inside = mix(c, vec3(1.0, 0.62, 0.12), smoothstep(0.055 - aa, 0.055 + aa, d)); inside = mix(inside, vec3(1.0, 0.95, 0.8), smoothstep(-aa, aa, 0.34 - r + 0.05 * cos(a * 11.0)));
          c = mix(INK, mix(inside, vec3(1.0), flash), smoothstep(-aa, aa, d)); lit = false;
        } else if (vD.x < 3.5) { // streak: fat head at +y, thin tail
          float w = 0.9 * sqrt(max(0.0, 1.0 - pow(max(p.y, 0.0), 3.0))) * pow(0.5 + 0.5 * p.y, 0.8); c *= mix(vec3(0.7, 0.52, 0.36), vec3(1.0), smoothstep(0.05, 0.4, w - abs(p.x))); alpha = smoothstep(-aa * 1.5, aa * 1.5, w - abs(p.x)) * (0.35 + 0.65 * (0.5 + 0.5 * p.y)); lit = false;
        } else if (vD.x < 4.5) { // sun glint with a honey rim so it reads on white too
          vec2 e = abs(vec2(p.x + p.y, p.x - p.y)) * 0.7071; float d = max(max(0.96 - sqrt(abs(p.x)) - sqrt(abs(p.y)), 0.78 - sqrt(e.x) - sqrt(e.y)), 0.34 - r); alpha = smoothstep(-0.12 - aa, -0.12 + aa, d);
          c = mix(c * vec3(0.72, 0.3, 0.1), mix(c, vec3(1.0, 0.98, 0.85), smoothstep(0.16, 0.24, d)), smoothstep(-aa, aa, d)); lit = false;
        } else if (vD.x < 5.5) { // compost fly
          float flap = 0.7 + 0.3 * sin(uTime * 90.0 + seed * 50.0); vec2 w1 = (p - vec2(0.42, 0.34 * flap)) / vec2(0.42, 0.26), w2 = (p - vec2(-0.42, 0.34 * flap)) / vec2(0.42, 0.26);
          float body = smoothstep(1.0, 0.85, length(p / vec2(0.3, 0.42) + vec2(0.0, 0.25))), wing = smoothstep(1.0, 0.85, min(length(w1), length(w2)));
          alpha = max(body, wing * 0.75); c = mix(vec3(0.8, 0.86, 0.84), c, body); lit = false;
        } else if (vD.x < 6.5) { float g = max(0.0, 1.0 - r); alpha = g * g * (0.8 + 0.2 * sin(uTime * 2.0 + seed * 40.0)) + 0.6 * smoothstep(0.34, 0.22, r); add = 0.35; lit = false; }
        else if (vD.x < 7.5) { // steam: soft and wispy
          float n = 0.5 + 0.25 * sin(p.x * 5.0 + seed * 30.0 + p.y * 3.0 + uTime * 0.7) + 0.25 * sin(p.y * 6.0 - seed * 20.0 - p.x * 2.0 - uTime * 0.9), g = max(0.0, 1.0 - r * r); float bend = 0.3 * sin(p.y * 3.4 - uTime * 1.3 + seed * 40.0) * (0.6 + 0.4 * p.y), rib = max(0.0, 1.0 - abs(p.x - bend) / (0.26 + 0.1 * p.y)), v = max(0.0, 1.0 - p.y * p.y); alpha = g * g * (0.3 + 0.3 * n) + 0.6 * rib * rib * (3.0 - 2.0 * rib) * v * v; c *= lightOn(vec3(0.0, 0.6, 0.8), 0.0) * 1.1;
        } else if (vD.x < 8.5) { // ripple
          float rr = r + 0.012 * sin(a * 6.0 + seed * 30.0), w = 0.075 * (1.0 - t); float d1 = w - abs(rr - 0.9), d2 = w * 0.7 - abs(rr - 0.62); alpha = max(smoothstep(-aa, aa, d1), 0.7 * smoothstep(-aa, aa, d2)); lit = false;
        } else if (vD.x < 9.5) { // swish: two tapering arcs
          float s = fract(a / PI + 1.0), w = k * s * smoothstep(1.0, 0.86, s); alpha = smoothstep(-aa, aa, w - abs(r - 0.93 + w)) * smoothstep(0.05, 0.4, s); lit = false;
        } else { // clang: hoop with ticks
          float w = 0.085 * (1.0 - 0.6 * t), d = w - abs(r - 0.6), an = fract(a / (2.0 * PI) * 14.0) - 0.5, tick = min(0.055 * (1.0 - t * 0.7) - abs(an) * 0.4488 * r, min(r - 0.72, 0.94 - 0.12 * step(0.5, fract(a / (2.0 * PI) * 7.0)) - r)); d = max(d, tick);
          alpha = smoothstep(-0.04 - aa, -0.04 + aa, d); c = mix(INK, mix(c, vec3(1.0), smoothstep(0.02, 0.05, d)), smoothstep(-aa, aa, d)); lit = false;
        }
        alpha *= vC.a; if (alpha < 0.004) discard;
        #ifdef TONE_MAPPING
          if (lit) c = toneMapping(c); // inked shapes skip tone mapping to stay crisp
        #endif
        gl_FragColor = linearToOutputTexel(vec4(c, 1.0));
        #include <fog_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * (1.0 - add));
      }`,
  });
}
