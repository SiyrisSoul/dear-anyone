import * as THREE from 'three';
import { CARD_SIZE } from './TurtleCard';

export interface StudyView {
  rect: DOMRectReadOnly;
  x: number;
  y: number;
  macro: boolean;
}

// Camera insert of the charm in its original place on the adhesive dot.
// Use the actual printed stock, cellophane and glass, including their maps.
// Only the receiver, its light and the cast shadow belong to this scene.
export class KeepsakeStudy {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, .04, 80);
  private readonly print: THREE.Group;
  private readonly charm: THREE.Group;
  private readonly ground: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly footprint: THREE.MeshBasicMaterial;
  private readonly cast: THREE.MeshBasicMaterial;
  private readonly shade: THREE.Mesh;
  private readonly glass: THREE.ShaderMaterial;
  private x = 0;
  private y = 0;
  private zoom = 0;

  constructor(card: THREE.Group, turtle: THREE.Group, wood: THREE.Texture, env: THREE.Texture) {
    this.scene.environment = env;
    const key = new THREE.DirectionalLight('#ffdeab', 2.85);
    const rim = new THREE.DirectionalLight('#68adb7', .82);
    key.position.set(3.8, 3, 5.6);
    rim.position.set(-2.9, -1.6, 2.2);
    this.scene.add(key, rim, new THREE.HemisphereLight('#5f8589', '#3a1d18', .77));

    const print = this.print = card.clone();
    print.position.set(0, 0, 0);
    print.rotation.set(0, 0, -.026);
    print.scale.setScalar(1);
    print.getObjectByName('card-shadow')?.removeFromParent();
    this.scene.add(print);

    const charm = this.charm = turtle.clone();
    charm.position.set(.018, -.008, .052);
    charm.rotation.set(0, 0, 0);
    charm.scale.setScalar(.86);
    const body = charm.getObjectByName('teeny-turtle-body')!;
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, -2.19);
    body.scale.setScalar(1);
    // Sample the same grain the camera sees, through the far face of the
    // glass only in this insert. Retain the main shot's paper illumination.
    const cast = body.getObjectByName('turtle-casting') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const material = cast.material;
    this.glass = cast.material = new THREE.ShaderMaterial({
      vertexShader: material.vertexShader, fragmentShader: material.fragmentShader,
      uniforms: { ...material.uniforms, uWood: { value: wood }, uDesk: { value: 0 } },
      transparent: true,
    });
    const contact = charm.getObjectByName('turtle-contact') as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    this.footprint = contact.material = contact.material.clone();
    this.footprint.opacity = .92;
    contact.visible = true;
    contact.position.set(0, 0, 0);
    contact.rotation.copy(body.rotation);
    contact.scale.setScalar(1);
    const shade = this.shade = contact.clone();
    this.cast = shade.material = this.footprint.clone();
    this.cast.color.setHex(0x2c3e19);
    this.cast.opacity = .59;
    shade.scale.set(1.11, 1.06, 1);
    shade.position.set(-.049, -.044, -.002);
    shade.renderOrder = -1;
    charm.add(shade);
    this.scene.add(charm);

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.ShaderMaterial({
      uniforms: {
        uWood: { value: wood }, uTime: { value: 0 }, uSlide: { value: 0 }, uZoom: { value: 0 },
        uCaustic: material.uniforms.uCaustic,
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vPos;
        uniform sampler2D uWood, uCaustic;
        uniform float uTime, uSlide, uZoom;
        void main() {
          vec2 p = vPos;
          vec2 uv = mat2(.995, .099, -.099, .995) * p / 8.8 + vec2(.68,.46);
          float distanceFromFocus = abs(dot(vec3(p,.0),normalize(cameraPosition)));
          float softness = smoothstep(.127,.84,distanceFromFocus);
          vec3 wood = texture2D(uWood, uv, 4.28 * uZoom * softness).rgb;
          float crossLight = dot(p, vec2(-.55,.835)) + .046*sin(uTime*.32);
          float key = 1. - smoothstep(.39,.92,abs(crossLight));
          float fill = 1. - smoothstep(.13,.48,abs(crossLight-1.24));
          float sun = (key + .41 * fill) * smoothstep(-1.75,1.53,dot(p,vec2(.835,.55)));
          vec3 glow = vec3(.79,.54,.34) * sun;
          vec3 col = pow(wood,vec3(1.47)) * (vec3(.05,.086,.125) + glow);
          col += glow * .013 + vec3(.002,.004,.006);
          col *= 1. - .81 * smoothstep(.6,2.52,length(p));
          // Project the light traced through the actual glass. Its hot ridge
          // scatters along the grain close to the snout, in the cast shadow.
          vec2 lightUV = mat2(-.58,.814,-.814,-.58) * (p - vec2(.018,-.008)) / .86 + vec2(.382,.5);
          float pool = texture2D(uCaustic,lightUV).r;
          float edgeLight = texture2D(uCaustic,lightUV + vec2(.008,-.002)).r;
          vec3 castLight = vec3(.067,.498,.122) * pool + vec3(.27,.38,.091) * edgeLight*edgeLight;
          col *= 1. - uZoom * (.58 * smoothstep(.22,1.04,length(p)) + .16);
          col += uZoom * ((.014 + .123*wood) * exp(-10.*dot(p,p)) + castLight * (.30 + wood) * smoothstep(.013,.21,pool));
          vec2 local = mat2(.99966,.026,-.026,.99966) * (p + vec2(uSlide,0.));
          vec2 d = abs(local + vec2(.025,.023)) - vec2(.74,.92);
          float edge = length(max(d,vec2(0.))) + min(0.,max(d.x,d.y));
          col *= .24 + .76*smoothstep(-.01,.068,edge);
          col *= .58 + .42*smoothstep(-.05,.16,edge);
          gl_FragColor = vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }));
    this.ground.position.z = -.006;
    this.scene.add(this.ground);
  }

  update(view: StudyView, w: number, h: number, dt: number, time: number, reduced: boolean) {
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 6.4);
    this.zoom += (Number(view.macro) - this.zoom) * ease;
    this.x += ((reduced ? 0 : view.x) - this.x) * ease;
    this.y += ((reduced ? 0 : view.y) - this.y) * ease;
    this.ground.material.uniforms.uTime.value = time;
    // Ease the sleeve out of the frame. No enlarged, clipped message
    // behind the charm when looking at the glass under the light.
    const slide = THREE.MathUtils.smoothstep(this.zoom, 0, .86);
    this.print.position.x = -slide * 3.6;
    this.print.visible = slide < 1;
    this.ground.material.uniforms.uSlide.value = -this.print.position.x;
    this.ground.material.uniforms.uZoom.value = this.zoom;
    this.glass.uniforms.uDesk.value = this.glass.uniforms.uWood.value ? this.zoom : 0;
    this.charm.position.z = .052 - .052 * THREE.MathUtils.smoothstep(slide, .24, .52);
    this.shade.position.set(-.049 - .053 * this.zoom, -.044 - .019 * this.zoom, -.002);
    this.cast.opacity = .59 - .15 * this.zoom;
    const r = view.rect;
    const full = Math.min(r.width / (CARD_SIZE.sleeveWidth + .18), r.height / (CARD_SIZE.sleeveHeight + .13));
    const detail = Math.min(r.width / .676, r.height / .649);
    const scale = Math.max(1, THREE.MathUtils.lerp(full, detail, this.zoom));
    const distance = 5.4 - this.zoom * 3.4;
    const drift = reduced ? 0 : this.zoom * .024;
    const pitch = .17 + .697*this.zoom + this.y*(.085 + this.zoom*.246) + drift*Math.sin(.32*time);
    const yaw = this.x*(.041 + .854 * this.zoom) - .342*this.zoom + drift*Math.cos(.27*time);
    const z = .035 + .072 * this.zoom;
    // Orbit about the tabletop's normal. Looking low across the wood
    // should keep the charm upright even at the ends of a drag.
    const radius = distance * Math.sin(pitch);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(Math.sin(yaw) * radius, -Math.cos(yaw) * radius, z + distance * Math.cos(pitch));
    this.camera.lookAt(0, 0, z);
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / (2 * scale * distance)));
    this.camera.setViewOffset(w, h, (w - r.width) / 2 - r.x, (h - r.height) / 2 - r.y, w, h);
  }

  dispose() {
    this.glass.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.footprint.dispose();
    this.cast.dispose();
  }
}
