// Réflexion planaire : la scène est rendue une seconde fois depuis une caméra symétrique sous le sol
// (plan de coupe oblique pour ne garder que ce qui est au-dessus), puis projetée sur la chaussée.
// Le matériau PBR du sol est complété : pavés plus sombres et lisses quand ils sont mouillés,
// reflet déformé par le relief des pavés et par les ronds des gouttes, effet de Fresnel.
import * as THREE from '../lib/three.module.min.js';

export class RefletSol {
  constructor(renderer, hauteur = 0) {
    this.renderer = renderer;
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.UnsignedByteType, samples: 0 });
    this.rt.texture.generateMipmaps = false;
    this.cam = new THREE.PerspectiveCamera();
    this.cam.matrixAutoUpdate = true;
    this.plan = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hauteur);
    this.hauteur = hauteur;
    this.echelle = 0.5;
    this.cache = [];      // objets masqués pendant le rendu du reflet (le sol lui-même, la pluie…)
    this.uniforms = {
      tReflet: { value: this.rt.texture },
      uMatReflet: { value: new THREE.Matrix4() },
      uForce: { value: 0 },        // intensité du reflet (0 sec … 1 miroir)
      uMouille: { value: 0 },      // assombrit et lisse les pavés
      uPluie: { value: 0 },        // ronds des gouttes
      uT: { value: 0 }
    };
    this._v = { pos: new THREE.Vector3(), cible: new THREE.Vector3(), rot: new THREE.Matrix4(), regard: new THREE.Vector3(), plan: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4() };
  }

  taille(w, h) {
    const s = this.echelle;
    this.rt.setSize(Math.max(16, Math.round(w * s)), Math.max(16, Math.round(h * s)));
  }

  // Ajoute le reflet à un MeshStandardMaterial (patch de shader, compatible ombres et brouillard).
  appliquer(mat, { masque = 1 } = {}) {
    const U = this.uniforms;
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.uniforms.uMasque = { value: masque };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uMatReflet;\nvarying vec4 vReflet;\nvarying vec3 vMonde;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 mondeR = modelMatrix * vec4(transformed, 1.0);\nvMonde = mondeR.xyz;\nvReflet = uMatReflet * mondeR;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D tReflet;
uniform float uForce, uMouille, uPluie, uT, uMasque;
varying vec4 vReflet;
varying vec3 vMonde;
float hashR(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// ronds concentriques des gouttes qui tombent dans l'eau
vec2 ronds(vec2 p, float t) {
  vec2 acc = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (1.6 + float(k) * 0.9) + float(k) * 3.7;
    vec2 c = floor(q);
    vec2 f = fract(q) - 0.5 - (vec2(hashR(c), hashR(c + 7.3)) - 0.5) * 0.6;
    float ph = fract(t * (0.8 + hashR(c + 2.1) * 0.6) + hashR(c + 3.3));
    float d = length(f), r = ph * 0.45;
    float a = (1.0 - ph) * smoothstep(0.07, 0.0, abs(d - r)) * sin((d - r) * 90.0);
    acc += f / (d + 1e-3) * a;
  }
  return acc;
}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
float flaque = uMouille * uMasque;
diffuseColor.rgb *= mix(1.0, 0.58, flaque);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.06, flaque * 0.92);`)
        .replace('#include <opaque_fragment>', `{
  vec2 uvR = vReflet.xy / vReflet.w;
  // relief des pavés (moins marqué quand l'eau les recouvre) et ronds de pluie
  uvR += normal.xy * mix(0.035, 0.012, flaque);
  uvR += ronds(vMonde.xz, uT) * 0.012 * uPluie;
  vec3 refl = texture2D(tReflet, clamp(uvR, 0.001, 0.999)).rgb;
  float cosV = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  float fresnel = 0.12 + 0.88 * pow(1.0 - cosV, 4.0);
  float k = clamp(uForce * uMasque * fresnel * (0.35 + 0.65 * (1.0 - roughnessFactor)), 0.0, 0.95);
  outgoingLight = mix(outgoingLight, refl, k);
}
#include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'refletSol';
    mat.needsUpdate = true;
  }

  // Rend le reflet vu depuis `camera` (à appeler après le rendu principal : un temps de retard, invisible).
  rendre(scene, camera) {
    const { pos, cible, rot, regard, plan, clip, q } = this._v;
    const cam = this.cam, h = this.hauteur;
    camera.updateMatrixWorld();
    pos.setFromMatrixPosition(camera.matrixWorld);
    if (pos.y <= h + 0.01) return;
    rot.extractRotation(camera.matrixWorld);
    regard.set(0, 0, -1).applyMatrix4(rot).add(pos);
    // symétrie par rapport au plan horizontal y = h
    cam.position.set(pos.x, 2 * h - pos.y, pos.z);
    cible.set(regard.x, 2 * h - regard.y, regard.z);
    cam.up.set(0, 1, 0).applyMatrix4(rot); cam.up.y = -cam.up.y;
    cam.lookAt(cible);
    cam.near = camera.near; cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // matrice de projection de texture (monde → uv du reflet)
    this.uniforms.uMatReflet.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // plan de coupe oblique (Lengyel) : rien sous le sol n'apparaît dans le reflet
    plan.copy(this.plan).applyMatrix4(cam.matrixWorldInverse);
    clip.set(plan.normal.x, plan.normal.y, plan.normal.z, plan.constant);
    const e = cam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    const r = this.renderer, avant = r.getRenderTarget(), ombres = r.shadowMap.autoUpdate;
    for (const o of this.cache) o.visible = false;
    r.shadowMap.autoUpdate = false;          // on réutilise la carte d'ombres du rendu principal
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);
    r.setRenderTarget(avant);
    r.shadowMap.autoUpdate = ombres;
    for (const o of this.cache) o.visible = true;
  }
}

// ------------------------------------------------------------------ pluie
// Gouttes en segments, animées entièrement dans le shader (aucune mise à jour CPU) ; elles sont
// ancrées dans le monde et défilent quand on court.
export function creerPluie(n = 1400) {
  const graines = new Float32Array(n * 2 * 3), bout = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random();
    for (let k = 0; k < 2; k++) { graines.set([x, y, z], (i * 2 + k) * 3); bout[i * 2 + k] = k; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(graines, 3));
  geo.setAttribute('aBout', new THREE.BufferAttribute(bout, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uCentre: { value: new THREE.Vector3() }, uOpacite: { value: 0 }, uCouleur: { value: new THREE.Color('#cfe0f0') } },
    vertexShader: `
      uniform float uT; uniform vec3 uCentre;
      attribute float aBout;
      varying float vBout;
      void main() {
        const float L = 70.0, HT = 16.0, LX = 22.0;
        float y = mod(position.y * HT - uT * 24.0, HT);
        float zb = position.z * L, xb = (position.x - 0.5) * LX;
        float z = uCentre.z + 6.0 - mod(uCentre.z + 6.0 - zb, L);
        vec3 p = vec3(xb, y, z);
        // traînée inclinée par le vent
        p += vec3(0.12, 0.75, 0.0) * aBout;
        vBout = aBout;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uOpacite; uniform vec3 uCouleur;
      varying float vBout;
      void main() { gl_FragColor = vec4(uCouleur, uOpacite * (0.25 + 0.75 * vBout)); }`,
    transparent: true, depthWrite: false
  });
  const pluie = new THREE.LineSegments(geo, mat);
  pluie.frustumCulled = false;
  pluie.renderOrder = 5;
  return pluie;
}
