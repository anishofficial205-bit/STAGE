/**
 * Stage floors as boards: 14 cm planks running across the stage, staggered,
 * each a slightly different tone with fine grain along it, thin dark seams and
 * a little more sheen than painted walls. Laid out from world position (so it
 * lines up across boxes, slabs and curved aprons) and only on the walking
 * surface; edges and fronts stay plain. Tints whatever colour the floor is.
 *
 * Relies on the world position and noise added by ./grain.
 */
import type * as THREE from 'three';
import './grain';

const BOARDS = /* glsl */ `
  {
    vec3 boardN = cross( dFdx( vGrainPos ), dFdy( vGrainPos ) );
    if ( abs( boardN.y ) > 0.7 * length( boardN ) ) {
      float w = 0.14;
      float row = floor( vGrainPos.z / w );
      float shift = grainHash( vec3( row, 1.0, 3.0 ) ) * 3.0;
      float len = 2.4;
      float col = floor( ( vGrainPos.x + shift ) / len );
      float id = grainHash( vec3( row, col, 7.0 ) );
      diffuseColor.rgb *= 0.84 + id * 0.24;
      float streak = grainNoise( vec3( vGrainPos.x * 1.6 + id * 9.0, row * 3.0, vGrainPos.z * 55.0 ) );
      diffuseColor.rgb *= 0.92 + streak * 0.12;
      float fz = fract( vGrainPos.z / w );
      float fx = fract( ( vGrainPos.x + shift ) / len );
      float seamZ = smoothstep( 0.0, 0.035, fz ) * smoothstep( 1.0, 0.965, fz );
      float seamX = smoothstep( 0.0, 0.006, fx ) * smoothstep( 1.0, 0.994, fx );
      // Seams fade out in the distance, where they would only flicker.
      float far = clamp( length( fwidth( vGrainPos ) ) * 25.0, 0.0, 1.0 );
      diffuseColor.rgb *= mix( mix( 0.5, 1.0, seamZ * seamX ), 1.0, far );
      roughnessFactor = clamp( roughnessFactor * ( 0.72 + id * 0.3 ), 0.05, 1.0 );
    }
  }
`;

/** Turn a standard material into stage boards (use with customProgramCacheKey below). */
export function boardsPatch(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${BOARDS}`);
}

export const boardsKey = () => 'stage-boards';
