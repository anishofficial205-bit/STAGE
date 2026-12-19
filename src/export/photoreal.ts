/**
 * Photo-real pictures: the scene on screen, traced light ray by light ray
 * (light bounces off the floor, screens light the crowd, shadows go soft), on
 * its own canvas so the editor keeps working. Each pass adds detail; a picture
 * looks clean after a few hundred.
 *
 * The tracer wants plain meshes and real lights, so the live scene is copied:
 * repeated pieces (seats, crowds) are merged into single meshes, glow effects
 * drawn as see-through cones and pools are left out, and the soft overall
 * light becomes a dim sky round the scene.
 */
import * as THREE from 'three';
import { exporter } from './state';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Triangles a repeated piece may add before it is drawn as plain boxes instead. */
const DETAIL_BUDGET = 1_500_000;

const traceable = (m: THREE.Material) =>
  (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshBasicMaterial || m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshPhongMaterial) &&
  m.blending !== THREE.AdditiveBlending &&
  !(m.transparent && m.opacity < 0.05) &&
  m.visible;

/** Position, normal, uv (and colour) only, unindexed, so geometries merge cleanly. */
function clean(g: THREE.BufferGeometry) {
  const out = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry;
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  // The tracer copies colours four numbers at a time, so three-number ones would land on the wrong points.
  const color = out.attributes.color;
  if (color && color.itemSize !== 4) {
    const c = new Float32Array(color.count * 4);
    for (let i = 0; i < color.count; i++) c.set([color.getX(i), color.getY(i), color.getZ(i), 1], i * 4);
    out.setAttribute('color', new THREE.BufferAttribute(c, 4));
  }
  out.morphAttributes = {};
  out.clearGroups();
  return out;
}

function bakeInstances(im: THREE.InstancedMesh): THREE.Mesh | null {
  const mat = im.material as THREE.Material;
  if (Array.isArray(im.material) || !traceable(mat) || im.count === 0) return null;
  const tris = (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3;
  let base = clean(im.geometry);
  if (tris * im.count > DETAIL_BUDGET) {
    im.geometry.computeBoundingBox();
    const b = im.geometry.boundingBox!;
    const size = b.getSize(new THREE.Vector3());
    const c = b.getCenter(new THREE.Vector3());
    base = clean(new THREE.BoxGeometry(size.x, size.y, size.z).translate(c.x, c.y, c.z));
    if (!im.instanceColor && (mat as THREE.MeshStandardMaterial).vertexColors) base.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(base.attributes.position.count * 4).fill(1), 4));
  }
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m4);
    const g = base.clone().applyMatrix4(m4);
    if (im.instanceColor) {
      im.getColorAt(i, col);
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) c.set([col.r, col.g, col.b, 1], k * 4);
      g.setAttribute('color', new THREE.BufferAttribute(c, 4));
    }
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  if (!merged) return null;
  const material = im.instanceColor ? Object.assign((mat as THREE.MeshStandardMaterial).clone(), { vertexColors: true }) : mat;
  const mesh = new THREE.Mesh(merged, material);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(im.matrixWorld);
  return mesh;
}

/**
 * Stands and crowds that glow a little in their own colours do it in a shader the
 * tracer can't read, so give each colour its own glowing material instead.
 */
function splitSelfLit(mesh: THREE.Mesh): THREE.Mesh[] {
  const mat = mesh.material as THREE.MeshStandardMaterial;
  const { position, normal, uv, color } = mesh.geometry.attributes;
  if (!mat.userData.selfLit || !color) return [mesh];
  const byColor = new Map<number, number[]>();
  for (let i = 0; i < color.count; i += 3) {
    const key = (Math.round(color.getX(i) * 31) << 10) | (Math.round(color.getY(i) * 31) << 5) | Math.round(color.getZ(i) * 31);
    const list = byColor.get(key);
    if (list) list.push(i);
    else byColor.set(key, [i]);
  }
  const pick = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, tris: number[]) => {
    const n = at.itemSize * 3;
    const arr = new Float32Array(tris.length * n);
    tris.forEach((v, k) => arr.set((at.array as Float32Array).subarray(v * at.itemSize, v * at.itemSize + n), k * n));
    return new THREE.BufferAttribute(arr, at.itemSize);
  };
  return [...byColor.values()].map((tris) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', pick(position, tris));
    g.setAttribute('normal', pick(normal, tris));
    g.setAttribute('uv', pick(uv, tris));
    const c = new THREE.Color(color.getX(tris[0]), color.getY(tris[0]), color.getZ(tris[0]));
    const m = mat.clone();
    m.vertexColors = false;
    m.color.copy(mat.color).multiply(c);
    m.emissive.copy(c);
    const part = new THREE.Mesh(g, m);
    part.matrixAutoUpdate = false;
    part.matrix.copy(mesh.matrix);
    return part;
  });
}

/** A dim sky in the scene's soft-light colour, standing in for the ambient and hemisphere lights. */
function skyFrom(live: THREE.Scene) {
  const top = new THREE.Color(0, 0, 0);
  const bottom = new THREE.Color(0, 0, 0);
  live.traverseVisible((o) => {
    if (o instanceof THREE.HemisphereLight) {
      top.add(o.color.clone().multiplyScalar(o.intensity));
      bottom.add(o.groundColor.clone().multiplyScalar(o.intensity));
    } else if (o instanceof THREE.AmbientLight) {
      const c = o.color.clone().multiplyScalar(o.intensity);
      top.add(c);
      bottom.add(c);
    }
  });
  // Those lights are set in light arriving; a sky is set in light given off, which is π times less.
  top.multiplyScalar(1 / Math.PI);
  bottom.multiplyScalar(1 / Math.PI);
  const w = 64;
  const h = 32;
  const data = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const t = y / (h - 1);
      const c = bottom.clone().lerp(top, t);
      data.set([c.r, c.g, c.b, 1], (y * w + x) * 4);
    }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/** A copy of the live scene the tracer can use. */
export function traceableScene(live: THREE.Scene) {
  live.updateMatrixWorld(true);
  const out = new THREE.Scene();
  out.background = live.background instanceof THREE.Color ? live.background.clone() : new THREE.Color('#05060a');
  out.environment = skyFrom(live);
  // Cloth is drawn as two sheets in one place, a front and a back. Rays slip between the two,
  // so trace one sheet seen from both sides instead.
  const fronts = new Set<THREE.BufferGeometry>();
  const backs = new Set<THREE.BufferGeometry>();
  live.traverseVisible((o) => {
    const { material: m, geometry: g, isMesh } = o as THREE.Mesh;
    if (!isMesh || Array.isArray(m) || !traceable(m)) return;
    if (m.side === THREE.FrontSide) fronts.add(g);
    if (m.side === THREE.BackSide) backs.add(g);
  });
  live.traverseVisible((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) {
      const baked = bakeInstances(o as THREE.InstancedMesh);
      if (baked) out.add(...splitSelfLit(baked));
      return;
    }
    if ((o as THREE.Mesh).isMesh) {
      const mesh = o as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (!mesh.geometry?.attributes.position) return;
      if ((mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) return;
      const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
        const copy = new THREE.Mesh(g, m);
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(mesh.matrixWorld);
        out.add(...splitSelfLit(copy));
      };
      if (!Array.isArray(mesh.material)) {
        const m = mesh.material;
        if (!traceable(m)) return;
        const pair = fronts.has(mesh.geometry) && backs.has(mesh.geometry);
        if (pair && m.side === THREE.BackSide) return;
        add(clean(mesh.geometry), pair ? Object.assign(m.clone(), { side: THREE.DoubleSide }) : m);
        return;
      }
      // One mesh per face: the tracer counts one material per mesh, and any mesh with
      // several would shift the colours of everything after it.
      const whole = clean(mesh.geometry);
      const total = whole.attributes.position.count;
      for (const { start, count, materialIndex = 0 } of mesh.geometry.groups) {
        const m = mats[materialIndex];
        const n = Math.min(count, total - start);
        if (!m || n <= 0 || !traceable(m)) continue;
        const g = new THREE.BufferGeometry();
        for (const [k, at] of Object.entries(whole.attributes)) g.setAttribute(k, new THREE.BufferAttribute(at.array.slice(start * at.itemSize, (start + n) * at.itemSize), at.itemSize, at.normalized));
        add(g, m);
      }
      whole.dispose();
      return;
    }
    if (o instanceof THREE.SpotLight || o instanceof THREE.PointLight || o instanceof THREE.DirectionalLight || o instanceof THREE.RectAreaLight) {
      if (o.intensity <= 0) return;
      const l = o.clone() as THREE.Light;
      const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      const q = new THREE.Quaternion();
      o.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
      l.position.copy(p);
      l.quaternion.copy(q);
      if (o instanceof THREE.SpotLight || o instanceof THREE.DirectionalLight) {
        const t = new THREE.Object3D();
        t.position.setFromMatrixPosition(o.target.matrixWorld);
        out.add(t);
        (l as THREE.SpotLight).target = t;
      }
      out.add(l);
    }
  });
  out.updateMatrixWorld(true);
  return out;
}

export interface PhotoRender {
  /** Passes done so far. */
  samples: () => number;
  /** Brighter or darker without starting again. */
  setExposure: (e: number) => void;
  stop: () => void;
  dispose: () => void;
}

/** Start tracing on `canvas`; `onPass` hears after each pass, until `target` passes or `stop()`. */
export async function startPhotoRender(canvas: HTMLCanvasElement, live: THREE.Scene, camera: THREE.PerspectiveCamera, opts: { target: number; onPass: (n: number) => void; onDone: () => void; onFail: () => void }): Promise<PhotoRender> {
  const { WebGLPathTracer } = await import('three-gpu-pathtracer');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const cam = camera.clone();
  cam.aspect = canvas.width / canvas.height;
  cam.updateProjectionMatrix();
  const tracer = new WebGLPathTracer(renderer);
  tracer.tiles.set(3, 3);
  tracer.bounces = 5;
  tracer.filterGlossyFactor = 0.5;
  tracer.minSamples = 1;
  // Copy the scene as exports see it: nothing faded for the current mode, no editing helpers.
  const copy = (from: THREE.Scene) => {
    const made = traceableScene(from);
    tracer.setScene(made, cam);
    return made;
  };
  const scene = exporter.scene ? await exporter.scene(copy) : copy(live);
  let running = true;
  let frame = 0;
  // The graphics card can give up on a picture this heavy: say so rather than sit there.
  const onLost = () => {
    if (!running) return;
    running = false;
    cancelAnimationFrame(frame);
    opts.onFail();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  const loop = () => {
    if (!running) return;
    tracer.renderSample();
    opts.onPass(tracer.samples);
    if (tracer.samples >= opts.target) {
      running = false;
      opts.onDone();
      return;
    }
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return {
    samples: () => tracer.samples,
    setExposure: (e) => {
      renderer.toneMappingExposure = e;
      tracer.renderSample();
    },
    stop: () => {
      running = false;
      cancelAnimationFrame(frame);
    },
    dispose: () => {
      running = false;
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', onLost);
      tracer.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
    },
  };
}
