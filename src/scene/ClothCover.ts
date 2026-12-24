import * as THREE from 'three';
import { BURN_FIELD_GLSL } from './shaders/burnField.glsl';

/** A case-bound board. The origin is on the long hinge, not at its centre.
 *  Face, return, corner radius and endpaper all travel through the same arc. */
export function makeCover(art: THREE.Texture, hdr: boolean) {
  const w = 4.02, h = 2.012, r = .104, lip = .019;
  const outline = new THREE.Shape();
  outline.moveTo(lip + r, -h);
  outline.lineTo(w - r, -h);
  outline.absarc(w - r, -h + r, r, -Math.PI / 2, 0, false);
  outline.lineTo(w, h - r);
  outline.absarc(w - r, h - r, r, 0, Math.PI / 2, false);
  outline.lineTo(lip + r, h);
  outline.absarc(lip + r, h - r, r, Math.PI / 2, Math.PI, false);
  outline.lineTo(lip, -h + r);
  outline.absarc(lip + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: .031, steps: 1, curveSegments: 10, bevelSegments: 4,
    bevelThickness: lip, bevelSize: lip,
  }).translate(0, 0, -.0155);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPageTex: { value: art }, uHeightScale: {value: 1}, uArrival: {value: 1},
      uTurnProgress: { value: 0 }, uHdrPipeline: { value: hdr ? 1 : 0 }, uTime: {value: 0},
      uShade: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vN;
      varying vec3 vWorld;
      void main() {
        vPos = position;
        vN = normalize(mat3(modelMatrix) * normal);
        vWorld = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${BURN_FIELD_GLSL}
      uniform sampler2D uPageTex;
      uniform float uTurnProgress, uHeightScale, uArrival, uHdrPipeline, uTime, uShade;
      varying vec3 vPos;
      varying vec3 vN;
      varying vec3 vWorld;
      float line(float x, float halfWidth) {
        float aa = max(.00035, .66 * fwidth(x));
        return 1. - smoothstep(halfWidth - aa, halfWidth + aa, abs(x));
      }
      // Clear varnish over the drop in the supplied cover art. In plate
      // coordinates the pointed end runs along the y in the signature.
      // The low caustic is in the print. Only the reflection above it
      // follows the lens, with the same split window as the live tear.
      vec3 gloss(vec2 a, vec3 eye, float tooth, float phase) {
        vec2 point = (a - vec2(.67504,.52153)) * 1254.;
        if (abs(point.x) > 74. || abs(point.y) > 112.) return vec3(0.);
        vec2 tangent = vec2(.497,.868);
        vec2 side = vec2(tangent.y,-tangent.x);
        float t = dot(point,tangent) / 37.;
        float s = dot(point,side) / (25.4 * max(.18,1. - .27 * max(0.,t)));
        vec2 lens = vec2(s,t * (t > 0. ? .35 : 1.));
        float r = dot(lens,lens);
        if (r > 1.) return vec3(0.);
        vec3 n = normalize(vec3(.74 * s * side + .57 * lens.y * tangent, sqrt(max(.001,1.-r))));
        vec3 reflected = reflect(-eye,n);
        vec2 w = reflected.xy - vec2(.407,.544);
        float pane = (1. - smoothstep(.063,.164,abs(w.x))) * (1. - smoothstep(.083,.193,abs(w.y)));
        pane *= .13 + .87 * smoothstep(.008,.039,abs(w.x - .043));
        float flash = exp(-196. * dot(w,w));
        float falloff = smoothstep(.18,.44,reflected.z) * (1.-smoothstep(.69,.995,r));
        float light = falloff * (pane * .19 + flash * .50 + .048 * exp(-14. * dot(w,w)));
        return vec3(.98,1.04,1.17) * light * phase * (.90 + .20 * tooth);
      }
      // Rubbing wears away the high points of the stamped brass border.
      float tooling(vec2 local, float margin, float inset) {
        vec2 q = local - inset;
        float rule = line(margin - inset, .00165) + .55 * line(margin - inset - .007, .00065);
        float arc = line(length(q) - .061, .0012);
        float frame = max(rule * smoothstep(.058,.064,length(q)), arc * smoothstep(-.002,.002,min(q.x,q.y)));
        vec2 filigree = q - .026;
        float diamond = line(dot(abs(filigree), vec2(1.)) - .020, .0012);
        return min(1., frame + diamond + .85 * line(length(filigree), .0045));
      }
      void main() {
        vec2 uv = vec2((vPos.x - .02) / 4., vPos.y * .25 + .5);
        vec2 stock = (uv - .5) * vec2(1.,uHeightScale);
        vec2 ext = vec2(.5, .5 * uHeightScale);
        vec2 m = ext - abs(stock);
        float border = min(m.x, m.y);
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 L = normalize(vec3(.62,.54,.71));
        float diffuse = max(dot(N,L),0.);
        float rim = pow(1. - clamp(dot(N,V),0.,1.),3.);
        float entry = 1. - smoothstep(.03,.94,uArrival);
        float drift = sin(uTime * .242) * .020 + sin(uTime * .131) * .041;
        float tooth = vnoise(stock * 611.);
        float fibre = (vnoise(stock * vec2(162.,724.)) + vnoise(stock * vec2(691.,198.)) - 1.);
        float patina = fbm4(stock * 14.7 + 8.51);
        float cloud = vnoise(stock * 5.1 + vec2(1.2, drift));
        float graze = dot(stock,vec2(-.356,.935)) + .093 * (cloud - .5) + drift;
        float sun = exp(-17. * graze * graze);
        vec3 amber = vec3(.83,.471,.136);
        float sparkle = pow(max(0.,dot(N,normalize(L+V))),18.);
        float wear = smoothstep(.06,.35,tooth + patina * .57 - .22);
        vec3 foil = amber * (diffuse * .81 + .11 + sparkle * 1.29 + rim * .59 + .50 * sun);
        foil *= wear * (.79 + .47 * fibre);
        vec3 linen = mix(vec3(.0028,.015,.016),vec3(.011,.073,.062),patina);
        linen *= (1. + .48 * fibre + .27 * (tooth - .5)) * (.52 + diffuse * .53 + sun * .56);
        vec3 col;
        if (vPos.z > .0335) {
          // The existing image is a square photographic plate. Preserve pen and
          // tear proportions on every stock, including short landscape books.
          vec2 plate = vec2((uv.x - .5) / .946, stock.y / .946);
          vec2 a = vec2(.047 + .946 * (plate.x + .5), plate.y + .5);
          vec3 printCol = texture2D(uPageTex,clamp(a,vec2(.001),vec2(.999))).rgb;
          float printEdge = min(.5 - abs(plate.x), (.5 - abs(plate.y)));
          float imageMask = smoothstep(-.001,.002,printEdge);
          float brassLine = line(printEdge + .0053,.0012);
          float seam = exp(-pow(abs(printEdge + .001) * 238., 2.));
          // Reflect a window strip across the varnish. The light moves through
          // the fibres as the lens leaves the drop and settles above the desk.
          float sweep = dot(stock,vec2(.882,.471)) - mix(.33,-.41,smoothstep(.05,.90,uArrival));
          float sheen = exp(-91. * sweep * sweep) * sin(uArrival * 3.141593);
          float rough = 1. + .116 * (tooth - .5) + .054 * fibre;
          printCol *= rough * (.76 + .264 * sun + .092 * cloud + .15 * sheen);
          printCol += vec3(.096,.065,.032) * sheen * (.61 + .57 * tooth);
          printCol *= .99 - .24 * entry + .14 * entry * sun;
          printCol *= .70 + .30 * smoothstep(.006,.082,uv.x);
          float varnish = smoothstep(.04,.245,uArrival) * (1. - smoothstep(.0,.37,uTurnProgress));
          printCol += gloss(a,V,tooth,varnish) * (.45 + .85 * entry);
          float finish = .43 + diffuse * .8 + .18 * rim;
          printCol *= mix(1.,finish,smoothstep(.0,.10,uTurnProgress));
          col = mix(linen,printCol,imageMask) * (1. - .46 * seam);
          col += foil * brassLine * .78;
          if (uHeightScale > 1.065) {
            float stamp = line(abs(stock.x) + abs(m.y - .082) - .012,.0015);
            stamp += line(m.y - .082,.001) * smoothstep(.014,.021,abs(stock.x)) * (1. - smoothstep(.079,.141,abs(stock.x)));
            col += foil * stamp * smoothstep(1.08,1.29,uHeightScale);
          }
          col += foil * .64 * line(border - .011,.001);
        } else if (vPos.z < -.0335) {
          // Deep green marbled flyleaf, bookbinder's two-line fillet and mitres.
          vec2 flow = stock * vec2(5.4, 3.5);
          float river = fbm4(flow);
          float swirl = fbm4(flow*2.1 + river * vec2(4.,5.));
          float comb = .5 + .5 * sin(88. * swirl + 21. * river);
          float margin = smoothstep(.019,.022,border);
          vec3 shade = mix(vec3(.004,.013,.015),vec3(.017,.057,.049), .67 * river + .33 * swirl);
          shade *= .85 + .19 * comb + .28 * fibre + .08 * tooth;
          col = mix(linen,shade,margin);
          col += foil * (tooling(m,border,.047) * .42 + line(border - .019,.0011) * .26);
          col *= (.44 + .44 * diffuse + .36 * sun) * (.35 + .65 * smoothstep(.0,.115,uv.x));
          col *= mix(vec3(1.), vec3(.55,.76,.998),uShade);
        } else {
          col = linen * .91 + foil * (.27 * line(abs(vPos.z) - .019,.0026));
        }
        col += vec3(.115,.074,.044) * rim * (diffuse + .16) * (.38 + tooth);
        if (uHdrPipeline > .5) col = min(col * 1.059,vec3(1.1));
        gl_FragColor = vec4(col,1.);
        if (uHdrPipeline < .5) {
          #include <colorspace_fragment>
        }
      }`,
  });
  const board = new THREE.Mesh(geometry, material);
  board.name = 'hinged-cloth-case';
  return board;
}
