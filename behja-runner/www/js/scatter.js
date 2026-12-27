// Décor dense en « instancing » GPU : chaque sorte d'objet (passant, chat, pot, sac d'épices…)
// est dessinée en un seul appel de dessin par matériau, quel que soit le nombre d'exemplaires.
// Chaque exemplaire a sa position, sa rotation, sa taille et ses couleurs (couleur par instance).
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import * as T from './textures.js';

const mats = new Map();
// Matériau à couleur fixe
function fixe(color, opts) {
  const k = 'f' + color + (opts ? JSON.stringify(opts) : '');
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...(opts || {}) }));
  return mats.get(k);
}
// Matériau teinté par instance : blanc, la couleur vient de chaque exemplaire
function teinte(nom) {
  const k = 't' + nom;
  if (!mats.has(k)) { const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0 }); m.userData.teinte = nom; mats.set(k, m); }
  return mats.get(k);
}
const G = {
  sphere: new THREE.SphereGeometry(1, 9, 6),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 9),
  cone: new THREE.ConeGeometry(1, 1, 9),
  box: new THREE.BoxGeometry(1, 1, 1)
};
function piece(g, geo, mat, sx, sy, sz, x, y, z, rx, ry, rz) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x || 0, y || 0, z || 0);
  m.rotation.set(rx || 0, ry || 0, rz || 0);
  g.add(m);
  return m;
}

// ------------------------------------------------------------------ modèles (origine au sol)
function passant() {
  const g = new THREE.Group();
  const robe = teinte('robe'), peau = teinte('peau'), coiffe = teinte('coiffe');
  const corps = new THREE.LatheGeometry([[0, 0], [0.3, 0], [0.27, 0.35], [0.22, 0.8], [0.24, 1.05], [0.17, 1.22], [0, 1.25]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  piece(g, corps, robe, 1, 1, 0.8);
  for (const sx of [-1, 1]) piece(g, G.cyl, robe, 0.07, 0.55, 0.07, sx * 0.27, 0.82, 0.02, 0, 0, sx * 0.15);
  for (const sx of [-1, 1]) piece(g, G.sphere, peau, 0.06, 0.06, 0.06, sx * 0.31, 0.53, 0.04);
  piece(g, G.sphere, peau, 0.17, 0.19, 0.17, 0, 1.42, 0);
  piece(g, G.sphere, coiffe, 0.18, 0.12, 0.18, 0, 1.55, -0.01);
  piece(g, G.sphere, coiffe, 0.12, 0.2, 0.08, 0, 1.38, -0.12);       // capuche / foulard dans le dos
  for (const sx of [-1, 1]) piece(g, G.sphere, fixe('#e9b824'), 0.07, 0.04, 0.13, sx * 0.1, 0.03, 0.06);
  return g;
}
function pot() {
  const g = new THREE.Group();
  piece(g, new THREE.CylinderGeometry(0.32, 0.22, 0.55, 12), fixe('#b5532b'), 1, 1, 1, 0, 0.275);
  piece(g, G.cyl, fixe('#c8653a'), 0.36, 0.08, 0.36, 0, 0.55);
  piece(g, G.sphere, fixe('#3f7d3a'), 0.45, 0.4, 0.45, 0, 0.95);
  piece(g, G.sphere, fixe('#4f9a45'), 0.28, 0.25, 0.28, 0.2, 1.2, 0.1);
  for (let k = 0; k < 7; k++) piece(g, G.sphere, teinte('fleurs'), 0.08, 0.08, 0.08, Math.cos(k * 0.9) * 0.38, 0.92 + Math.sin(k * 2) * 0.25, Math.sin(k * 0.9) * 0.38);
  return g;
}
function sac() {
  const g = new THREE.Group();
  piece(g, new THREE.CylinderGeometry(0.33, 0.38, 0.6, 12), fixe('#b08a5a'), 1, 1, 1, 0, 0.3);
  piece(g, G.cyl, fixe('#c9a26b'), 0.36, 0.06, 0.36, 0, 0.6);
  piece(g, G.cone, teinte('epice'), 0.32, 0.3, 0.32, 0, 0.75);
  return g;
}
function pile() {
  const g = new THREE.Group();
  for (let k = 0; k < 4; k++) piece(g, G.box, teinte(k % 2 ? 'tapisA' : 'tapisB'), 1.0 - k * 0.06, 0.16, 0.7, 0, 0.08 + k * 0.17, 0, 0, k % 2 ? 0.08 : -0.06, 0);
  return g;
}
function chat() {
  const g = new THREE.Group();
  const p = teinte('pelage');
  piece(g, G.sphere, p, 0.2, 0.22, 0.26, 0, 0.22, 0);
  piece(g, G.sphere, p, 0.15, 0.14, 0.14, 0, 0.5, 0.12);
  for (const sx of [-1, 1]) piece(g, G.cone, p, 0.05, 0.1, 0.05, sx * 0.08, 0.64, 0.12);
  piece(g, new THREE.TorusGeometry(0.2, 0.035, 6, 10, Math.PI), p, 1, 1, 1, 0, 0.2, -0.22, 0, Math.PI / 2, 0);
  return g;
}
function the() {
  const g = new THREE.Group();
  const laiton = fixe('#c9a23a', { metalness: 0.85, roughness: 0.35 });
  piece(g, G.cyl, laiton, 0.42, 0.04, 0.42, 0, 0.5);                // plateau en laiton
  piece(g, G.cyl, fixe('#6b4423'), 0.06, 0.5, 0.06, 0, 0.25);
  piece(g, G.cyl, fixe('#6b4423'), 0.28, 0.04, 0.28, 0, 0.02);
  piece(g, G.sphere, fixe('#d9dfe3', { metalness: 0.9, roughness: 0.2 }), 0.12, 0.1, 0.12, 0, 0.62);   // théière
  piece(g, G.cone, fixe('#d9dfe3'), 0.05, 0.1, 0.05, 0, 0.75);
  piece(g, G.cyl, fixe('#d9dfe3'), 0.015, 0.14, 0.015, 0.13, 0.64, 0, 0, 0, -0.9);
  for (const a of [0.8, 2.3, 4]) piece(g, G.cyl, fixe('#7fc8a0', { transparent: true, opacity: 0.8 }), 0.035, 0.08, 0.035, Math.cos(a) * 0.26, 0.56, Math.sin(a) * 0.26);
  for (const a of [0, Math.PI]) piece(g, G.cyl, teinte('pouf'), 0.22, 0.28, 0.22, Math.cos(a) * 0.75, 0.14, Math.sin(a) * 0.75);
  return g;
}
function caisse() {
  const g = new THREE.Group();
  const bois = fixe('#a8743f');
  piece(g, G.box, bois, 0.7, 0.4, 0.5, 0, 0.2);
  piece(g, G.box, bois, 0.66, 0.36, 0.46, 0.05, 0.6, 0.02, 0, 0.15, 0);
  for (let k = 0; k < 6; k++) piece(g, G.sphere, teinte('fruit'), 0.09, 0.09, 0.09, -0.2 + (k % 3) * 0.2, 0.83, -0.1 + Math.floor(k / 3) * 0.2);
  return g;
}
function lampadaire() {
  const g = new THREE.Group();
  const laiton = fixe('#b8892b', { metalness: 0.85, roughness: 0.35 });
  piece(g, G.cyl, laiton, 0.2, 0.06, 0.2, 0, 0.03);
  piece(g, G.cyl, laiton, 0.03, 1.4, 0.03, 0, 0.7);
  piece(g, new THREE.CylinderGeometry(1, 0.8, 1, 6), new THREE.MeshBasicMaterial({ color: '#ffcf6b' }), 0.14, 0.32, 0.14, 0, 1.6);
  piece(g, G.cone, laiton, 0.17, 0.18, 0.17, 0, 1.85);
  return g;
}
let frond = null;
function palmier() {
  const g = new THREE.Group();
  const ecorce = fixe('#7a5532');
  for (let k = 0; k < 5; k++) piece(g, G.cyl, ecorce, 0.3 - k * 0.035, 2.4, 0.3 - k * 0.035, k * 0.08, 1.2 + k * 2.3, 0, 0, 0, -0.04);
  if (!frond) {
    frond = new THREE.PlaneGeometry(0.9, 4, 1, 6);
    frond.translate(0, 2, 0);
    const p = frond.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = p.getY(i) / 4; p.setZ(i, -t * t * 2.2); }
    frond.rotateX(-Math.PI / 2 + 0.5);
  }
  const feuille = fixe('#ffffff', { map: T.leafTexture(), side: THREE.DoubleSide, alphaTest: 0.5 });
  for (let k = 0; k < 9; k++) piece(g, frond, feuille, 1, 1, 1, 0.4, 11.6, 0, 0, (k / 9) * Math.PI * 2, 0);
  for (let k = 0; k < 3; k++) piece(g, G.sphere, fixe('#6b4a1a'), 0.16, 0.16, 0.16, 0.4 + Math.cos(k * 2) * 0.25, 11.4, Math.sin(k * 2) * 0.25);
  return g;
}
function bougainvillier() {
  const g = new THREE.Group();
  // grappes irrégulières qui retombent le long du mur (feuillage dessous, fleurs dessus)
  const alea = n => { const x = Math.sin(n * 91.7 + 13.1) * 43758.5; return x - Math.floor(x); };
  for (let k = 0; k < 16; k++) {
    const t = k / 15, r = 0.16 + alea(k) * 0.16;
    const y = -Math.pow(t, 1.4) * 2.4 - alea(k + 9) * 0.3, z = (alea(k + 3) - 0.5) * (1.6 - t * 0.8);
    piece(g, G.sphere, alea(k + 5) < 0.3 ? fixe('#3f7d3a') : teinte('fleurs'), r, r * 0.85, r, 0.1 + alea(k + 7) * 0.12, y, z);
  }
  return g;
}

// ------------------------------------------------------------------ couches instanciées
// Aplatit un modèle en « parties » : une géométrie fusionnée par matériau.
function parties(groupe) {
  groupe.updateMatrixWorld(true);
  const parMat = new Map();
  groupe.traverse(o => {
    if (!o.isMesh) return;
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const n of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(n)) geo.deleteAttribute(n);
    if (!parMat.has(o.material)) parMat.set(o.material, []);
    parMat.get(o.material).push(geo);
  });
  return [...parMat].map(([mat, geos]) => ({ mat, geo: mergeGeometries(geos) }));
}

export const MODELES = { passant, pot, sac, pile, chat, the, caisse, lampadaire, palmier, bougainvillier };
const OMBRE = { passant: true, pot: true, the: true, caisse: true, lampadaire: true, palmier: false, sac: true, pile: false, chat: false, bougainvillier: false };

export class Scatter {
  constructor(scene, capacites) {
    this.couches = {};
    const m4 = new THREE.Matrix4();
    for (const [sorte, cap] of Object.entries(capacites)) {
      const couche = { n: 0, cap, parts: [] };
      for (const { mat, geo } of parties(MODELES[sorte]())) {
        const im = new THREE.InstancedMesh(geo, mat, cap);
        im.count = 0;
        im.frustumCulled = false;       // les exemplaires couvrent toute la rue : pas de découpe par la boîte du modèle
        im.castShadow = OMBRE[sorte];
        im.receiveShadow = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (mat.userData.teinte) { im.setColorAt(0, new THREE.Color()); im.instanceColor.setUsage(THREE.DynamicDrawUsage); }
        im.setMatrixAt(0, m4);
        scene.add(im);
        couche.parts.push({ im, teinte: mat.userData.teinte });
      }
      this.couches[sorte] = couche;
    }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();
  }
  debut() { for (const c of Object.values(this.couches)) c.n = 0; }
  // Ajoute un exemplaire : position, rotation autour de y (et inclinaison facultative), taille, couleurs par nom de teinte.
  ajouter(sorte, x, y, z, ry, s, couleurs, rx, rz) {
    const c = this.couches[sorte];
    if (!c || c.n >= c.cap) return;
    this._e.set(rx || 0, ry, rz || 0);
    this._q.setFromEuler(this._e);
    this._p.set(x, y, z);
    this._s.set(s, s, s);
    this._m.compose(this._p, this._q, this._s);
    for (const pt of c.parts) {
      pt.im.setMatrixAt(c.n, this._m);
      if (pt.teinte) pt.im.setColorAt(c.n, this._c.set((couleurs && couleurs[pt.teinte]) || '#ffffff'));
    }
    c.n++;
  }
  fin() {
    for (const c of Object.values(this.couches)) for (const pt of c.parts) {
      pt.im.count = c.n;
      pt.im.instanceMatrix.needsUpdate = true;
      if (pt.im.instanceColor) pt.im.instanceColor.needsUpdate = true;
    }
  }
  get appels() { let n = 0; for (const c of Object.values(this.couches)) n += c.parts.length; return n; }
}
