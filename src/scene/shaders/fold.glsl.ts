// Coordinates shared by the roller, the stock underneath it and the desk.
// The straight end of the upturned leaf shades the still-flat side.
export const FOLD_GLSL = /* glsl */ `
float bendAxis(float t, float v) {
  return 1.035 - 1.58 * t + (v - .5) * .17 * sin(t * 3.14159);
}
float bendRadius(float t) {
  return mix(.41,.32,smoothstep(.32,.78,t));
}
float wrapReach(float t) {
  return mix(5.6,.024,smoothstep(.28,.945,t));
}
float foldShadow(float t, vec2 uv) {
  float axis = bendAxis(t, uv.y);
  float arc = bendRadius(t) * .25;
  float gap = uv.x - axis - arc;
  float sweep = 1. - smoothstep(.018,.177,gap);
  float contact = 1. - smoothstep(-.006,.066,gap);
  float release = 1. - smoothstep(.55,.755,t);
  return sweep * (.54 + .35 * contact) * release;
}
float flapShadow(float t, vec2 uv) {
  float axis = bendAxis(t,uv.y);
  float arc = bendRadius(t) * .25;
  float lip = 2. * axis + 3.14159 * arc - 1.;
  float shade = smoothstep(lip - .273,lip - .024,uv.x);
  return shade * smoothstep(.3,.75,(1.-axis)/(3.14159*arc)) * (1.-smoothstep(axis,axis+.10,uv.x));
}
`;
