// Post-traitement : la scène est rendue en HDR (demi-flottants si possible, MSAA) dans une texture,
// puis composée en quelques passes légères :
//  1. masque du ciel lumineux autour de l'astre (quart de résolution, lit la profondeur) ;
//  2. rayons volumétriques : flou radial du masque vers le soleil ou la lune (les remparts, guirlandes,
//     palmiers et le minaret découpent des faisceaux) ;
//  3. halo (bloom) : hautes lumières extraites puis floutées en deux passes séparables ;
//  4. composition finale : brume éclairée du côté de l'astre (diffusion de Mie), rayons, halo, puis
//     étalonnage — exposition, balance des blancs, épaule filmique, saturation, contraste,
//     virage ombres / hautes lumières, vignette et tramage anti-bandes.
import * as THREE from '../lib/three.module.min.js';

const VS = 'varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const triangle = new THREE.BufferGeometry();
triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

function passe(fs, uniforms) {
  const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(triangle, m);
  mesh.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(mesh);
  return { m, sc, u: uniforms };
}

const MASQUE = `#include <packing>
uniform sampler2D tCouleur, tProf;
uniform vec2 uL;
uniform float uNear, uFar, uAspect;
varying vec2 vUv;
void main() {
  float vz = -perspectiveDepthToViewZ(texture2D(tProf, vUv).x, uNear, uFar);
  float ciel = smoothstep(200.0, 320.0, vz);
  vec3 c = texture2D(tCouleur, vUv).rgb;
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  vec2 d = (vUv - uL) * vec2(uAspect, 1.0);
  gl_FragColor = vec4(vec3(ciel * smoothstep(0.3, 1.1, l) * exp(-dot(d, d) * 5.0)), 1.0);
}`;

const RAYONS = `uniform sampler2D tMasque;
uniform vec2 uL;
uniform float uT;
varying vec2 vUv;
const int N = 30;
void main() {
  vec2 pas = (vUv - uL) * (0.94 / float(N));
  float j = fract(sin(dot(vUv * vec2(91.3, 47.7) + uT, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 c = vUv - pas * j;
  float decl = 1.0, acc = 0.0;
  for (int i = 0; i < N; i++) { acc += texture2D(tMasque, c).r * decl; decl *= 0.95; c -= pas; }
  gl_FragColor = vec4(vec3(acc * (2.4 / float(N))), 1.0);
}`;

const CLAIRS = `uniform sampler2D tCouleur;
uniform vec2 uTexel;
uniform float uSeuil;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tCouleur, vUv + uTexel * vec2(-1.5, -1.5)).rgb + texture2D(tCouleur, vUv + uTexel * vec2(1.5, -1.5)).rgb
         + texture2D(tCouleur, vUv + uTexel * vec2(-1.5, 1.5)).rgb + texture2D(tCouleur, vUv + uTexel * vec2(1.5, 1.5)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * (max(l - uSeuil, 0.0) / max(l, 1e-4)), 1.0);
}`;

const FLOU = `uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
  c += (texture2D(tSrc, vUv + uDir * 1.3846153846).rgb + texture2D(tSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture2D(tSrc, vUv + uDir * 3.2307692308).rgb + texture2D(tSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const FINALE = `#include <packing>
uniform sampler2D tCouleur, tProf, tRayons, tHalo;
uniform vec2 uL;
uniform float uNear, uFar, uAspect, uT;
uniform vec3 uCoulRayons, uCoulBrume, uBalance, uOmbres, uLumieres;
uniform float uRayons, uHalo, uBrume, uExpo, uContraste, uSat, uVignette;
varying vec2 vUv;
// identité jusqu'à 0,6 (on garde les couleurs du jeu) puis épaule douce qui récupère les hautes lumières
vec3 epaule(vec3 x) { return mix(x, 0.6 + 0.4 * (1.0 - exp(-(x - 0.6) / 0.4)), step(0.6, x)); }
vec3 versSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = texture2D(tCouleur, vUv).rgb;
  float vz = -perspectiveDepthToViewZ(texture2D(tProf, vUv).x, uNear, uFar);
  vec2 d = (vUv - uL) * vec2(uAspect, 1.0);
  // diffusion atmosphérique : l'air s'éclaire en direction de l'astre
  float epaisseur = 1.0 - exp(-min(vz, 260.0) * 0.006);
  float mie = 0.25 + 0.75 * exp(-dot(d, d) * 2.5);
  c += uCoulBrume * (epaisseur * mie * uBrume);
  c += uCoulRayons * (texture2D(tRayons, vUv).r * uRayons);
  c += texture2D(tHalo, vUv).rgb * uHalo;
  // étalonnage
  c = epaule(c * uExpo * uBalance);
  vec3 s = versSRGB(clamp(c, 0.0, 1.0));
  float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
  s = mix(vec3(l), s, uSat);
  s = (s - 0.5) * uContraste + 0.5;
  float w = smoothstep(0.05, 0.85, l);
  s += uOmbres * (1.0 - w) + uLumieres * w;
  vec2 v = vUv - 0.5;
  s *= 1.0 - uVignette * dot(v, v) * 2.0;
  s += (fract(sin(dot(vUv * 1000.0 + uT, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
}`;

export class PostFX {
  constructor(renderer) {
    this.r = renderer;
    const ext = renderer.extensions;
    this.type = (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')) ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.cam = new THREE.Camera();
    this.samples = 4;
    this.halo = true;
    this.w = 16; this.h = 16;
    this.noir = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.noir.needsUpdate = true;
    const petit = () => new THREE.WebGLRenderTarget(16, 16, { type: this.type, depthBuffer: false });
    this.rtMasque = petit(); this.rtRayons = petit(); this.rtA = petit(); this.rtB = petit();
    this._scene();
    const near = { value: 0.3 }, far = { value: 700 }, L = { value: new THREE.Vector2(0.7, 0.8) }, aspect = { value: 0.5 }, t = { value: 0 };
    this.commun = { near, far, L, aspect, t };
    this.pMasque = passe(MASQUE, { tCouleur: { value: null }, tProf: { value: null }, uL: L, uNear: near, uFar: far, uAspect: aspect });
    this.pRayons = passe(RAYONS, { tMasque: { value: this.rtMasque.texture }, uL: L, uT: t });
    this.pClairs = passe(CLAIRS, { tCouleur: { value: null }, uTexel: { value: new THREE.Vector2() }, uSeuil: { value: 0.85 } });
    this.pFlou = passe(FLOU, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.pFinale = passe(FINALE, {
      tCouleur: { value: null }, tProf: { value: null }, tRayons: { value: this.rtRayons.texture }, tHalo: { value: this.rtB.texture },
      uL: L, uNear: near, uFar: far, uAspect: aspect, uT: t,
      uCoulRayons: { value: new THREE.Color() }, uCoulBrume: { value: new THREE.Color() },
      uBalance: { value: new THREE.Vector3(1, 1, 1) }, uOmbres: { value: new THREE.Vector3() }, uLumieres: { value: new THREE.Vector3() },
      uRayons: { value: 0.5 }, uHalo: { value: 0.3 }, uBrume: { value: 0.1 }, uExpo: { value: 1 }, uContraste: { value: 1.05 }, uSat: { value: 1.08 }, uVignette: { value: 0.3 }
    });
    this.reglages = this.pFinale.u;
  }

  _scene() {
    if (this.rtScene) this.rtScene.dispose();
    this.rtScene = new THREE.WebGLRenderTarget(this.w, this.h, {
      type: this.type, samples: this.samples, depthTexture: new THREE.DepthTexture(this.w, this.h)
    });
  }

  qualite(q) {
    const samples = q <= 1 ? 4 : 0;
    this.halo = q <= 1;
    if (samples !== this.samples) { this.samples = samples; this._scene(); }
  }

  taille(w, h) {
    this.w = w; this.h = h;
    this.rtScene.setSize(w, h);
    const qw = Math.max(16, Math.round(w / 4)), qh = Math.max(16, Math.round(h / 4));
    for (const rt of [this.rtMasque, this.rtRayons, this.rtA, this.rtB]) rt.setSize(qw, qh);
    this.pClairs.u.uTexel.value.set(1 / w, 1 / h);
    this.qTexel = new THREE.Vector2(1 / qw, 1 / qh);
  }

  // 1er temps : la scène dans la texture HDR
  debut(scene, camera) {
    const r = this.r;
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);
    r.setRenderTarget(null);
  }

  _rendre(p, cible) { this.r.setRenderTarget(cible); this.r.render(p.sc, this.cam); }

  // 2e temps : rayons, halo, composition et étalonnage vers l'écran
  fin(camera, temps) {
    const r = this.r, c = this.commun, ombres = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    c.near.value = camera.near; c.far.value = camera.far; c.aspect.value = camera.aspect; c.t.value = temps % 100;
    const couleur = this.rtScene.texture, prof = this.rtScene.depthTexture;
    const rayons = this.reglages.uRayons.value > 0.005;
    if (rayons) {
      this.pMasque.u.tCouleur.value = couleur; this.pMasque.u.tProf.value = prof;
      this._rendre(this.pMasque, this.rtMasque);
      this._rendre(this.pRayons, this.rtRayons);
    }
    if (this.halo) {
      this.pClairs.u.tCouleur.value = couleur;
      this._rendre(this.pClairs, this.rtA);
      const f = this.pFlou.u;
      f.tSrc.value = this.rtA.texture; f.uDir.value.set(this.qTexel.x * 1.6, 0);
      this._rendre(this.pFlou, this.rtB);
      f.tSrc.value = this.rtB.texture; f.uDir.value.set(0, this.qTexel.y * 1.6);
      this._rendre(this.pFlou, this.rtA);
    }
    const u = this.pFinale.u;
    u.tCouleur.value = couleur; u.tProf.value = prof;
    u.tRayons.value = rayons ? this.rtRayons.texture : this.noir;
    u.tHalo.value = this.halo ? this.rtA.texture : this.noir;
    this._rendre(this.pFinale, null);
    r.shadowMap.autoUpdate = ombres;
  }
}
