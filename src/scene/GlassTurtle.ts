import * as THREE from 'three';
import type { QualityTier } from '../types';
import { getPageSurfacePointAndNormal } from './JournalGeometry';

const LOW_TIER_GLASS_VERT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vViewDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormal = normalize(mat3(modelMatrix) * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const LOW_TIER_GLASS_FRAG = /* glsl */ `
uniform float uGlow;
uniform float uOpacity;
varying vec3 vNormal;
varying vec3 vViewDir;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(vViewDir);
  vec3 L = normalize(vec3(0.68, 0.56, 0.48));
  vec3 H = normalize(L + V);

  float fresnel = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 2.4);
  float spec = pow(max(dot(N, H), 0.0), 48.0);
  float ndl = max(dot(N, L), 0.0);

  vec3 deepTurq = vec3(0.05, 0.42, 0.48);
  vec3 brightAqua = vec3(0.16, 0.80, 0.85);
  vec3 amberRim = vec3(1.0, 0.82, 0.46);

  vec3 col = mix(deepTurq, brightAqua, fresnel * 0.78 + ndl * 0.25);
  col += amberRim * (fresnel * 0.52 + spec * 1.15);
  col += vec3(0.08, 0.46, 0.50) * uGlow * 0.45;

  float alpha = clamp((0.68 + fresnel * 0.30) * uOpacity, 0.0, 0.98);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Helper to sculpt a tapered curved teardrop flipper in XY plane with subtle thickness.
 */
function createFlipperGeometry(
  length: number,
  maxWidth: number,
  curveAmount: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -maxWidth * 0.14);
  shape.bezierCurveTo(
    length * 0.22,
    maxWidth * 0.78,
    length * 0.74,
    maxWidth * 0.72 + curveAmount * 0.65,
    length * 0.96,
    maxWidth * 0.14 + curveAmount * 0.95,
  );
  shape.bezierCurveTo(
    length * 1.05,
    -maxWidth * 0.10 + curveAmount * 1.05,
    length * 0.78,
    -maxWidth * 0.48 + curveAmount * 0.45,
    length * 0.24,
    -maxWidth * 0.46,
  );
  shape.quadraticCurveTo(length * 0.08, -maxWidth * 0.40, 0, -maxWidth * 0.14);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.65,
    bevelSize: thickness * 0.45,
    bevelSegments: 4,
    curveSegments: 18,
  });
  // Center Z depth cleanly
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export class GlassTurtle {
  public readonly group: THREE.Group;
  private readonly innerGroup: THREE.Group;
  private readonly glassMat: THREE.MeshPhysicalMaterial | THREE.ShaderMaterial;
  private readonly scuteMat: THREE.MeshStandardMaterial | null;
  private readonly eyeMat: THREE.MeshStandardMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private uvU = 0.56;
  private uvV = 0.26;
  private readonly baseScale = 0.92;
  private readonly isPhysical: boolean;

  constructor(qualityTier: QualityTier) {
    this.group = new THREE.Group();
    this.group.name = 'glass-turtle-anchor';
    this.innerGroup = new THREE.Group();
    this.innerGroup.name = 'glass-turtle-body';
    this.group.add(this.innerGroup);

    this.isPhysical = qualityTier !== 'low';

    if (this.isPhysical) {
      const physMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#22bcc8'),
        emissive: new THREE.Color('#0c5e68'),
        emissiveIntensity: 0.78,
        roughness: 0.055,
        metalness: 0.06,
        transmission: 0.82,
        ior: 1.54,
        thickness: 0.38,
        attenuationColor: new THREE.Color('#14a4b0'),
        attenuationDistance: 0.42,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        envMapIntensity: 2.15,
        transparent: true,
        opacity: 0.96,
      });
      this.glassMat = physMat;
      this.scuteMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#e2c179'),
        emissive: new THREE.Color('#127d87'),
        emissiveIntensity: 0.58,
        roughness: 0.22,
        metalness: 0.22,
        transparent: true,
        opacity: 0.48,
      });
      this.disposables.push(this.scuteMat);
    } else {
      this.glassMat = new THREE.ShaderMaterial({
        vertexShader: LOW_TIER_GLASS_VERT,
        fragmentShader: LOW_TIER_GLASS_FRAG,
        transparent: true,
        uniforms: {
          uGlow: { value: 0.2 },
          uOpacity: { value: 0.0 },
        },
      });
      this.scuteMat = null;
    }

    this.eyeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#050d0f'),
      roughness: 0.08,
      metalness: 0.15,
    });
    this.disposables.push(this.glassMat, this.eyeMat);

    // 1. Domed oval carapace shell with subtly beveled lower rim
    const shellGeo = new THREE.SphereGeometry(0.24, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.56);
    shellGeo.scale(1.18, 0.92, 0.62);
    shellGeo.rotateX(Math.PI * 0.5);
    const shell = new THREE.Mesh(shellGeo, this.glassMat);
    shell.position.set(0, 0, 0.025);
    this.innerGroup.add(shell);
    this.disposables.push(shellGeo);

    // Beveled rim skirt grounding the carapace onto the paper
    const rimGeo = new THREE.TorusGeometry(0.228, 0.030, 12, 36);
    rimGeo.scale(1.18, 0.92, 0.64);
    const rim = new THREE.Mesh(rimGeo, this.glassMat);
    rim.position.set(0, 0, 0.024);
    this.innerGroup.add(rim);
    this.disposables.push(rimGeo);

    // Solid slightly cupped glass belly plate underneath
    const bellyGeo = new THREE.SphereGeometry(0.21, 20, 12);
    bellyGeo.scale(1.16, 0.88, 0.16);
    const belly = new THREE.Mesh(bellyGeo, this.glassMat);
    belly.position.set(0, 0, 0.018);
    this.innerGroup.add(belly);
    this.disposables.push(bellyGeo);

    // 2. Softly sculpted hexagonal scute ridge plates crowning the shell (catches gold highlights!)
    if (this.scuteMat) {
      const centerScuteGeo = new THREE.CylinderGeometry(0.068, 0.074, 0.016, 6);
      centerScuteGeo.rotateX(Math.PI * 0.5);
      this.disposables.push(centerScuteGeo);

      const scutePositions: Array<[number, number, number, number]> = [
        [0.0, 0.0, 0.172, 1.0],
        [0.105, 0.0, 0.156, 0.84],
        [-0.105, 0.0, 0.156, 0.84],
        [0.045, 0.095, 0.148, 0.80],
        [-0.045, 0.095, 0.148, 0.80],
        [0.045, -0.095, 0.148, 0.80],
        [-0.045, -0.095, 0.148, 0.80],
      ];

      for (const [sx, sy, sz, sc] of scutePositions) {
        const scute = new THREE.Mesh(centerScuteGeo, this.scuteMat);
        scute.position.set(sx, sy, sz);
        scute.scale.set(sc, sc * 0.9, 1.0);
        // Tilt slightly outward along dome normal
        scute.rotation.x = -sy * 2.1;
        scute.rotation.y = sx * 2.1;
        this.innerGroup.add(scute);
      }
    }

    // 3. Smooth rounded neck & upturned sea-turtle head facing +X (rotated toward upper-right light)
    const neckGeo = new THREE.CylinderGeometry(0.052, 0.064, 0.11, 14);
    neckGeo.rotateZ(-Math.PI * 0.5);
    const neck = new THREE.Mesh(neckGeo, this.glassMat);
    neck.position.set(0.275, 0.0, 0.068);
    neck.rotation.y = -0.18;
    this.innerGroup.add(neck);
    this.disposables.push(neckGeo);

    const headGeo = new THREE.SphereGeometry(0.078, 20, 16);
    headGeo.scale(1.24, 0.88, 0.86);
    const head = new THREE.Mesh(headGeo, this.glassMat);
    head.position.set(0.355, 0.0, 0.098);
    head.rotation.y = -0.22;
    this.innerGroup.add(head);
    this.disposables.push(headGeo);

    // Tiny glossy obsidian eyes
    const eyeGeo = new THREE.SphereGeometry(0.014, 10, 10);
    this.disposables.push(eyeGeo);
    const eyeL = new THREE.Mesh(eyeGeo, this.eyeMat);
    eyeL.position.set(0.398, 0.048, 0.112);
    const eyeR = new THREE.Mesh(eyeGeo, this.eyeMat);
    eyeR.position.set(0.398, -0.048, 0.112);
    this.innerGroup.add(eyeL, eyeR);

    // 4. Four gracefully swept curved teardrop flippers
    const frontGeo = createFlipperGeometry(0.30, 0.125, -0.065, 0.024);
    const rearGeo = createFlipperGeometry(0.18, 0.088, -0.032, 0.020);
    this.disposables.push(frontGeo, rearGeo);

    const flLeft = new THREE.Mesh(frontGeo, this.glassMat);
    flLeft.position.set(0.11, 0.165, 0.022);
    flLeft.rotation.set(-0.08, 0.05, 1.48);
    this.innerGroup.add(flLeft);

    const flRight = new THREE.Mesh(frontGeo, this.glassMat);
    flRight.position.set(0.11, -0.165, 0.022);
    flRight.scale.set(1, -1, 1);
    flRight.rotation.set(0.08, 0.05, -1.48);
    this.innerGroup.add(flRight);

    const rrLeft = new THREE.Mesh(rearGeo, this.glassMat);
    rrLeft.position.set(-0.18, 0.125, 0.018);
    rrLeft.rotation.set(-0.04, 0.08, 2.38);
    this.innerGroup.add(rrLeft);

    const rrRight = new THREE.Mesh(rearGeo, this.glassMat);
    rrRight.position.set(-0.18, -0.125, 0.018);
    rrRight.scale.set(1, -1, 1);
    rrRight.rotation.set(0.04, 0.08, -2.38);
    this.innerGroup.add(rrRight);

    // Tiny tapered tail
    const tailGeo = new THREE.ConeGeometry(0.026, 0.085, 10);
    tailGeo.rotateZ(Math.PI * 0.5);
    const tail = new THREE.Mesh(tailGeo, this.glassMat);
    tail.position.set(-0.29, 0.0, 0.020);
    this.innerGroup.add(tail);
    this.disposables.push(tailGeo);

    // Orient facing upper-right toward the amber sunlight shaft (matching kit photo)
    this.innerGroup.rotation.z = 0.68;

    this.seatOnPage();
    this.group.visible = false;
  }

  public setUv(u: number, v: number): void {
    this.uvU = u;
    this.uvV = v;
    this.seatOnPage();
  }

  public getUv(): { u: number; v: number } {
    return { u: this.uvU, v: this.uvV };
  }

  private seatOnPage(): void {
    const pos = new THREE.Vector3();
    const normal = new THREE.Vector3();
    getPageSurfacePointAndNormal(this.uvU, this.uvV, pos, normal);
    this.group.position.copy(pos);

    const up = new THREE.Vector3(0, 0, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(up, normal);
    this.group.quaternion.copy(q);
  }

  public update(visibility: number, glowBoost: number, twinFlameWarmth: number): void {
    const vis = THREE.MathUtils.clamp(visibility, 0, 1);
    if (vis <= 0.002) {
      this.group.visible = false;
      return;
    }

    this.group.visible = true;
    // Gentle settle onto page fibers as it materializes (never jarring or bouncy)
    const eased = vis * vis * (3 - 2 * vis);
    const s = this.baseScale * (0.86 + 0.14 * eased);
    this.innerGroup.scale.set(s, s, s);
    this.innerGroup.position.z = (1.0 - eased) * 0.065;

    if (this.isPhysical) {
      const mat = this.glassMat as THREE.MeshPhysicalMaterial;
      mat.opacity = eased;
      mat.emissiveIntensity = 0.42 + glowBoost * 0.52 + twinFlameWarmth * 0.30;
      if (this.scuteMat) {
        this.scuteMat.opacity = 0.40 * eased;
        this.scuteMat.emissiveIntensity = 0.30 + glowBoost * 0.45;
      }
    } else {
      const mat = this.glassMat as THREE.ShaderMaterial;
      mat.uniforms.uOpacity.value = eased;
      mat.uniforms.uGlow.value = glowBoost + twinFlameWarmth * 0.5;
    }
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
