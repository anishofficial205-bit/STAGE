/**
 * Surface grain: every lit surface (walls, floors, set pieces, props, seats)
 * gets the small irregularities real ones have, worked out from where it sits
 * in the world, so nothing needs a texture and nothing looks CG-flat:
 *
 * - a faint, broad unevenness in colour (paint and plaster are never one tone),
 * - patchy roughness (some spots duller, some with a touch more sheen),
 * - a fine bump that catches grazing light, like plaster, paint or matte board.
 *
 * It patches three.js's standard/physical shaders once, before anything is
 * drawn. Explicit textures (wood, fabric, graphics) still lead; the grain only
 * adds to them.
 */
import * as THREE from 'three';

const NOISE = /* glsl */ `
varying vec3 vGrainPos;
float grainHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float grainNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grainHash(i + vec3(0, 0, 0)), grainHash(i + vec3(1, 0, 0)), f.x),
                 mix(grainHash(i + vec3(0, 1, 0)), grainHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(grainHash(i + vec3(0, 0, 1)), grainHash(i + vec3(1, 0, 1)), f.x),
                 mix(grainHash(i + vec3(0, 1, 1)), grainHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const VERTEX_POS = /* glsl */ `
  {
    vec4 grainP = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      grainP = batchingMatrix * grainP;
    #endif
    #ifdef USE_INSTANCING
      grainP = instanceMatrix * grainP;
    #endif
    vGrainPos = ( modelMatrix * grainP ).xyz;
  }
`;

const FRAGMENT_TONE = /* glsl */ `
  {
    // Broad tone and roughness unevenness, a metre or two across.
    float broad = grainNoise( vGrainPos * 0.55 ) * 0.65 + grainNoise( vGrainPos * 1.9 ) * 0.35;
    diffuseColor.rgb *= 0.955 + broad * 0.09;
    float grainPatch = grainNoise( vGrainPos * 3.1 + 7.3 );
    roughnessFactor = clamp( roughnessFactor * ( 0.9 + grainPatch * 0.2 ), 0.04, 1.0 );
  }
`;

const FRAGMENT_BUMP = /* glsl */ `
  {
    // A fine surface bump, worked out on screen from the grain's height.
    float h = grainNoise( vGrainPos * 38.0 ) * 0.6 + grainNoise( vGrainPos * 95.0 ) * 0.4;
    h *= 0.0022;
    vec3 sx = dFdx( -vViewPosition );
    vec3 sy = dFdy( -vViewPosition );
    vec3 r1 = cross( sy, normal );
    vec3 r2 = cross( normal, sx );
    float det = dot( sx, r1 ) * faceDirection;
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    vec3 bumped = abs( det ) * normal - grad;
    float bumpedLen = length( bumped );
    // Leave it out where the surface is tiny on screen, where it would only shimmer.
    float fade = clamp( 1.0 - length( fwidth( vGrainPos ) ) * 18.0, 0.0, 1.0 );
    // Edge-on surfaces have no slope to work with: dividing by that zero makes an invalid
    // pixel, and the glow would smear a single one of those over the whole picture.
    if ( fade > 0.0 && bumpedLen > 1e-12 ) {
      vec3 mixed = mix( normal, bumped / bumpedLen, fade );
      float mixedLen = length( mixed );
      if ( mixedLen > 1e-4 ) normal = mixed / mixedLen;
    }
  }
`;

/**
 * Last stop for every lit surface: an invalid or absurdly bright pixel becomes a
 * plain one, so nothing upstream can ever blank the picture through the glow.
 */
const FRAGMENT_SAFE = /* glsl */ `
  if ( any( equal( floatBitsToUint( gl_FragColor ) & 0x7f800000u, uvec4( 0x7f800000u ) ) ) ) gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
  gl_FragColor.rgb = clamp( gl_FragColor.rgb, 0.0, 200.0 );
`;

let done = false;

/** Patch the standard/physical shaders once. Safe to call more than once. */
export function installSurfaceGrain() {
  if (done) return;
  done = true;
  const vert = THREE.ShaderChunk.meshphysical_vert
    .replace('#include <common>', `#include <common>\nvarying vec3 vGrainPos;`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_POS}`);
  const frag = THREE.ShaderChunk.meshphysical_frag
    .replace('#include <common>', `#include <common>\n${NOISE}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAGMENT_TONE}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAGMENT_BUMP}`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FRAGMENT_SAFE}`);
  for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) {
    lib.vertexShader = vert;
    lib.fragmentShader = frag;
  }
}

installSurfaceGrain();
