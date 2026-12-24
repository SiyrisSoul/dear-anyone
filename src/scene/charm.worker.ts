import { castCharm } from './charmCasting';

// Topology is static. Transfer the net once, without copying or running
// field evaluation on the same thread that presents the opening animation.
self.onmessage = ({data}: MessageEvent<boolean>) => {
  const surface = castCharm(data);
  self.postMessage(surface, {transfer: [
    surface.positions.buffer, surface.normals.buffer, surface.indices.buffer, surface.light.buffer,
  ]});
};
