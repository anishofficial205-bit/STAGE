import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Detailed chairs for Presentation quality: a padded seat and back, armrests on
 * uprights and a frame, with the fabric parts and the frame told apart by vertex
 * colour so one instanced mesh draws them all. Facing -Z, origin at the floor centre.
 */

type Part = { g: THREE.BufferGeometry; shade: number };

function part(w: number, h: number, d: number, x: number, y: number, z: number, opts: { round?: number; tilt?: number; shade?: number } = {}): Part {
  const r = opts.round ?? 0;
  let g: THREE.BufferGeometry = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999) : new THREE.BoxGeometry(w, h, d);
  if (opts.tilt) g.rotateX(opts.tilt);
  g.translate(x, y, z);
  g = g.index ? g.toNonIndexed() : g;
  return { g, shade: opts.shade ?? 1 };
}

function merge(parts: Part[]) {
  const geos = parts.map(({ g, shade }) => {
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3).fill(shade);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  });
  return mergeGeometries(geos)!;
}

/** An auditorium chair: padded seat and back, armrests, a dark frame. */
export const theatreChairGeometry = (() =>
  merge([
    part(0.48, 0.1, 0.44, 0, 0.44, 0.0, { round: 0.045 }), // seat cushion
    part(0.48, 0.54, 0.09, 0, 0.75, 0.21, { round: 0.04, tilt: -0.14 }), // back
    part(0.05, 0.06, 0.4, -0.265, 0.64, 0.02, { round: 0.02, shade: 0.22 }), // armrests
    part(0.05, 0.06, 0.4, 0.265, 0.64, 0.02, { round: 0.02, shade: 0.22 }),
    part(0.045, 0.62, 0.06, -0.265, 0.31, 0.16, { shade: 0.22 }), // uprights
    part(0.045, 0.62, 0.06, 0.265, 0.31, 0.16, { shade: 0.22 }),
    part(0.42, 0.04, 0.05, 0, 0.36, 0.14, { shade: 0.22 }), // cross bar
  ]))();

/** A stadium seat: a moulded tip-up seat and a low back on a bracket. */
export const stadiumSeatGeometry = (() =>
  merge([
    part(0.44, 0.06, 0.38, 0, 0.42, 0.0, { round: 0.025 }),
    part(0.44, 0.34, 0.05, 0, 0.62, 0.18, { round: 0.022, tilt: -0.18 }),
    part(0.05, 0.42, 0.05, 0, 0.21, 0.12, { shade: 0.25 }),
  ]))();

/** A fine woven bump for seat fabric, made once. */
function fabricNormal() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4;
      const weave = ((x >> 1) + (y >> 1)) % 2 ? 1 : -1;
      data[k] = 128 + weave * 18 + (rnd() - 0.5) * 20;
      data[k + 1] = 128 + (y % 2 ? 14 : -14) + (rnd() - 0.5) * 20;
      data[k + 2] = 255;
      data[k + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.needsUpdate = true;
  return t;
}

let fabric: THREE.DataTexture | null = null;
/** Upholstery: soft, with a woven bump. The frame parts are darkened by the vertex colour. */
export function upholsteryMaterial(color: string) {
  fabric ??= fabricNormal();
  return new THREE.MeshStandardMaterial({ color, roughness: 0.86, vertexColors: true, normalMap: fabric, normalScale: new THREE.Vector2(0.45, 0.45) });
}
