// The bead touches the descender while it still holds its surface tension.
// Longer fibres pull blue-black ink down the stock as the meniscus flattens.
// Everything is in paper coordinates and scrubbed by the song clock.
export const DEW_GLSL = /* glsl */ `
uniform float uDew;

vec3 onPaper(vec3 color, vec2 uv, float tooth, vec3 eye, float aspect) {
  if (uDew < .001 || uScript.w < .001) return color;
  bool reprise = abs(uScript.x) > .0001;
  float rad = uScript.w;
  vec2 q = (uv - uScript.yz) * vec2(1.,aspect) / rad;
  if (q.x < -8.2 || q.x > 3.7 || q.y < -7.3 || q.y > 3.7) return color;
  float wet = smoothstep(.34,.98,uDew);
  float arrive = smoothstep(0.,.48,uDew);
  float fibres = fbm4(q * vec2(2.4,5.8)) - .5;
  float pulp = fbm4(q * 1.24 + 7.) - .5;
  float hair = vnoise(q * vec2(6.7,21.9)) - .5;

  // Dark tide mark and a branching feather of ink. Wetting travels faster
  // along the grain than across it, with pigment collecting at its front.
  vec2 w = q + vec2(.39 * pulp + .24 * fibres, .17 * hair);
  float down = max(.0,-w.y);
  float branch = .65 * sin(1.4 * down + .47) + .24 * sin(5.7 * down);
  float x = w.x + down * .71 - .48 * branch + .32 * pulp;
  float spread = length(vec2(x * .84, w.y * (q.y > 0. ? 1.23 : .42)));
  float wick = .52 * fibres + .52 * pulp + .18 * hair + .16 * (tooth-.5);
  float edge = spread + wick - (.38 + 2.03 * sqrt(wet));
  float tide = 1. - smoothstep(-.24,.16,edge);
  color *= 1. - wet * tide * vec3(.18,.146,.112);
  color *= 1. - wet * exp(-10.*abs(edge+.074)) * .086;
  float line = x + pulp * .89 + .25 * hair + .19 * (tooth - .5);
  float vein = smoothstep(.79,2.27,down);
  float thread = min(abs(line), .153 + abs(line - vein * (down - 1.35) * .52));
  thread = min(thread, .154 + abs(line + vein * (.42 * down - .24 + .28 * sin(4.*down))));
  float stain = thread * .77 + down * .181 + .98 * max(.0,q.y - .51) + wick;
  float reach = (reprise ? 1.46 : 1.27) * wet;
  float tint = smoothstep(-.57,.60,reach - stain);
  float pigment = .61 * tint + .134 * exp(-4.*abs(stain-reach)) + .69 * exp(-3.35*thread);
  pigment *= wet * tide * clamp(1. - .47 * fibres + .34 * hair, .45, 1.29);
  pigment *= (1. - .62 * smoothstep(.94,5.87,down)) * smoothstep(-.4,.32,reach - stain + .39);
  // Retain every raised fibre inside the bloom of diluted blue-black ink.
  vec3 blueInk = color * vec3(.012,.125,.224) + vec3(.002,.009,.023);
  color = mix(color, blueInk, clamp(pigment,0.,.98));

  // The lower lip moves first, stretching out from the wet handwriting.
  // Width decreases towards the point where it clings to the ink.
  q.y -= reprise ? .20 : .04;
  q.x -= q.y * .29;
  vec2 p = q / (.43 + .62 * sqrt(arrive) - .13 * wet);
  p.y *= .704;
  p.x *= 1.12 + .54 * clamp(p.y,-.32,1.);
  float r = length(p);
  float aa = clamp(fwidth(r) * .57,.016,.23);
  vec2 shadow = p + vec2(.197,.179) * (1. - .32*wet);
  color *= 1. - .43 * arrive * exp(-1.79 * dot(shadow,shadow));
  float inside = 1. - smoothstep(.97-aa,1.+aa,r);
  if (inside < .001) return color;
  float h = sqrt(max(.001,1. - r*r));
  vec3 N = normalize(vec3(p * (.62 - wet * .21), h));
  vec3 R = reflect(-eye,N);
  float fresnel = pow(1. - clamp(dot(N,eye),0.,1.), 2.);
  float key = dot(N,normalize(vec3(.68,.56,.65)));
  vec3 water = mix(color,vec3(.011,.046,.059), .48 * smoothstep(-.54,.80,key) + .42*fresnel);
  // Bend the nib stroke backwards through the cap. Attenuate by the
  // actual colour of the line at the offset location on the sheet.
  vec3 ray = refract(-eye, N, .752);
  vec2 seat = uv + ray.xy * h * rad * vec2(1.,1./aspect);
  float pen = 1. - smoothstep(.024,.29,texture2D(uPageTex,seat).g);
  water *= 1. - vec3(.79,.57,.39) * pen * h;
  // Warm inverted pool opposite the window, broken by the paper tooth.
  vec2 caustic = (p + vec2(.28,.52)) * vec2(1.08,.92);
  float focus = exp(-13.*dot(caustic,caustic)) * smoothstep(.1,.69,r);
  water += vec3(1.34,.928,.625) * focus * (.83 + .37 * tooth);
  vec2 pane = mat2(.946,-.325,.325,.946) * (R.xy - vec2(.47,.482));
  float glint = exp(-71. * dot(pane,pane));
  float window = (1. - smoothstep(.11,.215,abs(pane.x))) * (1. - smoothstep(.15,.274,abs(pane.y)));
  float bar = smoothstep(.004,.035,abs(pane.x - .051));
  water += vec3(1.62,1.87,2.32) * (glint + window * (.21 + .72 * bar)) * smoothstep(.15,.43,R.z);
  float rim = exp(-21.*abs(r-.887)) * smoothstep(-.25,.87,key);
  water += rim * vec3(.68,.54,.32);
  water *= .24 + .76 * smoothstep(-.012,.141,1. - r);
  return mix(color, water, inside * arrive);
}
`;
