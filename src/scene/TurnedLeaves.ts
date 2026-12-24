import * as THREE from 'three';
import { FOLD_GLSL } from './shaders/fold.glsl';
import { BURN_FIELD_GLSL } from './shaders/burnField.glsl';

/** Older leaves underneath the last real, turned sheet. One low-density
 * surface models the spine swell, showing its layered edge at the head and
 * foot, and receiving the travelling shadow of the next sheet. */
export function makeTurnedLeaves(paper: THREE.Texture, hdr: boolean) {
  const surface = new THREE.PlaneGeometry(4, 4, 40, 12);
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uPaper: { value: paper }, uCool: { value: 0 }, uDepth: { value: 0 },
      uTurning: { value: 0 }, uHdrPipeline: { value: hdr ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      ${FOLD_GLSL}
      uniform float uDepth;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float swell = smoothstep(0.,.27,uv.x);
        float z = versoHeight(uv, uDepth) - .022 - swell * .024;
        vec3 pos = vec3(-2. - uv.x * 4.04, position.y * (1. + .036 * uDepth), z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.);
      }`,
    fragmentShader: /* glsl */ `
      ${FOLD_GLSL}
      ${BURN_FIELD_GLSL}
      uniform sampler2D uPaper;
      uniform float uCool;
      uniform float uTurning;
      uniform float uHdrPipeline;
      uniform float uDepth;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        float edge = paperEdge(uv,32.,.3);
        if (edge <= 0.) discard;
        float seam = .18 + .82 * smoothstep(.0,.153,uv.x);
        float shoulder = exp(-123. * (uv.x - .166) * (uv.x - .166));
        float reach = .58 + .42 * smoothstep(.0,.54,uv.y + .25 * uv.x);
        vec3 pigment = mix(vec3(.73,.619,.413),texture2D(uPaper,uv).rgb,.18);
        vec3 wash = mix(vec3(.204,.167,.124),vec3(.066,.129,.201),uCool);
        vec3 col = pigment * wash * (.56 + .44 * shoulder) * reach * seam;
        float fringe = 1. - smoothstep(.004,.015,edge);
        float strata = edge * 1950. + uv.x * 9. + vnoise(uv * 13.) * 3.;
        float rings = sin(strata) * (1.-smoothstep(1.2,3.8,fwidth(strata)));
        col *= 1. + fringe * (.14 + .31 * rings + .39 * vnoise(uv * 401.));
        float axis = bendAxis(uTurning,uv.y);
        float reachShadow = 1. - 2. * axis - 3.14159 * .25 * bendRadius(uTurning);
        float shadow = smoothstep(uv.x-.13,uv.x+.33,reachShadow) *
          (1. - smoothstep(.79,.99,uTurning));
        col *= 1. - .54 * shadow;
        gl_FragColor = vec4(col, 1.);
        if (uHdrPipeline < .5) {
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      }`,
  });
  const leaves = new THREE.Mesh(surface, material);
  leaves.name = 'turned-leaves';
  leaves.frustumCulled = false;
  leaves.visible = false;
  return leaves;
}
