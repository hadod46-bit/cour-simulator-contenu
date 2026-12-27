// Textures PBR générées par programme : pour chaque surface, trois cartes cohérentes dessinées
// avec le même tracé — couleur (albédo), hauteur (convertie en carte de normales) et rugosité.
// Briques sous l'enduit écaillé, fissures, rayures, pavés usés, bois veiné, tissage…
import * as THREE from '../lib/three.module.min.js';
import { hash, clamp } from './util.js';
import { PAL } from './textures.js';

let aniso = 4;
export function setAnisotropyPBR(a) { aniso = a; }
const cache = new Map();

const gris = v => { const n = Math.round(clamp(v, 0, 1) * 255); return `rgb(${n},${n},${n})`; };
function toile(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
// toile qui sera relue pixel par pixel (relief) : évite les allers-retours GPU
function toileLue(w, h) { const c = toile(w, h); c.getContext('2d', { willReadFrequently: true }); return c; }
function teinte(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255), g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255), b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// Une « passe » : 'a' albédo, 'h' hauteur (0 creux … 1 saillant), 'r' rugosité (0 lisse … 1 mat).
// s(a, h, r) renvoie le style de la passe courante ; h ou r peuvent valoir null (rien à dessiner)
// ou [valeur, opacité] pour un voile partiel.
function passe(type) {
  return {
    type,
    s(a, h, r) {
      if (type === 'a') return a;
      const v = type === 'h' ? h : r;
      if (v == null) return null;
      if (Array.isArray(v)) { const n = Math.round(clamp(v[0], 0, 1) * 255); return `rgba(${n},${n},${n},${v[1]})`; }
      return gris(v);
    }
  };
}
function remplir(g, style, fn) { if (style) { g.fillStyle = style; g.beginPath(); fn(); g.fill(); } }
function rect(g, style, x, y, w, h) { if (style) { g.fillStyle = style; g.fillRect(x, y, w, h); } }
function trait(g, style, lw, pts) {
  if (!style) return;
  g.strokeStyle = style; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.stroke();
}

// Carte de normales à partir de la hauteur (différences centrées, convention OpenGL de three.js).
function versNormales(src, force, boucle) {
  const w = src.width, h = src.height;
  const d = src.getContext('2d').getImageData(0, 0, w, h).data;
  const out = toile(w, h), og = out.getContext('2d'), img = og.createImageData(w, h), o = img.data;
  const H = (x, y) => {
    if (boucle) { x = (x + w) % w; y = (y + h) % h; } else { x = x < 0 ? 0 : x >= w ? w - 1 : x; y = y < 0 ? 0 : y >= h ? h - 1 : y; }
    return d[(y * w + x) * 4] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = -(H(x + 1, y) - H(x - 1, y)) * force, ny = (H(x, y + 1) - H(x, y - 1)) * force;
      const l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
      o[i] = (nx / l * 0.5 + 0.5) * 255; o[i + 1] = (ny / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
    }
  }
  og.putImageData(img, 0, 0);
  return out;
}
function texture(c, srgb, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  return t;
}
// Dessine le tracé trois fois et renvoie { map, normalMap, roughnessMap }.
function jeu(cle, w, h, trace, force, repeat, cleRelief) {
  if (cache.has(cle)) return cache.get(cle);
  const ca = toile(w, h);
  trace(ca.getContext('2d'), w, h, passe('a'));
  // le relief et la rugosité peuvent être partagés entre plusieurs couleurs du même tracé
  const kr = cleRelief || cle;
  let relief = cache.get('relief:' + kr);
  if (!relief) {
    const ch = toileLue(w, h), cr = toile(w, h);
    trace(ch.getContext('2d'), w, h, passe('h'));
    trace(cr.getContext('2d'), w, h, passe('r'));
    relief = { normalMap: texture(versNormales(ch, force, repeat), false, repeat), roughnessMap: texture(cr, false, repeat) };
    cache.set('relief:' + kr, relief);
  }
  const res = { map: texture(ca, true, repeat), ...relief };
  cache.set(cle, res);
  return res;
}

// Taches, piqûres et rayures, identiques dans les trois passes (même graine).
function taches(g, P, w, h, graine, n, tmin, tmax, clair, sombre, hAmp) {
  for (let i = 0; i < n; i++) {
    const c = hash(graine + i * 1.7) > 0.5;
    remplir(g, P.s(c ? clair : sombre, [c ? 0.5 + hAmp : 0.5 - hAmp, 0.35], null), () =>
      g.ellipse(hash(graine + i * 2.3) * w, hash(graine + i * 4.1) * h, tmin + hash(graine + i * 7.7) * (tmax - tmin), tmin + hash(graine + i * 3.3) * (tmax - tmin) * 0.6, hash(graine + i) * 3, 0, Math.PI * 2));
  }
}
function piqures(g, P, w, h, graine, n) {
  for (let i = 0; i < n; i++) {
    const s = 1 + hash(graine + i * 2.11) * 2.2, creux = hash(graine + i * 1.37) > 0.4;
    rect(g, P.s(creux ? 'rgba(50,20,5,0.18)' : 'rgba(255,245,225,0.14)', [creux ? 0.3 : 0.7, 0.7], creux ? [1, 0.5] : null),
      hash(graine + i * 3.7) * w, hash(graine + i * 5.3) * h, s, s);
  }
}
function rayures(g, P, w, h, graine, n, zone) {
  for (let i = 0; i < n; i++) {
    const x = hash(graine + i * 1.9) * w, y = (zone ? zone[0] + hash(graine + i * 2.7) * (zone[1] - zone[0]) : hash(graine + i * 2.7)) * h;
    const a = hash(graine + i * 3.1) * Math.PI, l = 8 + hash(graine + i * 4.3) * 38;
    const pts = [x, y, x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + 1, x + Math.cos(a) * l, y + Math.sin(a) * l];
    trait(g, P.s('rgba(255,240,220,0.2)', [0.32, 0.8], [0.5, 0.6]), 1 + hash(graine + i) * 0.8, pts);
  }
}
function fissure(g, P, x, y, longueur, graine, echelle) {
  const pts = [x, y];
  let a = Math.PI / 2 + (hash(graine) - 0.5) * 1.2;
  for (let k = 0; k < 9; k++) {
    a += (hash(graine + k * 3.3) - 0.5) * 0.9;
    x += Math.cos(a) * longueur / 9; y += Math.sin(a) * longueur / 9;
    pts.push(x, y);
  }
  trait(g, P.s('rgba(55,22,8,0.6)', 0.12, 1), 1.4 * echelle, pts);
  trait(g, P.s('rgba(255,230,205,0.12)', [0.62, 0.5], null), 0.8 * echelle, pts.map((v, i) => v + (i % 2 ? 0 : 1.5)));
}
// Mur de briques crues apparentes (sous l'enduit écaillé)
function briques(g, P, x0, y0, x1, y1, bl, bh, graine) {
  rect(g, P.s('#c9a27a', 0.3, 0.97), x0, y0, x1 - x0, y1 - y0);
  for (let r = 0, y = y0; y < y1; r++, y += bh) {
    for (let c = -1, x = x0 - (r % 2 ? bl / 2 : 0); x < x1; c++, x += bl) {
      const k = hash(graine + r * 13.1 + c * 7.3);
      const col = ['#9e4a2c', '#a8532f', '#8f4226', '#b25c36', '#94472a'][Math.floor(k * 5)];
      rect(g, P.s(col, 0.5 + k * 0.08, 0.86), x + 1.5, y + 1.5, bl - 3, bh - 3);
      rect(g, P.s('rgba(255,210,170,0.12)', [0.6, 0.5], null), x + 1.5, y + 1.5, bl - 3, 2);
    }
  }
}

// ------------------------------------------------------------------ chaussée (8,8 m × 4,4 m, se répète)
export const ROUTE_L = 4.4;
export function route() {
  return jeu('route', 1024, 512, (g, w, h, P) => {
    rect(g, P.s('#a9784c', 0.18, 1), 0, 0, w, h);                      // sable des joints
    const rows = 4, rh = h / rows, bw = w / 12;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let c = -1; c < 13; c++) {
        const x = c * bw + off, y = r * rh, k = hash(r * 31 + c * 7.7);
        const base = ['#d9a56d', '#d39c63', '#dcab74', '#cf965c'][Math.floor(k * 4)];
        const hp = 0.56 + k * 0.1;
        // pavé aux arêtes usées : bord plus bas, cœur légèrement bombé
        remplir(g, P.s(teinte(base, 0.94), hp - 0.08, 0.8), () => g.roundRect(x + 3, y + 3, bw - 6, rh - 6, 12));
        remplir(g, P.s(base, hp, 0.74), () => g.roundRect(x + 9, y + 9, bw - 18, rh - 18, 10));
        remplir(g, P.s(teinte(base, 1.04), hp + 0.04, 0.7), () => g.roundRect(x + 20, y + 18, bw - 40, rh - 36, 14));
      }
    }
    taches(g, P, w, h, 3, 160, 6, 40, 'rgba(255,235,205,0.07)', 'rgba(90,45,15,0.08)', 0.08);
    piqures(g, P, w, h, 11, 700);
    rayures(g, P, w, h, 21, 140);
    // passages polis par les pas au centre des trois voies
    for (const fx of [(4.4 - 2.6) / 8.8, 0.5, (4.4 + 2.6) / 8.8]) {
      const cx = fx * w;
      for (let k = 0; k < 3; k++) rect(g, P.s('rgba(255,236,205,0.05)', null, [0.42, 0.35]), cx - 60 + k * 20, 0, 120 - k * 40, h);
    }
    // séparateurs de voies en zellige émaillé
    for (const fx of [(4.4 - 1.3) / 8.8, (4.4 + 1.3) / 8.8]) {
      const cx = fx * w, tw = 22;
      rect(g, P.s('#8f5532', 0.42, 0.85), cx - tw / 2 - 3, 0, tw + 6, h);
      for (let k = 0; k < h / 32; k++) {
        rect(g, P.s(PAL.zellige[k % 4], 0.7, 0.18), cx - tw / 2, k * 32 + 2, tw, 28);
        rect(g, P.s('rgba(255,255,255,0.25)', [0.76, 1], null), cx - tw / 2, k * 32 + 2, tw, 4);
      }
    }
    // bordures
    for (const [x0, x1] of [[0, 30], [w, w - 30]]) {
      const gr = g.createLinearGradient(x0, 0, x1, 0);
      if (P.type === 'a') { gr.addColorStop(0, '#7e4527'); gr.addColorStop(1, 'rgba(126,69,39,0)'); }
      else if (P.type === 'h') { gr.addColorStop(0, gris(0.85)); gr.addColorStop(1, 'rgba(128,128,128,0)'); }
      else { gr.addColorStop(0, gris(0.9)); gr.addColorStop(1, 'rgba(200,200,200,0)'); }
      g.fillStyle = gr; g.fillRect(Math.min(x0, x1), 0, 30, h);
    }
  }, 4.5, true);
}
export function trottoir() {
  return jeu('trottoir', 256, 256, (g, w, h, P) => {
    rect(g, P.s('#9c5534', 0.2, 1), 0, 0, w, h);
    const n = 4, s = w / n;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const k = hash(r * 13 + c * 3.1);
      const base = ['#b9693f', '#b3623a', '#c07246', '#ad5f38'][Math.floor(k * 4)];
      remplir(g, P.s(teinte(base, 0.93), 0.52 + k * 0.08, 0.82), () => g.roundRect(c * s + 2, r * s + 2, s - 4, s - 4, 5));
      remplir(g, P.s(base, 0.6 + k * 0.08, 0.78), () => g.roundRect(c * s + 6, r * s + 6, s - 12, s - 12, 4));
      // tomette fêlée de temps en temps
      if (k > 0.75) fissure(g, P, c * s + s * 0.3, r * s + 8, s * 0.7, k * 99, 0.8);
    }
    taches(g, P, w, h, 9, 50, 4, 20, 'rgba(255,225,190,0.08)', 'rgba(70,30,10,0.1)', 0.08);
    piqures(g, P, w, h, 9, 700);
    rayures(g, P, w, h, 33, 25);
  }, 4, true);
}

// ------------------------------------------------------------------ remparts (6 m × 8 m)
const WU = 512 / 6;
const X = z => z * WU, Y = y => (8 - y) * WU;
function arc(g, style, zc, hw, yb, ys) {
  const a = 0.35, r = hw / Math.cos(a);
  remplir(g, style, () => {
    g.moveTo(X(zc - hw), Y(yb));
    for (let k = 0; k <= 16; k++) { const th = Math.PI + a - (k / 16) * (Math.PI + 2 * a); g.lineTo(X(zc + r * Math.cos(th)), Y(ys + r * Math.sin(th))); }
    g.lineTo(X(zc + hw), Y(yb));
    g.closePath();
  });
}
function wr(g, style, z0, y0, z1, y1) { rect(g, style, X(z0), Y(y1), (z1 - z0) * WU, (y1 - y0) * WU); }

export function murPBR(variant, colorIdx) {
  return jeu(`mur${variant}_${colorIdx}`, 512, 683, (g, w, h, P) => {
    const base = PAL.walls[colorIdx % PAL.walls.length];
    const graine = variant * 17 + 3;
    // enduit de terre (pisé) : léger dégradé, granuleux
    if (P.type === 'a') {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, teinte(base, 1.06)); gr.addColorStop(0.75, base); gr.addColorStop(1, teinte(base, 0.82));
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    } else rect(g, P.s(base, 0.62, 0.93), 0, 0, w, h);
    taches(g, P, w, h, graine, 26, 14, 80, 'rgba(255,230,200,0.07)', 'rgba(80,20,0,0.08)', 0.1);
    piqures(g, P, w, h, graine + 5, 3200);
    // enduit écaillé : la brique crue apparaît dessous
    const plaques = 3 + Math.floor(hash(graine + 0.5) * 3);
    for (let k = 0; k < plaques; k++) {
      const cx = (0.4 + hash(graine + k * 5.1) * 5.2) * WU, cy = Y(0.8 + hash(graine + k * 3.7) * 6.2);
      const rx = (0.5 + hash(graine + k * 2.9) * 0.7) * WU, ry = (0.35 + hash(graine + k * 6.3) * 0.5) * WU;
      const pts = [];
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, f = 0.7 + hash(graine + k * 9 + i) * 0.45; pts.push(cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f); }
      const chemin = () => { g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); };
      g.save(); g.beginPath(); chemin(); g.clip();
      briques(g, P, cx - rx * 1.3, cy - ry * 1.3, cx + rx * 1.3, cy + ry * 1.3, 0.3 * WU, 0.1 * WU, graine + k * 31);
      g.restore();
      // lèvre d'enduit en relief autour de la brèche, avec son ombre
      trait(g, P.s('rgba(60,20,5,0.35)', 0.35, null), 4, [...pts, pts[0], pts[1]]);
      trait(g, P.s(teinte(base, 1.12), 0.8, 0.9), 2, [...pts.map((v, i) => v - (i % 2 ? 2 : 1)), pts[0] - 1, pts[1] - 2]);
    }
    // fissures
    const nf = 2 + Math.floor(hash(graine + 1.5) * 3);
    for (let k = 0; k < nf; k++) fissure(g, P, hash(graine + k * 4.7) * w, hash(graine + k * 8.1) * h * 0.6, 60 + hash(graine + k) * 140, graine + k * 11, 1.2);
    rayures(g, P, w, h, graine + 7, 70, [0.55, 0.98]);
    // coulures de pluie sous les créneaux et remontées d'humidité au pied
    for (let k = 0; k < 7; k++) {
      const x = hash(graine + k * 2.3) * w, l = (1 + hash(graine + k * 5.9) * 2.2) * WU, lw = 8 + hash(graine + k) * 20;
      if (P.type === 'a') {
        const gr = g.createLinearGradient(0, 0, 0, l);
        gr.addColorStop(0, 'rgba(45,20,10,0.16)'); gr.addColorStop(1, 'rgba(45,20,10,0)');
        g.fillStyle = gr; g.fillRect(x, 0, lw, l);
      } else rect(g, P.s(null, null, [0.75, 0.4]), x, 0, lw, l);
    }
    if (P.type === 'a') {
      const gr = g.createLinearGradient(0, Y(1.4), 0, h);
      gr.addColorStop(0, 'rgba(60,25,10,0)'); gr.addColorStop(1, 'rgba(60,25,10,0.3)');
      g.fillStyle = gr; g.fillRect(0, Y(1.4), w, h - Y(1.4));
    }
    wr(g, P.s(teinte(base, 0.88), 0.7, 0.9), 0, 7.6, 6, 8);              // bandeau du haut
    wr(g, P.s(teinte(base, 0.7), 0.72, 0.97), 0, 0, 6, 0.55);           // soubassement
    const zc = 3;
    const cadre = '#efe3c8';
    if (variant === 0 || variant === 1) {
      arc(g, P.s(cadre, 0.78, 0.8), zc, 1.0, 0, 2.45);
      arc(g, P.s(PAL.doors[(variant + colorIdx) % PAL.doors.length], 0.32, 0.62), zc, 0.8, 0, 2.45);
      // lames de la porte, clous en laiton, poignée
      for (let k = 1; k < 8; k++) wr(g, P.s('rgba(0,0,0,0.18)', 0.24, null), zc - 0.8 + k * 0.2, 0, zc - 0.8 + k * 0.2 + 0.015, 2.7);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) remplir(g, P.s('#d8b25a', 0.95, 0.3), () => g.arc(X(zc - 0.45 + j * 0.9), Y(0.6 + i * 0.55), 3.5, 0, Math.PI * 2));
      remplir(g, P.s('#d8b25a', 0.95, 0.28), () => g.arc(X(zc + 0.22), Y(1.3), 7, 0, Math.PI * 2));
      wr(g, P.s(cadre, 0.82, 0.8), zc - 1.25, 3.75, zc + 1.25, 3.95);
      for (let k = 0; k < 10; k++) wr(g, P.s(PAL.zellige[k % 4], 0.72, 0.18), zc - 1.25 + k * 0.25, 3.55, zc - 1.25 + k * 0.25 + 0.23, 3.73);
      if (variant === 1) {
        wr(g, P.s(cadre, 0.78, 0.8), zc - 0.6, 5.0, zc + 0.6, 6.4);
        wr(g, P.s('#5a3a22', 0.22, 0.75), zc - 0.48, 5.12, zc + 0.48, 6.28);
        for (let k = 0; k < 6; k++) {
          wr(g, P.s('#8a6040', 0.48, 0.7), zc - 0.48 + k * 0.19, 5.12, zc - 0.48 + k * 0.19 + 0.035, 6.28);
          wr(g, P.s('#8a6040', 0.48, 0.7), zc - 0.48, 5.12 + k * 0.22, zc + 0.48, 5.12 + k * 0.22 + 0.035);
        }
      }
    } else if (variant === 2) {
      arc(g, P.s('#e9d6b0', 0.78, 0.82), zc, 1.45, 0, 2.5);
      arc(g, P.s('#3a2418', 0.05, 1), zc, 1.3, 0, 2.5);
      for (let k = 0; k < 4; k++) {
        const rz = zc - 0.9 + k * 0.6;
        wr(g, P.s(PAL.bright[(k + colorIdx) % PAL.bright.length], 0.4, 0.9), rz - 0.22, 0.3, rz + 0.22, 1.5);
        remplir(g, P.s('#ffcf6b', 0.4, 0.4), () => g.ellipse(X(rz), Y(2.6), 9, 13, 0, 0, Math.PI * 2));
      }
      for (const dz of [-2.35, 2.35]) {
        const rug = PAL.rugs[(colorIdx + (dz > 0 ? 1 : 0)) % PAL.rugs.length];
        wr(g, P.s(rug.bd, 0.7, 0.97), zc + dz - 0.5, 2.0, zc + dz + 0.5, 4.6);
        wr(g, P.s(rug.bg, 0.68, 0.97), zc + dz - 0.38, 2.12, zc + dz + 0.38, 4.48);
        remplir(g, P.s(rug.md, 0.7, 0.97), () => {
          g.moveTo(X(zc + dz), Y(2.6)); g.lineTo(X(zc + dz + 0.28), Y(3.3)); g.lineTo(X(zc + dz), Y(4.0)); g.lineTo(X(zc + dz - 0.28), Y(3.3)); g.closePath();
        });
      }
    } else if (variant === 3) {
      for (const dz of [-1.4, 1.4]) {
        wr(g, P.s(cadre, 0.78, 0.8), zc + dz - 0.55, 4.0, zc + dz + 0.55, 5.6);
        wr(g, P.s('#2e5f7a', 0.3, 0.12), zc + dz - 0.42, 4.12, zc + dz + 0.42, 5.48);   // vitres lisses
        wr(g, P.s(cadre, 0.6, 0.8), zc + dz - 0.42, 4.75, zc + dz + 0.42, 4.85);
        wr(g, P.s(cadre, 0.6, 0.8), zc + dz - 0.03, 4.12, zc + dz + 0.03, 5.48);
      }
    } else if (variant === 4) {
      arc(g, P.s(cadre, 0.78, 0.8), zc, 1.2, 0.4, 2.4);
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
        const tz = zc - 1.0 + c * 0.4, ty = 0.55 + r * 0.4;
        wr(g, P.s('#b9ad98', 0.42, 0.9), tz, ty, tz + 0.4, ty + 0.4);
        wr(g, P.s(['#1d6f8a', '#f3ead6', '#2f8f5b', '#e9b824'][(r + c) % 4], 0.72, 0.15), tz + 0.02, ty + 0.02, tz + 0.38, ty + 0.38);
      }
      wr(g, P.s('#5c8f9c', 0.3, 0.05), zc - 1.3, 0, zc + 1.3, 0.6);           // eau du bassin
      wr(g, P.s('#cfe6ea', 0.75, 0.3), zc - 1.3, 0.5, zc + 1.3, 0.6);
    } else {
      for (const s of [-1, 1]) {
        wr(g, P.s('#5a3a22', 0.25, 0.75), zc + s * 1.25 - 0.35, 4.6, zc + s * 1.25 + 0.35, 5.5);
        wr(g, P.s(cadre, 0.8, 0.8), zc + s * 1.25 - 0.45, 4.5, zc + s * 1.25 + 0.45, 4.6);
      }
    }
  }, 3.2, false, 'mur' + variant);
}

// ------------------------------------------------------------------ bois, caisses, tissus
export function bois() {
  return jeu('bois', 256, 256, (g, w, h, P) => {
    const n = 5, ph = h / n;
    for (let k = 0; k < n; k++) {
      const base = ['#9a6a3c', '#8b5a2b', '#a06f40', '#93633a', '#8f5f33'][k];
      rect(g, P.s(base, 0.6, 0.72), 0, k * ph, w, ph);
      for (let j = 0; j < 7; j++) {
        const pts = [], y = k * ph + 5 + j * (ph - 8) / 7;
        for (let x = 0; x <= w; x += 16) pts.push(x, y + Math.sin(x * 0.05 + k * 3 + j) * 2);
        trait(g, P.s('rgba(70,40,15,0.28)', 0.5, 0.8), 1, pts);
      }
      // nœud du bois
      const nx = hash(k * 3.3) * w, ny = k * ph + ph / 2;
      remplir(g, P.s('rgba(70,35,10,0.45)', 0.46, 0.85), () => g.ellipse(nx, ny, 9, 5, 0, 0, Math.PI * 2));
      rect(g, P.s('rgba(40,20,5,0.6)', 0.12, 1), 0, k * ph, w, 3);                 // jour entre les planches
      rect(g, P.s('rgba(255,220,170,0.15)', 0.66, null), 0, k * ph + 3, w, 2);
    }
    rayures(g, P, w, h, 41, 40);
  }, 3, true);
}
export function caisse() {
  return jeu('caisse', 256, 256, (g, w, h, P) => {
    rect(g, P.s('#b07a45', 0.55, 0.75), 0, 0, w, h);
    for (let y = 20; y < h; y += 9) trait(g, P.s('rgba(70,40,15,0.3)', 0.48, 0.8), 1, [18, y, w - 18, y + 3]);
    for (const y of [0, 80, 168, 240]) rect(g, P.s('#8b5a2b', 0.72, 0.7), 0, y, w, 16);
    rect(g, P.s('#8b5a2b', 0.72, 0.7), 0, 0, 18, h); rect(g, P.s('#8b5a2b', 0.72, 0.7), w - 18, 0, 18, h);
    for (const [x, y] of [[9, 8], [w - 9, 8], [9, 88], [w - 9, 88], [9, 176], [w - 9, 176], [9, 248], [w - 9, 248]]) remplir(g, P.s('#6b6f73', 0.95, 0.35), () => g.arc(x, y, 3, 0, Math.PI * 2));
    rayures(g, P, w, h, 51, 25);
  }, 3, false);
}
// Tissage fin (relief seul) pour les auvents et les tapis.
let trame = null;
export function tissage() {
  if (!trame) {
    const c = toileLue(128, 128), g = c.getContext('2d');
    g.fillStyle = gris(0.5); g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 4) for (let x = 0; x < 128; x += 4) {
      const dessus = ((x + y) / 4) % 2 === 0;
      g.fillStyle = gris(dessus ? 0.75 : 0.35); g.fillRect(x, y, 4, 3);
      g.fillStyle = gris(dessus ? 0.4 : 0.7); g.fillRect(x, y, 3, 4);
    }
    trame = texture(versNormales(c, 2, true), false, true);
  }
  return trame;
}
