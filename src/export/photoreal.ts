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
    if (!im.instanceColor && (mat as THREE.MeshStandardMaterial).vertexColors) base.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(base.attributes.position.count * 3).fill(1), 3));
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
      const c = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) c.set([col.r, col.g, col.b], k * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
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
  live.traverseVisible((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) {
      const baked = bakeInstances(o as THREE.InstancedMesh);
      if (baked) out.add(baked);
      return;
    }
    if ((o as THREE.Mesh).isMesh) {
      const mesh = o as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (!mats.length || !mats.every(traceable) || !mesh.geometry?.attributes.position) return;
      if ((mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) return;
      const copy = new THREE.Mesh(Array.isArray(mesh.material) ? mesh.geometry : clean(mesh.geometry), mesh.material);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(mesh.matrixWorld);
      out.add(copy);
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
export async function startPhotoRender(canvas: HTMLCanvasElement, live: THREE.Scene, camera: THREE.PerspectiveCamera, opts: { target: number; onPass: (n: number) => void; onDone: () => void }): Promise<PhotoRender> {
  const { WebGLPathTracer } = await import('three-gpu-pathtracer');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = traceableScene(live);
  const cam = camera.clone();
  cam.aspect = canvas.width / canvas.height;
  cam.updateProjectionMatrix();
  const tracer = new WebGLPathTracer(renderer);
  tracer.tiles.set(3, 3);
  tracer.bounces = 5;
  tracer.filterGlossyFactor = 0.5;
  tracer.minSamples = 1;
  tracer.setScene(scene, cam);
  let running = true;
  let frame = 0;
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
      tracer.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
    },
  };
}
