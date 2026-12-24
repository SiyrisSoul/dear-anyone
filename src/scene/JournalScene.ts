import * as THREE from 'three';
import type { CueState, QualityTier } from '../types';
import { PAGE_VERTEX_SHADER } from './shaders/pageVertex.glsl';
import { PAGE_FRAGMENT_SHADER } from './shaders/pageFragment.glsl';
import { UNDER_PAGE_FRAGMENT_SHADER } from './shaders/underPageFragment.glsl';
import { createSmokeSystem, type SmokeSystem } from './shaders/smokeShader';
import { createEmberSystem, type EmberSystem } from './shaders/emberShader';
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  createBindingAssembly,
  createDeskPlane,
  createPageGeometry,
  createPageStackGroup,
  type BindingAssembly,
} from './JournalGeometry';
import { GlassTurtle } from './GlassTurtle';

const TIER_TO_FLOAT: Record<QualityTier, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

function createSolidTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an in-memory studio PMREM environment map with a deep petrol-teal dome,
 * an upper-right warm amber sunlight window patch, and soft aqua bounce lighting so the
 * translucent glass turtle catches rich specular glints with zero external HDR fetches.
 */
function buildProceduralEnvMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#071a20');

  const domeGeo = new THREE.SphereGeometry(12, 24, 16);
  const domeMat = new THREE.MeshBasicMaterial({ color: '#092229', side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Main upper-right warm amber sunlight window patch
  const sunGeo = new THREE.PlaneGeometry(6.5, 5.5);
  const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 2.55, 1.35), side: THREE.DoubleSide });
  const sunPatch = new THREE.Mesh(sunGeo, sunMat);
  sunPatch.position.set(5.5, 4.2, 5.2);
  sunPatch.lookAt(0, 0, 0);
  envScene.add(sunPatch);

  // Secondary soft aqua/turquoise fill card
  const aquaGeo = new THREE.PlaneGeometry(5.5, 4.0);
  const aquaMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.45, 1.55), side: THREE.DoubleSide });
  const aquaPatch = new THREE.Mesh(aquaGeo, aquaMat);
  aquaPatch.position.set(-4.8, -2.5, 4.2);
  aquaPatch.lookAt(0, 0, 0);
  envScene.add(aquaPatch);

  // Warm narrow rim strip behind the carapace
  const rimGeo = new THREE.PlaneGeometry(7.0, 2.0);
  const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.65, 0.72), side: THREE.DoubleSide });
  const rimPatch = new THREE.Mesh(rimGeo, rimMat);
  rimPatch.position.set(1.2, 5.8, -2.4);
  rimPatch.lookAt(0, 0, 0);
  envScene.add(rimPatch);

  const envRT = pmrem.fromScene(envScene, 0.04);

  domeGeo.dispose();
  domeMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  aquaGeo.dispose();
  aquaMat.dispose();
  rimGeo.dispose();
  rimMat.dispose();
  pmrem.dispose();

  return envRT;
}

export class JournalScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly journalRoot: THREE.Group;
  private readonly envRT: THREE.WebGLRenderTarget;

  private readonly fallbackPaperTex: THREE.DataTexture;
  private readonly fallbackProtectTex: THREE.DataTexture;

  private activePageMesh: THREE.Mesh;
  private activePageMat: THREE.ShaderMaterial;
  private underPageMesh: THREE.Mesh;
  private underPageMat: THREE.ShaderMaterial;
  private coverMesh: THREE.Mesh;
  private coverMat: THREE.ShaderMaterial;
  private coverTexture: THREE.Texture | null = null;

  private binding: BindingAssembly;
  private pageStack: { group: THREE.Group; dispose: () => void };
  private desk: { mesh: THREE.Mesh; dispose: () => void };
  private turtle: GlassTurtle;
  private smoke: SmokeSystem;
  private embers: EmberSystem;

  private qualityTier: QualityTier;
  private isMobileViewport = false;
  private viewportWidth = 1280;
  private viewportHeight = 720;

  // Seamless cover-to-page transition state (0 = cover closed, 1 = open on Track 1)
  private coverTurnProgress = 0;
  private coverTurnTarget = 0;
  private coverTurnSpeed = 1 / 1.15; // 1.15s smooth dimensional curl

  // Pointer parallax (subtle, zero beat bounce, strictly off in Reduced Motion)
  private pointerTargetX = 0;
  private pointerTargetY = 0;
  private pointerX = 0;
  private pointerY = 0;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerLeave: () => void;
  private readonly boundContextLost: (e: Event) => void;
  private readonly boundContextRestored: () => void;

  // Rolling FPS guard for adaptive quality fallback
  private slowFrameCount = 0;
  private lastBurnSeed = 1.0;
  private activeColorTex: THREE.Texture | null = null;
  private activeProtectTex: THREE.Texture | null = null;
  private underColorTex: THREE.Texture | null = null;

  private needsRender = true;
  private renderCount = 0;
  private disposed = false;

  private readonly onContextLost?: () => void;
  private readonly onContextRestored?: () => void;

  public static isWebGL2Supported(): boolean {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      return !!gl;
    } catch {
      return false;
    }
  }

  constructor(
    container: HTMLElement,
    qualityTier: QualityTier,
    onContextLost?: () => void,
    onContextRestored?: () => void,
  ) {
    this.container = container;
    this.qualityTier = qualityTier;
    this.onContextLost = onContextLost;
    this.onContextRestored = onContextRestored;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#061418');

    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.2, 40);
    this.camera.position.set(0.0, 0.0, 6.2);

    this.envRT = buildProceduralEnvMap(this.renderer);
    this.scene.environment = this.envRT.texture;

    // Physical lighting matching the warm-amber-vs-midnight-petrol EP kit series
    const hemi = new THREE.HemisphereLight('#2c5864', '#061418', 0.9);
    this.scene.add(hemi);

    const sunKey = new THREE.DirectionalLight('#ffd48c', 2.45);
    sunKey.position.set(3.8, 3.0, 3.6);
    this.scene.add(sunKey);

    const tealRim = new THREE.DirectionalLight('#208c99', 0.78);
    tealRim.position.set(-2.9, -1.6, 2.2);
    this.scene.add(tealRim);

    // Journal root group with subtle organic angle matching the photographs
    this.journalRoot = new THREE.Group();
    this.journalRoot.name = 'journal-root';
    this.journalRoot.rotation.z = -0.022;
    this.scene.add(this.journalRoot);

    this.fallbackPaperTex = createSolidTexture(216, 198, 164, 255);
    this.fallbackProtectTex = createSolidTexture(0, 0, 0, 255);

    // 1. Matte dark petrol-slate desk beneath the journal
    this.desk = createDeskPlane();
    this.journalRoot.add(this.desk.mesh);

    // 2. Stepped cream stacked paper rims giving book thickness
    this.pageStack = createPageStackGroup();
    this.journalRoot.add(this.pageStack.group);

    // 3. Woven petrol-teal cloth left spine + kettle-stitch flax twine knots
    this.binding = createBindingAssembly();
    this.binding.group.visible = false; // hidden while Dear-Anyone.jpg cover is flat so there's zero double spine
    this.journalRoot.add(this.binding.group);

    // 4. Shared page geometry
    const pageGeo = createPageGeometry(qualityTier);

    // 5. Real under-sheet beneath active page (shows through burnt holes & page curls)
    this.underPageMat = new THREE.ShaderMaterial({
      vertexShader: PAGE_VERTEX_SHADER,
      fragmentShader: UNDER_PAGE_FRAGMENT_SHADER,
      side: THREE.FrontSide,
      uniforms: {
        uPageWidth: { value: PAGE_WIDTH },
        uPageHeight: { value: PAGE_HEIGHT },
        uBurn: { value: 0 },
        uEdgeBurn: { value: 0 },
        uBurnSeed: { value: 1.0 },
        uTurnProgress: { value: 0 },
        uIsUnderSheet: { value: 1.0 },
        uIsCover: { value: 0.0 },
        uStackOffsetZ: { value: -0.01 },
        uProtectTex: { value: this.fallbackProtectTex },
        uUnderTex: { value: this.fallbackPaperTex },
        uLightShaftAngle: { value: -0.58 },
        uLightShaftWarmth: { value: 0.85 },
        uAmbientCoolness: { value: 0.3 },
        uCoverAlignBlend: { value: 0.0 },
        uEmberIntensity: { value: 0.0 },
        uLightDir: { value: new THREE.Vector2(-0.74, -0.67) },
      },
    });
    this.underPageMesh = new THREE.Mesh(pageGeo, this.underPageMat);
    this.underPageMesh.name = 'journal-under-page';
    this.underPageMesh.renderOrder = 2;
    this.journalRoot.add(this.underPageMesh);

    // 6. Active lyrical journal page (6-stage burn, caustics, fiber lighting, turn curl)
    this.activePageMat = new THREE.ShaderMaterial({
      vertexShader: PAGE_VERTEX_SHADER,
      fragmentShader: PAGE_FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      uniforms: {
        uPageWidth: { value: PAGE_WIDTH },
        uPageHeight: { value: PAGE_HEIGHT },
        uPageTex: { value: this.fallbackPaperTex },
        uProtectTex: { value: this.fallbackProtectTex },
        uBurn: { value: 0 },
        uEdgeBurn: { value: 0 },
        uBurnSeed: { value: 1.0 },
        uEmberIntensity: { value: 0 },
        uTime: { value: 0 },
        uTurnProgress: { value: 0 },
        uIsUnderSheet: { value: 0.0 },
        uIsCover: { value: 0.0 },
        uCoverEdgeFade: { value: 0.0 },
        uStackOffsetZ: { value: 0.0 },
        uLightShaftAngle: { value: -0.58 },
        uLightShaftWarmth: { value: 0.85 },
        uAmbientCoolness: { value: 0.3 },
        uCoverAlignBlend: { value: 0.0 },
        uTwinFlameWarmth: { value: 0.0 },
        uAudioEnergy: { value: 0.0 },
        uTurtleVis: { value: 0.0 },
        uTurtleGlow: { value: 0.0 },
        uTurtlePos: { value: new THREE.Vector2(0.56, 0.26) },
        uLightDir: { value: new THREE.Vector2(-0.74, -0.67) },
        uSplitLineAlpha: { value: 0.0 },
        uQualityTier: { value: TIER_TO_FLOAT[qualityTier] },
      },
    });
    this.activePageMesh = new THREE.Mesh(pageGeo, this.activePageMat);
    this.activePageMesh.name = 'journal-active-page';
    this.activePageMesh.renderOrder = 4;
    this.journalRoot.add(this.activePageMesh);

    // 7. Dedicated cover sheet displaying Dear-Anyone.jpg (curls open seamlessly to reveal Track 1)
    this.coverMat = new THREE.ShaderMaterial({
      vertexShader: PAGE_VERTEX_SHADER,
      fragmentShader: PAGE_FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      transparent: true,
      uniforms: {
        uPageWidth: { value: PAGE_WIDTH },
        uPageHeight: { value: PAGE_HEIGHT },
        uPageTex: { value: this.fallbackPaperTex },
        uProtectTex: { value: this.fallbackProtectTex },
        uBurn: { value: 0 },
        uEdgeBurn: { value: 0 },
        uBurnSeed: { value: 0.5 },
        uEmberIntensity: { value: 0 },
        uTime: { value: 0 },
        uTurnProgress: { value: 0 },
        uIsUnderSheet: { value: 0.0 },
        uIsCover: { value: 1.0 },
        uCoverEdgeFade: { value: 0.0 },
        uStackOffsetZ: { value: 0.025 },
        uLightShaftAngle: { value: -0.58 },
        uLightShaftWarmth: { value: 0.85 },
        uAmbientCoolness: { value: 0.0 },
        uCoverAlignBlend: { value: 1.0 },
        uTwinFlameWarmth: { value: 0.0 },
        uAudioEnergy: { value: 0.0 },
        uTurtleVis: { value: 0.0 },
        uTurtleGlow: { value: 0.0 },
        uTurtlePos: { value: new THREE.Vector2(0.56, 0.26) },
        uLightDir: { value: new THREE.Vector2(-0.74, -0.67) },
        uSplitLineAlpha: { value: 0.0 },
        uQualityTier: { value: TIER_TO_FLOAT[qualityTier] },
      },
    });
    this.coverMesh = new THREE.Mesh(pageGeo, this.coverMat);
    this.coverMesh.name = 'journal-cover-sheet';
    this.coverMesh.renderOrder = 8;
    this.journalRoot.add(this.coverMesh);

    // 8. Sculpted translucent turquoise glass sea turtle charm
    this.turtle = new GlassTurtle(qualityTier);
    this.turtle.group.renderOrder = 6;
    this.journalRoot.add(this.turtle.group);

    // 9. Sparse curling smoke wisps + 24 incandescent ember flecks
    const wispCount = qualityTier === 'low' ? 6 : 8;
    this.smoke = createSmokeSystem(PAGE_WIDTH, PAGE_HEIGHT, wispCount);
    this.journalRoot.add(this.smoke.group);

    this.embers = createEmberSystem(PAGE_WIDTH, PAGE_HEIGHT, qualityTier === 'low' ? 16 : 24);
    this.journalRoot.add(this.embers.points);

    // Load cover photograph (/media/Dear-Anyone.jpg) immediately
    const loader = new THREE.TextureLoader();
    loader.load(
      '/media/Dear-Anyone.jpg',
      (tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
        this.coverTexture = tex;
        this.coverMat.uniforms.uPageTex.value = tex;
        this.needsRender = true;
        this.renderNow();
      },
      undefined,
      () => {
        // Silent graceful fallback to paper texture if cover photo fails offline
        this.needsRender = true;
      },
    );

    // Pointer parallax handlers
    this.boundPointerMove = (e: PointerEvent) => {
      const rect = this.container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.pointerTargetX = THREE.MathUtils.clamp(nx, -1, 1);
      this.pointerTargetY = THREE.MathUtils.clamp(ny, -1, 1);
      this.needsRender = true;
    };
    this.boundPointerLeave = () => {
      this.pointerTargetX = 0;
      this.pointerTargetY = 0;
      this.needsRender = true;
    };
    this.container.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    this.container.addEventListener('pointerleave', this.boundPointerLeave, { passive: true });

    // WebGL context loss/restore lifecycle
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.onContextLost?.();
    };
    this.boundContextRestored = () => {
      this.needsRender = true;
      this.onContextRestored?.();
      this.renderNow();
    };
    canvas.addEventListener('webglcontextlost', this.boundContextLost);
    canvas.addEventListener('webglcontextrestored', this.boundContextRestored);

    this.resize(container.clientWidth || 1280, container.clientHeight || 720);
    this.renderNow();
  }

  public getQualityTier(): QualityTier {
    return this.qualityTier;
  }

  public getRenderCount(): number {
    return this.renderCount;
  }

  public getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public setBindingTextures(albedoCanvas: HTMLCanvasElement, bumpCanvas?: HTMLCanvasElement): void {
    this.binding.setTextures(albedoCanvas, bumpCanvas);
    this.needsRender = true;
  }

  public setActivePageTextures(
    colorTex: THREE.Texture,
    protectTex: THREE.Texture,
    burnSeed: number,
  ): void {
    if (this.activeColorTex !== colorTex) {
      this.activeColorTex = colorTex;
      this.activePageMat.uniforms.uPageTex.value = colorTex;
      this.needsRender = true;
    }
    if (this.activeProtectTex !== protectTex) {
      this.activeProtectTex = protectTex;
      this.activePageMat.uniforms.uProtectTex.value = protectTex;
      this.underPageMat.uniforms.uProtectTex.value = protectTex;
      this.needsRender = true;
    }
    if (this.lastBurnSeed !== burnSeed) {
      this.lastBurnSeed = burnSeed;
      this.activePageMat.uniforms.uBurnSeed.value = burnSeed;
      this.underPageMat.uniforms.uBurnSeed.value = burnSeed;
      this.needsRender = true;
    }
  }

  public setUnderPageTexture(underTex: THREE.Texture): void {
    if (this.underColorTex !== underTex) {
      this.underColorTex = underTex;
      this.underPageMat.uniforms.uUnderTex.value = underTex;
      this.needsRender = true;
    }
  }

  public setTurtleUv(u: number, v: number): void {
    this.turtle.setUv(u, v);
    this.activePageMat.uniforms.uTurtlePos.value.set(u, v);
    this.needsRender = true;
  }

  public triggerCoverTransition(direction: 'open' | 'close', immediate = false): void {
    const target = direction === 'open' ? 1 : 0;
    this.coverTurnTarget = target;
    if (immediate) {
      this.coverTurnProgress = target;
      this.applyCoverState();
    }
    this.needsRender = true;
  }

  private applyCoverState(): void {
    const p = THREE.MathUtils.clamp(this.coverTurnProgress, 0, 1);
    const eased = p * p * (3 - 2 * p);
    this.coverMat.uniforms.uTurnProgress.value = eased;
    // Slight feather right as the cover swings past the left viewport border
    this.coverMat.uniforms.uCoverEdgeFade.value = THREE.MathUtils.smoothstep(p, 0.82, 1.0);
    this.coverMesh.visible = p < 0.999;

    // Reveal the sculpted stitched linen spine seamlessly once cover begins lifting
    // so there is zero double spine when Dear-Anyone.jpg is flat on screen.
    this.binding.group.visible = p > 0.008;
    const spineSlide = THREE.MathUtils.smoothstep(p, 0.01, 0.35);
    this.binding.group.position.x = (1 - spineSlide) * -0.14;
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.isMobileViewport = w < 680;

    const maxDpr = this.isMobileViewport ? 1.75 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    // Auto-shift turtle slightly rightward/lower on narrow portrait mobile so it stays clear of lyrics
    if (this.isMobileViewport && h > w * 1.2) {
      this.setTurtleUv(0.60, 0.19);
    } else {
      this.setTurtleUv(0.56, 0.25);
    }

    this.updateCameraBase(0, 0, 0, 0);
    this.needsRender = true;
  }

  private updateCameraBase(
    offsetX: number,
    offsetY: number,
    offsetZ: number,
    rotZOffset: number,
  ): void {
    const aspect = this.viewportWidth / Math.max(1, this.viewportHeight);
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const tanHalf = Math.tan(fovRad * 0.5);

    // Compute clean framing distance so journal fills the viewport richly on both
    // desktop widescreen (16:9 / 16:10) and portrait mobile (390x844) without clipping.
    const distForWidth = (PAGE_WIDTH * 1.07) / (2 * tanHalf * Math.max(aspect, 0.35));
    const distForHeight = (PAGE_HEIGHT * 0.99) / (2 * tanHalf);

    let baseDist: number;
    let centerOffsetX = -0.06;
    if (aspect < 1.0) {
      // Portrait phone: fit full width with generous breathing room
      baseDist = Math.max(distForWidth * 1.02, 7.6);
      centerOffsetX = -0.08;
    } else if (aspect < 1.25) {
      // Square-ish tablet or reference 1:1 capture
      baseDist = Math.max(distForHeight * 0.90, distForWidth * 0.92);
      centerOffsetX = -0.04;
    } else if (aspect > 1.85) {
      // Short wide mobile landscape (e.g. 844x390): show full heading & bottom lines above controls
      baseDist = Math.max(distForHeight * 1.12, 6.75);
      centerOffsetX = -0.04;
    } else {
      // Landscape desktop: intimate macro framing filling viewport height richly
      baseDist = Math.max(distForHeight * 0.86, 5.45);
      centerOffsetX = -0.06;
    }

    this.camera.position.set(
      centerOffsetX + offsetX,
      offsetY,
      baseDist + offsetZ,
    );
    this.camera.lookAt(centerOffsetX * 0.6 + offsetX * 0.35, offsetY * 0.35, -0.05);
    this.journalRoot.rotation.z = -0.022 + rotZOffset;
  }

  public update(
    cueState: CueState,
    audioEnergy: number,
    dt: number,
    timeSec: number,
    reducedMotion: boolean,
  ): void {
    if (this.disposed) return;

    const safeDt = Math.min(Math.max(dt, 0), 0.1);

    // Adaptive FPS guard (only during active animation, ignores long background tabs)
    if (dt > 0.004 && dt < 0.25 && this.qualityTier !== 'low') {
      if (dt > 0.038) {
        this.slowFrameCount++;
        if (this.slowFrameCount > 60) {
          this.qualityTier = this.qualityTier === 'high' ? 'medium' : 'low';
          this.activePageMat.uniforms.uQualityTier.value = TIER_TO_FLOAT[this.qualityTier];
          this.slowFrameCount = 0;
          this.needsRender = true;
        }
      } else {
        this.slowFrameCount = Math.max(0, this.slowFrameCount - 1);
      }
    }

    // 1. Advance cover-to-page transition curl
    let animating = false;
    if (Math.abs(this.coverTurnProgress - this.coverTurnTarget) > 0.0005) {
      const step = (reducedMotion ? 10 : this.coverTurnSpeed) * safeDt;
      if (this.coverTurnProgress < this.coverTurnTarget) {
        this.coverTurnProgress = Math.min(this.coverTurnTarget, this.coverTurnProgress + step);
      } else {
        this.coverTurnProgress = Math.max(this.coverTurnTarget, this.coverTurnProgress - step);
      }
      this.applyCoverState();
      animating = true;
    } else if (this.coverTurnProgress !== this.coverTurnTarget) {
      this.coverTurnProgress = this.coverTurnTarget;
      this.applyCoverState();
    }

    // 2. Ease subtle pointer parallax (disabled cleanly under Reduced Motion)
    const tx = reducedMotion ? 0 : this.pointerTargetX;
    const ty = reducedMotion ? 0 : this.pointerTargetY;
    const pDelta = Math.abs(tx - this.pointerX) + Math.abs(ty - this.pointerY);
    if (pDelta > 0.0008) {
      const ease = 1 - Math.exp(-safeDt * 5.2);
      this.pointerX += (tx - this.pointerX) * ease;
      this.pointerY += (ty - this.pointerY) * ease;
      animating = true;
    } else {
      this.pointerX = tx;
      this.pointerY = ty;
    }

    // 3. Apply restrained camera framing + parallax
    const camScale = reducedMotion ? 0.0 : 1.0;
    const ct = cueState.cameraTarget;
    const parX = this.pointerX * 0.095 * camScale;
    const parY = -this.pointerY * 0.075 * camScale;
    this.updateCameraBase(
      ct.x * 0.28 + parX,
      ct.y * 0.22 + parY,
      THREE.MathUtils.clamp(ct.z * 0.18, -0.35, 0.45),
      ct.rotZ * 0.28 * camScale,
    );

    // 4. Sync active shader uniforms
    const scaledAudio = THREE.MathUtils.clamp(audioEnergy * cueState.audioReactivityScale, 0, 1);
    const activeU = this.activePageMat.uniforms;
    const underU = this.underPageMat.uniforms;

    const beamAngle = cueState.lightShaftAngle;
    const sunRad = Math.abs(beamAngle) < 0.25 ? 0.62 : Math.abs(beamAngle);
    const lightDirX = -Math.cos(sunRad);
    const lightDirY = -Math.sin(sunRad);

    const effEmber = reducedMotion ? cueState.emberIntensity * 0.5 : cueState.emberIntensity;
    const effSmoke = reducedMotion ? 0 : cueState.smokeIntensity;

    activeU.uBurn.value = cueState.burnAmount;
    activeU.uEdgeBurn.value = cueState.edgeBurnAmount;
    activeU.uEmberIntensity.value = effEmber;
    activeU.uTime.value = reducedMotion ? 0 : timeSec;
    activeU.uTurnProgress.value = reducedMotion ? (cueState.pageTurnProgress > 0.5 ? 1 : 0) : cueState.pageTurnProgress;
    activeU.uLightShaftAngle.value = beamAngle;
    activeU.uLightShaftWarmth.value = cueState.lightShaftWarmth;
    activeU.uAmbientCoolness.value = cueState.ambientCoolness;
    activeU.uCoverAlignBlend.value = cueState.coverAlignBlend;
    activeU.uTwinFlameWarmth.value = cueState.twinFlameWarmth;
    activeU.uAudioEnergy.value = scaledAudio;
    activeU.uTurtleVis.value = cueState.turtleVisibility;
    activeU.uTurtleGlow.value = cueState.turtleGlow;
    activeU.uSplitLineAlpha.value = cueState.splitScreenLineAlpha;
    activeU.uLightDir.value.set(lightDirX, lightDirY);

    underU.uBurn.value = cueState.burnAmount;
    underU.uEdgeBurn.value = cueState.edgeBurnAmount;
    underU.uTurnProgress.value = activeU.uTurnProgress.value;
    underU.uLightShaftAngle.value = beamAngle;
    underU.uLightShaftWarmth.value = cueState.lightShaftWarmth;
    underU.uAmbientCoolness.value = cueState.ambientCoolness;
    underU.uCoverAlignBlend.value = cueState.coverAlignBlend;
    underU.uEmberIntensity.value = effEmber;
    underU.uLightDir.value.set(lightDirX, lightDirY);

    // 5. Hide turtle during closed cover pose so it never clips through Dear-Anyone.jpg
    const coverOpenMask = THREE.MathUtils.smoothstep(this.coverTurnProgress, 0.35, 0.85);
    const turtleVis = cueState.turtleVisibility * coverOpenMask;
    activeU.uTurtleVis.value = turtleVis;
    this.turtle.update(turtleVis, cueState.turtleGlow, cueState.twinFlameWarmth);

    // 6. Update smoke wisps & ember flecks (strictly hidden on closed cover or when <= 0.01)
    const fxScale = coverOpenMask;
    this.smoke.update(reducedMotion ? 0 : timeSec, effSmoke * fxScale, cueState.burnAmount, cueState.lightShaftWarmth);
    this.embers.update(
      reducedMotion ? 0 : timeSec,
      effEmber * fxScale,
      cueState.burnAmount,
      this.renderer.getPixelRatio(),
    );

    // Idle render suspension check: render if dirty, transitioning, or live atmospheric FX active
    const liveFxActive =
      !reducedMotion &&
      (effEmber * fxScale > 0.01 ||
        effSmoke * fxScale > 0.01 ||
        turtleVis > 0.01 ||
        scaledAudio > 0.005 ||
        (cueState.pageTurnProgress > 0.001 && cueState.pageTurnProgress < 0.999));

    if (this.needsRender || animating || liveFxActive) {
      this.renderNow();
    }
  }

  public renderNow(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.needsRender = false;
    this.renderCount++;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.container.removeEventListener('pointermove', this.boundPointerMove);
    this.container.removeEventListener('pointerleave', this.boundPointerLeave);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);

    this.activePageMesh.geometry.dispose();
    this.activePageMat.dispose();
    this.underPageMat.dispose();
    this.coverMat.dispose();
    this.coverTexture?.dispose();
    this.fallbackPaperTex.dispose();
    this.fallbackProtectTex.dispose();

    this.binding.dispose();
    this.pageStack.dispose();
    this.desk.dispose();
    this.turtle.dispose();
    this.smoke.dispose();
    this.embers.dispose();
    this.envRT.dispose();

    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
