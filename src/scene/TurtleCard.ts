import * as THREE from 'three';

function seededRand(seed: number): number {
  const s = Math.sin(seed * 91.3458) * 47453.5453;
  return s - Math.floor(s);
}

/**
 * Draws one of the 3 adorable olive-yellow illustrated cartoon baby turtles
 * from reference 523263E2:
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
 * Renders the 1024x1280 1:1 keepsake card texture replicating references 523263E2 & 69B8D087.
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
  ctx.font = '500 54px "Avenir Next Rounded", "Quicksand", "Trebuchet MS", "Arial Rounded MT Bold", system-ui, sans-serif';
  // Draw with gentle rounded slightly quirky spacing
  const title = "YOU'RE TURTLEY AWESOME";
  const tracking = 4.2;
  let totalW = 0;
  for (let i = 0; i < title.length; i++) {
    totalW += ctx.measureText(title[i]).width + (i < title.length - 1 ? tracking : 0);
  }
  let curX = W * 0.5 - totalW * 0.5;
  for (let i = 0; i < title.length; i++) {
    const ch = title[i];
    const cw = ctx.measureText(ch).width;
    const microY = Math.sin(i * 2.1) * 1.1;
    ctx.fillText(ch, curX + cw * 0.5, 162 + microY);
    curX += cw + tracking;
  }
  ctx.restore();

  // 2. Row of 3 cute hand-illustrated olive-yellow cartoon baby turtles
  drawCartoonTurtle(ctx, 276, 368, 'walk-right', 1.38);
  drawCartoonTurtle(ctx, 514, 372, 'upside-down', 1.40);
  drawCartoonTurtle(ctx, 748, 368, 'look-up-right', 1.36);

  // 3. Center peeled white foam adhesive dot residue ring (matches 69B8D087!)
  const dotX = W * 0.5 + 4;
  const dotY = H * 0.51;
  const dotR = 39;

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

  // Faint fine hairline lint flecks around peeled adhesive dot like 69B8D087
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
  const bodyFont =
    '400 44px "Noteworthy", "Bradley Hand", "Patrick Hand", "Segoe Print", "Avenir Next", "Trebuchet MS", sans-serif';
  ctx.font = bodyFont;

  ctx.fillText('All day, every day', W * 0.5, 922);
  ctx.fillText('Teeny Turtle is always here,', W * 0.5, 1004);

  // Line 3 with crisp little outlined heart inside "y♡u"
  const prefix = 'whenever y';
  const suffix = 'u need a little cheer.';
  const heartGap = 32;
  const preW = ctx.measureText(prefix).width;
  const sufW = ctx.measureText(suffix).width;
  const line3W = preW + heartGap + sufW;
  const startX = W * 0.5 - line3W * 0.5;
  const line3Y = 1086;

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

/**
 * Generates procedural crinkled clear cellophane outer sleeve bump + alpha sheen maps
 * inspired by reference 6D0B7FAD (diagonal crinkle creases + faint top heat-seal band).
 */
function createCellophaneTextures(): { bump: THREE.CanvasTexture; alpha: THREE.CanvasTexture } {
  const S = 512;
  const bCanvas = document.createElement('canvas');
  bCanvas.width = S;
  bCanvas.height = S;
  const bCtx = bCanvas.getContext('2d')!;

  const aCanvas = document.createElement('canvas');
  aCanvas.width = S;
  aCanvas.height = S;
  const aCtx = aCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  aCtx.fillStyle = 'rgb(52,52,52)';
  aCtx.fillRect(0, 0, S, S);

  // Diagonal crisp crinkle folds matching 6D0B7FAD
  for (let i = 0; i < 38; i++) {
    const x0 = seededRand(i * 4.7 + 1) * S;
    const y0 = seededRand(i * 6.3 + 2) * S;
    const len = 80 + seededRand(i * 8.1) * 260;
    const ang = -0.85 + seededRand(i * 3.9) * 1.1;
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;

    const gradB = bCtx.createLinearGradient(x0, y0, x1, y1);
    gradB.addColorStop(0, 'rgba(220,220,220,0)');
    gradB.addColorStop(0.45, 'rgba(235,235,235,0.45)');
    gradB.addColorStop(0.55, 'rgba(30,30,30,0.42)');
    gradB.addColorStop(1, 'rgba(128,128,128,0)');
    bCtx.strokeStyle = gradB;
    bCtx.lineWidth = 2.0 + seededRand(i * 9.3) * 4.0;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.lineTo(x1, y1);
    bCtx.stroke();

    aCtx.strokeStyle = `rgba(115,115,115,${0.08 + seededRand(i * 2.2) * 0.14})`;
    aCtx.lineWidth = 1.6 + seededRand(i * 5.7) * 2.6;
    aCtx.beginPath();
    aCtx.moveTo(x0, y0);
    aCtx.lineTo(x1, y1);
    aCtx.stroke();
  }

  // Subtle horizontal cellophane heat-seal fold bar near upper 22% (seen in 6D0B7FAD)
  const sealY = S * 0.21;
  const sealGrad = aCtx.createLinearGradient(0, sealY - 12, 0, sealY + 12);
  sealGrad.addColorStop(0, 'rgba(180,180,180,0)');
  sealGrad.addColorStop(0.5, 'rgba(215,215,215,0.34)');
  sealGrad.addColorStop(1, 'rgba(180,180,180,0)');
  aCtx.fillStyle = sealGrad;
  aCtx.fillRect(0, sealY - 12, S, 24);

  // Faint glossy crinkled side seams
  const rimGradL = aCtx.createLinearGradient(0, 0, 22, 0);
  rimGradL.addColorStop(0, 'rgba(220,220,220,0.36)');
  rimGradL.addColorStop(1, 'rgba(220,220,220,0)');
  aCtx.fillStyle = rimGradL;
  aCtx.fillRect(0, 0, 22, S);

  const rimGradR = aCtx.createLinearGradient(S - 22, 0, S, 0);
  rimGradR.addColorStop(0, 'rgba(220,220,220,0)');
  rimGradR.addColorStop(1, 'rgba(220,220,220,0.36)');
  aCtx.fillStyle = rimGradR;
  aCtx.fillRect(S - 22, 0, 22, S);

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.colorSpace = THREE.NoColorSpace;
  bump.needsUpdate = true;

  const alpha = new THREE.CanvasTexture(aCanvas);
  alpha.colorSpace = THREE.NoColorSpace;
  alpha.needsUpdate = true;

  return { bump, alpha };
}

/**
 * 1:1 keepsake card ("YOU'RE TURTLEY AWESOME") wrapped inside its crinkled clear
 * cellophane sleeve resting on the dark walnut desk off the right margin of the journal.
 */
export class TurtleCard {
  public readonly group: THREE.Group;
  private readonly cardMesh: THREE.Mesh;
  private readonly sleeveMesh: THREE.Mesh;
  private readonly flapMesh: THREE.Mesh;
  private readonly cardFaceMat: THREE.MeshStandardMaterial;
  private readonly cardEdgeMat: THREE.MeshStandardMaterial;
  private readonly sleeveMat: THREE.MeshPhysicalMaterial;
  private readonly flapMat: THREE.MeshStandardMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly basePos = new THREE.Vector3(3.22, -0.58, -0.52);
  private readonly baseRotZ = -0.15;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'teeny-turtle-keepsake-card';
    this.group.position.copy(this.basePos);
    this.group.rotation.set(0, 0, this.baseRotZ);

    const cardWidth = 1.48;
    const cardHeight = 1.84;
    const cardThickness = 0.016;

    const cardTex = createCardTexture();
    const { bump: cellBump, alpha: cellAlpha } = createCellophaneTextures();
    this.disposables.push(cardTex, cellBump, cellAlpha);

    // Matte printed front face
    this.cardFaceMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      map: cardTex,
      roughness: 0.91,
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
    const sleeveW = cardWidth + 0.10;
    const sleeveH = cardHeight + 0.14;
    const sleeveGeo = new THREE.PlaneGeometry(sleeveW, sleeveH, 24, 28);
    const sPos = sleeveGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sy = sPos.getY(i);
      const wave =
        Math.sin(sx * 9.5 + sy * 6.2) * 0.0038 +
        Math.cos(sx * 14.0 - sy * 11.0) * 0.0025;
      // Gently curl outer margins down slightly over cardstock edges
      const edgeDrop =
        -Math.pow(Math.max(0, Math.abs(sx) - cardWidth * 0.48) / 0.09, 2) * 0.014 -
        Math.pow(Math.max(0, Math.abs(sy) - cardHeight * 0.48) / 0.10, 2) * 0.014;
      sPos.setZ(i, wave + edgeDrop);
    }
    sleeveGeo.computeVertexNormals();

    this.sleeveMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#fffcf2'),
      bumpMap: cellBump,
      bumpScale: 0.011,
      roughness: 0.11,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 2.2,
      transparent: true,
      opacity: 0.44,
      alphaMap: cellAlpha,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    this.sleeveMesh = new THREE.Mesh(sleeveGeo, this.sleeveMat);
    this.sleeveMesh.position.set(0, 0.015, cardThickness + 0.010);
    this.sleeveMesh.renderOrder = 5;
    this.group.add(this.sleeveMesh);
    this.disposables.push(sleeveGeo);

    this.disposables.push(this.cardFaceMat, this.cardEdgeMat, this.sleeveMat);

    this.group.visible = false;
  }

  public update(visibility: number, warmth = 0.0): void {
    const vis = THREE.MathUtils.clamp(visibility, 0, 1);
    if (vis <= 0.01) {
      this.group.visible = false;
      return;
    }

    this.group.visible = true;
    const eased = vis * vis * (3 - 2 * vis);

    // Subtle serene settle onto the dark walnut desk surface (zero bounce)
    this.group.position.set(
      this.basePos.x + (1.0 - eased) * 0.18,
      this.basePos.y - (1.0 - eased) * 0.08,
      this.basePos.z + (1.0 - eased) * 0.03,
    );
    this.group.rotation.z = this.baseRotZ - (1.0 - eased) * 0.04;

    this.cardFaceMat.opacity = eased;
    this.cardEdgeMat.opacity = eased;
    this.flapMat.opacity = 0.92 * eased;

    const wBoost = THREE.MathUtils.clamp(warmth, 0, 1);
    this.sleeveMat.opacity = eased * (0.40 + wBoost * 0.22);
    this.sleeveMat.envMapIntensity = 2.0 + wBoost * 0.70;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
