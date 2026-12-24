import * as THREE from 'three';
import type { CueState, QualityTier } from '../types';
import { PAGE_VERTEX_SHADER } from './shaders/pageVertex.glsl';
import { PAGE_FRAGMENT_SHADER } from './shaders/pageFragment.glsl';
import { UNDER_PAGE_FRAGMENT_SHADER } from './shaders/underPageFragment.glsl';
import { createSmokeSystem, type SmokeSystem } from './shaders/smokeShader';
import { createEmberSystem, type EmberSystem } from './shaders/emberShader';
import { HdrPostComposer } from './shaders/hdrPostPass';
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  createBindingAssembly,
  createPageStackGroup,
  type BindingAssembly,
} from './JournalGeometry';
import { DeskEnvironment } from './DeskEnvironment';
import { DustMotes } from './DustMotes';
import { GlassTurtle } from './GlassTurtle';
import { TurtleCard } from './TurtleCard';

const TIER_TO_FLOAT: Record<QualityTier, number> = {
  low: 0,
  medium: 1,
  high: 2,
  ultra: 3,
};

const TIER_SUBDIVISIONS: Record<QualityTier, number> = {
  ultra: 112,
  high: 96,
  medium: 72,
  low: 56,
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
 * an upper-right warm amber sunlight window patch, soft emerald-lime bounce, and
 * narrow warm rim strip so the translucent green Teeny Turtle & brushed brass pen
 * catch vivid specular glints with zero external HDR fetches.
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
  const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.8, 2.65, 1.38), side: THREE.DoubleSide });
  const sunPatch = new THREE.Mesh(sunGeo, sunMat);
  sunPatch.position.set(5.5, 4.2, 5.2);
  sunPatch.lookAt(0, 0, 0);
  envScene.add(sunPatch);

  // Secondary soft emerald-teal fill card matching the 1:1 green Teeny Turtle
  const greenGeo = new THREE.PlaneGeometry(5.5, 4.0);
  const greenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 1.55, 0.72), side: THREE.DoubleSide });
  const greenPatch = new THREE.Mesh(greenGeo, greenMat);
  greenPatch.position.set(-4.8, -2.5, 4.2);
  greenPatch.lookAt(0, 0, 0);
  envScene.add(greenPatch);

  // Warm narrow rim strip behind the carapace & fountain pen nib
  const rimGeo = new THREE.PlaneGeometry(7.0, 2.0);
  const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.78, 0.74), side: THREE.DoubleSide });
  const rimPatch = new THREE.Mesh(rimGeo, rimMat);
  rimPatch.position.set(1.2, 5.8, -2.4);
  rimPatch.lookAt(0, 0, 0);
  envScene.add(rimPatch);

  const envRT = pmrem.fromScene(envScene, 0.04);

  domeGeo.dispose();
  domeMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  greenGeo.dispose();
  greenMat.dispose();
  rimGeo.dispose();
  rimMat.dispose();
  pmrem.dispose();

  return envRT;
}

function createPageMaterial(
  pageGeoUniforms: {
    pageTex: THREE.Texture;
    protectTex: THREE.Texture;
    isCover: number;
    stackOffsetZ: number;
    qualityTier: QualityTier;
    hdrEnabled: boolean;
  },
  transparent = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: PAGE_VERTEX_SHADER,
    fragmentShader: PAGE_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent,
    uniforms: {
      uPageWidth: { value: PAGE_WIDTH },
      uPageHeight: { value: PAGE_HEIGHT },
      uPageTex: { value: pageGeoUniforms.pageTex },
      uProtectTex: { value: pageGeoUniforms.protectTex },
      uBurn: { value: 0 },
      uEdgeBurn: { value: 0 },
      uBurnSeed: { value: 1.0 },
      uEmberIntensity: { value: 0 },
      uTime: { value: 0 },
      uTurnProgress: { value: 0 },
      uIncomingTurnShadow: { value: 0 },
      uIsUnderSheet: { value: 0.0 },
      uIsCover: { value: pageGeoUniforms.isCover },
      uCoverEdgeFade: { value: 0.0 },
      uStackOffsetZ: { value: pageGeoUniforms.stackOffsetZ },
      uLightShaftAngle: { value: -0.58 },
      uLightShaftWarmth: { value: 0.85 },
      uAmbientCoolness: { value: 0.3 },
      uCoverAlignBlend: { value: pageGeoUniforms.isCover > 0.5 ? 1.0 : 0.0 },
      uTwinFlameWarmth: { value: 0.0 },
      uAudioEnergy: { value: 0.0 },
      uTurtleVis: { value: 0.0 },
      uTurtleLift: { value: 0.0 },
      uTurtleGlow: { value: 0.0 },
      uTurtlePos: { value: new THREE.Vector2(0.56, 0.26) },
      uLightDir: { value: new THREE.Vector2(-0.74, -0.67) },
      uSplitLineAlpha: { value: 0.0 },
      uHdrPipeline: { value: pageGeoUniforms.hdrEnabled ? 1.0 : 0.0 },
      uQualityTier: { value: TIER_TO_FLOAT[pageGeoUniforms.qualityTier] },
    },
  });
}

export class JournalScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly journalRoot: THREE.Group;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly hdrComposer: HdrPostComposer | null = null;
  private useHdrPipeline = false;

  private readonly isHdrDisplay: boolean;
  private readonly isP3Display: boolean;
  private activeColorGamut = 'srgb';

  private readonly fallbackPaperTex: THREE.DataTexture;
  private readonly fallbackProtectTex: THREE.DataTexture;

  // Zero-pop 3-sheet stack + cover sheet
  private readonly pageGeo: THREE.PlaneGeometry;
  private readonly underPageMesh: THREE.Mesh;
  private readonly underPageMat: THREE.ShaderMaterial;
  private readonly activePageMesh: THREE.Mesh;
  private readonly activePageMat: THREE.ShaderMaterial;
  private readonly turningOutMesh: THREE.Mesh;
  private readonly turningOutMat: THREE.ShaderMaterial;
  private readonly coverMesh: THREE.Mesh;
  private readonly coverMat: THREE.ShaderMaterial;
  private coverTexture: THREE.Texture | null = null;
  private coverLoaded = false;

  private readonly deskEnv: DeskEnvironment;
  private readonly dustMotes: DustMotes;
  private readonly binding: BindingAssembly;
  private readonly pageStack: { group: THREE.Group; dispose: () => void };
  private readonly turtle: GlassTurtle;
  private readonly turtleCard: TurtleCard;
  private readonly smoke: SmokeSystem;
  private readonly embers: EmberSystem;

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
  private outgoingColorTex: THREE.Texture | null = null;
  private outgoingProtectTex: THREE.Texture | null = null;

  private lastTimeSec = 0;
  private lastBloomStrength = 0.42;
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

    // Detect HDR & Display-P3 capabilities safely
    this.isHdrDisplay =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(dynamic-range: high)').matches;
    this.isP3Display =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(color-gamut: p3)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    if (this.isP3Display) {
      try {
        const gl = this.renderer.getContext() as WebGL2RenderingContext & {
          drawingBufferColorSpace?: string;
        };
        if ('drawingBufferColorSpace' in gl) {
          gl.drawingBufferColorSpace = 'display-p3';
          this.activeColorGamut = 'display-p3';
        }
      } catch {
        this.activeColorGamut = 'srgb';
      }
    }

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#091316');

    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.2, 48);
    this.camera.position.set(0.0, 0.0, 6.2);

    this.envRT = buildProceduralEnvMap(this.renderer);
    this.scene.environment = this.envRT.texture;

    // Physical lighting matching the warm-amber-vs-midnight-petrol EP kit series
    const hemi = new THREE.HemisphereLight('#2c5864', '#0b0e10', 0.95);
    this.scene.add(hemi);

    const sunKey = new THREE.DirectionalLight('#ffd48c', 2.55);
    sunKey.position.set(3.8, 3.0, 3.6);
    this.scene.add(sunKey);

    const tealRim = new THREE.DirectionalLight('#208c99', 0.82);
    tealRim.position.set(-2.9, -1.6, 2.2);
    this.scene.add(tealRim);

    // Journal root group with subtle organic angle matching the photographs
    this.journalRoot = new THREE.Group();
    this.journalRoot.name = 'journal-root';
    this.journalRoot.rotation.z = -0.022;
    this.scene.add(this.journalRoot);

    this.fallbackPaperTex = createSolidTexture(216, 198, 164, 255);
    this.fallbackProtectTex = createSolidTexture(0, 0, 0, 255);

    // Determine initial viewport sizing before allocating HDR post targets
    const initW = Math.max(1, Math.round(container.clientWidth || 1280));
    const initH = Math.max(1, Math.round(container.clientHeight || 720));
    this.viewportWidth = initW;
    this.viewportHeight = initH;
    this.isMobileViewport = initW < 680;
    const initDpr = this.computeDpr(initW, initH);
    this.renderer.setPixelRatio(initDpr);
    this.renderer.setSize(initW, initH, false);

    // Activate HDR Post-Processing pipeline on ultra/high/medium with clean FBO fallback
    if (this.qualityTier !== 'low') {
      const composer = new HdrPostComposer(
        this.renderer,
        Math.round(initW * initDpr),
        Math.round(initH * initDpr),
        this.qualityTier,
      );
      if (composer.isAvailable) {
        this.hdrComposer = composer;
        this.useHdrPipeline = true;
      } else {
        composer.dispose();
        this.useHdrPipeline = false;
      }
    }

    // 1. Oiled-walnut desk environment (28x20) + fountain pen + yellow highlighter
    this.deskEnv = new DeskEnvironment();
    this.deskEnv.setHdrPipeline(this.useHdrPipeline);
    this.journalRoot.add(this.deskEnv.group);

    // 2. Stepped cream stacked paper rims giving book thickness
    this.pageStack = createPageStackGroup();
    this.journalRoot.add(this.pageStack.group);

    // 3. Woven petrol-teal cloth left spine + kettle-stitch flax twine knots
    this.binding = createBindingAssembly();
    this.binding.group.visible = false; // hidden while Dear-Anyone.jpg cover is flat so there's zero double spine
    this.journalRoot.add(this.binding.group);

    // 4. Shared subdivided page geometry (112x112 on ultra, 96 high, 72 med, 56 low)
    const segs = TIER_SUBDIVISIONS[qualityTier];
    this.pageGeo = new THREE.PlaneGeometry(PAGE_WIDTH, PAGE_HEIGHT, segs, segs);

    // 5. Real under-sheet N+1 beneath active page (shows through burnt cutouts)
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
        uIncomingTurnShadow: { value: 0 },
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
        uTime: { value: 0.0 },
        uHdrPipeline: { value: this.useHdrPipeline ? 1.0 : 0.0 },
        uLightDir: { value: new THREE.Vector2(-0.74, -0.67) },
      },
    });
    this.underPageMesh = new THREE.Mesh(this.pageGeo, this.underPageMat);
    this.underPageMesh.name = 'journal-under-page';
    this.underPageMesh.renderOrder = 2;
    this.journalRoot.add(this.underPageMesh);

    // 6. Active lyrical journal page N (ALWAYS rock-solid seated underneath turningOutMesh)
    this.activePageMat = createPageMaterial({
      pageTex: this.fallbackPaperTex,
      protectTex: this.fallbackProtectTex,
      isCover: 0.0,
      stackOffsetZ: 0.0,
      qualityTier,
      hdrEnabled: this.useHdrPipeline,
    });
    this.activePageMesh = new THREE.Mesh(this.pageGeo, this.activePageMat);
    this.activePageMesh.name = 'journal-active-page';
    this.activePageMesh.renderOrder = 4;
    this.journalRoot.add(this.activePageMesh);

    // 7. Dedicated outgoing sheet N-1 curling cleanly 0 -> 1 off activePageMesh
    this.turningOutMat = createPageMaterial({
      pageTex: this.fallbackPaperTex,
      protectTex: this.fallbackProtectTex,
      isCover: 0.0,
      stackOffsetZ: 0.016,
      qualityTier,
      hdrEnabled: this.useHdrPipeline,
    });
    this.turningOutMesh = new THREE.Mesh(this.pageGeo, this.turningOutMat);
    this.turningOutMesh.name = 'journal-turning-out-page';
    this.turningOutMesh.renderOrder = 6;
    this.turningOutMesh.visible = false;
    this.journalRoot.add(this.turningOutMesh);

    // 8. Dedicated cover sheet displaying Dear-Anyone.jpg (lives directly on sunlit walnut desk)
    this.coverMat = createPageMaterial(
      {
        pageTex: this.fallbackPaperTex,
        protectTex: this.fallbackProtectTex,
        isCover: 1.0,
        stackOffsetZ: 0.026,
        qualityTier,
        hdrEnabled: this.useHdrPipeline,
      },
      true,
    );
    this.coverMat.uniforms.uBurnSeed.value = 0.5;
    this.coverMat.uniforms.uAmbientCoolness.value = 0.0;
    this.coverMesh = new THREE.Mesh(this.pageGeo, this.coverMat);
    this.coverMesh.name = 'journal-cover-sheet';
    this.coverMesh.renderOrder = 8;
    this.coverMesh.visible = false; // reveal cleanly once coverTexture loads (zero blank flash)
    this.journalRoot.add(this.coverMesh);

    // 9. Sculpted 1:1 translucent green-and-gold Teeny Turtle charm
    this.turtle = new GlassTurtle(qualityTier);
    this.turtle.group.renderOrder = 7;
    this.journalRoot.add(this.turtle.group);

    // 10. 1:1 "YOU'RE TURTLEY AWESOME" keepsake card resting on the right walnut desk
    this.turtleCard = new TurtleCard();
    this.turtleCard.group.renderOrder = 1;
    this.journalRoot.add(this.turtleCard.group);

    // 11. Floating golden dust motes in the diagonal warm amber sunlight shaft
    this.dustMotes = new DustMotes(qualityTier);
    this.dustMotes.setPixelRatio(initDpr);
    this.dustMotes.setHdrPipeline(this.useHdrPipeline);
    this.journalRoot.add(this.dustMotes.points);

    // 12. Sparse curling smoke wisps + HDR incandescent ember flecks
    const wispCount = qualityTier === 'low' ? 6 : 8;
    this.smoke = createSmokeSystem(PAGE_WIDTH, PAGE_HEIGHT, wispCount);
    this.smoke.setHdrPipeline(this.useHdrPipeline);
    this.journalRoot.add(this.smoke.group);

    const emberCount = qualityTier === 'ultra' ? 32 : qualityTier === 'low' ? 16 : 24;
    this.embers = createEmberSystem(PAGE_WIDTH, PAGE_HEIGHT, emberCount);
    this.embers.setHdrPipeline(this.useHdrPipeline);
    this.journalRoot.add(this.embers.points);

    // Load cover photograph (/media/Dear-Anyone.jpg) immediately with zero flash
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
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.coverTexture = tex;
        this.coverLoaded = true;
        this.coverMat.uniforms.uPageTex.value = tex;
        this.applyCoverState();
        this.needsRender = true;
        this.renderNow();
      },
      undefined,
      () => {
        // Silent graceful fallback to paper texture if cover photo fails offline
        this.coverLoaded = true;
        this.applyCoverState();
        this.needsRender = true;
        this.renderNow();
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

    this.resize(initW, initH);
    this.renderNow();
  }

  private computeDpr(w: number, h: number): number {
    const rawDpr = window.devicePixelRatio || 1;
    const isMobile = w < 680;
    if (isMobile) return Math.min(rawDpr, 1.75);
    // Allow full 2.0 DPR on ultra even on 2560x1440 (5120x2880 backing!)
    if (this.qualityTier === 'ultra') return Math.min(rawDpr, 2.0);
    if (w >= 2400 || h >= 1400) return Math.min(rawDpr, 1.75);
    return Math.min(rawDpr, 2.0);
  }

  private syncHdrPipelineFlag(enabled: boolean): void {
    const v = enabled ? 1.0 : 0.0;
    this.activePageMat.uniforms.uHdrPipeline.value = v;
    this.turningOutMat.uniforms.uHdrPipeline.value = v;
    this.underPageMat.uniforms.uHdrPipeline.value = v;
    this.coverMat.uniforms.uHdrPipeline.value = v;
    this.deskEnv.setHdrPipeline(enabled);
    this.dustMotes.setHdrPipeline(enabled);
    this.smoke.setHdrPipeline(enabled);
    this.embers.setHdrPipeline(enabled);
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

  public getDisplayInfo(): {
    isHdr: boolean;
    colorGamut: string;
    renderWidth: number;
    renderHeight: number;
  } {
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    return {
      isHdr: this.isHdrDisplay && this.useHdrPipeline,
      colorGamut: this.activeColorGamut,
      renderWidth: Math.round(size.x),
      renderHeight: Math.round(size.y),
    };
  }

  public isTurtleCardVisible(): boolean {
    return this.turtleCard.group.visible;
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

  public setOutgoingPageState(
    colorTex: THREE.Texture | null,
    protectTex: THREE.Texture | null,
    burnSeed: number,
    burnAmount: number,
    edgeBurnAmount: number,
  ): void {
    const u = this.turningOutMat.uniforms;
    if (colorTex !== this.outgoingColorTex) {
      this.outgoingColorTex = colorTex;
      u.uPageTex.value = colorTex ?? this.fallbackPaperTex;
      this.needsRender = true;
    }
    if (protectTex !== this.outgoingProtectTex) {
      this.outgoingProtectTex = protectTex;
      u.uProtectTex.value = protectTex ?? this.fallbackProtectTex;
      this.needsRender = true;
    }
    if (u.uBurnSeed.value !== burnSeed) {
      u.uBurnSeed.value = burnSeed;
      this.needsRender = true;
    }
    if (u.uBurn.value !== burnAmount) {
      u.uBurn.value = burnAmount;
      this.needsRender = true;
    }
    if (u.uEdgeBurn.value !== edgeBurnAmount) {
      u.uEdgeBurn.value = edgeBurnAmount;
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
    this.coverMesh.visible = this.coverLoaded && p < 0.999;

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

    const dpr = this.computeDpr(w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    this.hdrComposer?.resize(Math.round(w * dpr), Math.round(h * dpr));
    this.dustMotes.setPixelRatio(dpr);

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

    const distForWidth = (PAGE_WIDTH * 1.07) / (2 * tanHalf * Math.max(aspect, 0.35));
    const distForHeight = (PAGE_HEIGHT * 0.99) / (2 * tanHalf);

    let baseDist: number;
    let centerOffsetX = -0.06;
    if (aspect < 1.0) {
      // Mobile portrait: clean full-width framing with generous margin above 3-row controls
      baseDist = Math.max(distForWidth * 1.04, 7.8);
      centerOffsetX = -0.08;
    } else if (aspect < 1.25) {
      // Square-ish tablet or reference 1:1 capture
      baseDist = Math.max(distForHeight * 0.92, distForWidth * 0.94);
      centerOffsetX = -0.04;
    } else if (aspect > 1.85 && this.viewportHeight < 520) {
      // Mobile landscape: pull back so heading AND last lyric line sit clear of edges & bottom bar
      baseDist = Math.max(distForHeight * 1.18, 7.45);
      centerOffsetX = -0.02;
    } else if (this.viewportWidth >= 1920 || aspect >= 1.7) {
      // 4K/5K widescreen: slightly wider balanced framing showing journal + right walnut desk keepsake card
      baseDist = Math.max(distForHeight * 1.02, 6.45);
      centerOffsetX = 0.28;
    } else {
      // Desktop (1440x900): rich cinematic macro framing showing journal + walnut desk margins + brass pen hint
      baseDist = Math.max(distForHeight * 0.94, 5.95);
      centerOffsetX = 0.06;
    }

    this.camera.position.set(
      centerOffsetX + offsetX,
      offsetY,
      baseDist + offsetZ,
    );
    this.camera.lookAt(centerOffsetX * 0.72 + offsetX * 0.35, offsetY * 0.35, -0.08);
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
    const effTime = reducedMotion ? 0 : timeSec;
    this.lastTimeSec = effTime;

    // Adaptive FPS guard (only during active animation, ignores long background tabs)
    if (dt > 0.004 && dt < 0.25 && this.qualityTier !== 'low') {
      if (dt > 0.042) {
        this.slowFrameCount++;
        if (this.slowFrameCount > 65) {
          const nextTier: QualityTier =
            this.qualityTier === 'ultra'
              ? 'high'
              : this.qualityTier === 'high'
                ? 'medium'
                : 'low';
          this.qualityTier = nextTier;
          const tierVal = TIER_TO_FLOAT[nextTier];
          this.activePageMat.uniforms.uQualityTier.value = tierVal;
          this.turningOutMat.uniforms.uQualityTier.value = tierVal;
          this.coverMat.uniforms.uQualityTier.value = tierVal;
          if (nextTier === 'low') {
            this.useHdrPipeline = false;
            this.syncHdrPipelineFlag(false);
          } else {
            this.hdrComposer?.setQualityTier(nextTier);
          }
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

    // 4. Sync lighting & shader uniforms across 3-sheet stack + desk environment
    const scaledAudio = THREE.MathUtils.clamp(audioEnergy * cueState.audioReactivityScale, 0, 1);
    const activeU = this.activePageMat.uniforms;
    const outU = this.turningOutMat.uniforms;
    const underU = this.underPageMat.uniforms;

    const beamAngle = cueState.lightShaftAngle;
    const sunRad = Math.abs(beamAngle) < 0.25 ? 0.62 : Math.abs(beamAngle);
    const lightDirX = -Math.cos(sunRad);
    const lightDirY = -Math.sin(sunRad);

    const effEmber = reducedMotion ? cueState.emberIntensity * 0.5 : cueState.emberIntensity;
    const effSmoke = reducedMotion ? 0 : cueState.smokeIntensity;

    // Outgoing turn sheet (zero-pop curl off the rock-solid seated active page)
    const hasOutgoing =
      cueState.outgoingPageIndex !== null &&
      this.outgoingColorTex !== null &&
      cueState.pageTurnOutProgress < 0.999;
    const turnOutProg = hasOutgoing
      ? reducedMotion
        ? cueState.pageTurnOutProgress > 0.5
          ? 1
          : 0
        : THREE.MathUtils.clamp(cueState.pageTurnOutProgress, 0, 1)
      : 0;

    this.turningOutMesh.visible = hasOutgoing && turnOutProg < 0.999;

    // Active sheet ALWAYS sits rock-solid flat (uTurnProgress = 0)
    activeU.uBurn.value = cueState.burnAmount;
    activeU.uEdgeBurn.value = cueState.edgeBurnAmount;
    activeU.uEmberIntensity.value = effEmber;
    activeU.uTime.value = effTime;
    activeU.uTurnProgress.value = 0.0;
    activeU.uIncomingTurnShadow.value = turnOutProg;
    activeU.uLightShaftAngle.value = beamAngle;
    activeU.uLightShaftWarmth.value = cueState.lightShaftWarmth;
    activeU.uAmbientCoolness.value = cueState.ambientCoolness;
    activeU.uCoverAlignBlend.value = cueState.coverAlignBlend;
    activeU.uTwinFlameWarmth.value = cueState.twinFlameWarmth;
    activeU.uAudioEnergy.value = scaledAudio;
    activeU.uTurtleGlow.value = cueState.turtleGlow;
    activeU.uTurtleLift.value = cueState.turtleLift;
    activeU.uSplitLineAlpha.value = cueState.splitScreenLineAlpha;
    activeU.uLightDir.value.set(lightDirX, lightDirY);

    // Turning-out sheet N-1 curling gracefully away to the left
    outU.uTurnProgress.value = turnOutProg;
    outU.uIncomingTurnShadow.value = 0.0;
    outU.uTime.value = effTime;
    outU.uLightShaftAngle.value = beamAngle;
    outU.uLightShaftWarmth.value = cueState.lightShaftWarmth;
    outU.uAmbientCoolness.value = cueState.ambientCoolness;
    outU.uCoverAlignBlend.value = cueState.coverAlignBlend;
    outU.uTwinFlameWarmth.value = cueState.twinFlameWarmth;
    outU.uAudioEnergy.value = scaledAudio;
    outU.uEmberIntensity.value = effEmber * 0.65 * (1 - turnOutProg);
    outU.uLightDir.value.set(lightDirX, lightDirY);
    outU.uTurtleVis.value = 0.0;

    // Under-sheet N+1 visible beneath active page's burnt cutouts
    underU.uBurn.value = cueState.burnAmount;
    underU.uEdgeBurn.value = cueState.edgeBurnAmount;
    underU.uTurnProgress.value = 0.0;
    underU.uIncomingTurnShadow.value = turnOutProg;
    underU.uLightShaftAngle.value = beamAngle;
    underU.uLightShaftWarmth.value = cueState.lightShaftWarmth;
    underU.uAmbientCoolness.value = cueState.ambientCoolness;
    underU.uCoverAlignBlend.value = cueState.coverAlignBlend;
    underU.uEmberIntensity.value = effEmber;
    underU.uTime.value = effTime;
    underU.uLightDir.value.set(lightDirX, lightDirY);

    // Desk environment matches journal's diagonal sunbeam & mood
    this.deskEnv.update(
      beamAngle,
      cueState.lightShaftWarmth,
      cueState.ambientCoolness,
      effTime,
    );

    // 5. Update 1:1 green Teeny Turtle & keep its contact shadow/caustics synced to pos offset
    const coverOpenMask = THREE.MathUtils.smoothstep(this.coverTurnProgress, 0.35, 0.85);
    const turtleVis = cueState.turtleVisibility * coverOpenMask;
    activeU.uTurtleVis.value = turtleVis;

    const baseU = this.isMobileViewport && this.viewportHeight > this.viewportWidth * 1.2 ? 0.60 : 0.56;
    const baseV = this.isMobileViewport && this.viewportHeight > this.viewportWidth * 1.2 ? 0.19 : 0.25;
    activeU.uTurtlePos.value.set(
      baseU + cueState.turtlePosOffset.du,
      baseV + cueState.turtlePosOffset.dv,
    );

    this.turtle.update(
      turtleVis,
      cueState.turtleLift,
      cueState.turtleGlow,
      cueState.twinFlameWarmth,
      cueState.turtlePosOffset,
      effTime,
    );

    // 6. Update 1:1 "YOU'RE TURTLEY AWESOME" keepsake card resting on right walnut desk
    const cardVis = cueState.turtleCardVisibility * coverOpenMask;
    this.turtleCard.update(cardVis, cueState.lightShaftWarmth);

    // 7. Update floating dust motes, smoke wisps & HDR ember flecks
    const fxScale = coverOpenMask;
    const effDust = reducedMotion ? 0 : cueState.dustIntensity;
    this.dustMotes.update(
      effTime,
      effDust * (0.55 + 0.45 * fxScale), // subtle atmospheric specks even over cover sunbeam
      cueState.lightShaftWarmth,
      this.qualityTier,
      reducedMotion,
      beamAngle,
    );
    this.smoke.update(effTime, effSmoke * fxScale, cueState.burnAmount, cueState.lightShaftWarmth);
    this.embers.update(
      effTime,
      effEmber * fxScale,
      cueState.burnAmount,
      this.renderer.getPixelRatio(),
    );

    // Subtle bloom intensity pulse tied to active embers (never blooms dark ink or lyrics)
    this.lastBloomStrength = 0.34 + effEmber * 0.24 + turtleVis * 0.06;

    // Idle render suspension check: wake whenever any living atmospheric FX or turn is active
    const liveFxActive =
      !reducedMotion &&
      (effEmber * fxScale > 0.01 ||
        effSmoke * fxScale > 0.01 ||
        effDust > 0.01 ||
        turtleVis > 0.01 ||
        cueState.turtleLift > 0.005 ||
        scaledAudio > 0.005 ||
        (hasOutgoing && turnOutProg > 0.001 && turnOutProg < 0.999));

    if (this.needsRender || animating || liveFxActive) {
      this.renderNow();
    }
  }

  public renderNow(): void {
    if (this.disposed) return;
    if (this.useHdrPipeline && this.hdrComposer) {
      this.hdrComposer.render(this.scene, this.camera, this.lastTimeSec, this.lastBloomStrength);
    } else {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.render(this.scene, this.camera);
    }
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

    this.hdrComposer?.dispose();
    this.pageGeo.dispose();
    this.activePageMat.dispose();
    this.turningOutMat.dispose();
    this.underPageMat.dispose();
    this.coverMat.dispose();
    this.coverTexture?.dispose();
    this.fallbackPaperTex.dispose();
    this.fallbackProtectTex.dispose();

    this.deskEnv.dispose();
    this.dustMotes.dispose();
    this.binding.dispose();
    this.pageStack.dispose();
    this.turtle.dispose();
    this.turtleCard.dispose();
    this.smoke.dispose();
    this.embers.dispose();
    this.envRT.dispose();

    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
