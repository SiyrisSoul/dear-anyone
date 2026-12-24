import * as THREE from 'three';
import { DESK_Z } from './DeskEnvironment';
import { getPageSurfacePointAndNormal, pageSurfaceHeight } from './JournalGeometry';

export const CARD_SIZE = {
  width: 1.48,
  height: 1.84,
  thickness: 0.016,
  sleeveWidth: 1.58,
  sleeveHeight: 1.98,
} as const;

function seededRand(seed: number): number {
  const s = Math.sin(seed * 91.3458) * 47453.5453;
  return s - Math.floor(s);
}

// The card uses three related woodcut-like turtles. Each pose is drawn in
// local print coordinates so it can be enlarged cleanly in the inspection view.
function drawCartoonTurtle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pose: 'walk-right' | 'upside-down' | 'look-up-right',
  scale: number,
): void {
  const flipped = pose === 'upside-down';
  const tall = pose === 'look-up-right';
  const skin = '#d5c76d',
    far = '#bdb45c',
    shell = '#9e9944',
    ink = '#4e4525';
  const fill = (d: string, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fill(new Path2D(d));
  };
  const stroke = (d: string, colour: string, width: number) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke(new Path2D(d));
  };
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.lineCap = ctx.lineJoin = 'round';
  if (flipped) ctx.rotate(Math.PI + 1.29);
  else if (tall) ctx.rotate(-0.18);
  else ctx.rotate(0.12);
  ctx.scale(flipped ? 1.13 : 0.97, flipped ? 1.03 : 1.1);
  fill('M -45 11 Q-77 57 -57 63 Q-45 69 -31 38 L14 36 Q38 62 44 50 Q49 42 27 12 Z', far);
  fill('M -44 18 Q-36 39 -11 42 Q13 43 31 17 L31 -8 Z', shell);
  fill('M-53 25 C-60 -16 -27 -43 3 -23 Q29 -6 8 33 Q-29 40 -53 25Z', shell);
  fill('M-48 3 Q-41 -17 -32 -18 L-22 -9 L-23 4 L-43 5Z', skin);
  fill('M-29 -20 Q-12 -29 1 -20 L-2 -13 L-18 -10Z', skin);
  fill('M-48 8 L-23 9 L-19 25 L-22 30 Q-43 29 -49 22Z', skin);
  fill('M-18 -5 L-5 -9 L3 2 L-3 19 L-15 22 L-20 7Z', skin);
  fill('M2 -14 L5 -18 Q22 -1 11 19 L2 17 L7 2Z', skin);
  fill('M-15 26 L-3 23 L4 28 L1 32 L-18 31Z', skin);
  fill('M-21 29 Q-7 22 -1 44 Q7 65 -10 66 Q-24 66 -25 42 Q-26 32 -21 29Z', skin);
  if (flipped) {
    // Front feet fold over the belly when the turtle rolls onto its back.
    fill('M -5 27 C-11 52 -2 68 14 55 Q21 50 13 35 L10 22 Z', skin);
    ctx.rotate(-0.42);
  }
  if (tall) ctx.rotate(-0.12);
  const neck = flipped ? 11 : tall ? -8 : 0;
  ctx.translate(0, neck);
  fill(
    'M 7 7 C 4 -3 3 -18 1 -27 C -7 -55 15 -72 39 -69 C 62 -67 75 -51 70 -31 Q 64 -7 32 -9 Q28 0 29 9 L 13 14Z',
    skin,
  );
  stroke('M 7 7 Q 16 16 28 8', shell, 7);
  if (flipped) {
    fill('M41 -47 C43 -55 54 -54 54 -46 C54 -36 41 -36 41 -47Z', ink);
    fill('M48 -49 A2.5 2.5 0 1 0 53 -49 A2.5 2.5 0 1 0 48 -49', '#fff5cb');
  } else {
    stroke('M 25 -48 Q34 -59 42 -48', ink, 2.4);
  }
  stroke('M 51 -26 Q 57 -21 63 -26', ink, 1.9);
  fill('M62 -38 A1.5 1.5 0 1 0 65 -38 A1.5 1.5 0 1 0 62 -38', ink);
  ctx.restore();
}

// Rounded monoline lettering with individually set widths and baseline variation.
function drawCardTitle(ctx: CanvasRenderingContext2D, w: number): void {
  const letters: Record<string, string> = {
    Y: 'M1 1 L8 13 L15 1 M8 13 L8 24',
    O: 'M8 1 C-1 0 -2 25 8 24 C17 25 18 0 8 1Z',
    U: 'M1 1 L1 15 Q1 24 8 24 Q15 24 15 15 L15 1',
    "'": 'M5 1 L4 7',
    R: 'M2 24 L2 1 C19 -1 19 15 2 13 M7 13 L15 24',
    E: 'M14 1 L2 1 L2 24 L14 24 M2 12 L11 12',
    T: 'M1 1 L15 1 M8 1 L8 24',
    L: 'M2 1 L2 24 L14 24',
    A: 'M0 24 L7 1 L9 1 L16 24 M3 16 L13 16',
    W: 'M0 1 L3 24 L5 24 L9 8 L13 24 L15 24 L18 1',
    S: 'M14 4 C8 -3 -4 5 6 11 L11 14 C20 21 7 28 1 21',
    M: 'M1 24 L1 1 L9 16 L17 1 L17 24',
  };
  const title = "YOU'RE TURTLEY AWESOME";
  const spacing: number[] = [...title].map((c) =>
    c === "'" ? 10 : c === ' ' ? 20 : c === 'M' || c === 'W' ? 26 : 23,
  );
  const width = spacing.reduce((a, b) => a + b) - 7;
  ctx.save();
  ctx.translate(w * 0.1, 108);
  ctx.scale((w * 0.8) / width, 2.1);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = 3.15;
  ctx.strokeStyle = '#282724';
  [...title].forEach((c, i) => {
    ctx.save();
    ctx.rotate(Math.sin(i * 7.3) * 0.035);
    ctx.translate(0, Math.sin(i * 2.3) * 0.62);
    if (letters[c]) ctx.stroke(new Path2D(letters[c]));
    ctx.restore();
    ctx.translate(spacing[i], 0);
  });
  ctx.restore();
}

/**
 * Draws the exact clean outlined heart replacing the 'o' in "whenever y♡u need a little cheer."
 */
function drawOutlinedHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const s = size;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.56);
  ctx.bezierCurveTo(-s * 0.92, s * 0.02, -s * 0.92, -s * 0.72, -s * 0.42, -s * 0.72);
  ctx.bezierCurveTo(-s * 0.14, -s * 0.72, 0, -s * 0.45, 0, -s * 0.34);
  ctx.bezierCurveTo(0, -s * 0.45, s * 0.14, -s * 0.72, s * 0.42, -s * 0.72);
  ctx.bezierCurveTo(s * 0.92, -s * 0.72, s * 0.92, s * 0.02, 0, s * 0.56);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw the keepsake card on a 1024×1280 canvas.
 */
function drawArtwork(canvas: HTMLCanvasElement): void {
  const W = 1024;
  const H = 1280;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Warm off-white matte cardstock (#efeee8) with gentle directional vignette
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0.0, '#f3f2ec');
  bg.addColorStop(0.55, '#efeee8');
  bg.addColorStop(1.0, '#e5e3da');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle matte cardstock grain & organic cotton paper fiber flecks
  for (let i = 0; i < 1600; i++) {
    const x = seededRand(i * 1.13 + 3) * W;
    const y = seededRand(i * 2.17 + 7) * H;
    const r = 0.7 + seededRand(i * 3.71) * 1.6;
    const dark = i % 3 !== 0;
    ctx.fillStyle = dark
      ? `rgba(118, 114, 102, ${0.025 + seededRand(i * 5.2) * 0.045})`
      : `rgba(255, 255, 252, ${0.08 + seededRand(i * 4.4) * 0.08})`;
    ctx.fillRect(x, y, r * (i % 5 === 0 ? 3.2 : 1.0), r * 0.8);
  }

  // Subtle edge wear darkening around perimeter
  const edgeGrad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.34, W * 0.5, H * 0.5, H * 0.62);
  edgeGrad.addColorStop(0, 'rgba(130, 124, 110, 0)');
  edgeGrad.addColorStop(1, 'rgba(110, 104, 92, 0.12)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, W, H);

  drawCardTitle(ctx, W);
  drawCartoonTurtle(ctx, 250, 335, 'walk-right', 1.48);
  drawCartoonTurtle(ctx, 521, 334, 'upside-down', 1.46);
  drawCartoonTurtle(ctx, 780, 340, 'look-up-right', 1.46);

  // 3. Center peeled white foam adhesive dot residue ring
  const dotX = W * 0.5 + 4;
  const dotY = H * 0.51;
  const dotR = 58;

  ctx.save();
  // Soft inner ring shadow left where Teeny Turtle was lifted onto the journal
  const dotShadow = ctx.createRadialGradient(dotX + 3, dotY + 5, 8, dotX, dotY, dotR + 12);
  dotShadow.addColorStop(0, 'rgba(65, 63, 56, 0.24)');
  dotShadow.addColorStop(0.68, 'rgba(72, 68, 60, 0.16)');
  dotShadow.addColorStop(1, 'rgba(72, 68, 60, 0.0)');
  ctx.fillStyle = dotShadow;
  ctx.beginPath();
  ctx.arc(dotX, dotY, dotR + 12, 0, Math.PI * 2);
  ctx.fill();

  // Matte translucent adhesive disk rim
  ctx.fillStyle = 'rgba(232, 231, 226, 0.9)';
  ctx.strokeStyle = 'rgba(138, 134, 126, 0.55)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // A folded flap curls away from the round pressure-sensitive pad.
  ctx.translate(dotX, dotY);
  ctx.rotate(-0.45);
  const torn = new Path2D(
    'M -42 -30 Q-14 -49 16 -42 L26 -36 L29 -40 Q42 -35 47 -26 L 17 41 Q-18 54 -45 29 Q-15 3 -42 -30Z',
  );
  const adhesive = ctx.createLinearGradient(-37, -8, 31, 10);
  adhesive.addColorStop(0, '#a5a49e');
  adhesive.addColorStop(0.23, '#f0eee4');
  adhesive.addColorStop(0.45, '#fffdf4');
  adhesive.addColorStop(1, '#ccc8bd');
  ctx.fillStyle = adhesive;
  ctx.shadowColor = 'rgba(32,25,21,.63)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = -12;
  ctx.shadowOffsetY = 12;
  ctx.fill(torn);
  ctx.restore();

  // Faint fine hairline lint flecks around peeled adhesive dot
  ctx.strokeStyle = 'rgba(85, 82, 74, 0.20)';
  ctx.lineWidth = 1.0;
  for (let i = 0; i < 16; i++) {
    const a = seededRand(i * 7.3) * Math.PI * 2;
    const d = dotR + 28 + seededRand(i * 3.1) * 140;
    const lx = dotX + Math.cos(a) * d;
    const ly = dotY + Math.sin(a) * d;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + Math.cos(a + 1.2) * 8, ly + Math.sin(a + 1.2) * 8);
    ctx.stroke();
  }

  // 4. Bottom 3 lines in clean handwritten-feel charcoal lettering
  ctx.save();
  ctx.fillStyle = '#2b2d2b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const bodyFont = '400 59px "Kalam", "Bradley Hand", "Segoe Print", sans-serif';
  ctx.font = bodyFont;
  const bodyScale = Math.min(1.15, (W * 0.84) / ctx.measureText('whenever you need a little cheer.').width);
  ctx.translate(W * 0.5, 0);
  ctx.transform(bodyScale, 0, 0.17, 1, -0.17 * 1110, 0);
  ctx.translate(-W * 0.5, 0);

  ctx.fillText('All day, every day', W * 0.5 + 17, 1006);
  ctx.fillText('Teeny Turtle is always here,', W * 0.5, 1104);

  // Line 3 with crisp little outlined heart inside "y♡u"
  const prefix = 'whenever y';
  const suffix = 'u need a little cheer.';
  const heartGap = 32;
  const preW = ctx.measureText(prefix).width;
  const sufW = ctx.measureText(suffix).width;
  const line3W = preW + heartGap + sufW;
  const startX = W * 0.5 - line3W * 0.5 - 15;
  const line3Y = 1200;

  ctx.textAlign = 'left';
  ctx.fillText(prefix, startX, line3Y);
  drawOutlinedHeart(ctx, startX + preW + heartGap * 0.5, line3Y + 3, 17, '#2b2d2b');
  ctx.fillText(suffix, startX + preW + heartGap, line3Y);
  ctx.restore();
}

function cardTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  drawArtwork(canvas);
  const tex = new THREE.CanvasTexture(canvas);
  // The scene can be constructed before bundled fonts finish loading. Refresh
  // the same canvas so an inspector and the texture always share the lettering.
  const face = '400 59px "Kalam"';
  if (document.fonts && !document.fonts.check(face)) {
    void document.fonts.load(face).then(
      (loaded) => {
        if (!loaded.length) return;
        drawArtwork(canvas);
        tex.needsUpdate = true;
      },
      () => {
        /* The printed fallback is already in place. */
      },
    );
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Light catches the narrow gathered ridges, not the whole clear sleeve. */
function sleeveTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 960;
  const ctx = c.getContext('2d')!;
  const { width: w, height: h } = c;
  // Displacements only. Creases are areas of changing surface normal, so
  // the same fold passes in and out of the light as the camera moves.
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  for (let i = 1; i <= 155; i++) {
    const x = seededRand(i * 5.6),
      y = seededRand(i * 2.4);
    const edge = i % 4;
    const atSeam = i > 38;
    const len = atSeam ? 22 + seededRand(i * 0.62) ** 2 * 163 : 90 + 260 * seededRand(i * 13.4);
    const radius = (atSeam ? 4 : 9) + seededRand(2 + i * 13.37) * (atSeam ? 12 : 28);
    const bend = (seededRand(i * 3.11) - 0.5) * len * 0.21;
    const strength = (atSeam ? 0.34 : 0.16) * (0.44 + seededRand(i * 1.37));
    ctx.save();
    ctx.translate(
      atSeam && edge < 2 ? (edge === 0 ? -8 : w + 8) : w * x,
      atSeam && edge >= 2 ? (edge === 2 ? -8 : h + 8) : h * y,
    );
    const heading = [0, Math.PI, Math.PI / 2, -Math.PI / 2][edge];
    ctx.rotate(atSeam ? heading + (seededRand(i * 3.4) - 0.5) * 2.64 : -0.86 + 0.59 * (x - 0.5));
    // Nested, tapering ridges avoid per-pixel drawing on the loading path.
    ctx.fillStyle = '#fff';
    for (let k = 0; k < 12; k++) {
      const t = (k + 0.5) / 12;
      const width = radius * (1 - t);
      const start = len * t * 0.24;
      const end = len * (1 - 0.32 * t);
      ctx.globalAlpha = strength * Math.sin(Math.PI * t) * 0.15;
      ctx.beginPath();
      ctx.moveTo(start, bend * t * 0.54);
      ctx.bezierCurveTo(len * 0.29, bend + width, len * 0.56, bend * 0.66 + width, end, bend * t * 0.43);
      ctx.bezierCurveTo(len * 0.56, bend * 0.66 - width, len * 0.29, bend - width, start, bend * t * 0.54);
      ctx.fill();
    }
    ctx.restore();
  }
  return new THREE.CanvasTexture(c);
}

function createSleeveMaterial(height: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHeight: { value: height },
      uWeight: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewer, vNormal;
      void main(){
        vUv=uv;
        vec4 world=modelMatrix*vec4(position,1.);
        vViewer=cameraPosition-world.xyz;
        vNormal=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uHeight;
      uniform float uWeight;
      varying vec2 vUv;
      varying vec3 vViewer, vNormal;
      float heightAt(vec2 coord){return texture2D(uHeight,coord).r;}
      void main(){
        vec2 uv = vUv;
        vec2 px = vec2(1./768.,1./960.);
        vec2 folded = min(uv,1.-uv)/px;
        float dist = min(folded.x,folded.y);
        float selvedge = 1.-smoothstep(8.,20.,dist);
        vec2 slope = vec2(
          heightAt(uv-px*vec2(1.,0.))-heightAt(uv+px*vec2(1.,0.)),
          heightAt(uv-px*vec2(0.,1.))-heightAt(uv+px*vec2(0.,1.))
        );
        vec3 N=normalize(vNormal+vec3(slope*2.14,0.));
        vec3 V=normalize(vViewer);
        vec3 R=reflect(-V,N);
        float fresnel= .036+.964*pow(1.-clamp(dot(V,N),0.,1.),5.);
        vec2 q = mat2(.84,-.54,.54,.84)*R.xy;
        float windowLight = (1.-smoothstep(.028,.116,abs(q.x-.39))) *
                            (1.-smoothstep(.22,.51,abs(q.y-.12)));
        float bounce = 1.-smoothstep(.012,.058,abs(q.y+.42));
        float soft = pow(max(0.,dot(R,normalize(vec3(.31,-.43,1.)))),22.);
        float glint = pow(max(0.,dot(R,normalize(vec3(.76,.63,1.)))),44.);
        // The heat press leaves two rails and a row of fine indentations.
        float f=max(1.,fwidth(dist));
        float rail = 1.-smoothstep(.0,1.2+f,min(abs(dist-2.),abs(dist-13.)));
        float along = folded.x < folded.y ? uv.y/px.y : uv.x/px.x;
        float serration = .5+.5*sin(along*1.34);
        float press = selvedge * (1.-smoothstep(1.,4.,fwidth(along)))*serration;
        vec3 shine = vec3(1.,.91,.72)*(1.8*windowLight+.8*soft+6.2*glint) +
                     vec3(.59,.78,1.)*(bounce*.89);
        float varSeal = .74+.14*sin(uv.y*32.+uv.x*16.)+.12*sin(uv.x*61.-uv.y*13.);
        float seal = (selvedge*.091+rail*.24+.11*press)*varSeal;
        // A flat patch only reflects a fraction of the room. Let the
        // creased ridges, rather than the whole sheet, catch hard glints.
        float wrinkled = smoothstep(.008,.13,length(slope));
        float hot = max(shine.r,max(shine.g,shine.b));
        shine *= mix(.205,1.,max(selvedge,wrinkled)) / (1.+.16*hot);
        float mask = max(shine.r,max(shine.g,shine.b));
        float alpha = .016+seal+wrinkled*.047+min(.39, mask*.13) + fresnel*.33;
        vec3 col = vec3(.47,.44,.39)+seal*vec3(.72,.73,.68)+shine*.28;
        gl_FragColor=vec4(col,clamp(alpha*uWeight,0.,.84));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function contactTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  // Stacked translucent silhouettes give the same penumbra even where
  // CanvasRenderingContext2D.filter is unavailable.
  ctx.fillStyle = 'rgba(7,5,2,.19)';
  for (let i = 0; i < 18; i++) {
    ctx.globalAlpha = 1 - i / 18;
    ctx.beginPath();
    ctx.roundRect(18 - i * 0.78, 37 - i, 205 + i * 1.56, 255 + 2 * i, 4 + i * 0.55);
    ctx.fill();
  }
  ctx.globalAlpha = 0.81;
  ctx.fillStyle = '#0d0b06';
  ctx.fillRect(24, 34, 204, 255);
  return new THREE.CanvasTexture(c);
}

/**
 * Keepsake card ("YOU'RE TURTLEY AWESOME") wrapped inside its crinkled clear
 * cellophane sleeve resting on the dark walnut desk off the right margin of the journal.
 */
export class TurtleCard {
  public readonly group: THREE.Group;
  public readonly artwork: HTMLCanvasElement;
  private readonly cardMesh: THREE.Mesh;
  private readonly sleeveMesh: THREE.Mesh;
  private readonly flapMesh: THREE.Mesh;
  private readonly cardFaceMat: THREE.MeshStandardMaterial;
  private readonly cardEdgeMat: THREE.MeshStandardMaterial;
  private readonly sleeveMat: THREE.ShaderMaterial;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shadowMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private shadowScale = 0;
  private readonly flapMat: THREE.MeshStandardMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly basePos = new THREE.Vector3(3.03, -0.62, DESK_Z + 0.01);
  private readonly normal = new THREE.Vector3(0, 0, 1);
  private readonly up = new THREE.Vector3(0, 0, 1);
  private readonly align = new THREE.Quaternion();
  private baseRotZ = -0.19;
  private onPage = false;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'teeny-turtle-keepsake-card';
    this.group.position.copy(this.basePos);
    this.group.rotation.set(0, 0, this.baseRotZ);

    const { width: cardWidth, height: cardHeight, thickness: cardThickness } = CARD_SIZE;

    this.artwork = document.createElement('canvas');
    const cardTex = cardTexture(this.artwork);
    const sleeve = sleeveTexture();
    const contact = contactTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x170d09,
      map: contact,
      transparent: true,
      depthWrite: false,
    });
    const shadowGeo = new THREE.PlaneGeometry(cardWidth * 1.25, cardHeight * 1.25, 12, 16);
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.shadowMesh.position.z = -0.004;
    this.shadowMesh.name = 'card-shadow';
    this.shadowMesh.renderOrder = 2;
    this.group.add(this.shadowMesh);
    this.disposables.push(cardTex, sleeve, contact, shadowGeo, this.shadowMat);

    // Matte printed front face
    this.cardFaceMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c8d7e7'),
      map: cardTex,
      roughness: 0.99,
      envMapIntensity: 0.21,
      metalness: 0.0,
      transparent: true,
      opacity: 1.0,
    });

    // Warm cream cardstock cut edge
    this.cardEdgeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#dddad0'),
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 1.0,
    });

    const cardGeo = new THREE.BoxGeometry(cardWidth, cardHeight, cardThickness, 20, 24, 1);
    const cut = cardGeo.attributes.position;
    for (let i = 0; i < cut.count; i++) {
      const x = cut.getX(i),
        y = cut.getY(i);
      const bow = 0.004 * Math.sin(3.3 * x + 0.12) * Math.sin(4 * y);
      const curl = 0.014 * Math.pow(Math.abs(x * y) * 1.43, 8);
      cut.setZ(i, cut.getZ(i) + bow + curl);
    }
    cardGeo.computeVertexNormals();
    this.cardMesh = new THREE.Mesh(cardGeo, [
      this.cardEdgeMat, // +x
      this.cardEdgeMat, // -x
      this.cardEdgeMat, // +y
      this.cardEdgeMat, // -y
      this.cardFaceMat, // +z (front printed face!)
      this.cardEdgeMat, // -z (back)
    ]);
    this.cardMesh.position.set(0, 0, cardThickness * 0.5);
    this.cardMesh.renderOrder = 3;
    this.group.add(this.cardMesh);
    this.disposables.push(cardGeo);

    // Subtle physical 3D curled peel flap sitting right on the foam adhesive dot
    const flapGeo = new THREE.PlaneGeometry(0.096, 0.105, 14, 8);
    const fPos = flapGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const fx = fPos.getX(i);
      const fy = fPos.getY(i);
      const curl = Math.pow(THREE.MathUtils.clamp((fx + 0.058) / 0.116, 0, 1), 1.8) * 0.018;
      const edge = THREE.MathUtils.smoothstep(Math.abs(fy), 0.027, 0.052);
      const bevel = edge * Math.sin(67 * fx + 21 * fy) * 0.008;
      fPos.setXYZ(i, fx * (1 - edge * 0.25), fy + bevel, curl + 0.003 * Math.cos(39 * fy));
    }
    flapGeo.computeVertexNormals();
    this.flapMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f7f6f1'),
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    this.flapMesh = new THREE.Mesh(flapGeo, this.flapMat);
    // Align over center dot (W*0.5+4, H*0.51 in canvas -> local +0.006, -0.018)
    this.flapMesh.position.set(0.006, -0.018, cardThickness + 0.002);
    this.flapMesh.rotation.z = 0.61;
    this.flapMesh.renderOrder = 4;
    this.group.add(this.flapMesh);
    this.disposables.push(flapGeo, this.flapMat);

    // Slightly oversized clear crinkled cellophane outer sleeve catching warm HDR highlights
    const { sleeveWidth: sleeveW, sleeveHeight: sleeveH } = CARD_SIZE;
    const sleeveGeo = new THREE.PlaneGeometry(sleeveW, sleeveH, 64, 78);
    const sPos = sleeveGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sy = sPos.getY(i);
      const wave = Math.sin(sx * 9.5 + sy * 6.2) * 0.0038 + Math.cos(sx * 14.0 - sy * 11.0) * 0.0025;
      // Gently curl outer margins down slightly over cardstock edges
      const edgeDrop =
        -Math.pow(Math.max(0, Math.abs(sx) - cardWidth * 0.48) / 0.09, 2) * 0.014 -
        Math.pow(Math.max(0, Math.abs(sy) - cardHeight * 0.48) / 0.1, 2) * 0.014;
      const edge = Math.max(Math.abs(sx) / sleeveW, Math.abs(sy) / sleeveH);
      const seam = THREE.MathUtils.smoothstep(edge, 0.43, 0.5);
      const drape = Math.sin(6.2 * sx + 3.5 * sy) + 0.28 * Math.sin(23 * sy - 15.3 * sx);
      const pinch = Math.cos(3.1 * sx + 7.2 * sy) * Math.sin(15 * sx + 19 * sy);
      sPos.setXYZ(
        i,
        sx + seam * drape * 0.0031,
        sy + seam * pinch * 0.004,
        wave + edgeDrop + seam * (drape * 0.004 + pinch * 0.0033),
      );
    }
    sleeveGeo.computeVertexNormals();

    this.sleeveMat = createSleeveMaterial(sleeve);
    this.sleeveMesh = new THREE.Mesh(sleeveGeo, this.sleeveMat);
    this.sleeveMesh.position.set(0, 0.012, cardThickness + 0.026);
    this.sleeveMesh.renderOrder = 5;
    this.group.add(this.sleeveMesh);
    this.disposables.push(sleeveGeo);

    this.disposables.push(this.cardFaceMat, this.cardEdgeMat, this.sleeveMat);

    this.group.visible = false;
  }

  public setLayout(rightReach: number, pageHeightScale = 1): void {
    // A narrow desk would crop the message. Rest it on the reserved lower
    // corner instead, matching the local slope and moving clear of page turns.
    this.onPage = rightReach < 3.12;
    if (this.onPage) {
      const scale = THREE.MathUtils.clamp(pageHeightScale * 0.414, 0.26, 0.6);
      getPageSurfacePointAndNormal(0.825, 0.157, this.basePos, this.normal);
      this.basePos.y *= pageHeightScale;
      this.normal.y /= pageHeightScale;
      this.normal.normalize();
      this.align.setFromUnitVectors(this.up, this.normal);
      this.basePos.z += 0.024;
      this.group.scale.setScalar(scale);
      this.baseRotZ = -0.123;
      if (this.shadowScale !== pageHeightScale) this.fitShadow(pageHeightScale);
    } else {
      const cap = THREE.MathUtils.mapLinear(
        THREE.MathUtils.clamp(pageHeightScale, 0.65, 1),
        0.65,
        1,
        0.66,
        0.84,
      );
      const scale = THREE.MathUtils.clamp((rightReach - 2.17) / 1.95, 0.43, cap);
      this.group.scale.setScalar(scale);
      this.basePos.set(2.17 + scale * 0.97, 0.38 - scale * 0.99, DESK_Z + 0.01);
      this.align.identity();
      this.baseRotZ = -0.185;
      if (this.shadowScale !== 0) this.fitShadow(0);
    }
  }

  // Only rebuild on layout changes. Project the contact patch onto the
  // curved stock to avoid the square cut-off of a planar decal at the gutter.
  private fitShadow(heightScale: number): void {
    const geometry = this.shadowMesh.geometry;
    const points = geometry.attributes.position;
    const basis = new THREE.Matrix4()
      .makeRotationFromQuaternion(this.align)
      .multiply(new THREE.Matrix4().makeRotationZ(this.baseRotZ))
      .scale(this.group.scale);
    const p = new THREE.Vector3();
    for (let i = 0; i < points.count; i++) {
      if (heightScale === 0) {
        points.setZ(i, 0);
        continue;
      }
      p.set(points.getX(i), points.getY(i), 0).applyMatrix4(basis).add(this.basePos);
      const paper = pageSurfaceHeight(p.x / 4 + 0.5, p.y / (4 * heightScale) + 0.5);
      points.setZ(i, (paper - p.z + 0.006) / basis.elements[10]);
    }
    points.needsUpdate = true;
    this.shadowScale = heightScale;
  }

  public update(visibility: number, warmth = 0, liftHeight = 0): void {
    this.group.visible = visibility > 0.01;
    if (!this.group.visible) return;
    const eased = THREE.MathUtils.smoothstep(visibility, 0, 1);
    const lift = this.onPage ? liftHeight : 0;
    const height = THREE.MathUtils.clamp(lift, 0, 1) * .62;
    this.group.position.copy(this.basePos);
    this.group.position.x += (1 - eased) * (this.onPage ? 0.04 : 0.13) - height * 0.115;
    this.group.position.z += (1 - eased) * 0.032 + height;
    this.group.quaternion.copy(this.align);
    this.group.rotateZ(this.baseRotZ - (1 - eased) * 0.04);
    this.cardFaceMat.opacity = this.cardEdgeMat.opacity = eased;
    this.flapMat.opacity = 0.92 * eased;
    this.sleeveMat.uniforms.uWeight.value = eased * (0.65 + warmth * 0.18);
    this.shadowMat.opacity = eased * (1 - Math.min(1, height)) * (this.onPage ? 0.74 : 0.98);
    this.shadowMesh.position.z = -0.004 - height / this.group.scale.z;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
