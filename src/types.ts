export type TrackId = 'track1' | 'track2';

export type AppMode = 'cover' | 'playing';

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';

export type VoiceKind = 'female' | 'whisper-cover' | 'male';

export type PageLayoutStyle = 'standard' | 'spaced' | 'sparse-final' | 'cover-align' | 'spoken-close';

export type MarginStyle = 'default' | 'reply' | 'centered-whisper';

export interface TrackMeta {
  id: TrackId;
  index: 0 | 1;
  fileStem: string;
  title: string;
  romanNumeral: 'I' | 'II';
  durationSec: number;
  audioUrl: string;
  coverUrl: string;
  lyricsTxtUrl: string;
  lyricsJsonUrl: string;
}

export interface RawToken {
  word: string;
  start_s: number;
  end_s: number;
  success?: boolean;
  p_align?: number;
}

export interface RawAlignmentJson {
  id: string;
  words: RawToken[];
}

export interface AlignedToken {
  tokenIndex: number;
  rawWord: string;
  start_s: number;
  end_s: number;
  charStart: number;
  charEnd: number;
  success: boolean;
  p_align: number;
}

export interface PrintedWord {
  id: string;
  lineIndex: number;
  wordIndexInLine: number;
  text: string;
  charStart: number;
  charEnd: number;
  start_s: number;
  end_s: number;
  success: boolean;
  p_align: number;
  /** Keep selected words slightly brighter after drying */
  preserveHighlight?: boolean;
  /** Special visual cue tags attached to exact lyric anchors */
  cueTag?: 'hesitate-call' | 'spacebar-gap' | 'run-together' | 'final-love-you';
}

export interface LyricLine {
  trackId?: TrackId;
  lineIndex: number;
  stanzaIndex: number;
  text: string;
  words: PrintedWord[];
  start_s: number;
  end_s: number;
  voice: VoiceKind;
  marginStyle: MarginStyle;
  /** Multiplier relative to default line height (used for progressive spacing) */
  spacingMultiplier: number;
  isBlank?: boolean;
  preserveLine?: boolean;
  glassCloseUp?: boolean;
}

export interface LyricPage {
  pageIndex: number;
  trackId: TrackId;
  lines: LyricLine[];
  start_s: number;
  end_s: number;
  /** First moment this sheet is considered active (includes lead-in / tail hold) */
  displayStart_s: number;
  displayEnd_s: number;
  /** No full page sweep when successive voices barely pause. */
  settleOnly?: boolean;
  layoutStyle: PageLayoutStyle;
  voice: VoiceKind;
  marginStyle: MarginStyle;
  spacingMultiplier: number;
  /** Optional subtle header printed in script above the first sheet of a track */
  heading?: string;
  /** Deterministic burn seed per sheet */
  burnSeed: number;
  /** Optional base burn floor for this sheet (0..1) */
  baseBurnLevel: number;
}

export interface AlignmentDiscrepancy {
  kind: 'mismatch' | 'non-monotonic' | 'invalid-range' | 'failed-align' | 'low-confidence';
  index: number;
  message: string;
  expected?: string;
  actual?: string;
}

export interface TrackTranscript {
  trackId: TrackId;
  id: string;
  fullText: string;
  tokens: AlignedToken[];
  lines: LyricLine[];
  stanzas: LyricLine[][];
  pages: LyricPage[];
  discrepancies: AlignmentDiscrepancy[];
  durationSec: number;
}

export interface TrackTimingOverride {
  /** Global per-track time shift in seconds (positive delays lyrics) */
  offsetSec: number;
  /** Optional per-line shift overrides keyed by lineIndex */
  phraseOffsets: Record<number, number>;
}

export type TimingCalibration = Record<TrackId, TrackTimingOverride>;

export interface CameraTarget {
  x: number;
  y: number;
  z: number;
  rotZ: number;
}

export interface TurtlePosOffset {
  du: number;
  dv: number;
  rotZ: number;
}

export interface CueState {
  trackId: TrackId;
  time: number;
  pageIndex: number;
  /** Outgoing page index while a physical turn curl is lifting away (null once settled) */
  outgoingPageIndex: number | null;
  /** 0..1 progress of outgoing page lifting off the seated active sheet */
  pageTurnOutProgress: number;
  /** A short free-corner flutter for the incoming sheet at tight cuts. */
  cornerSettle: number;
  /** 0..1 progress of local corner/page transition burn (strictly monotonic per sheet) */
  burnAmount: number;
  /** 0..1 slow outer-edge burn over the duration of the track */
  edgeBurnAmount: number;
  /** 0..1 intensity of glowing orange-gold ember seam (0 = cold ash) */
  emberIntensity: number;
  /** 0..1 sparse rising smoke wisps intensity */
  smokeIntensity: number;
  /** Diagonal sunlight shaft angle in radians (matches photos' upper-right beam) */
  lightShaftAngle: number;
  /** Offset of the window's light across the paper, in page widths. */
  windowOffset: number;
  /** 0..1 warmth of the main amber shaft */
  lightShaftWarmth: number;
  /** 0..1 cool petrol ambient tone (higher at Track 2 opening) */
  ambientCoolness: number;
  /** 0..1 faint embossed "I'm sorry" pressure marks (Track 1 second chorus) */
  embossApologyAmount: number;
  /** 0..1 subtle opening ghost indentations visible in still light */
  embossOpeningAmount: number;
  /** 0..1 alignment blend matching Dear-Anyone.jpg around 134s on Track 2 */
  coverAlignBlend: number;
  /** 0..1 visibility of the sculpted translucent green Teeny Turtle */
  turtleVisibility: number;
  /** 0..1 smooth arc lift height for turtle arrival and clearing turning pages */
  turtleLift: number;
  /** Calm resting pose offset choreography across Track 2 */
  turtlePosOffset: TurtlePosOffset;
  /** 0..1 visibility of the 1:1 keepsake card resting on the walnut desk */
  turtleCardVisibility: number;
  /** 0..1 warm internal refraction glow boost on the turtle */
  turtleGlow: number;
  /** 0..1 twin-flame dual warm reflections approaching on the page */
  twinFlameWarmth: number;
  /** 0..1 fine hairline vertical split-screen line */
  splitScreenLineAlpha: number;
  /** 0..1 ambient golden sunlit dust motes density (0 in reduced motion) */
  dustIntensity: number;
  /** 0..1 multiplier applied to smoothed audio energy (0 in silence & Nicole outro) */
  audioReactivityScale: number;
  /** Target camera framing */
  cameraTarget: CameraTarget;
  /** Track 1 ~58.8s marker hesitation mid-"call" */
  hesitateCallActive: boolean;
  /** Track 2 ~23.9s intentional dry skip on "space bar sticks" */
  spacebarGapActive: boolean;
  /** True on Track 2 from 135.99s onward (his response) */
  isMaleVoiceSection: boolean;
  /** 0..1 legacy page turn progress kept for backwards compatibility (0 when using turningOutMesh) */
  pageTurnProgress: number;
  /** 0..1 subtle capillary teardrop stain near lower right/bottom */
  teardropAlpha: number;
  /** True during final post-lyric silence of either track */
  isFinalSilence: boolean;
  /** True when the page should display quiet restrained framing (Track 2 darkest passage) */
  isQuietPassage: boolean;
  /** Match the angle change to the sheet boundary after layout and calibration. */
  glassDetail: boolean;
  /** Local camera clock relative to the calibrated start of this sheet. */
  pageTime: number;
}

export interface PageRenderParams {
  page: LyricPage;
  trackTime: number;
  cueState: CueState;
  viewportWidth: number;
  viewportHeight: number;
  qualityTier: QualityTier;
  /** Optional override to keep fonts readable if font loading failed */
  fontsFailed?: boolean;
  /** Texture resolution multiplier / pixel dimensions */
  widthPx: number;
  heightPx: number;
  /** True when rendering the static next sheet seen beneath a burning corner */
  isUnderSheet?: boolean;
}

export interface DebugHandle {
  openTrack: (trackId: TrackId, timeSec?: number, autoPlay?: boolean) => Promise<void>;
  returnToCover: () => void;
  seekTo: (timeSec: number) => void;
  setReducedMotion: (enabled: boolean) => void;
  setTranscriptOpen: (open: boolean) => void;
  triggerEnded: () => void;
  forceFontFallback: (failed?: boolean) => void;
  finishBootImmediate: () => void;
  getState: () => {
    mode: AppMode;
    trackId: TrackId;
    time: number;
    duration: number;
    paused: boolean;
    pageIndex: number;
    totalPages: number;
    cueState: CueState;
    reducedMotion: boolean;
    qualityTier: QualityTier;
    transcriptOpen: boolean;
    endedPromptVisible: boolean;
    canvasRenderCount: number;
    minLyricCssPx: number;
    discrepancyCount: number;
    fontsFailed: boolean;
    isHdrActive: boolean;
    colorGamut: string;
    renderWidth: number;
    renderHeight: number;
    turtleCardVisible: boolean;
    pageTurnOutProgress: number;
    turtleLift: number;
  };
}

declare global {
  interface Window {
    __DEAR_ANYONE_DEBUG__?: DebugHandle;
  }
}
