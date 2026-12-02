import * as THREE from "three";

// ---------------------------------------------------------------------------
// Sky dome: gradient + sun + procedural clouds + stars
// ---------------------------------------------------------------------------
const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.9999; // always at far plane
}`;

const skyFrag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloud;
uniform float uSunVis;
uniform float uNight;
uniform float uTime;

float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for(int i=0;i<5;i++){ v += a*noise(p); p = p*2.03 + 7.1; a *= 0.5; }
  return v;
}

void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.22, h));
  col = mix(col, uTop, smoothstep(0.15, 0.85, h));
  if(h < 0.0) col = mix(uHor, uHor*0.55, clamp(-h*5.0, 0.0, 1.0));

  // stars
  if(uNight > 0.01 && h > 0.02){
    vec2 sp = d.xz / (d.y + 0.3) * 70.0;
    vec2 cell = floor(sp);
    float rnd = hash(cell);
    vec2 f = fract(sp) - 0.5;
    float star = smoothstep(0.12, 0.0, length(f + (hash(cell+3.1)-0.5)*0.5)) * step(0.93, rnd);
    star *= 0.6 + 0.4*sin(uTime*2.0 + rnd*40.0);
    col += vec3(0.9,0.95,1.0) * star * uNight * smoothstep(0.02, 0.3, h) * 1.4;
  }

  // sun
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 900.0)*9.0 + pow(sd, 40.0)*0.55 + pow(sd, 5.0)*0.22) * uSunVis;

  // moon disc
  if(uNight > 0.05){
    float md = dot(d, uSunDir);
    float disc = smoothstep(0.99935, 0.99965, md);
    float maria = 0.8 + 0.2*noise(d.xz*60.0 + d.y*40.0);
    col = mix(col, vec3(0.92,0.95,1.05)*1.5*maria, disc*uNight);
  }

  // clouds
  if(h > 0.01){
    vec2 uv = d.xz / (h + 0.16) * 0.8 + vec2(uTime*0.012, uTime*0.004);
    float c = fbm(uv*1.4);
    float c2 = fbm(uv*3.0 + 11.0);
    float dens = smoothstep(0.5, 0.82, c*0.8 + c2*0.35);
    float edge = smoothstep(0.5, 0.82, fbm(uv*1.4 + uSunDir.xz*0.12)*0.8 + c2*0.35);
    vec3 cc = uCloud * (0.7 + 0.5*clamp(dens - edge + 0.5, 0.0, 1.0));
    cc += uSunColor * pow(sd, 4.0) * 0.5 * uSunVis;
    col = mix(col, cc, dens * smoothstep(0.01, 0.2, h) * 0.9);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  constructor() {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uHor: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(-0.5, 0.42, -0.75).normalize() },
        uSunColor: { value: new THREE.Color() },
        uCloud: { value: new THREE.Color() },
        uSunVis: { value: 1 },
        uNight: { value: 0 },
        uTime: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), this.mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }
}

// ---------------------------------------------------------------------------
// Time of day
// ---------------------------------------------------------------------------
export interface TOD {
  top: THREE.Color;
  mid: THREE.Color;
  hor: THREE.Color;
  sun: THREE.Color;
  sunInt: number;
  fill: THREE.Color;
  fillInt: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiInt: number;
  env: number;
  night: number;
  cloud: THREE.Color;
  exposure: number;
  elev: number; // sun / moon elevation (0..1)
}

const c = (h: number) => new THREE.Color(h);

const KEYS: TOD[] = [
  // 0: golden sunset
  {
    top: c(0x2f56b0), mid: c(0xff8f68), hor: c(0xffc58a), sun: c(0xffb06a), sunInt: 3.4,
    fill: c(0x9db8ff), fillInt: 0.7, hemiSky: c(0xa6c0ff), hemiGround: c(0x7a5642), hemiInt: 0.75,
    env: 0.95, night: 0, cloud: c(0xffd1b0), exposure: 1.0, elev: 0.14,
  },
  // 1: neon night
  {
    top: c(0x04061a), mid: c(0x1b1d52), hor: c(0x6a3f86), sun: c(0x8ea8ff), sunInt: 0.85,
    fill: c(0x5b6cff), fillInt: 0.5, hemiSky: c(0x5568d0), hemiGround: c(0x1c1530), hemiInt: 0.55,
    env: 0.32, night: 1, cloud: c(0x4a4a8a), exposure: 1.15, elev: 0.5,
  },
  // 2: bright day
  {
    top: c(0x2a78dc), mid: c(0x7db8f2), hor: c(0xdcefff), sun: c(0xfff0d2), sunInt: 3.8,
    fill: c(0xbcd8ff), fillInt: 0.85, hemiSky: c(0xc4dcff), hemiGround: c(0x86735f), hemiInt: 0.95,
    env: 1.05, night: 0, cloud: c(0xffffff), exposure: 0.95, elev: 0.82,
  },
];

export function makeTOD(): TOD {
  return {
    top: new THREE.Color(), mid: new THREE.Color(), hor: new THREE.Color(), sun: new THREE.Color(), sunInt: 1,
    fill: new THREE.Color(), fillInt: 1, hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), hemiInt: 1,
    env: 1, night: 0, cloud: new THREE.Color(), exposure: 1, elev: 0.3,
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** cyc in [0,3): sunset -> night -> day -> sunset ... */
export function sampleTOD(cyc: number, out: TOD) {
  const n = KEYS.length;
  const base = ((cyc % n) + n) % n;
  const i = Math.floor(base);
  const f = smooth(0.5, 1, base - i);
  const A = KEYS[i];
  const B = KEYS[(i + 1) % n];
  out.top.copy(A.top).lerp(B.top, f);
  out.mid.copy(A.mid).lerp(B.mid, f);
  out.hor.copy(A.hor).lerp(B.hor, f);
  out.sun.copy(A.sun).lerp(B.sun, f);
  out.fill.copy(A.fill).lerp(B.fill, f);
  out.hemiSky.copy(A.hemiSky).lerp(B.hemiSky, f);
  out.hemiGround.copy(A.hemiGround).lerp(B.hemiGround, f);
  out.cloud.copy(A.cloud).lerp(B.cloud, f);
  out.sunInt = A.sunInt + (B.sunInt - A.sunInt) * f;
  out.fillInt = A.fillInt + (B.fillInt - A.fillInt) * f;
  out.hemiInt = A.hemiInt + (B.hemiInt - A.hemiInt) * f;
  out.env = A.env + (B.env - A.env) * f;
  out.night = A.night + (B.night - A.night) * f;
  out.exposure = A.exposure + (B.exposure - A.exposure) * f;
  out.elev = A.elev + (B.elev - A.elev) * f;
}

// ---------------------------------------------------------------------------
// Particles (additive point sprites)
// ---------------------------------------------------------------------------
export class Particles {
  points: THREE.Points;
  private max: number;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private base: Float32Array;
  private grav: Float32Array;
  private cursor = 0;
  private geo: THREE.BufferGeometry;

  constructor(max: number, size: number, map: THREE.Texture) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.base = new Float32Array(max * 3);
    this.grav = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -1000;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size,
      map,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, grav = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x;
    this.pos[k + 1] = y;
    this.pos[k + 2] = z;
    this.vel[k] = vx;
    this.vel[k + 1] = vy;
    this.vel[k + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.base[k] = r;
    this.base[k + 1] = g;
    this.base[k + 2] = b;
    this.grav[i] = grav;
  }

  update(dt: number, scroll: number) {
    for (let i = 0; i < this.max; i++) {
      const l = this.life[i];
      const k = i * 3;
      if (l <= 0) {
        if (this.col[k] !== 0 || this.col[k + 1] !== 0 || this.col[k + 2] !== 0) {
          this.col[k] = this.col[k + 1] = this.col[k + 2] = 0;
          this.pos[k + 1] = -1000;
        }
        continue;
      }
      this.life[i] = l - dt;
      this.vel[k + 1] -= this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt + scroll;
      if (this.pos[k + 1] < 0.02 && this.grav[i] > 0) {
        this.pos[k + 1] = 0.02;
        this.vel[k + 1] *= -0.35;
      }
      const f = Math.max(0, l / this.maxLife[i]);
      const a = f * f;
      this.col[k] = this.base[k] * a;
      this.col[k + 1] = this.base[k + 1] * a;
      this.col[k + 2] = this.base[k + 2] * a;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
  }
}
