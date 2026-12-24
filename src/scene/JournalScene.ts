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
import coverPreviewUrl from './cover-preview.webp?inline';
import { EP_COVER_URL } from '../data/tracks';
import { cameraBeat } from '../director/CameraBeats';
import { makeCover } from './ClothCover';
import { makeTurnedLeaves } from './TurnedLeaves';
import { Marker } from '../canvas/Highlighter';
import { frameJournal, type Insets } from './Framing';
import { DeskEnvironment } from './DeskEnvironment';
import { DustMotes } from './DustMotes';
import { GlassTurtle } from './GlassTurtle';
import { TurtleCard, CARD_SIZE } from './TurtleCard';
import { KeepsakeStudy, type StudyView } from './KeepsakeStudy';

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
    stackOffsetZ: number;
    qualityTier: QualityTier;
    hdrEnabled: boolean;
  },
  transparent = false,
  marker = new Marker(),
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: PAGE_VERTEX_SHADER,
    fragmentShader: PAGE_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent,
    uniforms: {
      ...marker.uniforms,
      uHeightScale: { value: 1.0 },
      uSettle: { value: 0.0 },
      uPageWidth: { value: PAGE_WIDTH },
      uPageHeight: { value: PAGE_HEIGHT },
      uPageTex: { value: pageGeoUniforms.pageTex },
      uBlankTex: { value: pageGeoUniforms.pageTex },
      uStrokeTime: { value: pageGeoUniforms.protectTex },
      uImpression: { value: pageGeoUniforms.protectTex },
      uPressure: { value: 0 },
      uTitleArt: { value: pageGeoUniforms.pageTex },
      uPlate: { value: new THREE.Vector2() },
      uPreviousMask: { value: pageGeoUniforms.protectTex },
      uPreviousBurn: { value: new THREE.Vector4(0,0,0,0) },
      uReply: { value: 0 },
      uProtectTex: { value: pageGeoUniforms.protectTex },
      uBurn: { value: 0 },
      uEdgeBurn: { value: 0 },
      uBurnSeed: { value: 1.0 },
      uEmberIntensity: { value: 0 },
      uTime: { value: 0 },
      uTurnProgress: { value: 0 },
      uIncomingTurnShadow: { value: 0 },
      uIsUnderSheet: { value: 0.0 },
      uLeafDepth: { value: 0 },
      uStackOffsetZ: { value: pageGeoUniforms.stackOffsetZ },
      uWindowOffset: { value: 0 },
      uDew: { value: 0 },
      uLightShaftAngle: { value: -0.58 },
      uLightShaftWarmth: { value: 0.85 },
      uAmbientCoolness: { value: 0.3 },
      uCoverAlignBlend: { value: 0.0 },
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
  private readonly key = new THREE.DirectionalLight('#ffd48c', 2.55);
  private readonly honey = new THREE.Color('#ffd48c');
  private readonly sky = new THREE.Color('#92caff');
  private readonly journalRoot: THREE.Group;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly hdrComposer: HdrPostComposer | null = null;
  private useHdrPipeline = false;

  private readonly isHdrDisplay: boolean;

  private readonly fallbackPaperTex: THREE.DataTexture;
  private readonly fallbackProtectTex: THREE.DataTexture;

  // Zero-pop 3-sheet stack + cover sheet
  private readonly pageGeo: THREE.PlaneGeometry;
  private readonly underPageMesh: THREE.Mesh;
  private readonly underPageMat: THREE.ShaderMaterial;
  public readonly marker = new Marker();
  public readonly outgoingMarker = new Marker();
  private readonly activePageMesh: THREE.Mesh;
  private readonly activePageMat: THREE.ShaderMaterial;
  private readonly turningOutMesh: THREE.Mesh;
  private readonly turningOutMat: THREE.ShaderMaterial;
  private readonly turned = new THREE.Group();
  private readonly oldLeaves: ReturnType<typeof makeTurnedLeaves>;
  private readonly coverMesh: THREE.Mesh;
  private readonly coverMat: THREE.ShaderMaterial;
  private coverTexture: THREE.Texture | null = null;

  private readonly deskEnv: DeskEnvironment;
  private readonly dustMotes: DustMotes;
  private readonly binding: BindingAssembly;
  private readonly pageStack: { group: THREE.Group; dispose: () => void };
  private readonly turtle: GlassTurtle;
  private readonly turtleCard: TurtleCard;
  private study?: KeepsakeStudy;
  private inspecting = false;
  private readonly propPoint = new THREE.Vector3();
  private readonly focalPoint = new THREE.Vector3();
  private focusWeight = 0;
  private focusGlass = false;
  private readonly smoke: SmokeSystem;
  private readonly embers: EmberSystem;

  private qualityTier: QualityTier;
  private framing = frameJournal(1280, 720);
  private anchorU = 0.56;
  private anchorV = 0.21;
  private readonly coverReady: Promise<void>;
  private lastCueTime = -1;
  private viewportWidth = 1280;
  private viewportHeight = 720;

  // Seamless cover-to-page transition state (0 = cover closed, 1 = open on Track 1)
  private coverTurnProgress = 0;
  private coverTurnTarget = 0;
  private readonly coverTurnSpeed = 1 / 1.22;
  private arrival = 1;
  private drawerWidth = 0;
  private drawerGoal = 0;
  private tiltX = 0;
  private tiltY = 0;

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
  private previousEmber = 0;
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

    // Retain the half-float light path when the display and GPU allow it.
    this.isHdrDisplay =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(dynamic-range: high)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    // Deliver the stock and cover in their native colour space. The browser
    // maps the tagged canvas to the panel alongside the sRGB first frame.
    // The P3 transform in Three r174 otherwise makes the paper lime green.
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

    this.key.position.set(3.8, 3.0, 3.6);
    this.scene.add(this.key);

    const tealRim = new THREE.DirectionalLight('#208c99', 0.82);
    tealRim.position.set(-2.9, -1.6, 2.2);
    this.scene.add(tealRim);

    // Journal root group with subtle organic angle matching the photographs
    this.journalRoot = new THREE.Group();
    this.journalRoot.name = 'journal-root';
    this.journalRoot.rotation.z = 0.042;
    this.scene.add(this.journalRoot);

    this.fallbackPaperTex = createSolidTexture(216, 198, 164, 255);
    this.fallbackProtectTex = createSolidTexture(0, 0, 0, 255);

    // Determine initial viewport sizing before allocating HDR post targets
    const initW = Math.max(1, Math.round(container.clientWidth || 1280));
    const initH = Math.max(1, Math.round(container.clientHeight || 720));
    this.viewportWidth = initW;
    this.viewportHeight = initH;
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
    this.binding.group.visible = true;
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
        uSettle: { value: 0.0 },
        uLeafDepth: { value: 0 },
        uStackOffsetZ: { value: -0.01 },
        uProtectTex: { value: this.fallbackProtectTex },
        uUnderTex: { value: this.fallbackPaperTex },
        uReply: { value: 0 },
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
      stackOffsetZ: 0.0,
      qualityTier,
      hdrEnabled: this.useHdrPipeline,
    }, false, this.marker);
    this.activePageMesh = new THREE.Mesh(this.pageGeo, this.activePageMat);
    this.activePageMesh.name = 'journal-active-page';
    this.activePageMesh.renderOrder = 4;
    this.journalRoot.add(this.activePageMesh);

    // 7. Dedicated outgoing sheet N-1 curling cleanly 0 -> 1 off activePageMesh
    this.turningOutMat = createPageMaterial({
      pageTex: this.fallbackPaperTex,
      protectTex: this.fallbackProtectTex,
      stackOffsetZ: 0.016,
      qualityTier,
      hdrEnabled: this.useHdrPipeline,
    }, false, this.outgoingMarker);
    for (const mat of [this.activePageMat, this.turningOutMat, this.underPageMat]) {
      Object.assign(mat.uniforms, this.deskEnv.window.uniforms);
    }
    this.turningOutMesh = new THREE.Mesh(this.pageGeo, this.turningOutMat);
    this.turningOutMesh.name = 'journal-turning-out-page';
    this.turningOutMesh.renderOrder = 6;
    this.turningOutMesh.visible = false;
    this.turningOutMesh.frustumCulled = false;
    this.oldLeaves = makeTurnedLeaves(this.fallbackPaperTex, this.useHdrPipeline);
    this.turned.add(this.oldLeaves, this.turningOutMesh);
    this.journalRoot.add(this.turned);

    const cover = makeCover(this.fallbackPaperTex, this.useHdrPipeline);
    this.coverMesh = cover;
    this.coverMat = cover.material;
    this.journalRoot.add(cover);
    this.applyCoverState();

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
    this.smoke = createSmokeSystem(this.activePageMat, wispCount);
    this.smoke.setHdrPipeline(this.useHdrPipeline);
    this.journalRoot.add(this.smoke.mesh);

    const emberCount = qualityTier === 'ultra' ? 32 : qualityTier === 'low' ? 16 : 24;
    this.embers = createEmberSystem(this.activePageMat, emberCount);
    this.embers.setHdrPipeline(this.useHdrPipeline);
    this.journalRoot.add(this.embers.points);

    // A small copy of the plate ships with the renderer. A slow or failed
    // full-resolution request can never expose the first lyric underneath.
    const loader = new THREE.TextureLoader();
    let sharp = false;
    const plate = (url: string, preview: boolean) => new Promise<void>(resolve => {
      loader.load(url, tex => {
        resolve();
        if (this.disposed || (sharp && preview)) {
          tex.dispose();
          return;
        }
        sharp = !preview;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.coverTexture?.dispose();
        this.coverTexture = tex;
        this.coverMat.uniforms.uPageTex.value = tex;
        this.activePageMat.uniforms.uTitleArt.value = this.turningOutMat.uniforms.uTitleArt.value = tex;
        this.needsRender = true;
        this.renderNow();
      }, undefined, () => resolve());
    });
    this.coverReady = plate(coverPreviewUrl, true);
    void plate(EP_COVER_URL, false);

    // Pointer parallax handlers
    this.boundPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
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
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.boundPointerLeave, { passive: true });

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

  public async ready(): Promise<void> {
    await Promise.all([this.coverReady, this.deskEnv.ready]);
  }

  private computeDpr(w: number, h: number): number {
    const rawDpr = window.devicePixelRatio || 1;
    const limit = { ultra: 14_745_600, high: 6_300_000, medium: 3_450_000, low: 1_920_000 }[this.qualityTier];
    return Math.min(rawDpr, w <= 520 ? 2.75 : 2, Math.sqrt(limit / (w * h)));
  }

  private syncHdrPipelineFlag(enabled: boolean): void {
    const v = enabled ? 1.0 : 0.0;
    this.activePageMat.uniforms.uHdrPipeline.value = v;
    this.turningOutMat.uniforms.uHdrPipeline.value = v;
    this.oldLeaves.material.uniforms.uHdrPipeline.value = v;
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
      colorGamut: this.renderer.outputColorSpace,
      renderWidth: Math.round(size.x),
      renderHeight: Math.round(size.y),
    };
  }

  /** CSS-pixel hit areas in the same perspective projection as the props. */
  public projectKeepsake(card: boolean) {
    const group = card ? this.turtleCard.group : this.turtle.group.getObjectByName('teeny-turtle-body')!;
    const point = this.propPoint.setFromMatrixPosition(group.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
    const px = this.viewportHeight * .5 * this.camera.projectionMatrix.elements[5] / -point.z;
    point.applyMatrix4(this.camera.projectionMatrix);
    const scale = px * group.scale.x;
    const x = this.viewportWidth * .5 * (1 + point.x);
    const y = this.viewportHeight * .5 * (1 - point.y);
    if (!card) {
      const size = Math.max(44, scale * .62);
      return { x, y, width: size, height: size };
    }
    // When the sleeve runs off the edge of a close shot, pin the loupe
    // to its visible corner. Keep the entire hit area above the controls.
    const { right, controls } = this.framing.insets;
    const dx = scale * CARD_SIZE.sleeveWidth * .5;
    const dy = scale * CARD_SIZE.sleeveHeight * .5;
    const edge = Math.min(x + dx, this.viewportWidth - right - 4);
    const bottom = Math.min(y + dy, this.viewportHeight - controls - 14);
    const width = Math.max(44, edge - x + dx);
    // The metal rim overhangs the card by 9px. Include the entire rim
    // in the button, even where its lower edge lies outside the sleeve.
    const height = Math.max(44, bottom - y + dy + 10);
    return { x: edge - width * .5, y: bottom + 10 - height * .5, width, height };
  }

  /** Apparent travel of the window on the polished player below the lens.
   * Pointer and tilt share the same damped pivot as the view of the book. */
  get deskReflection(): number {
    const { x, z } = this.camera.position;
    const angle = x / Math.max(3, z) - .044;
    return THREE.MathUtils.clamp(.05 * this.pointerX + .22 * angle
      + .13 * this.activePageMat.uniforms.uWindowOffset.value, -.12, .12);
  }

  get coverOpenMask(): number {
    return THREE.MathUtils.smoothstep(this.coverTurnProgress, .35, .85);
  }

  public isTurtleCardVisible(): boolean {
    return this.turtleCard.group.visible;
  }

  public setBindingTextures(albedoCanvas: HTMLCanvasElement, bumpCanvas?: HTMLCanvasElement): void {
    this.binding.setTextures(albedoCanvas, bumpCanvas);
    this.needsRender = true;
  }

  /** Bind the original calligraphic plate to the measured title row.
   *  Its falling y is also the pinning point for the tear. */
  public setSalutation(x: number, width: number, outgoing = false): void {
    const u = (outgoing ? this.turningOutMat : this.activePageMat).uniforms;
    const marker = outgoing ? this.outgoingMarker : this.marker;
    const art = marker.script.x !== 0 && this.coverTexture;
    u.uPlate.value.set(x, art ? width : 0);
    if (!art) return;
    const pin = x + width * .626;
    marker.script.y = pin;
    marker.script.z = 1 - marker.grid.x + marker.script.x * (pin - .5) - width * .087 / marker.grid.w;
  }

  /** Stage a page between turns, outside the first frame of a new lyric. */
  public warmPageTexture(texture: THREE.Texture): void {
    if (!this.disposed) this.renderer.initTexture(texture);
  }

  public setPaperTexture(paperTex: THREE.Texture, strokeTime: THREE.Texture, impression: THREE.Texture) {
    this.activePageMat.uniforms.uImpression.value = impression;
    this.activePageMat.uniforms.uStrokeTime.value = strokeTime;
    this.oldLeaves.material.uniforms.uPaper.value = paperTex;
    this.activePageMat.uniforms.uBlankTex.value = paperTex;
  }

  public setActivePageTextures(
    colorTex: THREE.Texture,
    protectTex: THREE.Texture,
    burnSeed: number,
    shortReply: boolean,
  ): void {
    this.activePageMat.uniforms.uReply.value = this.underPageMat.uniforms.uReply.value = shortReply ? 1 : 0;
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
      this.activePageMat.uniforms.uBurnSeed.value = burnSeed % 91;
      this.underPageMat.uniforms.uBurnSeed.value = burnSeed % 91;
      this.needsRender = true;
    }
  }

  public setOutgoingPageState(
    colorTex: THREE.Texture | null,
    protectTex: THREE.Texture | null,
    burnSeed: number,
    burnAmount: number,
    edgeBurnAmount: number,
    shortReply = false,
    ember = 0,
  ): void {
    this.previousEmber = ember;
    const u = this.turningOutMat.uniforms;
    u.uReply.value = shortReply ? 2 : 0;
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
    if (u.uBurnSeed.value !== burnSeed % 91) {
      u.uBurnSeed.value = burnSeed % 91;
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
      this.turningOutMat.uniforms.uBlankTex.value = underTex;
      this.needsRender = true;
    }
  }

  public setTurtleUv(u: number, v: number): void {
    if (this.anchorU === u && this.anchorV === v) return;
    this.anchorU = u;
    this.anchorV = v;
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
    // The two knuckles separate as the case opens over the rounded binding.
    // Keep the endpaper in the shot once the board has landed to the left.
    this.coverMesh.position.set(
      -1.978 - .225 * eased,
      0, .194 - .327 * eased + .109 * Math.sin(eased * Math.PI),
    );
    this.coverMesh.rotation.y = -Math.PI * eased + .036 * eased;
    // Carry the left block around the same hinge while closing the book.
    const a = this.coverMesh.rotation.y + Math.PI - .036;
    this.turned.rotation.y = a;
    this.turned.position.set(this.coverMesh.position.x + 2.203 * Math.cos(a) + .133 * Math.sin(a),
      0, this.coverMesh.position.z + .133 * Math.cos(a) - 2.203 * Math.sin(a));
  }

  private readonly hitRay = new THREE.Raycaster();
  private readonly hitPoint = new THREE.Vector2();

  public overCover(x: number, y: number): boolean {
    if (!this.coverMesh.visible || this.coverTurnTarget !== 0 || this.arrival < 1) return false;
    const rect = this.container.getBoundingClientRect();
    this.hitPoint.set((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
    this.hitRay.setFromCamera(this.hitPoint, this.camera);
    return this.hitRay.intersectObject(this.coverMesh, false).length > 0;
  }

  public setLyricsInset(width: number, reduced: boolean) {
    this.drawerGoal = width;
    if (reduced) this.drawerWidth = width;
  }

  public setArrival(progress: number) {
    this.arrival = this.coverMat.uniforms.uArrival.value = THREE.MathUtils.clamp(progress, 0, 1);
    this.needsRender = true;
  }

  public setTilt(x: number, y: number) {
    this.tiltX = x;
    this.tiltY = y;
    this.needsRender = true;
  }

  public resize(width: number, height: number, insets?: Insets): void {
    const w = this.viewportWidth = Math.max(1, Math.round(width));
    const h = this.viewportHeight = Math.max(1, Math.round(height));
    this.framing = frameJournal(w, h, insets ?? this.framing.insets);
    const dpr = this.computeDpr(w, h);
    this.renderer.setDrawingBufferSize(w, h, dpr);
    this.hdrComposer?.resize(Math.floor(w * dpr), Math.floor(h * dpr));
    this.dustMotes.setPixelRatio(dpr);
    this.updateCameraBase(0, 0, 0, 0, 0);
    this.needsRender = true;
  }

  public getFraming() { return this.framing; }

  private updateCameraBase(
    offsetX: number, offsetY: number, dolly: number, roll: number, reveal: number, performance?: CueState,
  ): void {
    const { pageWidth, heightScale, coverWidth, insets } = this.framing;
    const w = this.viewportWidth;
    const h = this.viewportHeight;
    const opened = THREE.MathUtils.smoothstep(this.coverTurnProgress, 0.06, 0.86);
    const scaleY = heightScale;
    const entry = 1 - THREE.MathUtils.smootherstep(this.arrival, .04, 1);
    const fittedWidth = Math.min(THREE.MathUtils.lerp(coverWidth, pageWidth, opened), .80 * (w - this.drawerWidth));
    const pixelsPerUnit = fittedWidth / PAGE_WIDTH;
    const bottom = THREE.MathUtils.lerp(insets.cover, insets.controls, opened);
    const tilt = .132 + .048 * (1 - opened) + offsetY * .26;
    const widthInWorld = (w - insets.left - insets.right) / pixelsPerUnit;
    const room = THREE.MathUtils.smoothstep(widthInWorld, 4.7, 6.9);
    const center = -0.046 + room * (-0.015 + reveal * 0.39);
    const lerp = THREE.MathUtils.lerp;
    const beat = performance ? cameraBeat(performance, heightScale, widthInWorld / PAGE_WIDTH) : null;
    const weight = beat ? opened * (1 - THREE.MathUtils.smoothstep(this.drawerWidth, 0, 420)) : 0;
    const approach = (beat?.approach ?? 0) * weight;
    this.focusWeight = (beat?.focus ?? 0) * weight;
    this.focusGlass = performance?.trackId === 'track2';
    const focusX = lerp(center + offsetX * (.09 + room * .36) + (beat?.east ?? 0) * PAGE_WIDTH * weight, .566, entry);
    const focusY = lerp(.018 + offsetY * .37 + (beat?.rise ?? 0) * scaleY * PAGE_HEIGHT * weight, .092, entry);
    const focusZ = lerp(.05, .2285, entry);
    // A real dolly away from the ink. Keep the first film gate square in
    // max-dimension coordinates so one still matches the lens at every aspect.
    const distance = lerp(8.9 / (1 + approach), 3.37, entry);
    const pitch = lerp(tilt + (beat?.pitch ?? 0) * weight, .583, entry);
    const azimuth = lerp((.44 + offsetX) / 8.9 + (beat?.angle ?? 0) * weight, -.246, entry);
    this.camera.position.set(
      focusX + azimuth * distance,
      focusY - Math.sin(pitch) * distance,
      focusZ + Math.cos(pitch) * distance,
    );
    this.camera.lookAt(focusX, focusY, focusZ);
    const fullGate = h / (pixelsPerUnit * 8.9 * (1 + dolly));
    const closeGate = (2.24 / 3.37) * (h / Math.max(w, h));
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(.5 * lerp(fullGate, closeGate, entry)));
    this.camera.setViewOffset(w, h, (this.drawerWidth + insets.right - insets.left) * .5 * (1 - entry), (bottom - insets.top) * .5 * (1 - entry), w, h);
    this.journalRoot.rotation.z = lerp(lerp(.062,.042,opened) + roll, .153, entry);
    this.pageStack.group.scale.y = this.binding.group.scale.y = this.activePageMesh.scale.y =
      this.underPageMesh.scale.y = this.turned.scale.y = this.coverMesh.scale.y = scaleY;
    this.embers.points.scale.y = this.smoke.mesh.scale.y = scaleY;
    this.deskEnv.setBookSize(scaleY, 0.30, widthInWorld);
    this.turtle.setPageScale(scaleY);
    // Keep each prop in its chosen place for a complete camera move.
    const rightReach = -0.141 + room * 0.47 + widthInWorld * 0.5 - 0.11;
    this.coverMat.uniforms.uHeightScale.value = scaleY;
    this.activePageMat.uniforms.uHeightScale.value = scaleY;
    this.turningOutMat.uniforms.uHeightScale.value = scaleY;
    this.turtleCard.setLayout(rightReach, scaleY);
  }

  public update(
    cueState: CueState,
    audioEnergy: number,
    dt: number,
    timeSec: number,
    reducedMotion: boolean,
    playing = true,
    force = false,
    studyView?: StudyView,
  ): void {
    if (this.disposed) return;

    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    const effTime = reducedMotion ? 0 : timeSec;
    this.lastTimeSec = effTime;

    // Adaptive FPS guard (only during active animation, ignores long background tabs)
    if (playing && dt > 0.004 && dt < 0.25 && this.qualityTier !== 'low') {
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
          if (nextTier === 'low') {
            this.useHdrPipeline = false;
            this.syncHdrPipelineFlag(false);
          } else {
            this.hdrComposer?.setQualityTier(nextTier);
          }
          this.resize(this.viewportWidth, this.viewportHeight);
          this.slowFrameCount = 0;
          this.needsRender = true;
        }
      } else {
        this.slowFrameCount = Math.max(0, this.slowFrameCount - 1);
      }
    }

    // 1. Advance the case around its hinge.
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
    const tx = reducedMotion ? 0 : THREE.MathUtils.clamp(this.pointerTargetX + this.tiltX, -1, 1);
    const ty = reducedMotion ? 0 : THREE.MathUtils.clamp(this.pointerTargetY + this.tiltY, -1, 1);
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

    if (Math.abs(this.drawerGoal - this.drawerWidth) > .1) {
      this.drawerWidth += (this.drawerGoal - this.drawerWidth) * (1 - Math.exp(-safeDt * 12));
      animating = true;
    } else this.drawerWidth = this.drawerGoal;

    // 3. Apply restrained camera framing + parallax
    const camScale = reducedMotion ? 0.0 : 1.0;
    const ct = cueState.cameraTarget;
    const live = THREE.MathUtils.smoothstep(this.coverTurnProgress, 0.32, 1);
    const movement = camScale * live;
    const glide = (a: number, b: number) => THREE.MathUtils.smootherstep(cueState.time, a, b);
    const still = cueState.trackId === 'track2'
      ? glide(62.8,66.26) * (1 - glide(92.61,96.1)) + glide(239.5,243.95)
      : glide(249.6,252.23);
    const amplitude = camScale * (1 - live * (.56 + .44 * still));
    const sweep = Math.sin(effTime * .193) + .34 * Math.sin(effTime * .431);
    const lift = Math.cos(effTime * .237 + .79);
    const drift = Math.sin(effTime * .342 - .5);
    this.updateCameraBase(
      ct.x * 2.45 * movement + this.pointerX * .262 * camScale + sweep * amplitude * .083,
      ct.y * 1.86 * movement - this.pointerY * .121 * camScale + lift * amplitude * .046,
      THREE.MathUtils.clamp((3.25 - ct.z) * .155, -.042, this.framing.heightScale > 1 ? .028 : .055) * movement
        + drift * amplitude * .009,
      ct.rotZ * 1.48 * movement - this.pointerX * .006 * camScale + sweep * amplitude * .004,
      cueState.turtleCardVisibility * live, reducedMotion ? undefined : cueState,
    );

    // 4. Sync lighting & shader uniforms across 3-sheet stack + desk environment
    const scaledAudio = THREE.MathUtils.clamp(audioEnergy * cueState.audioReactivityScale, 0, 1);
    const activeU = this.activePageMat.uniforms;
    const outU = this.turningOutMat.uniforms;
    const underU = this.underPageMat.uniforms;

    const beamAngle = THREE.MathUtils.lerp(.58, cueState.lightShaftAngle, live);
    const offset = cueState.windowOffset * live;
    const cool = THREE.MathUtils.lerp(.16, cueState.ambientCoolness, live);
    const warmth = THREE.MathUtils.lerp(.81, cueState.lightShaftWarmth, live);
    const blueHour = THREE.MathUtils.smoothstep(cool, .35, .99);
    this.coverMat.uniforms.uTime.value = effTime;
    this.coverMat.uniforms.uShade.value = blueHour;
    this.key.color.lerpColors(this.honey, this.sky, blueHour);
    const hush = this.deskEnv.window.update(cueState, live, reducedMotion, effTime);
    this.key.intensity = (2.55 - 1.15 * blueHour) * (1 - hush * .64);
    activeU.uWindowOffset.value = outU.uWindowOffset.value = offset;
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

    const insideOpen = this.coverTurnProgress > 0.001;
    this.underPageMesh.visible = this.activePageMesh.visible = insideOpen;
    this.turned.visible = insideOpen && cueState.pageIndex > 0;
    this.turningOutMesh.visible = this.outgoingColorTex !== null;
    this.oldLeaves.visible = cueState.pageIndex > 1;
    const depth = .066 * (1 - Math.exp(-.097 * cueState.pageIndex));
    outU.uLeafDepth.value = depth;
    const older = this.oldLeaves.material.uniforms;
    older.uDepth.value = depth;
    older.uTurning.value = turnOutProg;
    older.uCool.value = blueHour;

    // Active sheet ALWAYS sits rock-solid flat (uTurnProgress = 0)
    activeU.uPreviousMask.value = outU.uProtectTex.value;
    activeU.uPreviousBurn.value.set(hasOutgoing ? outU.uBurn.value : 0,
      outU.uEdgeBurn.value, outU.uBurnSeed.value, this.previousEmber);
    // The outgoing sheet holds the next one flat. As it lifts, the hot
    // edge lights the stock beneath it. Let that edge unfurl only once
    // exposed, so its curled geometry cannot poke through the old page.
    const transfer = hasOutgoing && outU.uBurn.value > .001
      ? THREE.MathUtils.smoothstep(turnOutProg, .026, .45) : 1;
    const heat = cueState.burnAmount * transfer;
    activeU.uBurn.value = heat;
    activeU.uEdgeBurn.value = cueState.edgeBurnAmount;
    activeU.uEmberIntensity.value = effEmber;
    activeU.uTime.value = effTime;
    activeU.uTurnProgress.value = 0.0;
    activeU.uSettle.value = cueState.cornerSettle;
    activeU.uPressure.value = Math.max(cueState.embossOpeningAmount, cueState.embossApologyAmount);
    activeU.uDew.value = this.marker.script.x ? THREE.MathUtils.smoothstep(cueState.time, 133.1, 134.54) : cueState.teardropAlpha;
    outU.uDew.value = this.outgoingMarker.script.x ? 1 : 0;
    activeU.uIncomingTurnShadow.value = Math.max(turnOutProg, this.coverMat.uniforms.uTurnProgress.value % 1);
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
    outU.uTurnProgress.value = hasOutgoing ? turnOutProg : 1;
    outU.uIncomingTurnShadow.value = 0.0;
    outU.uTime.value = effTime;
    outU.uLightShaftAngle.value = beamAngle;
    outU.uLightShaftWarmth.value = cueState.lightShaftWarmth;
    outU.uAmbientCoolness.value = cueState.ambientCoolness;
    outU.uCoverAlignBlend.value = cueState.coverAlignBlend;
    outU.uTwinFlameWarmth.value = cueState.twinFlameWarmth;
    outU.uAudioEnergy.value = scaledAudio;
    outU.uEmberIntensity.value = hasOutgoing ? this.previousEmber * (1 - turnOutProg) : 0;
    outU.uLightDir.value.set(lightDirX, lightDirY);
    outU.uTurtleVis.value = 0.0;

    // Under-sheet N+1 visible beneath active page's burnt cutouts
    underU.uBurn.value = heat;
    underU.uEdgeBurn.value = cueState.edgeBurnAmount;
    underU.uTurnProgress.value = 0.0;
    underU.uIncomingTurnShadow.value = activeU.uIncomingTurnShadow.value;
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
      warmth, cool, effTime,
      activeU.uIncomingTurnShadow.value, offset,
    );

    // 5. Update 1:1 green Teeny Turtle & keep its contact shadow/caustics synced to pos offset
    const coverOpenMask = this.coverOpenMask;
    const turtleVis = cueState.turtleVisibility * coverOpenMask;
    activeU.uTurtleVis.value = turtleVis;

    activeU.uTurtlePos.value.set(
      this.anchorU + cueState.turtlePosOffset.du,
      this.anchorV + cueState.turtlePosOffset.dv,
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
    this.turtleCard.update(cardVis, cueState.lightShaftWarmth, cueState.turtleLift);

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
    const alight = THREE.MathUtils.smoothstep(heat, .022, .103);
    const fading = hasOutgoing ? this.previousEmber * THREE.MathUtils.smoothstep(outU.uBurn.value, .022, .103)
      * (1 - THREE.MathUtils.smoothstep(turnOutProg, .17, .65)) : 0;
    this.smoke.update(effTime, fxScale * Math.max(effSmoke * alight, fading * .9), cueState.lightShaftWarmth);
    this.embers.update(effTime, fxScale * Math.max(effEmber * alight, fading), this.renderer.getPixelRatio());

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

    const focusChanged = this.inspecting !== !!studyView;
    this.inspecting = !!studyView;
    if (studyView) {
      this.study ??= new KeepsakeStudy(this.turtleCard.group, this.turtle.group, this.deskEnv.wood, this.envRT.texture);
      this.study.update(studyView, this.viewportWidth, this.viewportHeight, safeDt, effTime, reducedMotion);
    }

    const cueChanged = this.lastCueTime !== cueState.time;
    this.lastCueTime = cueState.time;
    if (force || focusChanged || this.needsRender || animating || liveFxActive || cueChanged) {
      this.renderNow();
    }
  }

  public renderNow(): void {
    if (this.disposed) return;
    const insert = this.inspecting ? this.study : undefined;
    const scene = insert?.scene ?? this.scene;
    const camera = insert?.camera ?? this.camera;
    if (this.useHdrPipeline && this.hdrComposer) {
      const focus = insert ? 0 : this.focusWeight;
      let distance = 0;
      if (focus > .001) {
        // Resolve the focal distance from the same physical point a camera
        // assistant would mark, including the listener's current parallax.
        camera.updateMatrixWorld();
        const target = this.focusGlass ? this.turtle.group : this.activePageMesh;
        if (this.focusGlass) this.focalPoint.set(0, 0, .17);
        else this.focalPoint.set(.25, -1.08, .106);
        target.localToWorld(this.focalPoint);
        distance = -this.focalPoint.applyMatrix4(camera.matrixWorldInverse).z;
      }
      this.hdrComposer.render(scene, camera, this.lastTimeSec,
        insert ? .29 : this.lastBloomStrength, distance, focus * (this.focusGlass ? .165 : 1));
    } else {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.render(scene, camera);
    }
    this.needsRender = false;
    this.renderCount++;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    window.removeEventListener('pointermove', this.boundPointerMove);
    document.documentElement.removeEventListener('pointerleave', this.boundPointerLeave);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);

    this.hdrComposer?.dispose();
    this.pageGeo.dispose();
    this.activePageMat.dispose();
    this.turningOutMat.dispose();
    this.oldLeaves.geometry.dispose();
    this.oldLeaves.material.dispose();
    this.underPageMat.dispose();
    this.coverMesh.geometry.dispose();
    this.coverMat.dispose();
    this.coverTexture?.dispose();
    this.fallbackPaperTex.dispose();
    this.fallbackProtectTex.dispose();

    this.study?.dispose();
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
