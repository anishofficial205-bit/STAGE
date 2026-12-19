import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { EffectComposer, N8AO, Bloom, ToneMapping, SMAA } from '@react-three/postprocessing';
import { ToneMappingMode, type BloomEffect, type EffectComposer as Composer } from 'postprocessing';
import * as THREE from 'three';
import { useRich, useRichLook } from '../helpers/quality';
import { useProjectStore } from '../store/useProjectStore';
import { useExportState } from '../export/state';
import { viewportBridge } from '../objects/ui';

/**
 * The glow blurs the whole picture, so one invalid pixel from anywhere (a beam, a
 * graphic, a surface edge-on) would blank all of it. Leave such pixels out of the
 * glow, and cap the brightest. The bits are checked directly because graphics
 * drivers are allowed to assume invalid numbers never happen and skip isnan().
 */
const READ_PIXEL = 'vec4 texel=texture2D(inputBuffer,vUv);';
// The library types this ref as the class, but hands over the effect itself.
function guardGlow(ref: unknown) {
  const m = (ref as BloomEffect | null)?.luminanceMaterial;
  if (!m || m.userData.guarded) return;
  if (!m.fragmentShader.includes(READ_PIXEL)) console.error('The glow guard no longer fits the glow shader.');
  m.fragmentShader = m.fragmentShader.replace(
    READ_PIXEL,
    `${READ_PIXEL}
    uvec4 bits = floatBitsToUint( texel ) & 0x7f800000u;
    if ( any( equal( bits, uvec4( 0x7f800000u ) ) ) ) texel = vec4( 0.0 );
    texel = clamp( texel, 0.0, 200.0 );`,
  );
  m.userData.guarded = true;
  m.needsUpdate = true;
}

/**
 * Presentation quality's finish: soft shadowing where things meet (ambient
 * occlusion), a glow round screens and lamps (bloom on anything brighter than
 * white), filmic colour and smooth edges. Draft draws without it, so editing
 * stays quick.
 */
/** Tells the templates whether Presentation quality is on. */
export function QualitySync() {
  const picked = useProjectStore((s) => s.lightQuality === 'presentation');
  const exporting = useExportState((s) => s.presentation);
  const real = useRich((s) => s.look === 'real');
  useEffect(() => {
    useRich.setState({ rich: real || picked || exporting });
  }, [real, picked, exporting]);
  return null;
}

export function RichLook() {
  const rich = useRichLook();
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const composer = useRef<Composer>(null);

  // The composer does the colour at the end, so the renderer hands it the raw light.
  useEffect(() => {
    if (!rich) return;
    const before = gl.toneMapping;
    gl.toneMapping = THREE.NoToneMapping;
    return () => {
      gl.toneMapping = before;
    };
  }, [rich, gl]);

  // Pictures and videos are drawn through the same finish, at their own size.
  useEffect(() => {
    if (!rich) return;
    viewportBridge.finish = (w, h) => {
      const c = composer.current;
      if (!c) return;
      c.setSize(w, h, false);
      c.render();
    };
    viewportBridge.finishReset = () => composer.current?.setSize(size.width, size.height, false);
    return () => {
      viewportBridge.finish = null;
      viewportBridge.finishReset = null;
    };
  }, [rich, size.width, size.height]);

  // Keep the finish at the view's own sharpness when that changes (it only follows the size by itself).
  useEffect(() => {
    if (rich && size.width > 0 && size.height > 0) composer.current?.setSize(size.width, size.height, false);
  }, [rich, dpr, size.width, size.height]);

  // Nothing to finish while the 3D view is hidden (Backstage's plan).
  if (!rich || size.width < 1 || size.height < 1) return null;
  return (
    <EffectComposer ref={composer} multisampling={0} frameBufferType={THREE.HalfFloatType}>
      <N8AO aoRadius={1.4} distanceFalloff={0.6} intensity={2.2} quality="medium" halfRes />
      <Bloom ref={guardGlow} mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.75} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  );
}
