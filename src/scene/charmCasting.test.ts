import { describe, expect, it } from 'vitest';
import { castCharm, LIGHT_SIZE } from './charmCasting';

describe('glass casting', () => {
  it.each([true, false])('makes a closed, consistently wound surface (coarse = %s)', coarse => {
    const { positions, normals, indices, light } = castCharm(coarse);
    expect(positions.length).toBe(normals.length);
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(positions.length / 3).toBeLessThan(65536);
    let maxError = 0;
    for (let i = 0; i < normals.length; i += 3) {
      const n = Math.hypot(normals[i], normals[i+1], normals[i+2]);
      maxError = Math.max(maxError, Math.abs(1 - n));
    }
    expect(maxError).toBeLessThan(.0001);

    // Every edge must have exactly one triangle on each side. Catch small
    // holes around the toes and pinches where the head joins the shell.
    const edges = new Set<number>();
    for (let i = 0; i < indices.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = indices[i+j], b = indices[i+(j+1)%3];
        edges.add(a*65536+b);
      }
    }
    expect(edges.size).toBe(indices.length);
    expect([...edges].every(key => edges.has((key % 65536)*65536 + Math.floor(key/65536)))).toBe(true);
    expect(light.length).toBe(LIGHT_SIZE*LIGHT_SIZE);
    expect(light.some(v => v > 120)).toBe(true);
    expect(light.slice(0,LIGHT_SIZE).every(v => !v)).toBe(true);
  });
});
