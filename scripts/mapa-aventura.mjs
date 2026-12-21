// Fuente «aventura» para hornear-mapa.mjs: la isla de 8 x 8 km del documento
// "Mapa de Aventura" (mascaras de bioma, cordilleras, volcano, dunas, rio,
// lagos, arroyo de montana, plazas de los lugares y caminos).
//
// El documento original calcula las mascaras dibujandolas en un canvas del
// navegador. Aqui se dibujan igual pero como SVG y se rasterizan con sharp,
// asi que el horneado funciona en Node sin navegador ni motor 3D.

import sharp from 'sharp';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ mundo
// Mismas medidas que el documento: 8 km de lado, coordenadas en metros.
const F = 8;
const W = 1000 * F;
const HALF = W / 2;
const PX = 1254;
const SEA = -30;
const LS = 2.1;
const MH = 6;
const px2w = (p) => (p / PX - 0.5) * W;

// ------------------------------------------------------------- ruido
function hash2(ix, iy) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let i = 0; i < o; i++) {
    s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / n;
}
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------- mascaras
const MR = 448;

function boxBlur(a, r, passes, R) {
  const t = new Float32Array(a.length);
  const d = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < R; y++) {
      let q = 0;
      const o = y * R;
      for (let x = -r; x <= r; x++) q += a[o + Math.min(R - 1, Math.max(0, x))];
      for (let x = 0; x < R; x++) {
        t[o + x] = q / d;
        q += a[o + Math.min(R - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < R; x++) {
      let q = 0;
      for (let y = -r; y <= r; y++) q += t[Math.min(R - 1, Math.max(0, y)) * R + x];
      for (let y = 0; y < R; y++) {
        a[y * R + x] = q / d;
        q += t[Math.min(R - 1, y + r + 1) * R + x] - t[Math.max(0, y - r) * R + x];
      }
    }
  }
}

// Grabadora con la misma interfaz que un contexto 2D de canvas, pero que
// apunta las figuras como SVG en vez de pintarlas.
class ShapeRecorder {
  constructor() {
    this.els = [];
    this.path = null;
    this.lineWidth = 1;
  }
  beginPath() {
    this.path = { d: '', ellipse: null };
  }
  moveTo(x, y) {
    this.path.d += `M${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  lineTo(x, y) {
    this.path.d += `L${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  closePath() {
    this.path.d += 'Z';
  }
  ellipse(cx, cy, rx, ry) {
    this.path = { d: '', ellipse: [cx, cy, rx, ry] };
  }
  fill() {
    if (this.path.ellipse) {
      const [cx, cy, rx, ry] = this.path.ellipse;
      this.els.push(`<ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="#fff"/>`);
    } else {
      this.els.push(`<path d="${this.path.d}" fill="#fff"/>`);
    }
  }
  stroke() {
    this.els.push(
      `<path d="${this.path.d}" fill="none" stroke="#fff" stroke-width="${this.lineWidth.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  }
}

async function makeMask(draw, r, passes, R = MR) {
  const g = new ShapeRecorder();
  draw(g, R / PX);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${R}" height="${R}" viewBox="0 0 ${R} ${R}">${g.els.join('')}</svg>`;
  const { data } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = new Float32Array(R * R);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3] / 255;
  if (r > 0) boxBlur(a, r, passes, R);
  a.R = R;
  return a;
}

function samp(a, x, z) {
  const R = a.R;
  const u = clamp(((x + HALF) / W) * R - 0.5, 0, R - 1.001);
  const v = clamp(((z + HALF) / W) * R - 0.5, 0, R - 1.001);
  const i = u | 0;
  const j = v | 0;
  const fu = u - i;
  const fv = v - j;
  const k = j * R + i;
  return (a[k] * (1 - fu) + a[k + 1] * fu) * (1 - fv) + (a[k + R] * (1 - fu) + a[k + R + 1] * fu) * fv;
}

const poly = (g, k, pts) => {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0] * k, p[1] * k) : g.moveTo(p[0] * k, p[1] * k)));
  g.closePath();
  g.fill();
};
const ell = (g, k, x, y, rx, ry) => {
  g.beginPath();
  g.ellipse(x * k, y * k, rx * k, ry * k, 0, 0, Math.PI * 2);
  g.fill();
};
const strokeLine = (g, k, pts, w) => {
  g.lineWidth = w * k;
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0] * k, p[1] * k) : g.moveTo(p[0] * k, p[1] * k)));
  g.stroke();
};
function smoothPts(P, n) {
  const o = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(P.length - 1, i + 2)];
    for (let s = 0; s < n; s++) {
      const t = s / n;
      const t2 = t * t;
      const t3 = t2 * t;
      o.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  o.push(P[P.length - 1]);
  return o;
}

const COAST = [[80,130],[140,95],[210,55],[330,45],[420,60],[470,30],[560,30],[640,70],[740,80],[800,50],[900,60],[960,35],[1090,55],[1180,120],[1215,230],[1200,330],[1170,400],[1215,480],[1240,600],[1235,740],[1230,840],[1200,930],[1140,960],[1190,1000],[1195,1060],[1150,1120],[1060,1150],[960,1130],[880,1160],[820,1185],[740,1140],[690,1120],[650,1160],[560,1165],[470,1150],[430,1080],[440,990],[450,945],[420,895],[330,890],[240,872],[130,860],[100,820],[95,740],[130,700],[100,680],[40,650],[50,545],[110,520],[130,430],[60,360],[40,280],[30,200]];
const RIVER_PX = smoothPts([[415,225],[410,262],[405,300],[420,340],[430,385],[455,420],[490,455],[520,480],[570,505],[620,525],[660,545],[690,575],[700,610],[690,650],[665,690],[640,720],[610,760],[590,800],[565,840],[530,880],[490,920],[455,950],[438,978],[428,1004],[420,1032]], 6);
const RIVER_W = RIVER_PX.map((p) => [px2w(p[0]), px2w(p[1])]);

// ------------------------------------------------------------- lugares
const LM = [
  { id: 'bosque', n: 'Bosque\nEsmeralda', p: [295, 170], k: 'forest', major: 1 },
  { id: 'norte', n: 'Montañas\ndel Norte', p: [615, 115], k: 'mtn', major: 1 },
  { id: 'volcan', n: 'Volcán\nÍgneo', p: [975, 215], k: 'mtn', major: 1, focus: [975, 285], dist: 3800, pitch: 0.6 },
  { id: 'cueva', n: 'Cueva\nde Magma', p: [1128, 332], k: 'ruin', build: 'cave', at: [1128, 300], fr: 16 },
  { id: 'santuario', n: 'Santuario\nAntiguo', p: [630, 368], k: 'ruin', build: 'sanct', at: [630, 350], fr: 36, plaza: 30 },
  { id: 'aldea', n: 'Aldea del\nBosque', p: [275, 420], k: 'vill', build: 'village', at: [270, 395], fr: 22, plaza: 14 },
  { id: 'grieta', n: 'Grieta\ndel Vacío', p: [712, 412], k: 'ruin', build: 'rift', at: [712, 412], fr: 56, sc: 4, rift: 1 },
  { id: 'bruma', n: 'Costa de\nla Bruma', p: [213, 602], k: 'ruin', build: 'coastRuin', at: [112, 600], fr: 30, plaza: 22, focus: [150, 600] },
  { id: 'ciudad', n: 'Ciudad\nEstelar', p: [503, 630], k: 'city', build: 'medcity', at: [503, 628], fr: 116, plaza: 80, sc: 2.9, major: 1 },
  { id: 'oasis', n: 'Oasis\nDorado', p: [1092, 522], k: 'water', focus: [1040, 515] },
  { id: 'desierto', n: 'Desierto\nde Arena', p: [1140, 632], k: 'des', major: 1 },
  { id: 'ruinasd', n: 'Ruinas del\nDesierto', p: [1070, 780], k: 'ruin', build: 'giza', at: [1075, 776], fr: 190, plaza: 150, sc: 3, cr: 700 },
  { id: 'puente', n: 'Puente\nViejo', p: [727, 742], k: 'vill', build: 'bridgeVill', at: [738, 716], fr: 16, plaza: 10 },
  { id: 'pantano', n: 'Pantano\nSombrío', p: [315, 790], k: 'forest', major: 1 },
  { id: 'colinas', n: 'Tótems\nde Piedra', p: [820, 890], k: 'ruin', build: 'hills', at: [815, 865], fr: 48, plaza: 42 },
  { id: 'ygg', n: 'Yggdrasil', p: [262, 168], k: 'forest', build: 'ygg', at: [262, 168], fr: 200, plaza: 120, sc: 1.35, cr: 600, focus: [262, 168], dist: 700, pitch: 0.5, major: 1 },
  { id: 'cementerio', n: 'Cementerio\nde la Bruma', p: [190, 548], k: 'ruin', build: 'graveyard', at: [190, 548], fr: 84, plaza: 72 },
  { id: 'arena', n: 'Arena\nOlvidada', p: [162, 1030], k: 'ruin', build: 'arena', at: [162, 1005], fr: 48, plaza: 40 },
  { id: 'templo', n: 'Templo\nCaído', p: [555, 1055], k: 'ruin', build: 'temple', at: [555, 985], fr: 27, plaza: 20, sc: 2.2 },
  { id: 'circulo', n: 'Círculo de\nPiedra', p: [1070, 1045], k: 'ruin', build: 'circle', at: [1070, 1002], fr: 34, plaza: 30 },
];
LM.forEach((l) => {
  l.x = px2w(l.p[0]);
  l.z = px2w(l.p[1]);
  const f = l.focus || l.at || l.p;
  l.fx = px2w(f[0]);
  l.fz = px2w(f[1]);
  if (l.build) {
    const ls = l.sc || LS;
    l.fr *= ls;
    if (l.plaza) l.plaza *= ls;
    l.ax = px2w(l.at[0]);
    l.az = px2w(l.at[1]);
    const m = Math.max(l.fr, l.plaza || 0) + 1;
    l.fr2 = m * m;
  }
});
const LMF = LM.filter((l) => l.build);
const VX = px2w(975);
const VZ = px2w(215);
const VR = 1900;
const VH = 1000;
const VCR = 190;
const VDEP = 140;
const VFA = [0.72, 1.72, 2.78];
const OAX = px2w(1040);
const OAZ = px2w(515);

// ------------------------------------------------------------- mascaras de bioma
const M = {};
let PATHPTS = [];
let PATHX = [];

function lakeBlob(g, k, e, mul) {
  const cx = e[0];
  const cy = e[1];
  const rx = e[2] * mul;
  const ry = e[3] * mul;
  const s = e[0] * 0.013 + e[1] * 0.007;
  const rot = s * 3.1;
  const pts = [];
  for (let j = 0; j < 44; j++) {
    const th = (j / 44) * Math.PI * 2;
    const r = 1 + 0.2 * Math.sin(2 * th + s) + 0.17 * Math.sin(3 * th + 2 * s) + 0.11 * Math.sin(5 * th + 3 * s) + 0.07 * Math.sin(8 * th + 5 * s) + 0.05 * Math.sin(13 * th + s * 7);
    const ex = Math.cos(th) * rx * r;
    const ey = Math.sin(th) * ry * r;
    pts.push([cx + ex * Math.cos(rot) - ey * Math.sin(rot), cy + ex * Math.sin(rot) + ey * Math.cos(rot)]);
  }
  poly(g, k, pts);
}

async function buildPathMask() {
  M.path = await makeMask((g, k) => {
    PATHPTS.concat(PATHX).forEach((l) => strokeLine(g, k, l, 2));
  }, 1, 2, 2048);
}

async function buildMasks() {
  M.land = await makeMask((g, k) => {
    poly(g, k, COAST);
    [[170, 1015, 112, 84], [290, 1112, 46, 30], [76, 895, 30, 22], [642, 1172, 26, 14], [1202, 432, 20, 15], [48, 700, 18, 18], [32, 485, 18, 28], [232, 48, 16, 10], [1190, 1045, 18, 14]].forEach((e) => ell(g, k, e[0], e[1], e[2], e[3]));
  }, 7, 3, 640);
  M.desert = await makeMask((g, k) => poly(g, k, [[920, 410], [1000, 372], [1100, 372], [1200, 420], [1240, 600], [1235, 840], [1200, 930], [1140, 960], [1000, 935], [955, 800], [940, 600], [905, 520]]), 4, 2);
  M.ash = await makeMask((g, k) => poly(g, k, [[770, 100], [900, 50], [1100, 60], [1190, 130], [1215, 230], [1200, 330], [1100, 385], [1000, 372], [900, 350], [830, 300], [760, 200]]), 8, 2);
  M.ember = await makeMask((g, k) => ell(g, k, 925, 545, 45, 60), 4, 2);
  M.mtnN = await makeMask((g, k) => poly(g, k, [[415, 95], [450, 35], [540, 30], [600, 70], [610, 150], [580, 230], [520, 250], [450, 220], [420, 160]]), 9, 2);
  M.mtnC = await makeMask((g, k) => poly(g, k, [[745, 570], [800, 525], [870, 545], [925, 610], [915, 690], [850, 725], [780, 710], [750, 650]]), 9, 2);
  M.swamp = await makeMask((g, k) => poly(g, k, [[120, 720], [220, 690], [400, 720], [440, 800], [400, 872], [240, 872], [130, 850]]), 4, 2);
  M.forest = await makeMask((g, k) => {
    poly(g, k, [[60, 120], [200, 70], [330, 60], [420, 130], [430, 250], [400, 340], [330, 400], [260, 400], [220, 330], [150, 330], [100, 250], [50, 200]]);
    [[330, 520, 110, 90], [900, 880, 90, 70], [760, 1000, 90, 60], [650, 430, 80, 60], [640, 250, 60, 50], [150, 780, 70, 50], [560, 900, 60, 45]].forEach((e) => ell(g, k, e[0], e[1], e[2], e[3]));
  }, 5, 2);
  M.river = await makeMask((g, k) => {
    strokeLine(g, k, RIVER_PX, 12);
    strokeLine(g, k, RIVER_PX.slice(-30), 21);
  }, 1, 2, 1024);
  M.lake = await makeMask((g, k) => {
    [[1040, 515, 26, 19], [443, 258, 20, 34], [390, 780, 40, 28], [240, 822, 30, 22], [330, 852, 26, 18]].forEach((e) => lakeBlob(g, k, e, 1));
  }, 1, 2);
  M.valley = await makeMask((g, k) => {
    strokeLine(g, k, RIVER_PX, 64);
    [[1040, 515, 26, 19], [443, 258, 20, 34], [390, 780, 40, 28], [240, 822, 30, 22], [330, 852, 26, 18]].forEach((e) => lakeBlob(g, k, e, 1.9));
  }, 7, 2);
  M.ice = await makeMask((g, k) => {
    lakeBlob(g, k, [468, 282, 38, 52], 1);
    lakeBlob(g, k, [556, 268, 28, 26], 1);
  }, 2, 2);

  // Caminos entre lugares, con pequenas curvas.
  const edges = [['aldea', 'bosque'], ['aldea', 'bruma'], ['aldea', 'ciudad'], ['ciudad', 'santuario'], ['ciudad', 'pantano'], ['ciudad', 'puente'], ['puente', 'colinas'], ['colinas', 'templo'], ['colinas', 'circulo'], ['puente', 'oasis'], ['santuario', 'grieta'], ['bruma', 'cementerio'], ['santuario', 'norte'], ['santuario', 'volcan'], ['templo', 'pantano']];
  const byId = {};
  LM.forEach((l) => (byId[l.id] = l));
  const rr = mulberry32(99);
  PATHPTS = [];
  edges.forEach((e) => {
    const a = byId[e[0]].at || byId[e[0]].p;
    const b = byId[e[1]].at || byId[e[1]].p;
    const pts = [a];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L = Math.hypot(dx, dy) || 1;
    for (let i = 1; i < 6; i++) {
      const t = i / 6;
      const o = (rr() - 0.5) * 34;
      pts.push([a[0] + dx * t - (dy / L) * o, a[1] + dy * t + (dx / L) * o]);
    }
    pts.push(b);
    PATHPTS.push(smoothPts(pts, 5));
  });
  await buildPathMask();
}

// ------------------------------------------------------------- relieve
function volcano(dx, dz, vr, o) {
  o.vf = 0;
  o.vheat = 0;
  o.vlake = 0;
  o.vrim = VCR;
  if (vr >= VR) return 0;
  const ang = Math.atan2(dz, dx);
  const gx = Math.cos(ang);
  const gz = Math.sin(ang);
  const rimR = VCR * (1 + 0.3 * (fbm(gx * 2.5 + 1, gz * 2.5 + 7, 2) - 0.5));
  o.vrim = rimR;
  const ru = Math.max(vr, rimR) / VR;
  let hh = VH * Math.pow(clamp(1 - ru, 0, 1), 1.5);
  const g1 = fbm(gx * 7 + vr * 0.0006 + 3, gz * 7 + 9, 3);
  const g2 = fbm(gx * 19 + vr * 0.0011, gz * 19 + 4, 2);
  hh *= 1 + ((g1 - 0.5) * 0.2 + (g2 - 0.5) * 0.08) * sstep(0.04, 0.25, ru) * (1 - sstep(0.65, 1, ru));
  hh += (fbm(dx * 0.012 + 4, dz * 0.012 + 8, 3) - 0.5) * 22 * sstep(0.03, 0.4, ru);
  if (vr < rimR) {
    const k = vr / rimR;
    const b = 1 - k * k;
    hh -= VDEP * b * (1 - 0.35 * k * k);
    o.vlake = 1 - sstep(0.38, 0.58, k);
  }
  const Lf = VR * 0.82;
  if (vr > rimR * 0.85 && vr < Lf) {
    const u2 = clamp((vr - rimR) / (Lf - rimR), 0, 1);
    let f = 0;
    let heat = 0;
    for (let i = 0; i < 3; i++) {
      let d = ang - (VFA[i] + 0.15 * Math.sin(vr * 0.0028 + i * 2.1) + 0.07 * Math.sin(vr * 0.0107 + i * 5.3) + 0.04 * Math.sin(vr * 0.031 + i));
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const lat = vr * Math.abs(d);
      const w = Math.max((52 - 34 * u2) * (1 + 0.35 * (fbm(vr * 0.006 + i * 13, i * 7, 2) - 0.5)), 0);
      const ff = (1 - sstep(w * 0.42, w, lat)) * (1 - sstep(0.8, 1, u2));
      if (ff > f) {
        f = ff;
        heat = Math.pow(1 - u2, 1.5);
      }
    }
    if (f > 0) {
      o.vf = f;
      o.vheat = heat;
      hh -= f * (5 + 30 * (1 - sstep(0, 0.1, u2)));
    }
  }
  return hh;
}

function duneF(x, z) {
  const wr = (fbm(x * 0.0045 + 11, z * 0.0045 + 3, 3) - 0.5) * 3.4 + (fbm(x * 0.013 + 4, z * 0.013 + 8, 2) - 0.5) * 0.55;
  const ph = (x * 0.82 + z * 0.57) * 0.0066 + wr;
  const u = ph - Math.floor(ph);
  const am = 7 + 15 * sstep(0.25, 0.7, fbm(x * 0.0016 + 5, z * 0.0016 + 9, 3));
  const cm = Math.min(1, 0.5 + fbm(x * 0.011 + 2, z * 0.011 + 7, 2) * 0.8);
  const A = 0.68;
  const p = u < A ? ((t) => t * t * (3 - 2 * t))(u / A) : Math.pow(1 - (u - A) / (1 - A), 1.6);
  const ph2 = (x * 0.5 - z * 0.86) * 0.017 + wr * 2;
  const u2 = ph2 - Math.floor(ph2);
  const p2 = u2 < 0.7 ? u2 / 0.7 : (1 - u2) / 0.3;
  const od = Math.hypot(x - OAX, z - OAZ);
  const ok = sstep(160, 430, od);
  return [(am * cm * p + 0.9 * p2 * Math.min(1, am / 8)) * ok, sstep(0.68, 0.76, u) * (1 - sstep(0.97, 1, u)) * ok, sstep(0.5, 0.67, u) * (1 - sstep(0.67, 0.76, u)) * ok];
}

const STR = { on: false, P: [], f: -1, x0: 0, z0: 0, x1: 0, z1: 0, R: 80 };
let RIFTL = null;

function RIFTP(t) {
  return [-38 + 76 * t, Math.sin(t * 4.6) * 8 + Math.sin(t * 11) * 1.6, 3 + 11 * Math.pow(Math.max(0, Math.sin(t * 3.1416)), 0.8)];
}
function riftDist(dx, dz, sc) {
  if (!RIFTL) {
    RIFTL = [];
    for (let i = 0; i <= 40; i++) {
      const p = RIFTP(i / 40);
      RIFTL.push([p[0] * sc, p[1] * sc, p[2] * sc * 0.5]);
    }
  }
  let bd = 1e9;
  let hw = 1;
  for (let i = 0; i < 40; i++) {
    const a = RIFTL[i];
    const b = RIFTL[i + 1];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const t = clamp(((dx - a[0]) * ex + (dz - a[1]) * ez) / (ex * ex + ez * ez), 0, 1);
    const qx = a[0] + ex * t - dx;
    const qz = a[1] + ez * t - dz;
    const d = Math.sqrt(qx * qx + qz * qz);
    if (d < bd) {
      bd = d;
      hw = a[2] + (b[2] - a[2]) * t;
    }
  }
  return { d: bd, hw: hw * 1.05 };
}

function terrain(x, z, o, col, skipPlat) {
  const L = samp(M.land, x, z);
  const n1 = fbm(x * 0.011, z * 0.011, 4);
  const m = L + (vnoise(x * 0.03 + 40, z * 0.03 - 8) - 0.5) * 0.22;
  const s = sstep(0.02, 0.6, m);
  const des = samp(M.desert, x, z);
  const ash0 = samp(M.ash, x, z);
  const mN = samp(M.mtnN, x, z);
  const mC = samp(M.mtnC, x, z);
  const sw = samp(M.swamp, x, z);
  const rv = samp(M.river, x, z);
  const lk = samp(M.lake, x, z);
  const pa = samp(M.path, x, z);
  const vl = samp(M.valley, x, z);
  const dx = x - VX;
  const dz = z - VZ;
  const vr = Math.sqrt(dx * dx + dz * dz);
  const vu = vr / VR;
  let ash = Math.max(ash0, vu < 1 ? sstep(1, 0.5, vu + (fbm(x * 0.0035 + 60, z * 0.0035 + 20, 3) - 0.5) * 0.4) : 0);
  let base = (3 + n1 * 3.2) * 1.5 + 9 + (fbm(x * 0.0016 + 31, z * 0.0016 + 7, 3) - 0.5) * 30;
  let dl = 0;
  let dcr = 0;
  if (des > 0.04) {
    const k = sstep(0.3, 0.85, des);
    const D = duneF(x, z);
    base += des * -1.2 + k * D[0] + (1 - k) * des * (Math.sin(x * 0.02 + n1 * 7) * 0.5 + Math.sin(z * 0.028 + n1 * 5 + 1.7) * 0.35) * 3.2;
    dl = D[1] * k;
    dcr = D[2] * k;
  }
  base = Math.max(base, 1.6 + n1 * 1.5);
  {
    const hl = (fbm(x * 0.0105 + 19, z * 0.0105 + 4, 3) - 0.5) * 14 + (fbm(x * 0.034 + 60, z * 0.034 + 8, 3) - 0.5) * 4.5 + Math.pow(Math.max(0, fbm(x * 0.02 + 120, z * 0.02 + 33, 3) - 0.5), 1.5) * 30;
    base += hl * sstep(2.5, 9, base) * (1 - sw * 0.7) * (1 - des * 0.6);
  }
  if (sw > 0) base = lerp(base, 0.8 + (fbm(x * 0.06, z * 0.06, 3) - 0.5) * 1.6, sw);
  base += ash * 10;
  let h = SEA + (base - SEA) * s;
  if (s < 0.995) {
    const rl = ((fbm(x * 0.008 + 70, z * 0.008 + 30, 4) - 0.5) * 30 + (fbm(x * 0.028 + 5, z * 0.028 + 9, 3) - 0.5) * 7 + Math.pow(Math.max(0, fbm(x * 0.02 + 200, z * 0.02 + 50, 3) - 0.55), 1.2) * 26 - 5 * Math.abs(Math.sin(x * 0.012 + n1 * 5) * Math.sin(z * 0.01))) * (1 - s);
    const nh = h + rl;
    h = h < -1.5 ? Math.min(nh, -1.6) : nh;
  }
  const mt = Math.max(mN, mC);
  if (mt > 0.01) {
    const rn = fbm(x * 0.006 + 11, z * 0.006 + 5, 5);
    const rg = 1 - Math.abs(rn * 2 - 1);
    h += mt * s * (6 + Math.pow(rg, 1.6) * 28 + fbm(x * 0.03, z * 0.03, 3) * 6) * MH;
  }
  if (vr < VR) h += volcano(dx, dz, vr, o) * sstep(0.15, 0.95, m);
  if (vl > 0.02 && s > 0.5) h = lerp(h, Math.min(h, 2.5 + (fbm(x * 0.02, z * 0.02, 2) - 0.5) * 1.5), sstep(0.02, 0.7, vl) * 0.96);
  o.strm = 0;
  o.nr = 0;
  if (STR.pond) h = pondCarve(x, z, h, o);
  if (STR.on && x > STR.x0 && x < STR.x1 && z > STR.z0 && z < STR.z1) h = streamCarve(x, z, h, o);
  let pz = 0;
  let rf = 0;
  let gc = null;
  for (let q = 0; q < LMF.length; q++) {
    const l = LMF[q];
    const ex = x - l.ax;
    const ez = z - l.az;
    const d2 = ex * ex + ez * ez;
    if (d2 > l.fr2) continue;
    const d = Math.sqrt(d2);
    if (!skipPlat) {
      h = lerp(h, l.h, 1 - sstep(l.fr * 0.74, l.fr, d));
      if (l.rift) {
        const R = riftDist(x - l.ax, z - l.az, l.sc);
        if (R.d < R.hw * 4) {
          const bot = Math.max(3, l.h - 46);
          const wn = (fbm(x * 0.05, z * 0.05, 2) - 0.5) * 0.35;
          const f = 1 - sstep(R.hw * (0.72 + wn), R.hw * (1.08 + wn), R.d);
          if (f > 0) h = lerp(h, bot + fbm(x * 0.08 + 5, z * 0.08, 2) * 5, f);
          ash = Math.max(ash, 0.5 * (1 - sstep(R.hw * 1.5, R.hw * 4, R.d)));
          rf = Math.max(rf, 1 - sstep(R.hw * 1.4, R.hw * 3.8, R.d));
        }
      }
    }
    if (l.plaza) {
      const p = 1 - sstep(l.plaza * 0.8, l.plaza, d);
      if (p > pz) {
        pz = p;
        gc = l.gcol || null;
      }
    }
  }
  const wat = Math.max(rv, lk);
  const c = sstep(0.3, 0.75, wat) * (1 - o.nr);
  if (c > 0) {
    const bd = -2.4 - fbm(x * 0.05 + 40, z * 0.05 + 11, 3) * 3.2 - (fbm(x * 0.17, z * 0.17 + 3, 2) - 0.5) * 0.8;
    h = lerp(h, Math.min(h, bd), c);
  }
  if (sw > 0.4) {
    const pn = fbm(x * 0.045 + 90, z * 0.045, 3);
    if (pn > 0.6) h = lerp(h, -0.9, sstep(0.6, 0.66, pn) * sw * s);
  }
  o.h = h;
  o.dl = dl;
  o.dcr = dcr;
  o.desert = des;
  o.ash = ash;
  o.swamp = sw;
  o.mtn = mt;
  o.path = pa;
  o.water = c;
  o.plaza = pz;
  o.gcol = gc;
  o.forest = samp(M.forest, x, z);
  return o;
}

const TO = {};

// ------------------------------------------------------------- arroyo y laguna
function streamInit() {
  const o = {};
  const th = (x, z) => {
    terrain(x, z, o, false, true);
    return o.h;
  };
  const R0 = RIVER_W[0];
  let S = [0, 0, -1e9];
  for (let X = 420; X <= 600; X += 5)
    for (let Z = 45; Z <= 240; Z += 5) {
      const x = px2w(X);
      const z = px2w(Z);
      const h = th(x, z);
      if (h > S[2]) S = [x, z, h];
    }
  const CS2 = 36;
  const gx0 = Math.min(S[0], R0[0]) - 600;
  const gz0 = Math.min(S[1], R0[1]) - 500;
  const GW = Math.ceil((Math.abs(S[0] - R0[0]) + 1200) / CS2);
  const GH = Math.ceil((Math.abs(S[1] - R0[1]) + 1000) / CS2);
  const HH = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) HH[j * GW + i] = th(gx0 + i * CS2, gz0 + j * CS2);
  const si = Math.round((S[0] - gx0) / CS2);
  const sj = Math.round((S[1] - gz0) / CS2);
  const ti = Math.round((R0[0] - gx0) / CS2);
  const tj = Math.round((R0[1] - gz0) / CS2);
  const dist = new Float32Array(GW * GH).fill(1e12);
  const prv = new Int32Array(GW * GH).fill(-1);
  const done = new Uint8Array(GW * GH);
  dist[sj * GW + si] = 0;
  const open = [sj * GW + si];
  while (open.length) {
    let bi = 0;
    for (let q = 1; q < open.length; q++) if (dist[open[q]] < dist[open[bi]]) bi = q;
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (done[cur]) continue;
    done[cur] = 1;
    if (cur === tj * GW + ti) break;
    const ci = cur % GW;
    const cj = (cur / GW) | 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
        const n = nj * GW + ni;
        if (done[n]) continue;
        const dl = Math.hypot(di, dj) * CS2;
        const dh = HH[n] - HH[cur];
        const c = dist[cur] + dl * (1 + 0.003 * HH[n]) + 16 * Math.max(0, dh) + Math.max(0, -dh) * 0.3;
        if (c < dist[n]) {
          dist[n] = c;
          prv[n] = cur;
          open.push(n);
        }
      }
  }
  const pts = [];
  for (let n = tj * GW + ti; n >= 0; n = prv[n]) pts.push([gx0 + (n % GW) * CS2, gz0 + ((n / GW) | 0) * CS2]);
  pts.reverse();
  pts[0] = [S[0], S[1]];
  pts[pts.length - 1] = [R0[0], R0[1]];
  const P = smoothPts(smoothPts(pts, 2), 2).map((p) => ({ x: p[0], z: p[1], h: 0, bed: 0, w: 3 }));
  P.forEach((p) => {
    p.h = th(p.x, p.z);
  });
  let iP = P.findIndex((p, i) => i >= 12 && p.h < 76);
  if (iP < 0) iP = Math.floor(P.length * 0.6);
  const C = P[iP];
  const PR = 62;
  const rh = [];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * 6.2832;
    rh.push(th(C.x + Math.cos(a) * PR * 1.1, C.z + Math.sin(a) * PR * 1.1));
  }
  rh.sort((a, b) => a - b);
  const hp = Math.max(rh[5], 30);
  STR.pond = { x: C.x, z: C.z, R: PR, h: hp, s: C.x * 0.013 + C.z * 0.007 };
  let iF = iP;
  while (iF < P.length - 3 && Math.hypot(P[iF].x - C.x, P[iF].z - C.z) < PR * 1.15) iF++;
  const Q = P.slice(iF);
  const f = 0;
  let ddx = Q[0].x - C.x;
  let ddz = Q[0].z - C.z;
  const dd = Math.hypot(ddx, ddz) || 1;
  ddx /= dd;
  ddz /= dd;
  const an0 = Math.atan2(ddz, ddx);
  const pr0 = PR * (1 + 0.16 * Math.sin(3 * an0 + STR.pond.s) + 0.1 * Math.sin(5 * an0 + 2 * STR.pond.s) + 0.05 * Math.sin(9 * an0 + STR.pond.s * 3));
  STR.pond.ux = ddx;
  STR.pond.uz = ddz;
  STR.pond.La = pr0 * 0.97;
  const a = { x: C.x + ddx * pr0 * 0.97, z: C.z + ddz * pr0 * 0.97, h: hp };
  const ip = { x: a.x + ddx * 9, z: a.z + ddz * 9, h: 0, bed: 0, w: 3 };
  ip.h = th(ip.x, ip.z);
  a.bed = hp - 0.15;
  a.w = 22;
  a.sl = 7;
  ip.bed = -3;
  ip.w = 24;
  ip.sl = 7;
  STR.ext = [[ip.x, ip.z]].concat(Q.slice(1).filter((q, i) => i % 3 === 0).map((q) => [q.x, q.z]), [[R0[0], R0[1]]]).map((q) => [((q[0] / W + 0.5) * PX), ((q[1] / W + 0.5) * PX)]);
  const P2 = [a, ip];
  STR.P = P2;
  STR.f = f;
  let x0 = 1e9;
  let x1 = -1e9;
  let z0 = 1e9;
  let z1 = -1e9;
  P2.forEach((p) => {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  });
  STR.x0 = x0 - STR.R;
  STR.x1 = x1 + STR.R;
  STR.z0 = z0 - STR.R;
  STR.z1 = z1 + STR.R;
  STR.on = true;
}

function streamCarve(x, z, h, o) {
  const P = STR.P;
  const N = P.length;
  let bd = 1e12;
  let bt = 0;
  for (let i = 0; i < N - 1; i++) {
    const a = P[i];
    const b = P[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = a.x + dx * t - x;
    const ez = a.z + dz * t - z;
    const d2 = ex * ex + ez * ez;
    if (d2 < bd) {
      bd = d2;
      bt = i + t;
    }
  }
  const d = Math.sqrt(bd);
  if (d > STR.R) return h;
  const i = bt | 0;
  const f = bt - i;
  const A = P[i];
  const B = P[Math.min(N - 1, i + 1)];
  const bed = A.bed + (B.bed - A.bed) * (i === 0 ? 1 - Math.pow(1 - Math.min(1, (f * 9) / 7), 0.3333) : f);
  const w = A.w + (B.w - A.w) * f;
  const sl = A.sl + (B.sl - A.sl) * f;
  const lim = bed - 1.2 - (i === 0 ? 1.8 * Math.min(1, f * 6) : 0) + Math.max(0, d - w) * sl + (d > w ? (vnoise(x * 0.09, z * 0.09) - 0.5) * 1.6 : 0);
  if (lim < h) h = lim;
  o.strm = Math.max(o.strm, 1 - sstep(w * 0.8, w + 7, d));
  return h;
}

function pondCarve(x, z, h, o) {
  const p = STR.pond;
  const dx = x - p.x;
  const dz = z - p.z;
  const d2 = dx * dx + dz * dz;
  if (d2 > p.R * p.R * 5) return h;
  const an = Math.atan2(dz, dx);
  const pr = p.R * (1 + 0.16 * Math.sin(3 * an + p.s) + 0.1 * Math.sin(5 * an + 2 * p.s) + 0.05 * Math.sin(9 * an + p.s * 3));
  const rho = Math.sqrt(d2) / pr;
  let hh = lerp(h, p.h, 1 - sstep(1.0, 1.6, rho));
  if (rho < 1.02) hh = Math.min(hh, p.h - 0.8 - 5.2 * (1 - rho * rho));
  o.strm = Math.max(o.strm, 1 - sstep(0.9, 1.15, rho));
  if (p.La) {
    const t = dx * p.ux + dz * p.uz;
    const lat = Math.abs(-dx * p.uz + dz * p.ux);
    if (t > 0 && t < p.La + 3.5 && lat < 24) {
      const wg = (1 - sstep(15, 24, lat)) * sstep(0, 6, t);
      hh = lerp(hh, Math.min(hh, p.h - 1.3), wg);
      o.strm = Math.max(o.strm, wg);
    }
  }
  o.nr = Math.max(o.nr, 1 - sstep(1.0, 1.5, rho));
  if (p.La) {
    const t = dx * p.ux + dz * p.uz;
    const lat = Math.abs(-dx * p.uz + dz * p.ux);
    if (t > 0 && lat < 34) o.nr = Math.max(o.nr, (1 - sstep(24, 34, lat)) * (1 - sstep(p.La + 4, p.La + 9, t)));
  }
  return hh;
}

// ------------------------------------------------------------- puntos de interes
const POIS = [];
function genPOIs() {
  const rr = mulberry32(4242);
  const FRM = { church: 17, templeCrystal: 17, templeArcane: 15, templeTiered: 28, templeVault: 14, templeWater: 14, templeTree: 19, templeGate: 17, observatory: 12, fields: 30, templeSmall: 9, obelisk: 20, camp: 22, watch: 14, circle: 34, village: 22, deRuin: 24, hills: 30 };
  const PLM = { church: 15, templeCrystal: 15, templeArcane: 13, templeTiered: 26, templeVault: 12, templeWater: 12, templeTree: 17, templeGate: 15, observatory: 10, fields: 28, templeSmall: 8, obelisk: 18, camp: 14, watch: 8, circle: 30, village: 14, deRuin: 20, hills: 12 };
  const SZ = { church: [2.2, 2.7], templeCrystal: [3.2, 4.8], templeArcane: [3.2, 4.4], templeTiered: [2.6, 3.6], templeVault: [2.6, 3.4], templeWater: [3, 4], templeTree: [3, 4.2], templeGate: [3, 4.6], observatory: [2.6, 3.4], fields: [2.2, 2.8], templeSmall: [2.4, 3.2], obelisk: [3, 4] };
  const POOL = ['church', 'templeCrystal', 'templeArcane', 'templeTiered', 'templeVault', 'templeWater', 'templeTree', 'templeGate', 'observatory', 'fields', 'templeSmall'];
  const DPOOL = ['templeTiered', 'obelisk', 'templeGate', 'templeSmall', 'templeVault'];
  const use = {};
  let tries = 0;
  while (POIS.length < 20 && tries < 6000) {
    tries++;
    const x = (rr() - 0.5) * (W - 800);
    const z = (rr() - 0.5) * (W - 800);
    terrain(x, z, TO, false, true);
    if (TO.h < 4 || TO.h > 80 || TO.water > 0.02 || TO.ash > 0.12 || TO.swamp > 0.3 || TO.mtn > 0.08 || TO.path > 0.25) continue;
    const hh = TO.h;
    const des = TO.desert;
    let ok = true;
    for (let a = 0; a < 4 && ok; a++) {
      terrain(x + Math.cos(a * 1.5708) * 95, z + Math.sin(a * 1.5708) * 95, TO, false, true);
      if (Math.abs(TO.h - hh) > 10 || TO.h < 2 || TO.water > 0.05) ok = false;
    }
    if (!ok) continue;
    for (const l of LMF) {
      if (Math.hypot(l.ax - x, l.az - z) < 500) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const pool = des > 0.4 ? DPOOL : POOL;
    let kind = pool[0];
    let bu = 1e9;
    pool.forEach((k, i) => {
      const u = (use[k] || 0) * 10 + ((i * 7 + POIS.length * 3) % 10) * 0.1;
      if (u < bu) {
        bu = u;
        kind = k;
      }
    });
    use[kind] = (use[kind] || 0) + 1;
    const zr = SZ[kind] || [3, 4];
    const sz = 0.7 * (zr[0] + rr() * (zr[1] - zr[0]));
    const sc = LS;
    const fr = FRM[kind] * (SZ[kind] ? sz : sc);
    const pl = PLM[kind] * (SZ[kind] ? sz : sc);
    const m = Math.max(fr, pl) + 1;
    POIS.push({ id: 'poi' + POIS.length, build: kind, ax: x, az: z, fr: fr, plaza: pl, fr2: m * m, sc: sc, sz: SZ[kind] ? sz : undefined });
  }
  POIS.forEach((p) => LMF.push(p));
}

// Altura de la plaza de un lugar: media del terreno around del centro.
function plateauH(l) {
  let q = 0;
  let n = 0;
  for (let k = -1; k < 8; k++) {
    const a = k < 0 ? 0 : (k / 8) * 6.2832;
    const r = k < 0 ? 0 : l.fr * 0.6;
    terrain(l.ax + Math.cos(a) * r, l.az + Math.sin(a) * r, TO, false, true);
    q += TO.h;
    n++;
  }
  return Math.max(q / n, 2.2);
}

// ------------------------------------------------------------- preparacion
let ready = null;

async function prepare() {
  if (ready) return ready;
  ready = (async () => {
    await buildMasks();
    streamInit();
    M.river = await makeMask((g, k) => {
      strokeLine(g, k, STR.ext, 7);
      strokeLine(g, k, RIVER_PX, 12);
      strokeLine(g, k, RIVER_PX.slice(-30), 21);
    }, 1, 2, 1024);
    genPOIs();
    LMF.forEach((l) => {
      l.h = plateauH(l);
      if (l.rift) l.h += 38;
    });
  })();
  return ready;
}

// ------------------------------------------------------------- rejilla jugable
// Biomas del juego: water, beach, desert, grass, forest, highland, mountain, snow.
function biomeDe(o) {
  const h = o.h;
  if (h < 0.02) return 0;
  if (o.mtn > 0.25) return h > 150 ? 7 : 6;
  if (o.ash > 0.45) return 6;
  if (o.mtn > 0.06) return 5;
  if (o.desert > 0.35) return 2;
  if (h > 110) return 5;
  if (o.forest > 0.3 || o.swamp > 0.35) return 4;
  if (h < 3) return 1;
  return 3;
}

export async function generarAventura({ cells = 512 } = {}) {
  await prepare();
  const cell = W / cells;
  const heights = new Float32Array(cells * cells);
  const biomes = new Uint8Array(cells * cells);
  for (let iz = 0; iz < cells; iz++) {
    const z = -HALF + (iz + 0.5) * cell;
    for (let ix = 0; ix < cells; ix++) {
      const x = -HALF + (ix + 0.5) * cell;
      terrain(x, z, TO, false);
      heights[iz * cells + ix] = TO.h;
      biomes[iz * cells + ix] = biomeDe(TO);
    }
  }
  return { heights, biomes, size: W };
}
