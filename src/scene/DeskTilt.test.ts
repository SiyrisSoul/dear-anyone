import { describe, expect, it } from 'vitest';
import { frameTilt } from './DeskTilt';

describe('desk tilt', () => {
  it('ignores hand tremor and limits the excursion', () => {
    const still = frameTilt(.21, .32, 0);
    expect(still.x).toBe(0);
    expect(still.y).toBe(0);
    expect(frameTilt(74, 180, 0).x).toBeLessThanOrEqual(1);
    expect(frameTilt(359.5, 0, 0).y).toBeCloseTo(0);
  });

  it('rotates the phone basis in either landscape orientation', () => {
    const right = frameTilt(0, 9, 0);
    expect(frameTilt(9, 0, 90).x).toBeCloseTo(right.x);
    expect(frameTilt(-9, 0, 270).x).toBeCloseTo(right.x);
    expect(frameTilt(9, 0, 90).y).toBeCloseTo(0);
  });
});
