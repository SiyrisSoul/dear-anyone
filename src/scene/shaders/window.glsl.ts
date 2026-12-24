// Sunlight blocked outside the room. Sample along the same ray on each
// surface. A lifting sheet actually crosses the light as it turns over.
export const WINDOW_GLSL = /* glsl */ `
uniform sampler2D uBranches;
uniform vec4 uWindow;
float branchShadow(vec3 world) {
  vec2 p = (world.xy - world.z * vec2(.67,.47) + vec2(.54,.86) * uWindow.z) * .118 + .5;
  vec2 breeze = sin(vec2(2.48,1.46) * uWindow.w + p.yx * 9.1) * .0044
              + sin(vec2(.71,.48) * uWindow.w + p * 4.) * .012;
  float near = textureLod(uBranches, p + breeze, 2.46 - clamp(world.z,-.4,1.) * .62).r;
  float far = textureLod(uBranches, p + vec2(.024,.038) + .68 * breeze, 3.87).r;
  return (.77 * near + .38 * far) * uWindow.x;
}
`;
