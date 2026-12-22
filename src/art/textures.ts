/**
 * Subtle surface patterns for big plain slabs, done in the shader from body-space position, so there is no canvas, no UV work and no
 * seam between neighbouring floor pieces. Use as `mat:` on any prim: b.floor(0, 0, 16, 30, 0, { mat: patterned('soil', 'soil') }).
 */
import { Color, MeshStandardMaterial } from 'three';
import { col } from './palette';
import { NOISE } from './shapes';

export type Pattern = 'wood' | 'woodX' | 'soil' | 'grass' | 'gingham' | 'tile' | 'stone' | 'cloth';
// each snippet edits `base`; p = body-space metres, up = 1 on flat tops, c2 = second colour
const CODE: Record<Pattern, string> = {
  wood: 'base = tWood(p.xzy, base, uScale);',
  woodX: 'base = tWood(p.zxy, base, uScale);',
  soil: `float a = pNoise(p * .8), s = pNoise(p * 9.), g = pNoise(p * 14. + 9.); base *= .84 + .3 * a;
    base = mix(base, c2, smoothstep(.76, .86, s) * .3 * near); base *= 1. - .2 * smoothstep(.68, .82, g) * near;`,
  grass: `float a = pNoise(p * .45), s = pNoise(vec3(p.x * 9., p.y * 2., p.z * 3.5)); base = mix(base, c2, smoothstep(.35, .75, a) * .4); base *= .92 + .16 * mix(.5, s, near);`,
  gingham: `vec2 g = p.xz / uScale, w = max(fwidth(g), vec2(1e-4)); vec2 f = abs(fract(g) - .5); vec2 k = smoothstep(vec2(.25) - w, vec2(.25) + w, f);
    float m = mix((k.x + k.y) * .5, .5, clamp(max(w.x, w.y) * 1.6, 0., 1.)); base = mix(base, c2, m * up); base *= .97 + .05 * pNoise(p * 12.);`,
  tile: `vec2 g = p.xz / uScale, w = max(fwidth(g), vec2(1e-4)); vec2 f = abs(fract(g) - .5); float l = max(smoothstep(vec2(.488) - w, vec2(.488) + w, f).x, smoothstep(vec2(.488) - w, vec2(.488) + w, f).y);
    base *= .95 + .1 * pHash(vec3(floor(g), 3.)); base = mix(base, c2, l * up * .8 * (1. - clamp(max(w.x, w.y) * 1.5, 0., 1.)));`,
  stone: `float a = pNoise(p * .9), s = pNoise(p * 5.); base *= .86 + .2 * a + .1 * s; base = mix(base, c2, smoothstep(.78, .83, pNoise(p * 9.)) * .35 * near);`,
  cloth: `vec2 w = p.xz * 9.; base *= 1. - .07 * near * (step(.5, fract(w.x)) + step(.5, fract(w.y)));`,
};
const HEAD = /* glsl */ `varying vec3 vTexP; varying vec3 vTexN; uniform vec3 uCol2; uniform float uScale;
vec3 tWood(vec3 q, vec3 c, float plank){ // q.x across the fibres, q.y along them
  float i = floor(q.x / plank), e = abs(fract(q.x / plank) - .5), w = fwidth(q.x / plank); float k = pHash(vec3(i, 7., 2.));
  c *= .9 + .2 * k; c *= 1. - .17 * pGrain(q.x + q.z * .6 + k * 9., vec3(q.x * 1.6, q.y * .35 + k * 20., q.z));
  return c * (1. - .42 * smoothstep(.485 - w, .485 + w, e) * (1. - clamp(w * 2.5, 0., 1.))); }`;

const cache = new Map<string, MeshStandardMaterial>();
/** Shared material per (pattern, colours, scale). scale = plank width / check size / tile size in metres. */
export function patterned(kind: Pattern, color: string, color2?: string, scale?: number, rough?: number): MeshStandardMaterial {
  const c2 = color2 ?? { wood: 'bark', woodX: 'bark', soil: 'oak', grass: 'sprout', gingham: 'cream', tile: 'cream', stone: 'cream', cloth: 'cream' }[kind];
  const sc = scale ?? { wood: 1.6, woodX: 1.6, soil: 1, grass: 1, gingham: 1.6, tile: 3, stone: 1, cloth: 1 }[kind], key = [kind, color, c2, sc, rough].join('|');
  let m = cache.get(key); if (m) return m;
  m = new MeshStandardMaterial({ color: new Color(col(color)), roughness: rough ?? (kind === 'tile' ? 0.35 : 0.82) }); m.name = 'tex-' + kind;
  m.onBeforeCompile = (s) => {
    s.uniforms.uCol2 = { value: new Color(col(c2)) }; s.uniforms.uScale = { value: sc };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTexP; varying vec3 vTexN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTexP = position; vTexN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE + HEAD).replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 p = vTexP, base = diffuseColor.rgb, c2 = uCol2; float up = smoothstep(.6, .8, abs(normalize(vTexN).y)), near = 1. - smoothstep(.01, .085, fwidth(p.x) + fwidth(p.z)); ${CODE[kind]} diffuseColor.rgb = base; }`);
  };
  m.customProgramCacheKey = () => 'tex-' + kind; cache.set(key, m); return m;
}
