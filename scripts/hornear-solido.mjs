#!/usr/bin/env node
// Hornea el sólido de colisión del mapa importado: por cada celda de 1 m
// guarda los tramos de altura que ocupa la geometría (muros, suelos, tejados,
// troncos, rocas). El movimiento usa esos tramos para no atravesar nada y a la
// vez permitir subir escalones, rampas y terrazas.
//
// Uso: node scripts/hornear-solido.mjs --mapa=aventura

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = {};
for (const raw of process.argv.slice(2)) {
  if (!raw.startsWith('--')) continue;
  const [key, ...rest] = raw.slice(2).split('=');
  args[key] = rest.length ? rest.join('=') : 'true';
}

const id = args.mapa || 'aventura';
const dir = path.join(root, 'assets', 'maps', id);
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
const desc = JSON.parse(fs.readFileSync(path.join(dir, 'estructuras.json'), 'utf8'));
const binBuf = fs.readFileSync(path.join(dir, 'estructuras.bin'));
const bin = binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength);

const size = meta.size;
const half = size / 2;
const GRID = size; // celdas de 1 m
const CELL = 1;
const PREC = 10; // decímetros
const ROLES = ['std', 'basic', 'cry'];
// Claves de tronco que forman columna sólida (arbustos y hierba no).
const SOLID_TREES = new Set(['birch', 'cactus', 'dead', 'oak', 'palm', 'pine', 'rock', 'swamp', 'tree']);

const cells = meta.cells;
const cell = size / cells;
const terrainBuf = fs.readFileSync(path.join(dir, 'terreno.bin'));
const terrainHeights = new Int16Array(terrainBuf.buffer.slice(terrainBuf.byteOffset, terrainBuf.byteOffset + cells * cells * 2));
function terrainAt(x, z) {
  const fx = (x + half) / cell - 0.5;
  const fz = (z + half) / cell - 0.5;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const raw = (a, b) => {
    const i = a < 0 ? 0 : a >= cells ? cells - 1 : a;
    const j = b < 0 ? 0 : b >= cells ? cells - 1 : b;
    return terrainHeights[j * cells + i] / PREC;
  };
  const tx = fx - ix;
  const tz = fz - iz;
  return (raw(ix, iz) * (1 - tx) + raw(ix + 1, iz) * tx) * (1 - tz) + (raw(ix, iz + 1) * (1 - tx) + raw(ix + 1, iz + 1) * tx) * tz;
}

const cellMap = new Map();
function addSpan(gx, gz, lo, hi) {
  if (gx < 0 || gz < 0 || gx >= GRID || gz >= GRID) return;
  const key = gz * GRID + gx;
  let list = cellMap.get(key);
  if (!list) cellMap.set(key, (list = []));
  list.push(lo, hi);
}

// Recorta un triángulo (x,z con altura y) al cuadrado de una celda y devuelve
// el tramo vertical [minY, maxY] que ocupa dentro de ella.
function clipTri(t, x0, z0, x1, z1) {
  let poly = t;
  const planes = [
    [1, 0, x0],
    [-1, 0, -x1],
    [0, 1, z0],
    [0, -1, -z1],
  ];
  for (const [nx, nz, d] of planes) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const da = a[0] * nx + a[2] * nz - d;
      const db = b[0] * nx + b[2] * nz - d;
      if (da >= 0) out.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        const k = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]);
      }
    }
    poly = out;
    if (poly.length < 3) return null;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    if (p[1] < lo) lo = p[1];
    if (p[1] > hi) hi = p[1];
  }
  return [lo, hi];
}

function rasterTri(ax, ay, az, bx, by, bz, cx, cy, cz) {
  const minX = Math.min(ax, bx, cx);
  const maxX = Math.max(ax, bx, cx);
  const minZ = Math.min(az, bz, cz);
  const maxZ = Math.max(az, bz, cz);
  const gx0 = Math.max(0, Math.floor(minX + half));
  const gx1 = Math.min(GRID - 1, Math.floor(maxX + half));
  const gz0 = Math.max(0, Math.floor(minZ + half));
  const gz1 = Math.min(GRID - 1, Math.floor(maxZ + half));
  if (gx1 < gx0 || gz1 < gz0) return;
  for (let gz = gz0; gz <= gz1; gz++) {
    const z0 = gz - half;
    const z1 = z0 + CELL;
    for (let gx = gx0; gx <= gx1; gx++) {
      const x0 = gx - half;
      const x1 = x0 + CELL;
      const span = clipTri([[ax, ay, az], [bx, by, bz], [cx, cy, cz]], x0, z0, x1, z1);
      if (span) addSpan(gx, gz, span[0], span[1]);
    }
  }
}

// --- Lugares y puentes: muros, suelos, tejados, columnas y escalones.
let triCount = 0;
for (const item of [...(desc.landmarks || []), ...(desc.bridges || [])]) {
  const cos = Math.cos(item.ry || 0);
  const sin = Math.sin(item.ry || 0);
  for (const role of ROLES) {
    const e = item.roles[role];
    if (!e) continue;
    const pos = new Int16Array(bin, e.po, e.v * 3);
    const idx = e.it === 'u16' ? new Uint16Array(bin, e.io, e.tri * 3) : new Uint32Array(bin, e.io, e.tri * 3);
    const q = e.q * 32767 * (item.sc || 1);
    const wx = new Float32Array(e.v);
    const wy = new Float32Array(e.v);
    const wz = new Float32Array(e.v);
    for (let i = 0; i < e.v; i++) {
      const lx = (pos[i * 3] / 32767) * q;
      const ly = (pos[i * 3 + 1] / 32767) * q;
      const lz = (pos[i * 3 + 2] / 32767) * q;
      wx[i] = lx * cos + lz * sin + item.x;
      wy[i] = ly + item.y;
      wz[i] = -lx * sin + lz * cos + item.z;
    }
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      rasterTri(wx[a], wy[a], wz[a], wx[b], wy[b], wz[b], wx[c], wy[c], wz[c]);
      triCount++;
    }
  }
}

// --- Árboles, cactus y rocas: columna sólida por instancia. Van en una lista
// aparte (x, z, radio, altura de la copa) para no inflar la rejilla de muros.
const f32 = (off, count) => new Float32Array(bin, off, count);
const treeList = [];
const tbox = {};
for (const k in desc.trunks || {}) {
  const e = desc.trunks[k];
  const a = f32(e.po, e.v * 3);
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let i = 0; i < e.v; i++) {
    mx = Math.max(mx, Math.abs(a[i * 3]));
    my = Math.max(my, a[i * 3 + 1]);
    mz = Math.max(mz, Math.abs(a[i * 3 + 2]));
  }
  tbox[k] = { r: Math.max(mx, mz), h: my };
}
let treeCount = 0;
for (const blk of desc.blocks || []) {
  for (const key in blk.items || {}) {
    if (!SOLID_TREES.has(key) || !tbox[key]) continue;
    const it = blk.items[key];
    const arr = f32(it.off, it.n * 8);
    const t = tbox[key];
    for (let i = 0; i < it.n; i++) {
      const o = i * 8;
      const x = arr[o];
      const y = arr[o + 1];
      const z = arr[o + 2];
      const sc = arr[o + 4];
      const rad = Math.max(0.25, t.r * sc * 0.85);
      const top = y + t.h * sc;
      if (top < y + 0.6) continue;
      treeList.push(x, z, rad, top);
      treeCount++;
    }
  }
}

// --- Mezcla de tramos, descarte de lo que queda bajo el terreno y empaquetado.
const keys = [...cellMap.keys()].sort((a, b) => a - b);
const outKeys = [];
const outStarts = [0];
const outSpans = [];
let spanCount = 0;
const BODY_GAP = 2.2;
for (const key of keys) {
  const list = cellMap.get(key);
  const spans = [];
  for (let i = 0; i < list.length; i += 2) spans.push([list[i], list[i + 1]]);
  spans.sort((a, b) => a[0] - b[0]);
  // Un hueco más bajo que el cuerpo del mago no se puede atravesar: los tramos
  // separados por menos que BODY_GAP se funden en uno solo. Así las ruinas con
  // capas y capas de mampostería caben en unos pocos tramos por celda.
  const merged = [];
  for (const s of spans) {
    if (!merged.length || s[0] > merged[merged.length - 1][1] + BODY_GAP) merged.push([s[0], s[1]]);
    else if (s[1] > merged[merged.length - 1][1]) merged[merged.length - 1][1] = s[1];
  }
  const gx = key % GRID;
  const gz = (key / GRID) | 0;
  const ground = terrainAt(gx + 0.5 - half, gz + 0.5 - half);
  let wrote = false;
  for (const [lo, hi] of merged) {
    if (hi <= ground + 0.25) continue;
    const a = Math.max(-32767, Math.round(lo * PREC));
    const b = Math.min(32767, Math.round(hi * PREC));
    if (b < a) continue;
    outSpans.push(a, b);
    spanCount++;
    wrote = true;
  }
  if (wrote) {
    outKeys.push(key);
    outStarts.push(spanCount);
  }
}

const count = outKeys.length;
const keysOff = 0;
const startsOff = count * 4;
const spansOff = startsOff + (count + 1) * 4;
const total = spansOff + spanCount * 4;
const treeOff = total;
const treeCountOut = treeList.length / 4;
const out = Buffer.alloc(total + treeList.length * 4);
for (let i = 0; i < count; i++) out.writeUInt32LE(outKeys[i], keysOff + i * 4);
for (let i = 0; i <= count; i++) out.writeUInt32LE(outStarts[i], startsOff + i * 4);
for (let i = 0; i < spanCount * 2; i++) out.writeInt16LE(outSpans[i], spansOff + i * 2);
for (let i = 0; i < treeList.length; i++) out.writeFloatLE(treeList[i], treeOff + i * 4);
fs.writeFileSync(path.join(dir, 'solido.bin'), out);
fs.writeFileSync(
  path.join(dir, 'solido.json'),
  JSON.stringify({ version: 1, cell: CELL, precision: PREC, size: GRID, count, keysOff, startsOff, spansOff, spans: spanCount, treeOff, treeCount: treeCountOut })
);
meta.solido = true;
meta.generado = new Date().toISOString();
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(`solido: ${triCount} triángulos, ${treeCount} árboles/rocas · ${count} celdas · ${spanCount} tramos · ${(total / 1024 / 1024).toFixed(2)} MB`);
