import * as THREE from 'three';

const DESK_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

void main() {
  vUv = uv;
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const DESK_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uAlbedoMap;
uniform sampler2D uBumpMap;
uniform sampler2D uRoughMap;
uniform float uSunShaftAngle;
uniform float uWarmth;
uniform float uAmbientCoolness;
uniform float uTime;
uniform float uHdrPipeline;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = r * p * 2.05 + vec2(13.1, 7.9);
    a *= 0.5;
  }
  return s;
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  // Tile organic walnut grain smoothly across the large desk surface without visible seams
  vec2 tiledUv = vUv * vec2(3.6, 2.55);
  vec3 albedo = texture2D(uAlbedoMap, tiledUv).rgb;
  float rough = texture2D(uRoughMap, tiledUv).r;

  // Finite-difference wood pore & grain bump normal
  float eps = 0.0022;
  float hC = texture2D(uBumpMap, tiledUv).r;
  float hX = texture2D(uBumpMap, tiledUv + vec2(eps, 0.0)).r;
  float hY = texture2D(uBumpMap, tiledUv + vec2(0.0, eps)).r;
  vec3 N = normalize(vec3((hC - hX) * 1.85, (hC - hY) * 1.85, 1.0));

  // Diagonal warm amber sunbeam matching the journal's upper-right -> lower-left shaft
  float sunRad = abs(uSunShaftAngle);
  if (sunRad < 0.25) sunRad = 0.62;
  vec2 beamAxis = vec2(cos(sunRad), sin(sunRad));
  vec2 beamPerp = vec2(-beamAxis.y, beamAxis.x);

  // Use desk world-local coords (journal spans roughly [-2.0, 2.0] x [-2.0, 2.0])
  vec2 p = vLocalPos.xy + vec2(0.4, 0.0);
  vec2 beamOrigin = vec2(0.25, 0.22);
  float perpDist = dot(p - beamOrigin, beamPerp);
  float alongDist = dot(p - beamOrigin, beamAxis);

  // Subtle living window-foliage dapple moving lazily when uTime > 0
  float sway = uTime * 0.045;
  float dapple = (fbm3(p * 0.52 + vec2(sway, -sway * 0.62)) - 0.5) * 0.55;
  float beamWidth = 2.05;
  float shaftCore = 1.0 - smoothstep(beamWidth * 0.36, beamWidth * 1.25, abs(perpDist + dapple));
  float alongFade = smoothstep(-7.5, 4.5, alongDist) * (0.76 + 0.24 * smoothstep(-2.0, 5.5, p.x));
  float sunShaft = clamp(shaftCore * (0.55 + 0.45 * alongFade), 0.0, 1.0);

  // Secondary gentle wide warm bounce extending past top-right & bottom edges
  float widePool = 1.0 - smoothstep(1.2, 5.6, abs(perpDist - 0.25));
  float edgeGlow = widePool * 0.28 * clamp(uWarmth, 0.0, 1.0);

  // Midnight-petrol shadow ambient vs warm oiled-walnut amber sunlight
  vec3 coolAmbient = mix(vec3(0.11, 0.16, 0.18), vec3(0.075, 0.13, 0.155), clamp(0.55 + uAmbientCoolness * 0.45, 0.0, 1.0));
  vec3 warmBeam = mix(vec3(0.95, 0.66, 0.36), vec3(1.22, 0.82, 0.42), clamp(uWarmth, 0.0, 1.0));

  vec3 L = normalize(vec3(beamAxis.x * 0.72 + 0.20, beamAxis.y * 0.68 + 0.16, 0.54));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);

  float ndl = max(dot(N, L), 0.0);
  // Satin oil sheen specular along the walnut grain (soft broad highlight inside sunbeam)
  float specExp = mix(24.0, 64.0, 1.0 - rough);
  float spec = pow(max(dot(N, H), 0.0), specExp) * (1.0 - rough * 0.68);
  float fresnel = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 3.0);

  // Grounded soft contact shadow cast by the thick journal book down-left onto the walnut
  vec2 bookCenter = vec2(-0.18, -0.06);
  vec2 bookHalf = vec2(2.14, 1.98);
  float bookDist = sdRoundedBox(p - bookCenter, bookHalf, 0.22);
  float castShadow = 1.0 - smoothstep(-0.22, 0.88, bookDist);
  float tightAO = 1.0 - smoothstep(-0.08, 0.26, sdRoundedBox(p - vec2(-0.06, -0.02), vec2(2.08, 1.96), 0.18));
  float bookShadow = clamp(1.0 - max(castShadow * 0.76, tightAO * 0.86), 0.14, 1.0);

  // Gentle vignette toward far outer studio edges so desk recedes seamlessly into midnight petrol
  float edgeDist = length((vLocalPos.xy) / vec2(12.5, 8.8));
  float vignette = 1.0 - smoothstep(0.45, 1.28, edgeDist) * 0.62;

  vec3 lighting = coolAmbient * (0.68 + 0.45 * ndl) + warmBeam * ((sunShaft * 0.72 + edgeGlow) * (0.48 + 0.62 * ndl));
  vec3 specCol = mix(vec3(0.32, 0.48, 0.52), vec3(1.18, 0.86, 0.50), sunShaft) * spec * (0.08 + 0.24 * sunShaft);
  vec3 rimSheen = vec3(0.14, 0.28, 0.30) * fresnel * (1.0 - sunShaft) * 0.12;

  vec3 col = (albedo * lighting + specCol + rimSheen) * bookShadow * vignette;

  gl_FragColor = vec4(col, 1.0);
  if (uHdrPipeline < 0.5) {
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
}
`;

function detRand(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Generates seamless-feel 1024x1024 oiled-walnut woodgrain albedo, bump, and roughness
 * procedural canvases (rich dark espresso-walnut #121b1e / #1c140e with wavy grain & pores).
 */
function buildWalnutTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 1024;
  const albedoC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  albedoC.width = bumpC.width = roughC.width = size;
  albedoC.height = bumpC.height = roughC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const bCtx = bumpC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const aData = aImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  // Multi-plank subtle tonal variations across vertical axis for authentic tabletop
  const plankCount = 4;
  const plankH = size / plankCount;

  // Fast periodic trig-based grain synthesis for crisp 1024x1024 tiling in ~25ms
  for (let y = 0; y < size; y++) {
    const plankIdx = Math.floor(y / plankH);
    const py = (y % plankH) / plankH;
    const plankTint = (detRand(plankIdx, 11) - 0.5) * 0.14;
    const plankPhase = detRand(plankIdx, 23) * Math.PI * 2;
    const seamDist = Math.min(py, 1 - py);
    const seamDark = seamDist < 0.008 ? 0.45 + 0.55 * (seamDist / 0.008) : 1.0;

    // Slight knot locus per plank
    const knotX = 0.22 + detRand(plankIdx, 31) * 0.56;
    const knotY = 0.30 + detRand(plankIdx, 37) * 0.40;
    const ny = (y / size) * Math.PI * 2;

    for (let x = 0; x < size; x++) {
      const ux = x / size;
      const nx = ux * Math.PI * 2;

      // Subtle periodic organic warp along the wood fibers (horizontal boards)
      const warp =
        Math.sin(nx * 1.0 + plankPhase) * 0.24 +
        Math.sin(nx * 2.0 - ny * 1.0 + plankPhase * 1.4) * 0.10 +
        Math.cos(nx * 3.0 + ny * 2.0) * 0.045;

      // Gentle cathedral-grain elliptical swirl around knot
      const dxk = (ux - knotX) * 2.2;
      const dyk = (py - knotY) * 1.0;
      const kd = Math.sqrt(dxk * dxk + dyk * dyk);
      const knotWarp = Math.exp(-kd * kd * 14.0) * 0.52 * Math.sin(kd * 28.0);

      const ringCoord = (py * 9.5 + warp * 2.6 + knotWarp * 2.4 + plankIdx * 1.7);
      const ringWave = Math.sin(ringCoord * Math.PI * 2);
      const ringFine = Math.sin((ringCoord * 3.7 + Math.sin(nx * 4.0) * 0.18) * Math.PI * 2);

      // Rich walnut fiber banding
      const heart = Math.pow(0.5 + 0.5 * ringWave, 1.35);
      const latewood = Math.pow(0.5 + 0.5 * ringFine, 2.2) * 0.35;
      const fiberMicro = Math.sin(ny * 140.0 + Math.sin(nx * 12.0 + y * 0.08) * 1.8) * 0.08;

      // Tiny open walnut vessel pores aligned horizontally
      const pHash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const poreNoise = pHash - Math.floor(pHash);
      const streak = Math.sin(nx * 42.0 + y * 1.9 + plankPhase);
      const isPore = poreNoise > 0.945 && streak > 0.35 ? (poreNoise - 0.945) * 14.0 : 0.0;

      // Palette: deep espresso-walnut (#121b1e shadow undertone <-> #3a2417 oiled walnut)
      const g = THREE.MathUtils.clamp(heart * 0.72 + latewood + fiberMicro + plankTint, 0, 1);
      const r = THREE.MathUtils.clamp((24 + g * 58) * seamDark * (1 - isPore * 0.55), 0, 255);
      const gr = THREE.MathUtils.clamp((22 + g * 37) * seamDark * (1 - isPore * 0.52), 0, 255);
      const b = THREE.MathUtils.clamp((20 + g * 24) * seamDark * (1 - isPore * 0.48), 0, 255);

      const bumpVal = THREE.MathUtils.clamp(
        132 + (heart - 0.5) * 46 + (latewood - 0.16) * 32 + fiberMicro * 90 - isPore * 95 - (1 - seamDark) * 110,
        0,
        255,
      );

      // Satin oil finish: earlywood slightly glossier (~0.40), pores & seams matte (~0.78)
      const roughVal = THREE.MathUtils.clamp(
        112 + (1 - heart) * 44 + isPore * 78 + (1 - seamDark) * 80,
        0,
        255,
      );

      const idx = (y * size + x) * 4;
      aData[idx] = r;
      aData[idx + 1] = gr;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const albedo = new THREE.CanvasTexture(albedoC);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.minFilter = THREE.LinearMipmapLinearFilter;
  albedo.magFilter = THREE.LinearFilter;
  albedo.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bumpC);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.magFilter = THREE.LinearFilter;

  const roughness = new THREE.CanvasTexture(roughC);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.minFilter = THREE.LinearMipmapLinearFilter;
  roughness.magFilter = THREE.LinearFilter;

  return { albedo, bump, roughness };
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 16, 2, 64, 16, 62);
  grad.addColorStop(0, 'rgba(2, 5, 7, 0.72)');
  grad.addColorStop(0.55, 'rgba(2, 5, 7, 0.28)');
  grad.addColorStop(1, 'rgba(2, 5, 7, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Matte-black lacquer & brushed-brass fountain pen resting diagonally near the
 * upper-right walnut desk margin, catching warm amber sunlight on its 18k gold nib.
 */
function createFountainPen(
  shadowTex: THREE.CanvasTexture,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const pen = new THREE.Group();
  pen.name = 'desk-fountain-pen';

  const matteBlack = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#16181a'),
    roughness: 0.42,
    metalness: 0.14,
  });
  const satinGrip = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1e2022'),
    roughness: 0.34,
    metalness: 0.22,
  });
  const brushedBrass = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d2a658'),
    emissive: new THREE.Color('#3a260a'),
    emissiveIntensity: 0.22,
    roughness: 0.26,
    metalness: 0.90,
  });
  const goldNibMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f0c869'),
    emissive: new THREE.Color('#6b4810'),
    emissiveIntensity: 0.42,
    roughness: 0.14,
    metalness: 0.96,
  });
  const slitMat = new THREE.MeshBasicMaterial({ color: '#0d0904' });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });
  disposables.push(matteBlack, satinGrip, brushedBrass, goldNibMat, slitMat, shadowMat);

  // Soft contact shadow directly beneath the pen
  const shGeo = new THREE.PlaneGeometry(2.35, 0.34);
  const shMesh = new THREE.Mesh(shGeo, shadowMat);
  shMesh.position.set(-0.04, -0.055, -0.068);
  pen.add(shMesh);
  disposables.push(shGeo);

  // Orient body along local X axis (nib pointing -X toward journal)
  const body = new THREE.Group();
  body.position.set(0, 0, 0.0);

  // Main tapered matte-black barrel
  const barrelGeo = new THREE.CylinderGeometry(0.062, 0.072, 1.38, 20);
  barrelGeo.rotateZ(Math.PI * 0.5);
  const barrel = new THREE.Mesh(barrelGeo, matteBlack);
  barrel.position.set(0.28, 0, 0);
  body.add(barrel);
  disposables.push(barrelGeo);

  // Rounded rear finial + brass trim ring
  const finialGeo = new THREE.SphereGeometry(0.062, 16, 12);
  finialGeo.scale(1.45, 1.0, 1.0);
  const finial = new THREE.Mesh(finialGeo, matteBlack);
  finial.position.set(0.98, 0, 0);
  body.add(finial);
  disposables.push(finialGeo);

  const rearRingGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.036, 20);
  rearRingGeo.rotateZ(Math.PI * 0.5);
  const rearRing = new THREE.Mesh(rearRingGeo, brushedBrass);
  rearRing.position.set(0.89, 0, 0);
  body.add(rearRing);
  disposables.push(rearRingGeo);

  // Prominent brushed-brass center band collar
  const bandGeo = new THREE.CylinderGeometry(0.076, 0.076, 0.095, 22);
  bandGeo.rotateZ(Math.PI * 0.5);
  const band = new THREE.Mesh(bandGeo, brushedBrass);
  band.position.set(-0.36, 0, 0);
  body.add(band);
  disposables.push(bandGeo);

  const thinRingGeo = new THREE.CylinderGeometry(0.074, 0.074, 0.022, 22);
  thinRingGeo.rotateZ(Math.PI * 0.5);
  const thinRing = new THREE.Mesh(thinRingGeo, brushedBrass);
  thinRing.position.set(-0.44, 0, 0);
  body.add(thinRing);
  disposables.push(thinRingGeo);

  // Subtle brushed-brass pocket clip along upper side of barrel
  const clipGeo = new THREE.BoxGeometry(0.68, 0.022, 0.018);
  const clip = new THREE.Mesh(clipGeo, brushedBrass);
  clip.position.set(0.46, 0.082, 0.038);
  clip.rotation.z = -0.025;
  body.add(clip);
  disposables.push(clipGeo);

  const clipBallGeo = new THREE.SphereGeometry(0.020, 10, 10);
  const clipBall = new THREE.Mesh(clipBallGeo, brushedBrass);
  clipBall.position.set(0.11, 0.085, 0.034);
  body.add(clipBall);
  disposables.push(clipBallGeo);

  // Tapered grip section
  const gripGeo = new THREE.CylinderGeometry(0.068, 0.046, 0.34, 20);
  gripGeo.rotateZ(Math.PI * 0.5);
  const grip = new THREE.Mesh(gripGeo, satinGrip);
  grip.position.set(-0.62, 0, 0);
  body.add(grip);
  disposables.push(gripGeo);

  // Sculpted 18k gold fountain nib (beveled spade silhouette catching amber glint)
  const nibShape = new THREE.Shape();
  nibShape.moveTo(0, -0.044);
  nibShape.quadraticCurveTo(-0.14, -0.060, -0.21, -0.042);
  nibShape.quadraticCurveTo(-0.31, -0.020, -0.37, 0);
  nibShape.quadraticCurveTo(-0.31, 0.020, -0.21, 0.042);
  nibShape.quadraticCurveTo(-0.14, 0.060, 0, 0.044);
  nibShape.closePath();

  const nibGeo = new THREE.ExtrudeGeometry(nibShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 14,
  });
  nibGeo.translate(0, 0, -0.006);
  const nib = new THREE.Mesh(nibGeo, goldNibMat);
  nib.position.set(-0.75, 0, 0.028);
  nib.rotation.y = 0.08;
  body.add(nib);
  disposables.push(nibGeo);

  // Fine breather hole & slit detail on top of nib
  const slitGeo = new THREE.BoxGeometry(0.22, 0.0045, 0.005);
  const slit = new THREE.Mesh(slitGeo, slitMat);
  slit.position.set(-1.01, 0, 0.036);
  body.add(slit);
  disposables.push(slitGeo);

  const holeGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 10);
  holeGeo.rotateX(Math.PI * 0.5);
  const hole = new THREE.Mesh(holeGeo, slitMat);
  hole.position.set(-0.90, 0, 0.036);
  body.add(hole);
  disposables.push(holeGeo);

  pen.add(body);
  pen.position.set(3.15, 1.48, -0.49);
  pen.rotation.set(0.0, 0.0, 2.38); // diagonal resting angle pointing softly toward journal
  pen.scale.setScalar(0.92);

  return pen;
}

/**
 * Translucent yellow chisel highlighter barrel resting quietly in the moody
 * lower-left walnut desk shadow.
 */
function createHighlighter(
  shadowTex: THREE.CanvasTexture,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const hl = new THREE.Group();
  hl.name = 'desk-yellow-highlighter';

  const barrelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8a832'),
    emissive: new THREE.Color('#281f05'),
    emissiveIntensity: 0.14,
    roughness: 0.24,
    metalness: 0.05,
    transparent: true,
    opacity: 0.80,
  });
  const innerCoreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#e6c84d'),
    emissive: new THREE.Color('#3a2c08'),
    emissiveIntensity: 0.16,
    roughness: 0.65,
    metalness: 0.0,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#181c1d'),
    roughness: 0.48,
    metalness: 0.12,
  });
  const feltTipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d8b93a'),
    roughness: 0.88,
    metalness: 0.0,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  disposables.push(barrelMat, innerCoreMat, trimMat, feltTipMat, shadowMat);

  // Contact shadow
  const shGeo = new THREE.PlaneGeometry(1.85, 0.36);
  const shMesh = new THREE.Mesh(shGeo, shadowMat);
  shMesh.position.set(0.0, -0.05, -0.088);
  hl.add(shMesh);
  disposables.push(shGeo);

  // Inner ink reservoir visible softly through translucent barrel
  const coreGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.92, 14);
  coreGeo.rotateZ(Math.PI * 0.5);
  const core = new THREE.Mesh(coreGeo, innerCoreMat);
  core.position.set(-0.08, 0, 0);
  hl.add(core);
  disposables.push(coreGeo);

  // Flat-sided oval translucent yellow barrel
  const barrelGeo = new THREE.CylinderGeometry(0.088, 0.095, 1.12, 18);
  barrelGeo.rotateZ(Math.PI * 0.5);
  barrelGeo.scale(1.0, 1.0, 0.78);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  barrel.position.set(-0.08, 0, 0);
  hl.add(barrel);
  disposables.push(barrelGeo);

  // Dark charcoal printed brand stripe wrap
  const stripeGeo = new THREE.CylinderGeometry(0.091, 0.092, 0.24, 18);
  stripeGeo.rotateZ(Math.PI * 0.5);
  stripeGeo.scale(1.0, 1.0, 0.79);
  const stripe = new THREE.Mesh(stripeGeo, trimMat);
  stripe.position.set(-0.02, 0, 0);
  hl.add(stripe);
  disposables.push(stripeGeo);

  // Rear end plug
  const plugGeo = new THREE.CylinderGeometry(0.084, 0.088, 0.14, 16);
  plugGeo.rotateZ(Math.PI * 0.5);
  plugGeo.scale(1.0, 1.0, 0.78);
  const plug = new THREE.Mesh(plugGeo, trimMat);
  plug.position.set(-0.68, 0, 0);
  hl.add(plug);
  disposables.push(plugGeo);

  // Tapered front collar
  const collarGeo = new THREE.CylinderGeometry(0.086, 0.056, 0.18, 16);
  collarGeo.rotateZ(Math.PI * 0.5);
  collarGeo.scale(1.0, 1.0, 0.78);
  const collar = new THREE.Mesh(collarGeo, trimMat);
  collar.position.set(0.54, 0, 0);
  hl.add(collar);
  disposables.push(collarGeo);

  // Angled chisel felt nib peeking out
  const tipShape = new THREE.Shape();
  tipShape.moveTo(0, -0.042);
  tipShape.lineTo(0.14, -0.042);
  tipShape.lineTo(0.09, 0.042);
  tipShape.lineTo(0, 0.042);
  tipShape.closePath();
  const tipGeo = new THREE.ExtrudeGeometry(tipShape, {
    depth: 0.044,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  tipGeo.translate(0, 0, -0.022);
  const tip = new THREE.Mesh(tipGeo, feltTipMat);
  tip.position.set(0.61, 0, 0);
  hl.add(tip);
  disposables.push(tipGeo);

  hl.position.set(-3.22, -1.25, -0.48);
  hl.rotation.set(0.0, 0.0, 0.58);
  hl.scale.setScalar(0.95);

  return hl;
}

/**
 * Full studio oiled-walnut desk environment extending 28x20 to seamlessly frame
 * 4K/5K ultrawide displays, complete with diagonal amber sunbeam lighting and
 * discreet peripheral stationery props (fountain pen + translucent yellow highlighter).
 */
export class DeskEnvironment {
  public readonly group: THREE.Group;
  private readonly deskMat: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'desk-environment';

    const { albedo, bump, roughness } = buildWalnutTextures();
    this.disposables.push(albedo, bump, roughness);

    const deskGeo = new THREE.PlaneGeometry(28, 20, 1, 1);
    this.deskMat = new THREE.ShaderMaterial({
      vertexShader: DESK_VERTEX_SHADER,
      fragmentShader: DESK_FRAGMENT_SHADER,
      uniforms: {
        uAlbedoMap: { value: albedo },
        uBumpMap: { value: bump },
        uRoughMap: { value: roughness },
        uSunShaftAngle: { value: -0.58 },
        uWarmth: { value: 0.85 },
        uAmbientCoolness: { value: 0.30 },
        uTime: { value: 0.0 },
        uHdrPipeline: { value: 0.0 },
      },
    });
    const deskMesh = new THREE.Mesh(deskGeo, this.deskMat);
    deskMesh.name = 'walnut-desk-plane';
    deskMesh.position.set(0.4, 0.0, -0.58);
    deskMesh.renderOrder = 0;
    this.group.add(deskMesh);
    this.disposables.push(deskGeo, this.deskMat);

    const shadowTex = createSoftShadowTexture();
    this.disposables.push(shadowTex);

    const fountainPen = createFountainPen(shadowTex, this.disposables);
    fountainPen.renderOrder = 1;
    this.group.add(fountainPen);

    const highlighter = createHighlighter(shadowTex, this.disposables);
    highlighter.renderOrder = 1;
    this.group.add(highlighter);
  }

  public setHdrPipeline(enabled: boolean): void {
    this.deskMat.uniforms.uHdrPipeline.value = enabled ? 1.0 : 0.0;
  }

  public update(
    sunShaftAngle: number,
    warmth: number,
    ambientCoolness: number,
    timeSec: number,
  ): void {
    const u = this.deskMat.uniforms;
    u.uSunShaftAngle.value = sunShaftAngle;
    u.uWarmth.value = warmth;
    u.uAmbientCoolness.value = ambientCoolness;
    u.uTime.value = timeSec;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
