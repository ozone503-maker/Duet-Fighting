// Renderer, lighting, the arena and post effects. Physically based materials, soft shadows, filmic tone mapping,
// bloom, and a quality governor that lowers resolution on slow phones instead of dropping frames.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { isTouch, qs } from './util.js';

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHit: { value: 0 }, uHurt: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uHit, uHurt, uAspect; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float ab = 0.002 + uHit * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ab).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ab).b;
      float r = length(c * vec2(uAspect, 1.0) / max(uAspect, 1.0));
      float vig = smoothstep(0.85, 0.25, r);
      col *= mix(0.55, 1.0, vig);
      col = mix(col, col * vec3(1.6, 0.35, 0.3) + vec3(0.12, 0.0, 0.0), uHurt * (1.0 - vig * 0.7));
      col += (h(vUv * 800.0 + uTime) - 0.5) * 0.025;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class Stage {
  constructor(canvas) {
    const mobile = isTouch();
    this.mobile = mobile;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxDpr = Math.min(devicePixelRatio || 1, mobile ? 2 : 2);
    this.dpr = qs.get('dpr') ? +qs.get('dpr') : Math.min(this.maxDpr, mobile ? 1.5 : 1.75);
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.FogExp2(0x0b0614, 0.028);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.04, 120);
    this.buildEnv(); this.buildLights(); this.buildArena(); this.buildSky(); this.buildEmbers(); this.buildSparks();
    // post
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: mobile ? 2 : 4 });
    const comp = (this.composer = new EffectComposer(r, rt));
    comp.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.38, 0.45, 0.92);
    comp.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader); comp.addPass(this.final);
    comp.addPass(new OutputPass());
    this.fx = { hit: 0, hurt: 0 };
    this.ft = []; this.govT = 0;
    addEventListener('resize', () => this.resize());
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight, r = this.renderer;
    r.setPixelRatio(this.dpr); r.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr); this.composer.setSize(w, h);
    this.bloom.resolution.set(w * this.dpr * 0.5, h * this.dpr * 0.5);
    const a = w / h; this.camera.aspect = a;
    // portrait phones get a taller view so the opponent fills the screen without cropping his head
    this.camera.fov = a < 1 ? 78 : 62;
    this.camera.updateProjectionMatrix();
    this.final.uniforms.uAspect.value = a;
  }
  buildEnv() {
    // reflections come from a small neon room so metal picks up the arena's own colours
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x05030a);
    const strip = (color, x, y, z, w, h, ry = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.rotation.y = ry; m.lookAt(0, 1, 0); env.add(m);
    };
    strip(new THREE.Color(6, 5, 4.4), 0, 9, 0, 6, 6); // overhead rig
    strip(new THREE.Color(0.2, 2.6, 3.2), -8, 3, -6, 6, 1.2);
    strip(new THREE.Color(3.2, 0.3, 2.2), 8, 3, -6, 6, 1.2);
    strip(new THREE.Color(3.5, 1.2, 0.25), 0, 0.5, 10, 14, 1.5);
    strip(new THREE.Color(0.8, 0.8, 1.2), 0, 4, 8, 3, 2);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(env, 0.04).texture;
    this.scene.environmentIntensity = 0.9;
    pm.dispose();
  }
  buildLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0x6b5a9e, 0x1a0b08, 0.35));
    const key = (this.key = new THREE.SpotLight(0xfff1de, 220, 22, 0.55, 0.65, 1.6));
    key.position.set(1.4, 7.2, 3.2); key.target.position.set(0, 1, -0.4);
    key.castShadow = true; key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.camera.near = 2; key.shadow.camera.far = 14;
    s.add(key, key.target);
    const rimC = new THREE.DirectionalLight(0x3fe8ff, 2.4); rimC.position.set(-4, 3.5, -5); s.add(rimC);
    const rimM = new THREE.DirectionalLight(0xff3fb0, 2.0); rimM.position.set(4.5, 3, -4.5); s.add(rimM);
    const front = new THREE.DirectionalLight(0xffb070, 0.6); front.position.set(0, 1.5, 6); s.add(front);
  }
  buildArena() {
    const s = this.scene, R = 3.3;
    // floor: hex-plated canvas with faint glowing seams
    const map = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#2a2730'; g.fillRect(0, 0, w, h);
      const sz = 64, hh = sz * Math.sqrt(3) / 2;
      for (let y = -1; y < h / hh + 1; y++) for (let x = -1; x < w / (sz * 1.5) + 1; x++) {
        const cx = x * sz * 1.5, cy = y * hh * 2 + (x % 2 ? hh : 0);
        const v = 38 + Math.random() * 14; g.fillStyle = `rgb(${v},${v - 3},${v + 6})`;
        g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * sz * 0.93, cy + Math.sin(a) * sz * 0.93); } g.fill();
      }
      g.globalAlpha = 0.06; for (let i = 0; i < 3000; i++) { g.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    });
    map.repeat.set(3, 3);
    const rough = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { const v = 90 + Math.random() * 120 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); } }, false);
    rough.repeat.set(8, 8);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 8), new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 0.55, metalness: 0.55 }));
    floor.rotation.x = -Math.PI / 2; floor.rotation.z = Math.PI / 8; floor.receiveShadow = true; s.add(floor);
    // centre logo ring
    const logo = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.0, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.4, 1.8), transparent: true, opacity: 0.5 }));
    logo.rotation.x = -Math.PI / 2; logo.position.y = 0.003; s.add(logo);
    // apron edge and posts
    const edge = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.05, R + 0.25, 0.5, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0x15131a, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }));
    edge.position.y = -0.25; edge.rotation.y = Math.PI / 8; s.add(edge);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(R + 0.02, 0.018, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.6, 2.4) }));
    lip.rotation.x = Math.PI / 2; lip.rotation.z = Math.PI / 8; lip.position.y = 0.01; s.add(lip);
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd0d4dc, metalness: 1, roughness: 0.2 });
    const corners = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8, x = Math.cos(a) * R, z = Math.sin(a) * R;
      corners.push(new THREE.Vector3(x, 0, z));
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.55, 16), chrome); post.position.set(x, 0.78, z); post.castShadow = true; s.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), new THREE.MeshBasicMaterial({ color: i % 2 ? new THREE.Color(0.4, 3, 3.6) : new THREE.Color(3.6, 0.5, 2.6) })); cap.position.set(x, 1.58, z); s.add(cap);
    }
    // three neon ropes
    for (const [y, col] of [[0.55, new THREE.Color(0.3, 2.2, 2.8)], [0.95, new THREE.Color(2.6, 0.35, 2)], [1.35, new THREE.Color(0.3, 2.2, 2.8)]]) {
      const pts = corners.map((c) => new THREE.Vector3(c.x, y, c.z)); pts.push(pts[0].clone());
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.02);
      const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 0.022, 8, false), new THREE.MeshBasicMaterial({ color: col }));
      s.add(rope);
    }
    // outer floor and light trusses
    const outer = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x0d0a12, roughness: 0.35, metalness: 0.6 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.5; s.add(outer);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.05, 10, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.4, 3.8) }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 6.2; s.add(ring);
    const truss = new THREE.MeshStandardMaterial({ color: 0x1c1b22, metalness: 0.8, roughness: 0.5 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, x = Math.cos(a) * 7, z = Math.sin(a) * 7;
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.3, 12, 0.3), truss); t.position.set(x, 5.5, z); s.add(t);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 0.4, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.6, 3) })); lamp.position.set(x * 0.9, 8, z * 0.9); s.add(lamp);
      // fake light shaft
      const shaft = new THREE.Mesh(new THREE.ConeGeometry(1.6, 9, 24, 1, true), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { c: { value: new THREE.Color(i % 2 ? 0x46d9ff : 0xff5fc8) } },
        vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y; vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
        fragmentShader: 'uniform vec3 c; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = smoothstep(-4.5, 4.5, vY); float e = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(c * f * e * 0.12, 1.); }',
      }));
      shaft.position.set(x * 0.55, 4, z * 0.55);
      shaft.lookAt(x * 0.9, 8, z * 0.9); shaft.rotateX(-Math.PI / 2);
      s.add(shaft);
    }
    // crowd: rows of dim silhouettes with phone lights
    const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.22, 0.6, 4, 8), new THREE.MeshStandardMaterial({ color: 0x120f18, roughness: 0.9 }), 260);
    const m4 = new THREE.Matrix4(), dots = [];
    for (let i = 0; i < 260; i++) {
      const row = i % 4, a = Math.random() * Math.PI * 2, rr = 6 + row * 1.1 + Math.random() * 0.4;
      const y = -0.1 + row * 0.45;
      m4.makeTranslation(Math.cos(a) * rr, y + 0.5, Math.sin(a) * rr); crowd.setMatrixAt(i, m4);
      if (Math.random() < 0.25) dots.push(Math.cos(a) * rr, y + 1.0, Math.sin(a) * rr);
    }
    s.add(crowd);
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dots, 3));
    s.add(new THREE.Points(dg, new THREE.PointsMaterial({ color: new THREE.Color(2.5, 2.4, 2.2), size: 0.06, sizeAttenuation: true })));
  }
  buildSky() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vP;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
        void main(){ float y = vP.y;
          vec3 top = vec3(0.03,0.015,0.07), mid = vec3(0.14,0.03,0.12), lava = vec3(1.4,0.32,0.05);
          vec3 c = mix(mid, top, smoothstep(0.0, 0.55, y));
          c += lava * exp(-abs(y + 0.02) * 22.0) * (0.6 + 0.4 * sin(atan(vP.z, vP.x) * 3.0));
          float s = step(0.9975, h(floor(vP * 260.0))) * smoothstep(0.1, 0.4, y); c += vec3(s);
          gl_FragColor = vec4(c, 1.); }`,
    }));
    this.scene.add(sky);
  }
  buildEmbers() {
    const n = 220, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 14; pos[i * 3 + 1] = Math.random() * 7; pos[i * 3 + 2] = (Math.random() - 0.5) * 14; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.embers = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(3, 1.1, 0.3), size: 0.035, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(this.embers);
  }
  buildSparks() {
    const n = 160;
    this.sp = { n, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), life: new Float32Array(n), i: 0 };
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.sp.pos, 3));
    this.sparks = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(4, 3, 1.6), size: 0.03, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparks.frustumCulled = false;
    this.scene.add(this.sparks);
    this.flashLight = new THREE.PointLight(0xffd9a0, 0, 2.5, 2); this.scene.add(this.flashLight);
  }
  burst(p, color, count = 26, power = 1) {
    const S = this.sp;
    for (let k = 0; k < count; k++) {
      const i = S.i++ % S.n;
      S.pos.set([p.x, p.y, p.z], i * 3);
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, sp = (1.5 + Math.random() * 3.5) * power, r = Math.sqrt(1 - u * u);
      S.vel.set([Math.cos(a) * r * sp, u * sp + 1, Math.sin(a) * r * sp], i * 3);
      S.life[i] = 0.25 + Math.random() * 0.35;
    }
    this.sparks.material.color.set(color);
    this.flashLight.position.copy(p); this.flashLight.color.set(color); this.flashLight.intensity = 6 * power;
  }
  update(dt) {
    const S = this.sp, P = this.embers.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) { let y = P.getY(i) + dt * 0.35; if (y > 7) y = 0; P.setY(i, y); P.setX(i, P.getX(i) + Math.sin(y * 2 + i) * dt * 0.05); }
    P.needsUpdate = true;
    for (let i = 0; i < S.n; i++) {
      if (S.life[i] <= 0) { S.pos[i * 3 + 1] = -99; continue; }
      S.life[i] -= dt; S.vel[i * 3 + 1] -= 9 * dt;
      for (let a = 0; a < 3; a++) S.pos[i * 3 + a] += S.vel[i * 3 + a] * dt;
    }
    this.sparks.geometry.attributes.position.needsUpdate = true;
    this.flashLight.intensity *= Math.exp(-dt * 18);
    this.fx.hit *= Math.exp(-dt * 9); this.fx.hurt *= Math.exp(-dt * 4);
    this.final.uniforms.uHit.value = this.fx.hit; this.final.uniforms.uHurt.value = this.fx.hurt;
    this.final.uniforms.uTime.value = (this.final.uniforms.uTime.value + dt) % 100;
  }
  render(dt) {
    this.composer.render(dt);
    // quality governor: if frames are slow for a while, lower the resolution a step
    this.ft.push(dt); if (this.ft.length > 90) this.ft.shift();
    if ((this.govT += dt) > 2.5 && this.ft.length >= 90) {
      this.govT = 0;
      const avg = this.ft.reduce((a, b) => a + b, 0) / this.ft.length;
      if (avg > 1 / 45 && this.dpr > 0.75) { this.dpr = Math.max(0.75, this.dpr - 0.2); this.resize(); }
      else if (avg < 1 / 58 && this.dpr < this.maxDpr - 0.01 && !this.mobile) { this.dpr = Math.min(this.maxDpr, this.dpr + 0.1); this.resize(); }
      if (this.dpr <= 0.8) this.bloom.enabled = false;
    }
  }
}
