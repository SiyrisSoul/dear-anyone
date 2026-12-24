export type TiltState = 'unavailable' | 'off' | 'on' | 'pending' | 'denied';

type MotionAccess = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState> };

/** Angular displacement since the phone was held still. Handle a roll through
 * ±180° and rotate the basis with the display before applying a soft stop. */
export function frameTilt(beta: number, gamma: number, angle: number) {
  const pitch = ((beta + 540) % 360) - 180;
  const r = angle * Math.PI / 180;
  const x = gamma * Math.cos(r) + pitch * Math.sin(r);
  const y = pitch * Math.cos(r) - gamma * Math.sin(r);
  const tame = (v: number) => Math.tanh(Math.max(0, Math.abs(v) - .55) / 15) * Math.sign(v);
  return { x: tame(x), y: tame(y) };
}

/** Opt-in only. No sensor readings leave this tab, even as a preference. */
export class DeskTilt {
  private origin?: { beta: number; gamma: number; angle: number };
  private watchdog?: number;
  private active = false;
  private generation = 0;
  private readonly available = isSecureContext && 'DeviceOrientationEvent' in window && navigator.maxTouchPoints > 0;

  constructor(
    private readonly state: (state: TiltState) => void,
    private readonly aim: (x: number, y: number) => void,
  ) {
    this.state(this.available ? 'off' : 'unavailable');
  }

  private read = ({ beta, gamma }: DeviceOrientationEvent) => {
    if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma) || document.hidden) return;
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    if (!this.origin || this.origin.angle !== angle) {
      this.origin = { beta, gamma, angle };
      window.clearTimeout(this.watchdog);
      this.state('on');
    }
    const { x, y } = frameTilt(beta - this.origin.beta, gamma - this.origin.gamma, angle);
    this.aim(x, y);
  };

  private reset = () => {
    this.origin = undefined;
    this.aim(0, 0);
  };

  async toggle() {
    if (!this.available) return;
    if (this.active) return this.stop();
    const request = ++this.generation;
    this.state('pending');
    try {
      const sensor = DeviceOrientationEvent as MotionAccess;
      const access = sensor.requestPermission ? await sensor.requestPermission() : 'granted';
      if (this.generation !== request) return;
      if (access !== 'granted') return this.stop(true);
      this.active = true;
      window.addEventListener('deviceorientation', this.read);
      document.addEventListener('visibilitychange', this.reset);
      this.watchdog = window.setTimeout(() => {
        if (!this.origin) this.stop(true);
      }, 4200);
    } catch {
      if (this.generation === request) this.stop(true);
    }
  }

  stop(denied = false) {
    this.generation++;
    this.active = false;
    window.clearTimeout(this.watchdog);
    window.removeEventListener('deviceorientation', this.read);
    document.removeEventListener('visibilitychange', this.reset);
    this.state(!this.available ? 'unavailable' : denied ? 'denied' : 'off');
    this.reset();
  }
}
