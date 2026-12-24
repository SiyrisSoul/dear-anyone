import { MathUtils } from 'three';

/**
 * Clear the 0.87-unit paper curl before the peel reaches the keepsakes.
 * The descending half eases back to the authored lift after the curl leaves.
 * Zero authored lift also covers the reduced-motion instant page replacement.
 */
export function keepsakeLift(authoredLift: number, turnProgress = 0): number {
  const lift = MathUtils.clamp(authoredLift, 0, 1);
  if (lift === 0) return 0;
  const rise = MathUtils.smoothstep(turnProgress, 0, 0.068);
  const descent = 1 - MathUtils.smoothstep(turnProgress, 0.62, 0.97);
  const clearance = rise * descent * (0.98 + 0.065 * Math.sin(Math.PI * turnProgress));
  return Math.max(lift * 0.62, clearance);
}
