import { useEffect, useRef } from 'react';
import { Canvas, events as defaultEvents, useFrame, useThree } from '@react-three/fiber';
import { AdaptiveDpr } from '@react-three/drei';
import { getTemplate } from '../templates/registry';
import { useActiveData, useActiveObjects, useActiveParams, useProjectStore } from '../store/useProjectStore';
import { CAMERA_FOV, resetView } from '../helpers/views';
import { CameraRig } from './CameraRig';
import { SceneBoundary, ShadowsOnChange, StageScene } from './StageScene';
import { SetObjectsLayer, handlesFirst } from './objects/SetObjectsLayer';
import { StageSurfacesLayer } from './objects/StageSurfacesLayer';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { reflections, useReflectionsReady } from '../objects/materials';
import { GRAPHIC_DRAG_TYPE, OBJECT_DRAG_TYPE, useObjectUI, viewportBridge } from '../objects/ui';
import { pickFace } from '../objects/pick';
import { assignGraphic, importFiles, importOnto } from '../graphics/library';
import { hasModel } from './props/ImportModel';
import { FaceContextMenu } from './graphics/FaceContextMenu';
import { SeatLayer } from './sightlines/SeatLayer';
import { Capturer } from './export/Capturer';
import { EmptyHint } from './EmptyHint';
import { OtherLayer } from './OtherLayer';
import { VenueLayer } from './venue/VenueLayer';
import { LightsLayer } from './lights/LightsLayer';
import { BlockingLayer } from './blocking/BlockingLayer';
import { PlayBar } from './blocking/PlayBar';
import { useBlockingUI } from '../blocking/ui';
import { posesAt } from '../blocking/actions';
import { computeEntrances } from '../blocking/entrances';
import { emptyBlocking } from '../blocking/types';
import { useLightsUI } from '../lighting/ui';
import { LIGHT_DRAG_TYPE } from './lights/LightsPanels';
import { FIXTURES, emptyLighting, type FixtureType } from '../lighting/types';
import { hangLines, snapToRig } from '../lighting/hang';
import { lightActions } from '../lighting/actions';
import { SeatPanel, ViewTools } from './sightlines/SeatPanel';
import { goToSeat } from './sightlines/seatActions';
import { useSightlines } from '../sightlines/store';
import { useExportState } from '../export/state';
import { addObjectAt, currentStage } from '../objects/actions';
import { floorHeightAt } from '../helpers/stageInfo';
import * as THREE from 'three';
import { StageResizeHandles } from './StageResizeHandles';
import { PlacementGhost } from './objects/PlacementGhost';
import { LightClickPlacer } from './lights/LightClickPlacer';
import { useShell } from './shell';
import { useSeatsShown } from '../helpers/seatsView';
import { PerfWatch } from './PerfWatch';
import { useRecovery } from './recovery';
import { useRich } from '../helpers/quality';
import { QualitySync, RichLook } from './RichLook';
import '../helpers/grain';


/** Builds a soft studio environment once, used only by reflective materials (metal, glass, mirror). */
function Reflections() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    if (reflections.env) return;
    const pmrem = new THREE.PMREMGenerator(gl);
    reflections.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    useReflectionsReady.setState({ ready: true });
  }, [gl]);
  return null;
}

/**
 * The camera's depth range follows how far away you are: the nearest distance
 * it draws is about 1% of the distance to what you're looking at. A fixed tiny
 * near distance (with a far one of 3 km for the sky) leaves too little depth
 * precision far away, and surfaces close together flicker as the view moves.
 */
function DepthRange() {
  useFrame(({ camera, controls }) => {
    const target = (controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    if (!target || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
    const near = Math.min(0.25, Math.max(0.05, camera.position.distanceTo(target) * 0.01));
    const cam = camera as THREE.PerspectiveCamera;
    if (Math.abs(cam.near - near) / cam.near > 0.1) {
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  });
  return null;
}

/**
 * The graphics card can drop the 3D view (too much at once, sleep, a driver
 * reset), which leaves an empty picture. Rebuild the view where you were
 * looking, a little less sharp; if it happens again, in the fast look as well.
 */
function ContextGuard() {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const el = gl.domElement;
    let timer = 0;
    const onLost = (e: Event) => {
      e.preventDefault();
      const { camera, controls } = get();
      const p = camera.position.toArray();
      const t = (controls as unknown as { target?: THREE.Vector3 } | null)?.target?.toArray() ?? [0, 1, 0];
      timer = window.setTimeout(() => {
        // Reflections were made on the lost view: make them again on the new one.
        reflections.env = null;
        useReflectionsReady.setState({ ready: false });
        if (useRecovery.getState().round > 0) useRich.setState({ look: 'fast' });
        useRecovery.setState((s) => ({ round: s.round + 1, light: true }));
        window.setTimeout(() => useProjectStore.getState().requestView({ id: 'recovered', label: 'Recovered', position: p, target: t as [number, number, number] }, true), 300);
      }, 400);
    };
    el.addEventListener('webglcontextlost', onLost);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('webglcontextlost', onLost);
    };
  }, [gl, get]);
  return null;
}

/** Reports the canvas aspect ratio to the store and frames the stage on first load. */
function ViewportSync() {
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const setAspect = useProjectStore((s) => s.setViewportAspect);
  const framed = useRef(false);
  // Dev-only hooks for automated checks (camera + store); stripped from production builds.
  const three = useThree();
  viewportBridge.three = three;
  if (import.meta.env.DEV) Object.assign(window, { __three: three, __store: useProjectStore, __shell: useShell, __objectUI: useObjectUI, __lightsUI: useLightsUI, __blockingUI: useBlockingUI, __blockingSelect: (ids: string[]) => useBlockingUI.getState().select({ kind: 'performer', ids }), __posesAt: posesAt, __entrances: () => computeEntrances(useProjectStore.getState(), useProjectStore.getState().blockingByTemplate[useProjectStore.getState().templateId] ?? emptyBlocking()) });
  useEffect(() => {
    if (width <= 0 || height <= 0) return;
    setAspect(width / height);
    if (!framed.current) {
      framed.current = true;
      const s = useProjectStore.getState();
      const t = getTemplate(s.templateId)!;
      s.requestView(resetView(t.bounds(s.paramsByTemplate[s.templateId], s.dataByTemplate[s.templateId]), width / height), true);
    }
  }, [width, height, setAspect]);
  return null;
}

export function Viewport() {
  const templateId = useProjectStore((s) => s.templateId);
  const mode = useProjectStore((s) => s.mode);
  const units = useProjectStore((s) => s.units);
  const requestView = useProjectStore((s) => s.requestView);
  const params = useActiveParams();
  const data = useActiveData();
  const objects = useActiveObjects();
  const surfaceStyles = useProjectStore((s) => s.surfaceStylesByTemplate[s.templateId]);
  const presentation = useExportState((s) => s.presentation);
  const sharp = useProjectStore((s) => s.lightQuality === 'presentation') || presentation;
  const seatsShown = useSeatsShown();
  const { round, light } = useRecovery();
  const template = getTemplate(templateId)!;

  const rightDown = useRef<[number, number] | null>(null);
  const leftDown = useRef<[number, number] | null>(null);

  // Re-frame (animated) whenever the stage type changes or another project opens, so a template
  // never opens on wherever you were last looking. First load is framed by ViewportSync.
  const projectId = useProjectStore((s) => s.projectId);
  const framedFor = `${projectId}/${templateId}`;
  const lastFramed = useRef(framedFor);
  useEffect(() => {
    if (lastFramed.current === framedFor) return;
    lastFramed.current = framedFor;
    const s = useProjectStore.getState();
    requestView(resetView(template.bounds(s.paramsByTemplate[templateId], s.dataByTemplate[templateId]), s.viewportAspect));
  }, [framedFor, templateId, template, requestView]);

  // Dropping a tile from the object library places that object where it lands on the floor;
  // dropping an image file or a library graphic onto a face puts it on that face.
  const onDrop = (e: React.DragEvent) => {
    const lightType = e.dataTransfer.getData(LIGHT_DRAG_TYPE);
    if (lightType && useProjectStore.getState().mode === 'lights' && viewportBridge.three) {
      e.preventDefault();
      const three = viewportBridge.three;
      const rect = three.gl.domElement.getBoundingClientRect();
      const rc = new THREE.Raycaster();
      rc.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), three.camera);
      const s = useProjectStore.getState();
      const spec = FIXTURES[lightType as FixtureType];
      const at = spec && snapToRig(rc.ray, hangLines(s.lightingByTemplate[s.templateId] ?? emptyLighting()), spec.mount === 'floor');
      if (spec) lightActions.addFixture(lightType as FixtureType, at ?? undefined);
      return;
    }
    const files = [...e.dataTransfer.files];
    // A 3D model (.glb, .gltf, .obj, with its .mtl and pictures) dropped in any mode opens the import.
    if (hasModel(files)) {
      e.preventDefault();
      useShell.getState().setImporting(files);
      return;
    }
    if (useProjectStore.getState().mode !== 'set') return;
    const graphicId = e.dataTransfer.getData(GRAPHIC_DRAG_TYPE);
    if (graphicId || files.length) {
      e.preventDefault();
      const target = pickFace(e.clientX, e.clientY);
      if (graphicId && target) assignGraphic(target, graphicId);
      else if (files.length) void (target ? importOnto(target, files) : importFiles(files));
      return;
    }
    const typeId = e.dataTransfer.getData(OBJECT_DRAG_TYPE);
    const three = viewportBridge.three;
    if (!typeId || !three) return;
    e.preventDefault();
    const rect = three.gl.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, three.camera);
    const { info } = currentStage();
    const y = floorHeightAt(info, info.centre[0], info.centre[1]);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
    addObjectAt(typeId, hit ? [hit.x, hit.z] : undefined);
  };

  return (
    <div
      className="viewport__drop"
      onDragOver={(e) => {
        const t = e.dataTransfer.types;
        if (t.includes(OBJECT_DRAG_TYPE) || t.includes(GRAPHIC_DRAG_TYPE) || t.includes(LIGHT_DRAG_TYPE) || t.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={onDrop}
      // Right-click (without dragging, which pans the view) opens the face menu.
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button === 2) rightDown.current = [e.clientX, e.clientY];
        if (e.button === 0) leftDown.current = [e.clientX, e.clientY];
      }}
      onPointerUp={(e) => {
        // Seat view: a click (not a drag) on a seat sits you there.
        const l = leftDown.current;
        leftDown.current = null;
        if (e.button === 0 && l && Math.hypot(e.clientX - l[0], e.clientY - l[1]) < 4) {
          const sl = useSightlines.getState();
          if (sl.seatView && sl.hovered) goToSeat(sl.hovered);
        }
        const start = rightDown.current;
        rightDown.current = null;
        if (useProjectStore.getState().mode !== 'set') return;
        if (e.button !== 2 || !start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) return;
        const target = pickFace(e.clientX, e.clientY);
        const rect = e.currentTarget.getBoundingClientRect();
        if (target) useObjectUI.getState().setMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, target });
      }}
    >
      <FaceContextMenu />
      <ViewTools />
      {(mode === 'blocking' || mode === 'lights') && <PlayBar hints={mode === 'blocking'} />}
      <EmptyHint />
      <SeatPanel />
    <Canvas
      key={round}
      events={(store) => ({ ...defaultEvents(store), filter: (hits) => handlesFirst(hits) })}
      onPointerMissed={() => {
        useProjectStore.getState().select([]);
        useProjectStore.getState().selectStage(false);
        if (!useLightsUI.getState().focusMode) useLightsUI.getState().select(null);
        if (!useBlockingUI.getState().tool) useBlockingUI.getState().select(null);
      }}
      shadows
      // Draft stays at 1.5× pixel density at most, which roughly halves the work on a Retina screen; Presentation and exports go sharp.
      dpr={light && !presentation ? 1 : [1, sharp ? 2 : 1.5]}
      camera={{ fov: CAMERA_FOV, near: 0.1, far: 3000, position: [15, 12, 25] }}
      gl={{ antialias: true }}
      // Checking every shader as it is built stalls the page; only worth it while developing.
      onCreated={({ gl }) => {
        gl.debug.checkShaderErrors = import.meta.env.DEV;
      }}
    >
      <DepthRange />
      <StageScene template={template} params={params} data={data} />
      <OtherLayer layer="venue">
        <SceneBoundary resetKey={framedFor}>
          <VenueLayer />
        </SceneBoundary>
      </OtherLayer>
      <OtherLayer layer="blocking">
        <SceneBoundary resetKey={framedFor}>
          <BlockingLayer />
        </SceneBoundary>
      </OtherLayer>
      <OtherLayer layer="lights">
        <SceneBoundary resetKey={framedFor}>
          <LightsLayer />
        </SceneBoundary>
      </OtherLayer>
      <OtherLayer layer="set">
        <SceneBoundary resetKey={objects}>
          <SetObjectsLayer />
        </SceneBoundary>
      </OtherLayer>
      <StageSurfacesLayer />
      <StageResizeHandles />
      <PlacementGhost />
      <LightClickPlacer />
      <SeatLayer />
      <Capturer />
      <Reflections />
      <ShadowsOnChange deps={[template, params, data, units, objects, surfaceStyles, presentation, seatsShown]} />
      <AdaptiveDpr pixelated />
      <CameraRig />
      <PerfWatch />
      <ViewportSync />
      <QualitySync />
      <ContextGuard />
      <SceneBoundary resetKey={round}>
        <RichLook />
      </SceneBoundary>
    </Canvas>
    </div>
  );
}
