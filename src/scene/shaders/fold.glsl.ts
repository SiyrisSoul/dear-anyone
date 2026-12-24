// Coordinates shared by the roller, the stock underneath it and the desk.
// The straight end of the upturned leaf shades the still-flat side.
export const FOLD_GLSL = /* glsl */ `
float bendAxis(float t, float v) {
  return 1.035 - 1.58 * t + (v - .5) * .17 * sin(t * 3.14159);
}
float bendRadius(float t) {
  return mix(.41,.32,smoothstep(.32,.78,t));
}
// The spine stays in the stitch holes. The shoulder clears the hinge,
// then gravity settles the far edge back on the open cover.
float versoHeight(vec2 uv, float thickness) {
  float belly = .056 * sin(uv.x * 3.14159) * (.84 + .16 * sin(uv.y * 3.14159));
  return -.207 + (1. - exp(-uv.x * 11.)) * (.266 + thickness + belly)
    + .008 * sin(uv.y * 5.3) * uv.x;
}
float foldShadow(float t, vec2 uv) {
  float axis = bendAxis(t, uv.y);
  float arc = bendRadius(t) * .25;
  float gap = uv.x - axis - arc;
  float sweep = 1. - smoothstep(.018,.177,gap);
  float contact = 1. - smoothstep(-.006,.066,gap);
  float release = 1. - smoothstep(.55,.755,t);
  return sweep * (.54 + .35 * contact) * release * smoothstep(.0,.066,t);
}
float flapShadow(float t, vec2 uv) {
  float axis = bendAxis(t,uv.y);
  float arc = bendRadius(t) * .25;
  float lip = 2. * axis + 3.14159 * arc - 1.;
  float shade = smoothstep(lip - .273,lip - .024,uv.x);
  return shade * smoothstep(.3,.75,(1.-axis)/(3.14159*arc)) * (1.-smoothstep(axis,axis+.10,uv.x));
}
`;
