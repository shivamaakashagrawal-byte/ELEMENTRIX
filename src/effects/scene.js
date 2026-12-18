import * as THREE from 'three';
import { getRenderScale } from '../utils/graphics.js';

const N = 650; // Default particle capacity; hand and fusion pools use mode-specific budgets.
const rnd = (a = 1, b = -a) => b + Math.random() * (a - b);
const PALETTE = {
  fire: ['#ff2a00', '#ff8a1f', '#ffd83a'], water: ['#0a5cff', '#2cc8ff', '#70dfff'],
  bolt: ['#5b4bff', '#9b7bff', '#8bbcff'], earth: ['#6b4a2b', '#a5794a', '#4b3a2a'],
  nature: ['#176b35', '#67df83', '#d5ff9b'], ice: ['#3d9bc7', '#64c3e0', '#a5dff0'],
};
Object.keys(PALETTE).forEach(k => (PALETTE[k] = PALETTE[k].map(c => new THREE.Color(c))));

class Particles {
  constructor(scene, ratio, capacity = N) {
    this.capacity = capacity;
    this.p = Array.from({ length: capacity }, () => ({ life: 0 }));
    this.next = 0;
    this.active = [];
    this.activeFlags = new Uint8Array(capacity);
    this.colorDirty = false;
    this.geo = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['color', 3], ['size', 1], ['alpha', 1]])
      this.geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.NormalBlending,
      uniforms: { ratio: { value: ratio } },
      vertexShader: `attribute float size,alpha;attribute vec3 color;varying vec3 c;varying float a;uniform float ratio;
        void main(){c=color;a=alpha;gl_PointSize=size*ratio;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 c;varying float a;
        void main(){float d=length(gl_PointCoord-.5)*2.;float soft=1.0-smoothstep(0.08,1.0,d);float core=1.0-smoothstep(0.0,0.42,d);gl_FragColor=vec4(c,a*soft*(0.48+0.34*core));}`,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, vx, vy, life, size, color, lift = 0, z = 0, vz = 0) {
    const index = this.next;
    Object.assign(this.p[index], { x, y, z, vx, vy, vz, life, max: life, size, color, lift });
    if (!this.activeFlags[index]) { this.activeFlags[index] = 1; this.active.push(index); }
    this.geo.attributes.color.setXYZ(index, color.r, color.g, color.b);
    this.colorDirty = true;
    this.next = (this.next + 1) % this.capacity;
  }
  update(dt) {
    const { position, color, size, alpha } = this.geo.attributes;
    for (let n = this.active.length - 1; n >= 0; n--) {
      const i = this.active[n], q = this.p[i];
      q.life -= dt;
      if (q.life <= 0) {
        alpha.array[i] = 0; this.activeFlags[i] = 0;
        this.active[n] = this.active[this.active.length - 1]; this.active.pop();
        continue;
      }
      q.vy -= q.lift * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += (q.vz || 0) * dt;
      const k = Math.max(0, q.life / q.max);
      position.setXYZ(i, q.x, q.y, q.z || 0);
      size.array[i] = q.size * (0.35 + 0.65 * k);
      alpha.array[i] = Math.min(1, k * 1.5) * 0.58;
    }
    position.needsUpdate = true; size.needsUpdate = true; alpha.needsUpdate = true;
    if (this.colorDirty) { color.needsUpdate = true; this.colorDirty = false; }
  }
}

export function createScene(container, maxHands = 2) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  container.appendChild(renderer.domElement);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1, 0, 1, -2000, 2000);
  camera.position.z = 1000;
  scene.add(new THREE.AmbientLight(0xffffff, 0.92));
  const sun = new THREE.DirectionalLight(0xffe0b0, 2.15); sun.position.set(-1, -1, 1); scene.add(sun);
  let ratio = 1;
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#8d6a48', flatShading: true, roughness: 1, side: THREE.DoubleSide });
  const orbGeo = new THREE.SphereGeometry(1, 40, 30);

  const slots = Array.from({ length: maxHands }, () => {
    const orb = new THREE.Mesh(orbGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 } },
      vertexShader: `uniform float t;varying vec3 n;varying vec3 q;void main(){q=position;n=normalize(normalMatrix*normal);
        float w=sin(position.x*5.+t*3.)*sin(position.y*6.+t*2.)*.09;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position*(1.+w),1.);}`,
      fragmentShader: `uniform float t;varying vec3 n;varying vec3 q;void main(){float r=pow(1.-abs(n.z),2.);
        float f=pow(.5+.5*sin(q.y*9.+sin(q.x*7.+t*2.)*2.-t*4.),6.);
        gl_FragColor=vec4(mix(vec3(.02,.3,1.),vec3(.6,.95,1.),r+f*.5),.12+r*.7+f*.2);}`,
    }));
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 22);
    rocks.frustumCulled = false;
    const seeds = Array.from({ length: 22 }, () => ({ a: rnd(Math.PI * 2, 0), r: rnd(2, 0.8), s: rnd(0.22, 0.07), y: rnd(0.9) }));
    // Volumetric-looking 3D flame tongues and a rotating elemental aura.
    const flameGeo = new THREE.ConeGeometry(1, 2.8, 7, 1);
    const flameMat = new THREE.MeshBasicMaterial({ color: '#ff7a18', transparent: true, opacity: 0.58, blending: THREE.NormalBlending, depthWrite: false });
    const flames = new THREE.InstancedMesh(flameGeo, flameMat, 18);
    flames.frustumCulled = false;
    const innerFlameGeo = new THREE.ConeGeometry(0.72, 2.15, 8, 1);
    const innerFlameMat = new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: 0.43, blending: THREE.NormalBlending, depthWrite: false });
    const innerFlames = new THREE.InstancedMesh(innerFlameGeo, innerFlameMat, 12);
    innerFlames.frustumCulled = false;
    const aura = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 8, 72), new THREE.MeshBasicMaterial({ color: '#9b7bff', transparent: true, opacity: 0.42, blending: THREE.NormalBlending }));
    // Fire: layered 3D flame cluster, glowing hot core and a rotating heat ring.
    const fireCore = new THREE.Mesh(new THREE.SphereGeometry(0.72, 24, 18), new THREE.MeshBasicMaterial({ color: '#ffad32', transparent: true, opacity: 0.48, blending: THREE.NormalBlending }));
    const fireRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.055, 8, 64), new THREE.MeshBasicMaterial({ color: '#ff6a16', transparent: true, opacity: 0.56, blending: THREE.NormalBlending }));
    // Water: 3D orbiting droplets and three tilted, animated current rings.
    const dropGeo = new THREE.SphereGeometry(0.13, 12, 10);
    const drops = new THREE.InstancedMesh(dropGeo, new THREE.MeshBasicMaterial({ color: '#8deaff', transparent: true, opacity: 0.72, blending: THREE.NormalBlending }), 22);
    drops.frustumCulled = false;
    const dropSeeds = Array.from({ length: 22 }, (_, i) => ({ a: i * Math.PI * 2 / 22, r: 0.72 + (i % 4) * 0.12, y: Math.sin(i * 2.4) * 0.42, s: 0.65 + (i % 3) * 0.22 }));
    const waterRings = [0.92, 1.18, 1.43].map((r, i) => new THREE.Mesh(new THREE.TorusGeometry(r, 0.035 - i * 0.006, 8, 64), new THREE.MeshBasicMaterial({ color: i === 1 ? '#71d9ee' : '#27bfff', transparent: true, opacity: 0.48 - i * 0.08, blending: THREE.NormalBlending })));
    // Nature: orbiting 3D leaves around a living vine-like knot.
    const leafGeo = new THREE.SphereGeometry(0.5, 12, 8);
    const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: '#54c96c', emissive: '#123b1a', emissiveIntensity: 0.7, roughness: 0.65 }), 20);
    leaves.frustumCulled = false;
    const vine = new THREE.Mesh(new THREE.TorusKnotGeometry(0.72, 0.035, 96, 7, 2, 3), new THREE.MeshBasicMaterial({ color: '#76e58b', transparent: true, opacity: 0.55, blending: THREE.NormalBlending }));
    // Nature blossoms: three flower heads with six sculpted petals and luminous centres.
    const petalGeo = new THREE.SphereGeometry(0.5, 12, 9);
    const petals = new THREE.InstancedMesh(petalGeo, new THREE.MeshStandardMaterial({ color: '#ff9acb', emissive: '#6b1f48', emissiveIntensity: 0.55, roughness: 0.38 }), 18); petals.frustumCulled = false;
    const flowerCores = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 14, 10), new THREE.MeshStandardMaterial({ color: '#ffe58a', emissive: '#9a6a12', emissiveIntensity: 1.1, roughness: 0.3 }), 3); flowerCores.frustumCulled = false;
    // Ice: faceted crystal shards orbit a frosted core inside a thin glacial halo.
    const iceCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 1), new THREE.MeshPhysicalMaterial({ color: '#83d4ed', emissive: '#1c789e', emissiveIntensity: 0.42, metalness: 0.18, roughness: 0.22, transmission: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.12, ior: 1.31, thickness: 0.55, flatShading: true, transparent: true, opacity: 0.94 }));
    const iceShell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.86, 1), new THREE.MeshPhysicalMaterial({ color: '#4eaccd', roughness: 0.19, metalness: 0.14, transmission: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.16, transparent: true, opacity: 0.22, side: THREE.DoubleSide }));
    const iceShards = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.34, 0), new THREE.MeshStandardMaterial({ color: '#8bd8ee', emissive: '#155b7c', emissiveIntensity: 0.36, metalness: 0.22, roughness: 0.26 }), 18); iceShards.frustumCulled = false;
    const iceRing = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.022, 8, 96), new THREE.MeshBasicMaterial({ color: '#8bdff7', transparent: true, opacity: 0.52, blending: THREE.NormalBlending }));
    const iceRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.34, 0.012, 6, 96), new THREE.MeshBasicMaterial({ color: '#d1f8ff', transparent: true, opacity: 0.38, blending: THREE.NormalBlending }));
    aura.visible = flames.visible = innerFlames.visible = orb.visible = rocks.visible = fireCore.visible = fireRing.visible = vine.visible = false;
    drops.visible = false; leaves.visible = false; petals.visible = flowerCores.visible = false; iceCore.visible = iceShell.visible = iceShards.visible = iceRing.visible = iceRing2.visible = false; waterRings.forEach(m => { m.visible = false; scene.add(m); });
    scene.add(orb, rocks, flames, innerFlames, aura, fireCore, fireRing, drops, leaves, vine, petals, flowerCores, iceCore, iceShell, iceShards, iceRing, iceRing2);
    return { fx: new Particles(scene, ratio, maxHands === 4 ? 300 : 480), orb, rocks, flames, innerFlames, aura, seeds, acc: 0, fireCore, fireRing, drops, dropSeeds, waterRings, leaves, vine, petals, flowerCores, iceCore, iceShell, iceShards, iceRing, iceRing2 };
  });
  // 3D caught-element projectiles with a glossy core, orbit ring and short trail.
  const projectileVisuals = [0, 1].map(() => {
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), new THREE.MeshStandardMaterial({ color: '#ff8a1f', emissive: '#ff8a1f', emissiveIntensity: 1.35, roughness: 0.22, metalness: 0.12, transparent: true, opacity: 0.94 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.035, 8, 48), new THREE.MeshBasicMaterial({ color: '#ffd38a', transparent: true, opacity: 0.48, blending: THREE.NormalBlending }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.28, 18, 14), new THREE.MeshBasicMaterial({ color: '#ff8a1f', transparent: true, opacity: 0.055, blending: THREE.NormalBlending, depthWrite: false }));
    group.add(halo, core, ring); group.visible = false; scene.add(group);
    return { group, core, ring, halo };
  });
  const combo = new Particles(scene, ratio, maxHands === 4 ? 180 : 260);
  const dummy = new THREE.Object3D();

  // Dedicated fusion visuals: a bright core, expanding energy rings and a link between hands.
  const fusionGroup = new THREE.Group();
  const fusionRingMat = new THREE.MeshBasicMaterial({ color: '#9b83ff', transparent: true, opacity: 0.0, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide });
  const fusionRingA = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 96), fusionRingMat);
  const fusionRingB = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96), fusionRingMat.clone());
  const fusionCoreMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { colorA: { value: new THREE.Color('#ff8a35') }, colorB: { value: new THREE.Color('#8b7bff') }, pulse: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv;uniform vec3 colorA,colorB;uniform float pulse;void main(){float d=length(vUv-.5)*2.;float core=exp(-d*d*34.);float halo=pow(max(0.,1.-d),3.);float rays=pow(max(0.,sin(atan(vUv.y-.5,vUv.x-.5)*12.+pulse*5.)*.5+.5),10.)*(1.-d);vec3 col=mix(colorA,colorB,.5+.5*sin(pulse*2.));gl_FragColor=vec4(col,core*.34+halo*.10+rays*.065);}`
  });
  const fusionCore = new THREE.Mesh(new THREE.CircleGeometry(1, 64), fusionCoreMat);
  const fusionLineGeo = new THREE.BufferGeometry();
  fusionLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const fusionLine = new THREE.Line(fusionLineGeo, new THREE.LineBasicMaterial({ color: '#9b83ff', transparent: true, opacity: 0, blending: THREE.NormalBlending }));
  const fusionGlobe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 3), new THREE.MeshStandardMaterial({ color: '#7864ff', emissive: '#7864ff', emissiveIntensity: 0.38, metalness: 0.22, roughness: 0.34, wireframe: true, transparent: true, opacity: 0.58 }));
  const fusionTorus = new THREE.Mesh(new THREE.TorusKnotGeometry(0.72, 0.035, 96, 8, 2, 3), new THREE.MeshBasicMaterial({ color: '#9b83ff', transparent: true, opacity: 0.22, blending: THREE.NormalBlending }));
  fusionRingA.visible = fusionRingB.visible = fusionLine.visible = false;
  fusionGlobe.visible = fusionTorus.visible = false;
  fusionGroup.add(fusionRingA, fusionRingB, fusionCore, fusionLine, fusionGlobe, fusionTorus);
  fusionGroup.visible = false;
  scene.add(fusionGroup);

  // Distinct 3D fusion signatures for all supported element pairs.
  const fusionVariants = {};
  // Fusion pieces use lit, clear-coated materials so the pair-specific 3D sculptures read as solid forms,
  // rather than flat translucent outlines lost behind the shared energy rings.
  const makeMat = (color, opacity = 0.8, wireframe = false) => new THREE.MeshPhysicalMaterial({
    color, emissive: color, emissiveIntensity: 0.12, metalness: 0.24, roughness: 0.28,
    clearcoat: 0.72, clearcoatRoughness: 0.2, transparent: true, opacity,
    depthWrite: false, depthTest: true, blending: THREE.NormalBlending,
    side: THREE.DoubleSide, wireframe,
  });
  const pulsePiece = (piece, amount) => {
    if (!piece.userData.baseScale) piece.userData.baseScale = piece.scale.clone();
    piece.scale.copy(piece.userData.baseScale).multiplyScalar(amount);
  };
  const addVariant = (key, colorA, colorB, kind) => {
    const group = new THREE.Group();
    const ma = makeMat(colorA, 0.86, kind === 'wire');
    const mb = makeMat(colorB, 0.72, kind === 'wire');
    const add = (geo, mat, x = 0, y = 0, z = 0, scale = 1) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.setScalar(scale); group.add(m); return m;
    };
    let pieces = [];
    if (kind === 'steam') {
      pieces = [add(new THREE.SphereGeometry(.38,16,12),ma,0,-.12,0), ...Array.from({length:7},(_,i)=>{const a=i*Math.PI*2/7,cloud=add(new THREE.SphereGeometry(.28+(i%3)*.035,12,10),i%2?mb:ma,Math.cos(a)*.52,Math.sin(a)*.38,.08+(i%2)*.12);cloud.scale.set(1.12,.9,1.28);return cloud;}), ...Array.from({length:3},(_,i)=>{const plume=add(new THREE.ConeGeometry(.14,.66,8),mb,(i-1)*.34,.52,.04);plume.rotation.z=(i-1)*-.22;return plume;})];
    } else if (kind === 'plasma') {
      pieces = [add(new THREE.IcosahedronGeometry(0.48, 1), ma), ...Array.from({length:6},(_,i)=>{const a=i*Math.PI/3, plume=add(new THREE.ConeGeometry(.16,.82,7),mb,Math.cos(a)*.68,Math.sin(a)*.68,.12);plume.rotation.z=-a+Math.PI/2;return plume;}), add(new THREE.SphereGeometry(.22,16,12), mb,0,0,.38)];
    } else if (kind === 'magma') {
      pieces = [add(new THREE.IcosahedronGeometry(0.72, 1), ma), ...Array.from({length:6}, (_,i) => add(new THREE.DodecahedronGeometry(0.16,0), mb, Math.cos(i*Math.PI/3)*1.1, Math.sin(i*Math.PI/3)*1.1, 0, 1))];
    } else if (kind === 'storm') {
      pieces = [add(new THREE.IcosahedronGeometry(.42,1),ma), ...Array.from({length:6},(_,i)=>{const a=i*Math.PI/3, bolt=add(new THREE.ConeGeometry(.055,.92,5),mb,Math.cos(a)*.92,Math.sin(a)*.92,.12);bolt.rotation.z=-a;return bolt;}), add(new THREE.TorusGeometry(.78,.055,7,64),ma)];
    } else if (kind === 'mud') {
      pieces = [add(new THREE.SphereGeometry(.48,16,12),ma), ...Array.from({length:7},(_,i)=>{const a=i*Math.PI*2/7,blob=add(new THREE.DodecahedronGeometry(.2,1),mb,Math.cos(a)*.82,Math.sin(a)*.72,-.08);blob.scale.set(1.25,.72,.8);return blob;}), add(new THREE.TorusGeometry(.9,.09,7,48),ma)];
    } else if (kind === 'seismic') {
      pieces = [add(new THREE.DodecahedronGeometry(.58,1),ma), ...Array.from({length:8},(_,i)=>{const a=i*Math.PI/4,plate=add(new THREE.BoxGeometry(.42,.12,.34),i%2?mb:ma,Math.cos(a)*.92,Math.sin(a)*.92,0);plate.rotation.z=a;plate.rotation.x=(i%2?.25:-.25);return plate;}), add(new THREE.TorusGeometry(1.22,.035,5,56),mb)];
    } else if (kind === 'inferno') {
      pieces = [add(new THREE.IcosahedronGeometry(0.62, 2), ma), ...Array.from({length:8}, (_,i)=>add(new THREE.ConeGeometry(0.12,0.72,7), i%2?mb:ma, Math.cos(i*Math.PI/4)*0.88, Math.sin(i*Math.PI/4)*0.88, 0, 1)), add(new THREE.TorusGeometry(1.18,0.035,7,64), mb)];
    } else if (kind === 'maelstrom') {
      pieces = [add(new THREE.SphereGeometry(0.62,24,18), ma), ...[0.9,1.2,1.5].map((r,i)=>add(new THREE.TorusGeometry(r,0.045-i*0.008,8,64), i===1?mb:ma))];
    } else if (kind === 'tectonic') {
      pieces = [add(new THREE.DodecahedronGeometry(0.68,1), ma), ...Array.from({length:10},(_,i)=>add(new THREE.OctahedronGeometry(0.18,0), i%2?mb:ma, Math.cos(i*Math.PI/5)*1.05, Math.sin(i*Math.PI/5)*1.05, (i%3-1)*0.18, 1)), add(new THREE.TorusGeometry(1.38,0.025,5,64), mb)];
    } else if (kind === 'supercell') {
      pieces = [...Array.from({length:7},(_,i)=>{const a=i*Math.PI*2/7,cloud=add(new THREE.IcosahedronGeometry(.34,1),i%2?ma:mb,Math.cos(a)*.5,Math.sin(a)*.38,Math.sin(a*2)*.14);cloud.scale.set(1.25,.9,.82);return cloud;}), ...Array.from({length:4},(_,i)=>{const a=i*Math.PI/2,rod=add(new THREE.ConeGeometry(.055,.95,5),mb,Math.cos(a)*.98,Math.sin(a)*.78,.2);rod.rotation.z=-a;return rod;})];
    } else if (kind === 'verdant') {
      const core = add(new THREE.IcosahedronGeometry(0.48, 2), ma);
      const leaves = Array.from({length:8}, (_,i) => { const a=i*Math.PI/4, leaf=add(new THREE.SphereGeometry(0.22,12,9), i%2?mb:ma, Math.cos(a)*0.9, Math.sin(a)*0.9, Math.sin(a*2)*0.16); leaf.scale.set(0.55,1.9,0.28); leaf.rotation.z=a; return leaf; });
      const petals = Array.from({length:6},(_,i)=>{const a=i*Math.PI/3, petal=add(new THREE.SphereGeometry(0.19,12,9),mb,Math.cos(a)*0.34,Math.sin(a)*0.34,0.22);petal.scale.set(0.65,1.5,0.48);petal.rotation.z=a;return petal;});
      pieces=[core,...leaves,...petals,add(new THREE.SphereGeometry(0.13,16,12),ma,0,0,0.36)];
    } else if (kind === 'wildbloom') {
      pieces=[add(new THREE.DodecahedronGeometry(0.42,1),ma),...Array.from({length:9},(_,i)=>{const a=i*Math.PI*2/9, flame=add(new THREE.ConeGeometry(0.17,0.88,7),i%2?ma:mb,Math.cos(a)*0.66,Math.sin(a)*0.66,0.08);flame.rotation.z=-a+Math.PI/2;return flame;}),...Array.from({length:5},(_,i)=>{const a=i*Math.PI*2/5,leaf=add(new THREE.SphereGeometry(0.16,10,8),mb,Math.cos(a)*1.03,Math.sin(a)*1.03,-0.12);leaf.scale.set(.45,1.65,.25);leaf.rotation.z=a;return leaf;})];
    } else if (kind === 'lifecurrent') {
      pieces=[add(new THREE.SphereGeometry(0.42,20,16),ma),add(new THREE.TorusKnotGeometry(.72,.075,80,8,2,3),mb),...Array.from({length:6},(_,i)=>{const a=i*Math.PI/3,leaf=add(new THREE.SphereGeometry(.15,10,8),i%2?ma:mb,Math.cos(a)*.98,Math.sin(a)*.72,.18);leaf.scale.set(.5,1.7,.28);leaf.rotation.z=a;return leaf;})];
    } else if (kind === 'worldroot') {
      pieces=[add(new THREE.DodecahedronGeometry(.48,1),ma),...Array.from({length:8},(_,i)=>{const a=i*Math.PI/4,root=add(new THREE.ConeGeometry(.105,1.25,6),mb,Math.cos(a)*.72,Math.sin(a)*.72,-.12);root.rotation.z=-a-Math.PI/2;root.rotation.x=(i%2?-.4:.4);return root;}),add(new THREE.TorusGeometry(.62,.09,7,48),ma,0,0,-.2)];
    } else if (kind === 'thunderbloom') {
      pieces=[add(new THREE.IcosahedronGeometry(.34,1),ma),...Array.from({length:8},(_,i)=>{const a=i*Math.PI/4,p=add(new THREE.SphereGeometry(.17,10,8),mb,Math.cos(a)*.65,Math.sin(a)*.65,0);p.scale.set(.48,1.8,.3);p.rotation.z=a;return p;}),...Array.from({length:4},(_,i)=>{const a=i*Math.PI/2,sp=add(new THREE.ConeGeometry(.055,.9,5),ma,Math.cos(a)*1.05,Math.sin(a)*1.05,.18);sp.rotation.z=-a;return sp;})];
    } else if (kind === 'frostbloom') {
      pieces=[add(new THREE.IcosahedronGeometry(.34,1),ma),...Array.from({length:6},(_,i)=>{const a=i*Math.PI/3,p=add(new THREE.OctahedronGeometry(.2,0),mb,Math.cos(a)*.72,Math.sin(a)*.72,.08);p.scale.set(.72,2.05,.62);p.rotation.z=a;return p;}),...Array.from({length:6},(_,i)=>{const a=i*Math.PI/3,leaf=add(new THREE.SphereGeometry(.12,10,8),ma,Math.cos(a+.35)*1.02,Math.sin(a+.35)*1.02,-.12);leaf.scale.set(.42,1.45,.25);leaf.rotation.z=a;return leaf;})];
    } else if (kind === 'absolutezero') {
      pieces=[add(new THREE.IcosahedronGeometry(.55,1),ma),...Array.from({length:10},(_,i)=>{const a=i*Math.PI*2/10,sp=add(new THREE.OctahedronGeometry(.2,0),i%2?mb:ma,Math.cos(a)*.92,Math.sin(a)*.92,Math.sin(a*2)*.2);sp.scale.set(.62,2.25,.62);sp.rotation.z=a;return sp;}),add(new THREE.TorusGeometry(.82,.035,6,72),mb)];
    } else if (kind === 'frostfire') {
      pieces=[add(new THREE.IcosahedronGeometry(.46,1),ma),...Array.from({length:5},(_,i)=>{const a=i*Math.PI*2/5,sp=add(new THREE.ConeGeometry(.15,.88,7),i%2?ma:mb,Math.cos(a)*.75,Math.sin(a)*.75,.12);sp.rotation.z=-a+Math.PI/2;return sp;}),add(new THREE.OctahedronGeometry(.3,1),mb,0,0,.34)];
    } else if (kind === 'glacialtide') {
      pieces=[add(new THREE.SphereGeometry(.4,18,14),ma),...Array.from({length:3},(_,i)=>{const wave=add(new THREE.TorusGeometry(.72+i*.22,.09-i*.018,8,72),i%2?mb:ma,0,0,(i-1)*.13);wave.rotation.set(.55+i*.25,.2*i,i*.48);return wave;}),...Array.from({length:5},(_,i)=>{const a=i*Math.PI*2/5,drop=add(new THREE.SphereGeometry(.12,10,8),mb,Math.cos(a)*1.12,Math.sin(a)*.72,.2);drop.scale.set(.75,1.4,.7);return drop;})];
    } else if (kind === 'hailstorm') {
      pieces=[...Array.from({length:7},(_,i)=>{const a=i*Math.PI*2/7,cloud=add(new THREE.IcosahedronGeometry(.27,1),i%2?ma:mb,Math.cos(a)*.48,Math.sin(a)*.32,Math.sin(a*2)*.12);cloud.scale.set(1.2,.85,.9);return cloud;}),...Array.from({length:7},(_,i)=>{const a=i*Math.PI*2/7,sp=add(new THREE.OctahedronGeometry(.18,0),mb,Math.cos(a)*1.0,Math.sin(a)*.82,-.2);sp.scale.set(.7,1.8,.7);return sp;}),add(new THREE.TorusGeometry(.86,.025,6,64),ma)];
    } else if (kind === 'permafrost') {
      pieces=[add(new THREE.DodecahedronGeometry(.58,1),ma),...Array.from({length:8},(_,i)=>{const a=i*Math.PI/4,sp=add(new THREE.OctahedronGeometry(.2,0),mb,Math.cos(a)*.78,Math.sin(a)*.78,.16);sp.scale.set(.8,2.0,.8);sp.rotation.z=a;return sp;}),...Array.from({length:4},(_,i)=>{const a=i*Math.PI/2,slab=add(new THREE.BoxGeometry(.38,.12,.32),ma,Math.cos(a)*.68,Math.sin(a)*.68,-.18);slab.rotation.z=a;return slab;})];
    }
    group.visible = false; group.position.z = 36; group.renderOrder = 30;
    pieces.forEach((piece, i) => { piece.renderOrder = 31 + i; piece.material.depthTest = true; });
    fusionGroup.add(group); fusionVariants[key] = { group, pieces };
  };
  addVariant('fire+water', '#ff9b45', '#73d8e9', 'steam');
  addVariant('bolt+fire', '#a68bff', '#ff6b35', 'plasma');
  addVariant('earth+fire', '#ff6b24', '#ffc34d', 'magma');
  addVariant('bolt+water', '#70caff', '#c8eaff', 'storm');
  addVariant('earth+water', '#54c8b1', '#9a7049', 'mud');
  addVariant('bolt+earth', '#b5a0ff', '#d7a66d', 'seismic');
  addVariant('fire+fire', '#ff3b08', '#ffd34e', 'inferno');
  addVariant('water+water', '#087bff', '#72d9ee', 'maelstrom');
  addVariant('earth+earth', '#76502e', '#d2a36b', 'tectonic');
  addVariant('bolt+bolt', '#5141ff', '#8daaff', 'supercell');
  addVariant('nature+nature', '#2b9b4d', '#c8ff8a', 'verdant');
  addVariant('fire+nature', '#ff6b25', '#8ff078', 'wildbloom');
  addVariant('nature+water', '#20a9a0', '#b5f7c8', 'lifecurrent');
  addVariant('earth+nature', '#76502e', '#79df70', 'worldroot');
  addVariant('bolt+nature', '#8f8aff', '#9affc0', 'thunderbloom');
  addVariant('ice+ice', '#4aa9cf', '#a4ddec', 'absolutezero');
  addVariant('fire+ice', '#d96b4d', '#79b9d2', 'frostfire');
  addVariant('ice+water', '#328fb9', '#8bcbdc', 'glacialtide');
  addVariant('bolt+ice', '#7785d4', '#87a9d0', 'hailstorm');
  addVariant('earth+ice', '#688ba3', '#8caec4', 'permafrost');
  addVariant('ice+nature', '#58bcae', '#85c9b9', 'frostbloom');

  function arc(fx, x1, y1, x2, y2, rough, depth, density) {
    if (depth) {
      const mx = (x1 + x2) / 2 + rnd(rough), my = (y1 + y2) / 2 + rnd(rough);
      arc(fx, x1, y1, mx, my, rough / 2, depth - 1, density);
      arc(fx, mx, my, x2, y2, rough / 2, depth - 1, density);
      if (Math.random() < 0.08) arc(fx, mx, my, mx + rnd(rough * 3), my + rnd(rough * 3), rough / 2, 2, density);
      return;
    }
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 5 * density);
    for (let i = 0; i < steps; i++) {
      const k = i / steps;
      fx.emit(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k, 0, 0, 0.09, 8, PALETTE.bolt[Math.random() < 0.5 ? 2 : 1]);
    }
  }

  // hand: {x, y, px, py, r, element, pinch} or null
  function drawHand(slot, hand, t, dt, boost, quality) {
    const el = hand?.element;
    slot.orb.visible = el === 'water';
    slot.rocks.visible = el === 'earth';
    slot.flames.visible = slot.innerFlames.visible = el === 'fire';
    slot.fireCore.visible = slot.fireRing.visible = el === 'fire';
    slot.drops.visible = el === 'water';
    slot.waterRings.forEach(m => { m.visible = el === 'water'; });
    slot.leaves.visible = slot.vine.visible = slot.petals.visible = slot.flowerCores.visible = el === 'nature';
    slot.iceCore.visible = slot.iceShell.visible = slot.iceShards.visible = slot.iceRing.visible = slot.iceRing2.visible = el === 'ice';
    slot.aura.visible = !!el;
    if (el) {
      const { x, y, px, py } = hand;
      const colors = PALETTE[el], fx = slot.fx;
      const r = hand.r * boost * (hand.pinch ? 0.55 : 1);
      slot.aura.position.set(x, y, -18); slot.aura.scale.setScalar(r * (1.25 + 0.06 * Math.sin(t * 3))); slot.aura.rotation.set(Math.sin(t) * 0.35, Math.cos(t * 0.7) * 0.3, t * 0.7);
      slot.aura.material.color.copy(colors[1]);
      slot.acc += dt * 420 * quality * boost;
      const count = Math.floor(slot.acc); slot.acc -= count;
      for (let i = 0; i < count; i++) {
        const k = Math.random(), bx = px + (x - px) * k, by = py + (y - py) * k;
        const a = rnd(Math.PI * 2, 0), c = colors[(Math.random() * 3) | 0];
        const speed = Math.min(Math.hypot(x - px, y - py) / Math.max(dt, 0.001), 1500);
        const trail = 1 + speed / 1500;
        if (el === 'fire')
          fx.emit(bx + rnd(r * 0.6), by + rnd(r * 0.35), rnd(r) + Math.sin(t * 9 + i) * r * 0.5, rnd(-r * 0.4, -r * 1.8), rnd(0.8, 0.3) * trail, rnd(r * 0.55, 6), c, r * 2, rnd(42, -42), rnd(24, -24));
        else if (el === 'water') {
          const d = r * rnd(1.35, 0.7);
          fx.emit(bx + Math.cos(a) * d, by + Math.sin(a) * d * 0.8, -Math.sin(a) * r * 2.5, Math.cos(a) * r * 2, rnd(0.55, 0.2) * trail, rnd(14, 4), c, 0, rnd(55, -55), rnd(30, -30));
        } else if (el === 'ice') {
          const d = r * rnd(1.2, 0.45); fx.emit(bx + Math.cos(a) * d, by + Math.sin(a) * d, rnd(r * 1.4), rnd(r * 1.4), rnd(0.9, 0.35), rnd(12, 4), c, 0, rnd(70, -70), rnd(28, -28));
        } else if (el === 'bolt')
          fx.emit(bx + rnd(r), by + rnd(r), rnd(r * 4), rnd(r * 4), rnd(0.3, 0.1) * trail, rnd(7, 2), c, 0, rnd(65, -65), rnd(80, -80));
        else if (i % 3 === 0)
          fx.emit(bx + rnd(r * 1.6), by + rnd(r), rnd(r * 0.5), rnd(r * 0.4), rnd(1.1, 0.4) * trail, rnd(18, 3), c, r * 0.2, rnd(60, -60), rnd(16, -16));
      }
      if (el === 'fire') {
        for (let i = 0; i < 18; i++) {
          const a = i / 18 * Math.PI * 2 + t * 0.8, pulse = 0.72 + 0.28 * Math.sin(t * 8 + i * 1.7);
          dummy.position.set(x + Math.cos(a) * r * 0.48, y + Math.sin(a) * r * 0.38, Math.sin(a * 2 + t) * r * 0.28);
          dummy.rotation.set(Math.sin(t + i) * 0.25, Math.cos(t * 1.4 + i) * 0.3, -a + Math.PI / 2);
          dummy.scale.set(r * 0.12 * pulse, r * (0.18 + 0.12 * pulse), r * 0.12 * pulse);
          dummy.updateMatrix(); slot.flames.setMatrixAt(i, dummy.matrix);
        }
        slot.flames.instanceMatrix.needsUpdate = true;
        for (let i = 0; i < 12; i++) {
          const a = i / 12 * Math.PI * 2 - t * 1.05, pulse = 0.78 + 0.22 * Math.sin(t * 7 + i * 1.3);
          dummy.position.set(x + Math.cos(a) * r * 0.28, y + Math.sin(a) * r * 0.23, Math.cos(a * 2 + t) * r * 0.32 + 7);
          dummy.rotation.set(Math.sin(t * 1.4 + i) * 0.18, Math.cos(t + i) * 0.2, -a + Math.PI / 2);
          dummy.scale.set(r * 0.075 * pulse, r * (0.13 + 0.07 * pulse), r * 0.075 * pulse);
          dummy.updateMatrix(); slot.innerFlames.setMatrixAt(i, dummy.matrix);
        }
        slot.innerFlames.instanceMatrix.needsUpdate = true;
      }
      if (el === 'water') {
        slot.orb.position.set(x, y, 0); slot.orb.scale.setScalar(r * 0.72);
        slot.orb.material.uniforms.t.value = t;
        slot.waterRings.forEach((ring, i) => { ring.position.set(x, y, (i - 1) * 5); ring.scale.setScalar(r * (0.82 + i * 0.17)); ring.rotation.set(0.45 + i * 0.35, Math.sin(t + i) * 0.4, t * (i % 2 ? -0.8 : 0.65)); });
        slot.dropSeeds.forEach((seed, i) => { const a = seed.a + t * (1.1 + i % 3 * 0.18); dummy.position.set(x + Math.cos(a) * seed.r * r, y + Math.sin(a * 1.35) * r * 0.72 + seed.y * r * 0.28, Math.sin(a * 2) * r * 0.35); dummy.scale.setScalar(seed.s * Math.max(3, r * 0.13)); dummy.updateMatrix(); slot.drops.setMatrixAt(i, dummy.matrix); });
        slot.drops.instanceMatrix.needsUpdate = true;
      }
      if (el === 'fire') {
        slot.fireCore.position.set(x, y, 10); slot.fireCore.scale.setScalar(r * (0.42 + 0.035 * Math.sin(t * 8)));
        slot.fireRing.position.set(x, y, -2); slot.fireRing.scale.setScalar(r * 1.05); slot.fireRing.rotation.set(Math.sin(t * 1.8) * 0.4, Math.cos(t * 1.3) * 0.35, -t * 1.7);
      }
      if (el === 'nature') {
        slot.vine.position.set(x, y, 5); slot.vine.scale.setScalar(r * 0.95); slot.vine.rotation.set(t * 0.55, t * 0.8, -t * 0.65);
        slot.seeds.slice(0, 20).forEach((seed, i) => { const a = seed.a + t * (i % 2 ? 0.75 : -0.55); dummy.position.set(x + Math.cos(a) * seed.r * r * 0.88, y + Math.sin(a * 1.4) * r * 0.8, Math.sin(a * 2) * r * 0.45); dummy.rotation.set(Math.sin(t + i) * 0.5, Math.cos(t * 0.7 + i) * 0.5, -a); dummy.scale.set(r * 0.12, r * 0.23, r * 0.055); dummy.updateMatrix(); slot.leaves.setMatrixAt(i, dummy.matrix); });
        slot.leaves.instanceMatrix.needsUpdate = true;
        for (let f = 0; f < 3; f++) {
          const fa = t * 0.42 + f * Math.PI * 2 / 3, fx = x + Math.cos(fa) * r * 0.72, fy = y + Math.sin(fa) * r * 0.56;
          for (let j = 0; j < 6; j++) { const a = j * Math.PI / 3 + t * (f % 2 ? -0.35 : 0.35); dummy.position.set(fx + Math.cos(a) * r * 0.105, fy + Math.sin(a) * r * 0.105, 8 + Math.sin(a + t) * 3); dummy.rotation.set(0.18 * Math.sin(t + j), 0.2 * Math.cos(t + j), a); dummy.scale.set(r * 0.105, r * 0.18, r * 0.055); dummy.updateMatrix(); slot.petals.setMatrixAt(f * 6 + j, dummy.matrix); }
          dummy.position.set(fx, fy, 11); dummy.rotation.set(t * 0.2, t * 0.3, 0); dummy.scale.setScalar(r * 0.09); dummy.updateMatrix(); slot.flowerCores.setMatrixAt(f, dummy.matrix);
        }
        slot.petals.instanceMatrix.needsUpdate = true; slot.flowerCores.instanceMatrix.needsUpdate = true;
      }
      if (el === 'ice') {
        slot.iceCore.position.set(x, y, 8); slot.iceCore.scale.setScalar(r * (0.42 + 0.035 * Math.sin(t * 3))); slot.iceCore.rotation.set(t * 0.28, t * 0.42, -t * 0.24);
        slot.iceShell.position.set(x, y, 5); slot.iceShell.scale.setScalar(r * (0.55 + 0.025 * Math.sin(t * 2))); slot.iceShell.rotation.set(t * -0.18, t * 0.3, t * 0.22);
        slot.iceRing.position.set(x, y, -3); slot.iceRing.scale.setScalar(r * 1.08); slot.iceRing.rotation.set(0.55, Math.sin(t) * 0.25, t * 0.38);
        slot.iceRing2.position.set(x, y, -5); slot.iceRing2.scale.setScalar(r * 1.28); slot.iceRing2.rotation.set(0.9, Math.cos(t * 0.7) * 0.22, -t * 0.28);
        for (let i = 0; i < 18; i++) { const a = i * Math.PI * 2 / 18 + t * (i % 2 ? 0.58 : -0.42), rr = r * (0.72 + (i % 3) * 0.1); dummy.position.set(x + Math.cos(a) * rr, y + Math.sin(a * 1.15) * rr * 0.72, Math.sin(a * 2 + t) * r * 0.32); dummy.rotation.set(t * 0.7 + i, -t * 0.45, -a); dummy.scale.set(r * 0.075, r * (0.17 + (i % 3) * 0.025), r * 0.075); dummy.updateMatrix(); slot.iceShards.setMatrixAt(i, dummy.matrix); }
        slot.iceShards.instanceMatrix.needsUpdate = true;
      }
      // Lightning arcs are rendered as smooth, branching strokes in useEngine.js rather than point particles.
      if (el === 'earth') {
        slot.seeds.forEach((s, i) => {
          const a = s.a + t * (1.8 / s.r);
          dummy.position.set(x + Math.cos(a) * s.r * r, y + (s.y * 0.6 + Math.sin(a) * 0.35) * r, Math.sin(a) * r);
          dummy.rotation.set(a * 2, t + s.a, a);
          dummy.scale.setScalar(s.s * r);
          dummy.updateMatrix(); slot.rocks.setMatrixAt(i, dummy.matrix);
        });
        slot.rocks.instanceMatrix.needsUpdate = true;
      }
    }
    slot.fx.update(dt);
  }

  return {
    resize(w, h, low, graphics = 'high') {
      ratio = getRenderScale(w, h, graphics, window.devicePixelRatio || 1);
      renderer.setPixelRatio(ratio);
      slots.concat({ fx: combo }).forEach(s => (s.fx.points.material.uniforms.ratio.value = ratio));
      renderer.setSize(w, h);
      camera.right = w; camera.bottom = h; camera.updateProjectionMatrix();
      return ratio;
    },
    frame(hands, t, dt, low, projectiles = [], burst = null) {
      const quality = low ? 0.48 : Math.max(0.52, Math.min(0.88, 0.88 - Math.max(0, dt - 0.022) * 7));
      let [a, b] = hands;
      if (burst) {
        const rr = Math.max(35, burst.r * 0.55);
        a = { x: burst.x - rr * 0.18, y: burst.y, r: rr, element: burst.a };
        b = { x: burst.x + rr * 0.18, y: burst.y, r: rr, element: burst.b };
      }
      projectileVisuals.forEach((v, i) => {
        const p = projectiles[i]; v.group.visible = !!p;
        if (!p) return;
        const color = PALETTE[p.element]?.[1] || PALETTE.fire[1];
        v.core.material.color.copy(color); v.core.material.emissive.copy(color);
        v.halo.material.color.copy(color); v.ring.material.color.copy(color);
        const scale = Math.max(12, p.r * 0.78);
        v.group.position.set(p.x, p.y, 115); v.group.scale.setScalar(scale);
        v.group.rotation.set(t * (i ? -1.8 : 1.5), t * 1.2, t * (i ? 1.4 : -1.1));
      });
      let boost = 1, merged = false;
      if (a?.element && b?.element) {
        const gap = Math.hypot(a.x - b.x, a.y - b.y) / (a.r + b.r);
        boost = 1 + Math.max(0, Math.min(0.5, (5 - gap) / 7));
        merged = gap < 2.2;
        if (merged) {
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, r = (a.r + b.r) / 2;
          const ca = PALETTE[a.element][1], cb = PALETTE[b.element][1];
          const pairKey = [a.element, b.element].sort().join('+');
          Object.entries(fusionVariants).forEach(([key, variant]) => {
            variant.group.visible = key === pairKey;
            if (key === pairKey) {
              variant.group.rotation.set(t * 0.42, t * 0.67, t * 0.9);
              variant.group.scale.setScalar(r * (1.08 + 0.09 * Math.sin(t * 5)));
              variant.group.position.set(0, 0, 36);
              variant.pieces.forEach((piece, i) => {
                if (key === 'fire+water') {
                  piece.position.y = Math.abs(i - 1) * 0.18 + Math.sin(t * 2.2 + i * 2.1) * 0.16;
                  piece.position.z = Math.sin(t * 1.8 + i) * 0.22;
                  pulsePiece(piece, 0.86 + 0.12 * Math.sin(t * 3 + i));
                } else if (key === 'bolt+fire') {
                  piece.rotation.set(t * (i + 1) * 0.8, t * 0.6, -t * (i + 1));
                  if (i > 0) piece.position.set(Math.cos(t * 2 + i) * 0.18, Math.sin(t * 2.4 + i) * 0.18, Math.sin(t + i) * 0.25);
                } else if (key === 'earth+fire' && i > 0) {
                  piece.position.y = Math.sin(t * 2.8 + i) * 0.12 + Math.sin(i * Math.PI / 3) * 1.1;
                  piece.position.z = Math.cos(t * 2 + i) * 0.2;
                } else if (key === 'bolt+water' && i > 0) {
                  piece.rotation.z = t * (i % 2 ? 2.5 : -2.1); piece.rotation.x = Math.sin(t * 2 + i) * 0.35;
                } else if (key === 'earth+water' && i > 0) {
                  piece.rotation.x = t * (i % 2 ? 0.8 : -0.65); piece.position.y = Math.sin(t * 1.6 + i) * 0.14;
                } else if (key === 'bolt+earth' && i > 0) {
                  pulsePiece(piece, 1 + 0.12 * Math.sin(t * 5 - i)); piece.rotation.z = t * (i % 2 ? 1.4 : -1.1);
                } else if (key === 'fire+fire') {
                  piece.rotation.set(t * (i+1) * 0.42, t * 0.7, -t * (i+1) * 0.55);
                  if (i > 0 && i < 9) { piece.position.y = Math.sin(t * 4 + i) * 0.18; piece.scale.y = 1 + 0.25 * Math.sin(t * 7 + i); }
                } else if (key === 'water+water') {
                  piece.rotation.set(t * (i%2 ? 1.1 : -0.8), t * 0.65, t * (i+1) * 0.42);
                  piece.scale.setScalar((i===0?0.62:1) * (1 + 0.07 * Math.sin(t*3+i)));
                } else if (key === 'earth+earth') {
                  piece.rotation.set(t*0.35, t*(i+1)*0.18, t*0.22);
                  if (i > 0 && i < 11) piece.position.z = Math.sin(t*2+i)*0.22;
                } else if (key === 'bolt+bolt') {
                  piece.rotation.set(t*(i+1)*1.7, -t*(i+1)*1.25, t*2); pulsePiece(piece, 1 + 0.1*Math.sin(t*12+i));
                } else if (key === 'nature+nature') {
                  piece.rotation.set(t * 0.7, t * (i + 1) * 0.28, -t * 0.8);
                  if (i > 0 && i < 9) piece.position.z = Math.sin(t * 1.8 + i) * 0.3;
                } else if (key === 'fire+nature') {
                  piece.rotation.set(t * 1.1, t * (i + 1) * 0.32, -t * 1.4);
                  if (i > 0 && i < 9) piece.scale.set(0.72, 1.45 + 0.35 * Math.sin(t * 5 + i), 0.28);
                } else if (key === 'nature+water') {
                  piece.rotation.set(t * 0.65, t * 1.1, t * (i + 1) * 0.24);
                  if (i > 0 && i < 9) piece.position.y = Math.sin(t * 1.8 + i) * 0.28;
                } else if (key === 'earth+nature') {
                  piece.rotation.set(t * 0.3, t * (i + 1) * 0.2, t * 0.55);
                  if (i > 0 && i < 9) piece.position.z = Math.sin(t * 1.2 + i) * 0.35;
                } else if (key === 'bolt+nature') {
                  piece.rotation.set(t * (i + 1) * 1.35, -t * 0.8, t * 1.8);
                  pulsePiece(piece, 1 + 0.12 * Math.sin(t * 9 + i));
                } else if (key.includes('ice')) {
                  piece.rotation.x += Math.sin(t * 1.2 + i) * 0.0008;
                  piece.rotation.y += Math.cos(t * 1.1 + i) * 0.0008;
                  if (i > 0) piece.scale.y = (piece.userData.baseScaleY || (piece.userData.baseScaleY = piece.scale.y)) * (1 + 0.035 * Math.sin(t * 3 + i));
                }
              });
            }
          });
          fusionGroup.visible = true;
          fusionGroup.position.set(mx, my, 8);
          fusionGlobe.rotation.set(t * 0.8, t * 1.15, t * 0.55); fusionTorus.rotation.set(t * 1.2, -t * 0.8, t * 0.6);
          fusionGlobe.scale.setScalar(r * 0.72); fusionTorus.scale.setScalar(r * 0.95);
          fusionGlobe.material.color.copy(ca).lerp(cb, 0.38); fusionGlobe.material.emissive.copy(ca).lerp(cb, 0.5); fusionTorus.material.color.copy(ca).lerp(cb, 0.42);
          fusionRingA.scale.setScalar(r * (1.0 + 0.12 * Math.sin(t * 7)));
          fusionRingB.scale.setScalar(r * (1.55 + 0.16 * Math.sin(t * 5 + 1)));
          fusionRingA.rotation.z = t * 1.4;
          fusionRingB.rotation.z = -t * 1.05;
          fusionRingMat.color.copy(ca).lerp(cb, 0.5);
          fusionRingMat.opacity = 0.055;
          fusionRingB.material.color.copy(cb).lerp(ca, 0.5);
          fusionRingB.material.opacity = 0.032;
          fusionCore.scale.setScalar(r * (0.72 + 0.08 * Math.sin(t * 9)));
          fusionCoreMat.uniforms.colorA.value.copy(ca);
          fusionCoreMat.uniforms.colorB.value.copy(cb);
          fusionCoreMat.uniforms.pulse.value = t;
          const pos = fusionLineGeo.attributes.position;
          pos.setXYZ(0, a.x - mx, a.y - my, 2); pos.setXYZ(1, 0, 0, 2); pos.setXYZ(2, b.x - mx, b.y - my, 2); pos.needsUpdate = true;
          fusionLine.material.color.copy(ca).lerp(cb, 0.5);
          fusionLine.material.opacity = 0.018 + 0.008 * Math.sin(t * 6);
          for (let i = 0; i < 4 * quality; i++) {
            const q = rnd(Math.PI * 2, 0), d = r * rnd(1.95, 0.12), mix = Math.random();
            const col = ca.clone().lerp(cb, mix);
            combo.emit(mx + Math.cos(q) * d, my + Math.sin(q) * d, -Math.sin(q) * r * rnd(2, 5), Math.cos(q) * r * rnd(2, 5), rnd(0.58, 0.3), rnd(9, 3), col, 0, rnd(55, -55), rnd(65, -65));
          }
        } else {
          fusionGroup.visible = false;
          fusionRingMat.opacity = 0;
          fusionRingB.material.opacity = 0;
          fusionLine.material.opacity = 0;
        }
      } else {
        fusionGroup.visible = false;
        fusionRingMat.opacity = 0;
        fusionRingB.material.opacity = 0;
        fusionLine.material.opacity = 0;
      }
      slots.forEach((s, i) => drawHand(s, hands[i], t, dt, boost, quality));
      combo.update(dt);
      renderer.render(scene, camera);
      return merged;
    },
    dispose() {
      scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      slots.forEach(s => s.rocks.dispose());
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}
