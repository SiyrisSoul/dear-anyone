export interface CharmSurface {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  light: Uint8Array;
}

/** A soft join at the neck and toes, where the two hot lobes fused. */
function join(a: number, b: number, radius: number): number {
  const d = Math.max(0, radius - Math.abs(a - b));
  return Math.min(a, b) - .25 * d * d / radius;
}

function oval(x: number, y: number, z: number, a: number, b: number, c: number): number {
  return (Math.sqrt((x/a)**2 + (y/b)**2 + (z/c)**2) - 1) * Math.min(a,b,c);
}

/** The casting's zero surface. The underside is a single flat plane,
 * with a turned lip where the hot glass sat on the table. */
function shape(x: number, y: number, z: number): number {
  const side = Math.abs(y);
  let d = oval(x - .178, y, z - .133, .156, .155, .147);
  if (x > .26) {
    // Small hollow left by the rod, just below the nose.
    d += .012 * Math.exp(-(((y + .001)/.014)**2 + ((z - .090)/.011)**2));
  }
  d = join(d, oval(x - .046, y, z - .066, .146, .124, .081), .034);
  d = join(d, oval(x + .092, y, z - .074, .176, .169, .094), .038);
  const a = side - .169, b = side - .149;
  d = join(d, oval(x - .023 - .35*a, a, z - .020, .044, .064, .042), .021);
  d = join(d, oval(x + .207 + .82*b, b, z - .020, .052, .056, .045), .022);
  d = join(d, oval(x + .269, y, z - .028, .056, .048, .059), .026);
  // Very slight irregularity in the blown round surfaces.
  d += .00049 * Math.sin(x*32 + y*26 + z*7) * Math.cos(z*37 - y*21);
  return -join(-d, z - .001, .012);
}

/**
 * Extract a surface net once. Average the intercepts of the twelve edges
 * of each active voxel and connect adjacent cells around each crossed edge.
 * Differentiate the casting itself so the little window reflection stays
 * smooth when the charm is viewed from a few millimetres away.
 */
export function castCharm(coarse: boolean): CharmSurface {
  const step = coarse ? .0105 : .0062;
  const w = Math.ceil(.73 / step), h = Math.ceil(.54 / step), d = Math.ceil(.336 / step);
  const plane = w * h;
  const field = new Float32Array(plane * d);
  const ids = new Uint16Array(field.length);
  const vertices: number[] = [], normals: number[] = [], faces: number[] = [];
  const x0 = -.36, y0 = -.27, z0 = -.024;
  for (let k = 0, i = 0; k < d; k++) {
    for (let j = 0; j < h; j++) {
      for (let l = 0; l < w; l++, i++) field[i] = shape(x0+l*step, y0+j*step, z0+k*step);
    }
  }

  const corners = [0,1,w,w+1,plane,plane+1,plane+w,plane+w+1];
  const strides = [1,w,plane];
  const delta = .0021;
  for (let k = 0; k < d-1; k++) {
    for (let j = 0; j < h-1; j++) {
      for (let l = 0; l < w-1; l++) {
        const base = plane*k + j*w + l;
        let mask = 0;
        for (let n = 0; n < 8; n++) if (field[base+corners[n]] < 0) mask |= 1 << n;
        if (!mask || mask === 255) continue;

        let x = 0, y = 0, z = 0, count = 0;
        for (let n = 0; n < 7; n++) {
          for (let dir = 1; dir < 8; dir <<= 1) {
            if ((n & dir) || !(((mask >> n) ^ (mask >> (n+dir))) & 1)) continue;
            const a = field[base+corners[n]], b = field[base+corners[n+dir]];
            const t = a/(a-b);
            x += dir === 1 ? t : n & 1;
            y += dir === 2 ? t : (n >> 1) & 1;
            z += dir === 4 ? t : (n >> 2) & 1;
            count++;
          }
        }
        x = x0 + (l + x/count)*step;
        y = y0 + (j + y/count)*step;
        z = z0 + (k + z/count)*step;
        const id = ids[base] = vertices.length / 3;
        vertices.push(x, y, z);
        const nx = shape(x+delta,y,z) - shape(x-delta,y,z);
        const ny = shape(x,y+delta,z) - shape(x,y-delta,z);
        const nz = shape(x,y,z+delta) - shape(x,y,z-delta);
        const inverse = 1 / Math.max(1e-8,Math.sqrt(nx*nx+ny*ny+nz*nz));
        normals.push(nx*inverse,ny*inverse,nz*inverse);
        for (let axis = 0; axis < 3; axis++) {
          if (!((mask ^ (mask >> (1 << axis))) & 1)) continue;
          const u = strides[(axis+1)%3], v = strides[(axis+2)%3];
          const a = ids[base-u], b = ids[base-u-v], c = ids[base-v];
          if (mask & 1) faces.push(id, a, b, id, b, c);
          else faces.push(id, c, b, id, b, a);
        }
      }
    }
  }
  return {
    positions: new Float32Array(vertices),
    normals: new Float32Array(normals),
    indices: new Uint16Array(faces),
    light: focusLight(vertices, normals, step),
  };
}

// Trace the fixed window's light through the actual mesh once, when the
// casting is made. Keep the resulting concentration map in object space so
// its focal lines stay put while the close-up camera moves around them.
export const LIGHT_SIZE = 192;

function focusLight(positions: number[], normals: number[], step: number): Uint8Array {
  const grid = new Float32Array(LIGHT_SIZE * LIGHT_SIZE);
  // The low sun through the window, transformed into the insert's frame.
  const ix = .859, iy = -.304, iz = -.411;
  const eta = 1/1.495;
  const density = step * step * LIGHT_SIZE * LIGHT_SIZE;
  for (let i = 0; i < positions.length; i += 3) {
    let x = positions[i], y = positions[i+1], z = positions[i+2];
    if (x < .083 && z > .074 && Math.abs(y) < .158) continue; // opaque shell
    const cos = -(ix*normals[i] + iy*normals[i+1] + iz*normals[i+2]);
    if (cos < .055 || z < .002) continue;
    const k = eta*cos - Math.sqrt(1 - eta*eta*(1-cos*cos));
    const dx = eta*ix + k*normals[i];
    const dy = eta*iy + k*normals[i+1];
    const dz = eta*iz + k*normals[i+2];
    let dist = .005;
    for (let j = 0; j < 21; j++) {
      const gap = -shape(x+dx*dist, y+dy*dist, z+dz*dist);
      if (gap < .0007) break;
      dist += gap;
    }
    x += dx*dist;
    y += dy*dist;
    z += dz*dist;
    if (z > .003) {
      const eps = .002;
      const nx = shape(x+eps,y,z) - shape(x-eps,y,z);
      const ny = shape(x,y+eps,z) - shape(x,y-eps,z);
      const nz = shape(x,y,z+eps) - shape(x,y,z-eps);
      const inv = 1 / Math.max(.00001,Math.sqrt(nx*nx + ny*ny + nz*nz));
      const far = (nx*dx + ny*dy + nz*dz)*inv;
      const angle = 1 - (1 - far*far)/(eta*eta);
      if (angle <= 0) continue;
      const out = (Math.sqrt(angle) - far/eta)*inv;
      const vertical = dz/eta + out*nz;
      if (vertical >= -.05) continue;
      const flight = -(z + .006) / vertical;
      x += (dx/eta + out*nx)*flight;
      y += (dy/eta + out*ny)*flight;
    }
    const u = (x+.382)*LIGHT_SIZE;
    const v = (y+.5)*LIGHT_SIZE;
    const px = Math.floor(u), py = Math.floor(v);
    if (px < 4 || py < 4 || px+4 >= LIGHT_SIZE || py+4 >= LIGHT_SIZE) continue;
    // Finite area of the emitting pane broadens the projected point.
    const flux = density * cos * Math.exp(-dist*2.27);
    for (let j = py-4; j <= py+4; j++) {
      for (let l = px-4; l <= px+4; l++) {
        const radius = ((u-l)**2 + (v-j)**2)*.043;
        if (radius < 1) grid[j*LIGHT_SIZE+l] += flux * (1-radius)**4;
      }
    }
  }
  return Uint8Array.from(grid, value => Math.round(255 * (1-Math.exp(-value * .042))));
}
