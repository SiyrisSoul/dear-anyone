// A very small spherical cap on the fibre bed. The reflected window moves
// with the eye. The tide mark and feathering remain fixed to the stock.
export const DEW_GLSL = /* glsl */ `
uniform float uDew;

vec3 onPaper(vec3 color, vec2 uv, float tooth, vec3 eye, float aspect) {
  if (uDew < .001 || uScript.w < .001) return color;
  float rad = uScript.w;
  vec2 q = (uv - uScript.yz) * vec2(1.,aspect) / rad;
  if (max(abs(q.x),abs(q.y)) > 3.1) return color;
  float wet = smoothstep(.39,1.,uDew);
  float arrival = smoothstep(0.,.48,uDew);
  float fibre = vnoise(q * vec2(11.7, 23.9)) - .5;
  float mark = length(q * vec2(1.,.895)) + .091 * (tooth-.5) + .095 * fibre;
  float edge = mark - (.71 + .94 * sqrt(wet));
  float tide = 1. - smoothstep(-.22,.16,edge);
  color *= 1. - wet * tide * vec3(.238,.194,.144);
  color *= 1. - wet * exp(-17.*abs(edge+.074)) * .125;

  // Shallow shadow displaced opposite the key light. The shadow tightens
  // as water settles and the film at the edge loses height.
  q *= vec2(1.12,.943);
  q.x += .1*q.y;
  float size = (.29 + .71 * sqrt(arrival) - .16 * wet);
  vec2 p = q / size;
  vec2 shadowUV = p + vec2(.245,.32) * (1. - .32*wet);
  color *= 1. - .52 * arrival * exp(-1.32 * dot(shadowUV,shadowUV));
  float r = length(p);
  float aa = max(.024, .00067 / rad);
  float inside = 1. - smoothstep(.95-aa, 1.+aa, r);
  if (inside < .001) return color;
  float height = sqrt(max(.001, 1. - r*r));
  vec3 normal = normalize(vec3(p * (.52 - wet * .2), height));
  vec2 reflection = reflect(-eye,normal).xy;
  float fresnel = pow(1. - clamp(dot(normal,eye),0.,1.),2.);
  float lit = dot(normal,normalize(vec3(.68,.56,.65)));
  vec3 water = color * vec3(.67,.68,.62) * (1.21 - .33 * lit);
  water = mix(water,vec3(.032,.061,.079),.58*fresnel);
  vec2 caustic = (p + vec2(.47,.49)) * vec2(1.09,1.);
  float focus = exp(-16.*dot(caustic,caustic)) * smoothstep(.1,.74,r);
  water += vec3(1.78,1.018,.365)*focus;
  vec2 point = reflection - vec2(.44,.473);
  float glint = exp(-56.*dot(point,point));
  float flare = exp(-23.*dot(point,point));
  float rim = exp(-27.*abs(r-.881)) * smoothstep(-.25,.87,lit);
  water += vec3(2.82,2.71,2.32) * glint + vec3(.36,.48,.545) * flare;
  water += rim * vec3(.42,.28,.125);
  water *= .52 + .48 * smoothstep(.0,.12,1. - r);
  return mix(color,water,inside * arrival);
}
`;
