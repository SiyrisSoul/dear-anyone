import * as THREE from 'three';
import { keepsakeLift } from './keepsakeLift';
import { DESK_Z } from './DeskEnvironment';
import { getPageSurfacePointAndNormal } from './JournalGeometry';

function seededRand(seed: number): number {
  const s = Math.sin(seed * 91.3458) * 47453.5453;
  return s - Math.floor(s);
}

/**
 * Draws one of the 3 adorable olive-yellow illustrated cartoon baby turtles
 * in the printed row.
 *   - 'walk-right': walking right, head raised, happy closed smile eye
 *   - 'upside-down': playfully flipped on its shell waving tiny feet, open cute eye
 *   - 'look-up-right': gentle smiling pose tilted upward-right
 */
function drawCartoonTurtle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pose: 'walk-right' | 'upside-down' | 'look-up-right',
  scale = 1.0,
): void {
  const skinBase = '#cbc96f';
  const skinShade = '#aeb155';
  const shellDark = '#898d3c';
  const shellPlate = '#b9bb5c';
  const lineCol = '#666a2e';
  const faceCol = '#3b3e22';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  if (pose === 'walk-right') {
    // Far hind & front stubby feet
    ctx.fillStyle = skinShade;
    ctx.beginPath();
    ctx.ellipse(-42, 34, 13, 18, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(26, 36, 13, 17, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Cute domed olive shell
    ctx.save();
    ctx.translate(-8, 12);
    ctx.rotate(-0.18);
    ctx.fillStyle = shellDark;
    ctx.beginPath();
    ctx.ellipse(0, 0, 52, 40, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(50, 14);
    ctx.quadraticCurveTo(0, 26, -50, 14);
    ctx.closePath();
    ctx.fill();

    // Shell inner plate polygons
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';

    const drawPlate = (pts: Array<[number, number]>, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    drawPlate(
      [
        [-22, -24],
        [18, -26],
        [24, -4],
        [0, 6],
        [-26, -4],
      ],
      shellPlate,
    );
    drawPlate(
      [
        [-45, 2],
        [-28, -2],
        [-20, 14],
        [-44, 14],
      ],
      '#a8aa4f',
    );
    drawPlate(
      [
        [26, -2],
        [45, 2],
        [44, 14],
        [18, 14],
      ],
      '#a8aa4f',
    );
    ctx.restore();

    // Neck collar & plump head raised right
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(30, -8, 22, 18, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(46, -34, 34, 30, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Neck band shadow
    ctx.strokeStyle = '#929642';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(14, -4);
    ctx.quadraticCurveTo(34, 4, 44, -8);
    ctx.stroke();

    // Near plump feet
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(-28, 38, 13, 21, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(18, 40, 13, 20, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-56, 28, 10, 7, -0.5, 0, Math.PI * 2);
    ctx.fill();

    // Sweet happy closed smiling eye arc & gentle smile
    ctx.strokeStyle = faceCol;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(54, -38, 8.5, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(64, -22);
    ctx.quadraticCurveTo(73, -18, 76, -24);
    ctx.stroke();
  } else if (pose === 'upside-down') {
    // Flipped playfully on its curved shell waving tiny feet upward!
    ctx.save();
    ctx.rotate(0.24);

    // Back feet sticking up-right
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(48, -28, 18, 12, -0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(38, -44, 15, 11, -1.0, 0, Math.PI * 2);
    ctx.fill();

    // Inverted rounded shell cradle
    ctx.fillStyle = shellDark;
    ctx.beginPath();
    ctx.ellipse(8, 14, 54, 42, 0.18, 0, Math.PI);
    ctx.quadraticCurveTo(-48, -4, -34, -20);
    ctx.quadraticCurveTo(10, -4, 54, -14);
    ctx.closePath();
    ctx.fill();

    // Decorative shell plates underneath
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    const plates: Array<Array<[number, number]>> = [
      [
        [-24, 10],
        [4, 8],
        [10, 32],
        [-14, 34],
        [-30, 22],
      ],
      [
        [12, 8],
        [42, 10],
        [36, 30],
        [16, 34],
      ],
      [
        [-18, 36],
        [10, 36],
        [4, 52],
        [-24, 48],
      ],
    ];
    for (const poly of plates) {
      ctx.fillStyle = shellPlate;
      ctx.beginPath();
      poly.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Belly band & waving front feet
    ctx.fillStyle = '#909441';
    ctx.beginPath();
    ctx.ellipse(0, -10, 36, 18, 0.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(-28, -28, 26, 14, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-10, -34, 22, 13, 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Playful oversized head peeking left-down
    ctx.beginPath();
    ctx.ellipse(-52, 8, 34, 30, 0.25, 0, Math.PI * 2);
    ctx.fill();

    // Cute wide open eye with tiny white highlight dot
    ctx.fillStyle = faceCol;
    ctx.beginPath();
    ctx.ellipse(-58, 4, 6.2, 7.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5f4ec';
    ctx.beginPath();
    ctx.arc(-60, 1.5, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Tiny gentle smile curve
    ctx.strokeStyle = faceCol;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-76, 18);
    ctx.quadraticCurveTo(-69, 25, -62, 22);
    ctx.stroke();

    ctx.restore();
  } else {
    // 'look-up-right': smiling sweetly looking upward-right
    ctx.fillStyle = skinShade;
    ctx.beginPath();
    ctx.ellipse(-36, 36, 13, 18, 0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(-12, 14);
    ctx.rotate(-0.28);
    ctx.fillStyle = shellDark;
    ctx.beginPath();
    ctx.ellipse(0, 0, 50, 38, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(48, 14);
    ctx.quadraticCurveTo(0, 24, -48, 14);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    const drawPlate = (pts: Array<[number, number]>, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    drawPlate(
      [
        [-20, -24],
        [18, -24],
        [24, -2],
        [-2, 6],
        [-24, -2],
      ],
      shellPlate,
    );
    drawPlate(
      [
        [-42, 4],
        [-24, 0],
        [-18, 14],
        [-40, 14],
      ],
      '#a8aa4f',
    );
    drawPlate(
      [
        [24, 0],
        [42, 4],
        [40, 14],
        [16, 14],
      ],
      '#a8aa4f',
    );
    ctx.restore();

    // Raised head looking softly up-right
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(18, -10, 20, 18, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(30, -36, 33, 29, -0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#929642';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(6, -6);
    ctx.quadraticCurveTo(22, 4, 34, -8);
    ctx.stroke();

    // Near plump stepping paws & stubby tail
    ctx.fillStyle = skinBase;
    ctx.beginPath();
    ctx.ellipse(-20, 38, 13, 20, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(22, 34, 13, 20, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-56, 30, 10, 7, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Closed serene smile eye & soft smile
    ctx.strokeStyle = faceCol;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(32, -40, 8.2, Math.PI * 1.15, Math.PI * 1.88);
    ctx.stroke();

    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(46, -24);
    ctx.quadraticCurveTo(54, -22, 57, -28);
    ctx.stroke();
  }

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
function createCardTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 1280;
  const canvas = document.createElement('canvas');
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

  // 1. Top title line: "YOU'RE TURTLEY AWESOME"
  ctx.save();
  ctx.fillStyle = '#252726';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 54px "Trebuchet MS", Arial, sans-serif';
  // Draw with gentle rounded slightly quirky spacing
  const title = "YOU'RE TURTLEY AWESOME";
  const tracking = 3.0;
  let totalW = 0;
  for (let i = 0; i < title.length; i++) {
    totalW += ctx.measureText(title[i]).width + (i < title.length - 1 ? tracking : 0);
  }
  ctx.translate(W * 0.5, 0);
  ctx.scale((W * 0.82) / totalW, 1);
  ctx.translate(-W * 0.5, 0);
  let curX = W * 0.5 - totalW * 0.5;
  for (let i = 0; i < title.length; i++) {
    const ch = title[i];
    const cw = ctx.measureText(ch).width;
    const microY = Math.sin(i * 2.1) * 1.1;
    ctx.fillText(ch, curX + cw * 0.5, 136 + microY);
    curX += cw + tracking;
  }
  ctx.restore();

  // 2. Row of 3 cute hand-illustrated olive-yellow cartoon baby turtles
  drawCartoonTurtle(ctx, 250, 338, 'walk-right', 1.56);
  drawCartoonTurtle(ctx, 522, 338, 'upside-down', 1.52);
  drawCartoonTurtle(ctx, 776, 338, 'look-up-right', 1.57);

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

  // Subtle torn paper peel crease shadow
  ctx.fillStyle = 'rgba(84, 80, 72, 0.34)';
  ctx.beginPath();
  ctx.moveTo(dotX - 30, dotY + 6);
  ctx.quadraticCurveTo(dotX - 6, dotY + 26, dotX + 26, dotY + 14);
  ctx.quadraticCurveTo(dotX + 2, dotY + 2, dotX - 30, dotY + 6);
  ctx.closePath();
  ctx.fill();

  // Curled pale paper adhesive flap highlight
  ctx.fillStyle = '#f8f7f3';
  ctx.strokeStyle = 'rgba(150, 146, 136, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(dotX - 32, dotY - 18);
  ctx.quadraticCurveTo(dotX + 2, dotY - 8, dotX + 30, dotY + 12);
  ctx.quadraticCurveTo(dotX - 8, dotY + 24, dotX - 28, dotY + 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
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
  const bodyFont = '400 55px "Kalam", "Bradley Hand", "Segoe Print", sans-serif';
  ctx.font = bodyFont;
  const bodyScale = Math.min(1.15, (W * 0.84) / ctx.measureText('whenever you need a little cheer.').width);
  ctx.translate(W * 0.5, 0);
  ctx.scale(bodyScale, 1);
  ctx.translate(-W * 0.5, 0);

  ctx.fillText('All day, every day', W * 0.5, 1006);
  ctx.fillText('Teeny Turtle is always here,', W * 0.5, 1104);

  // Line 3 with crisp little outlined heart inside "y♡u"
  const prefix = 'whenever y';
  const suffix = 'u need a little cheer.';
  const heartGap = 32;
  const preW = ctx.measureText(prefix).width;
  const sufW = ctx.measureText(suffix).width;
  const line3W = preW + heartGap + sufW;
  const startX = W * 0.5 - line3W * 0.5;
  const line3Y = 1200;

  ctx.textAlign = 'left';
  ctx.fillText(prefix, startX, line3Y);
  drawOutlinedHeart(ctx, startX + preW + heartGap * 0.5, line3Y + 3, 17, '#2b2d2b');
  ctx.fillText(suffix, startX + preW + heartGap, line3Y);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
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
  ctx.strokeStyle = 'rgba(255,251,230,.31)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = 'rgba(255,246,218,.042)';
  ctx.fillRect(2, 4, 30, h - 8);
  ctx.fillRect(w - 32, 4, 30, h - 8);
  ctx.fillRect(2, 8, w - 4, 22);
  ctx.fillRect(2, h - 17, w - 4, 15);
  ctx.fillRect(2, h * 0.19, w - 4, 7);
  for (let i = 1; i <= 170; i++) {
    const x = seededRand(i * 5.6);
    const y = seededRand(i * 2.4);
    const edge = i % 4;
    const gathered = i > 64;
    ctx.save();
    ctx.translate(
      gathered && edge < 2 ? (edge === 0 ? 0 : w) : w * x,
      gathered && edge >= 2 ? (edge === 2 ? 0 : h) : h * y,
    );
    ctx.rotate((seededRand(i * 3.4) - 0.5) * 1.08 + [0, Math.PI, Math.PI / 2, -Math.PI / 2][edge]);
    const len = (gathered ? 160 : 126) * seededRand(i * 2.81) + 26;
    const size = seededRand(i * 0.33) * 9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.085, size * 0.9, len * 0.27, size * 0.4);
    ctx.quadraticCurveTo(len * 0.42, -size * 0.8, len, size * 0.9);
    ctx.quadraticCurveTo(len * 0.48, -size * 0.94, len * 0.35, -size * 0.2);
    ctx.closePath();
    ctx.fillStyle = gathered ? 'rgba(255,255,249,.091)' : 'rgba(255,255,240,.046)';
    ctx.fill();
    ctx.lineWidth = gathered ? 1.4 : 0.8;
    ctx.strokeStyle = gathered ? 'rgba(255,255,249,.36)' : 'rgba(255,255,240,.1)';
    ctx.stroke();
    ctx.translate(-1, 3);
    ctx.strokeStyle = gathered ? 'rgba(66,48,28,.12)' : 'rgba(66,48,28,.05)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, size * 0.95);
    ctx.stroke();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function contactTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(8,5,4,.76)';
  ctx.filter = 'blur(6px)';
  ctx.fillRect(20, 32, 202, 254);
  ctx.filter = 'blur(2px)';
  ctx.fillRect(26, 34, 204, 252);
  return new THREE.CanvasTexture(c);
}

/**
 * Keepsake card ("YOU'RE TURTLEY AWESOME") wrapped inside its crinkled clear
 * cellophane sleeve resting on the dark walnut desk off the right margin of the journal.
 */
export class TurtleCard {
  public readonly group: THREE.Group;
  private readonly cardMesh: THREE.Mesh;
  private readonly sleeveMesh: THREE.Mesh;
  private readonly flapMesh: THREE.Mesh;
  private readonly cardFaceMat: THREE.MeshStandardMaterial;
  private readonly cardEdgeMat: THREE.MeshStandardMaterial;
  private readonly sleeveMat: THREE.MeshBasicMaterial;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shadowMesh: THREE.Mesh;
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

    const cardWidth = 1.48;
    const cardHeight = 1.84;
    const cardThickness = 0.016;

    const cardTex = createCardTexture();
    const sleeve = sleeveTexture();
    const contact = contactTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x170d09,
      map: contact,
      transparent: true,
      depthWrite: false,
    });
    const shadowGeo = new THREE.PlaneGeometry(cardWidth * 1.25, cardHeight * 1.25);
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.shadowMesh.position.z = -0.004;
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

    const cardGeo = new THREE.BoxGeometry(cardWidth, cardHeight, cardThickness);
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
    const flapGeo = new THREE.PlaneGeometry(0.115, 0.088, 10, 4);
    const fPos = flapGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const fx = fPos.getX(i);
      const fy = fPos.getY(i);
      const curl = Math.pow(THREE.MathUtils.clamp((fx + 0.058) / 0.116, 0, 1), 1.8) * 0.018;
      fPos.setXYZ(i, fx, fy, curl);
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
    this.flapMesh.rotation.z = -0.35;
    this.flapMesh.renderOrder = 4;
    this.group.add(this.flapMesh);
    this.disposables.push(flapGeo, this.flapMat);

    // Slightly oversized clear crinkled cellophane outer sleeve catching warm HDR highlights
    const sleeveW = cardWidth + 0.1;
    const sleeveH = cardHeight + 0.14;
    const sleeveGeo = new THREE.PlaneGeometry(sleeveW, sleeveH, 24, 28);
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
      const ripple = THREE.MathUtils.smoothstep(edge, 0.44, 0.5) * Math.sin(24 * sx + 11 * sy) * 0.014;
      sPos.setXYZ(i, sx + ripple * 0.8, sy + ripple, wave + edgeDrop);
    }
    sleeveGeo.computeVertexNormals();

    this.sleeveMat = new THREE.MeshBasicMaterial({
      map: sleeve,
      color: new THREE.Color(1.28, 1.19, 1.04),
      transparent: true,
      depthWrite: false,
    });
    this.sleeveMesh = new THREE.Mesh(sleeveGeo, this.sleeveMat);
    this.sleeveMesh.position.set(0, 0.012, cardThickness + 0.019);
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
    }
  }

  public update(visibility: number, warmth = 0, liftHeight = 0, turnProgress = 0): void {
    this.group.visible = visibility > 0.01;
    if (!this.group.visible) return;
    const eased = THREE.MathUtils.smoothstep(visibility, 0, 1);
    const lift = this.onPage ? liftHeight : 0;
    const height = keepsakeLift(lift, turnProgress);
    this.group.position.copy(this.basePos);
    this.group.position.x += (1 - eased) * (this.onPage ? 0.04 : 0.13) - height * 0.115;
    this.group.position.z += (1 - eased) * 0.032 + height;
    this.group.quaternion.copy(this.align);
    this.group.rotateZ(this.baseRotZ - (1 - eased) * 0.04);
    this.cardFaceMat.opacity = this.cardEdgeMat.opacity = eased;
    this.flapMat.opacity = 0.92 * eased;
    this.sleeveMat.opacity = eased * (0.43 + warmth * 0.21);
    this.shadowMat.opacity = eased * (1 - Math.min(1, height)) * (this.onPage ? 0.49 : 0.98);
    this.shadowMesh.position.z = -0.004 - height / this.group.scale.z;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
