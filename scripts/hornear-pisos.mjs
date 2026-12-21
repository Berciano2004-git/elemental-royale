#!/usr/bin/env node
// Hornea los pisos transitables de las estructuras del mapa importado.
// Recorre las caras mirando hacia arriba de cada lugar (escalones, terrazas,
// suelos, tejados y puentes) y guarda, por celda de 2 m, la lista ordenada de
// alturas pisables (pisos.bin + pisos.json). Así una misma celda puede tener el
// suelo de una ciudad y su tejado encima: cliente y servidor eligen el piso más
// alto que se alcanza desde la altura actual del mago.
//
// Uso: node scripts/hornear-pisos.mjs --mapa=aventura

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
const CELL = 2; // metros por celda de piso
const PRECISION = 10; // alturas en decímetros
const ROLES = ['std', 'basic', 'cry'];

const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
const desc = JSON.parse(fs.readFileSync(path.join(dir, 'estructuras.json'), 'utf8'));
const binBuf = fs.readFileSync(path.join(dir, 'estructuras.bin'));
const bin = binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength);

const size = meta.size;
const cells = meta.cells;
const cell = size / cells;
const half = size / 2;
const precision = meta.precision || 10;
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
    return terrainHeights[j * cells + i] / precision;
  };
  const tx = fx - ix;
  const tz = fz - iz;
  return (raw(ix, iz) * (1 - tx) + raw(ix + 1, iz) * tx) * (1 - tz) + (raw(ix, iz + 1) * (1 - tx) + raw(ix + 1, iz + 1) * tx) * tz;
}

const patches = [];
const chunks = [];
let byteOffset = 0;
let totalHeightsAll = 0;

for (const item of [...(desc.landmarks || []), ...(desc.bridges || [])]) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const geo = [];
  const cos = Math.cos(item.ry || 0);
  const sin = Math.sin(item.ry || 0);
  for (const role of ROLES) {
    const e = item.roles[role];
    if (!e) continue;
    const pos = new Int16Array(bin, e.po, e.v * 3);
    const idx = e.it === 'u16' ? new Uint16Array(bin, e.io, e.tri * 3) : new Uint32Array(bin, e.io, e.tri * 3);
    const q = e.q * 32767 * item.sc;
    const world = new Float32Array(e.v * 3);
    for (let i = 0; i < e.v; i++) {
      const lx = (pos[i * 3] / 32767) * q;
      const ly = (pos[i * 3 + 1] / 32767) * q;
      const lz = (pos[i * 3 + 2] / 32767) * q;
      const x = lx * cos + lz * sin + item.x;
      const z = -lx * sin + lz * cos + item.z;
      world[i * 3] = x;
      world[i * 3 + 1] = ly + item.y;
      world[i * 3 + 2] = z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    geo.push({ world, idx });
  }
  if (!geo.length || !Number.isFinite(minX)) continue;
  const x0 = Math.floor(minX / CELL) * CELL;
  const z0 = Math.floor(minZ / CELL) * CELL;
  const w = Math.ceil((maxX - x0) / CELL) + 1;
  const h = Math.ceil((maxZ - z0) / CELL) + 1;
  const lists = new Array(w * h);
  let any = false;

  for (const { world, idx } of geo) {
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
      const ax = world[ia], ay = world[ia + 1], az = world[ia + 2];
      const bx = world[ib], by = world[ib + 1], bz = world[ib + 2];
      const cx = world[ic], cy = world[ic + 1], cz = world[ic + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-6) continue;
      // Solo superficies pisables: hacia arriba y sin demasiada pendiente.
      if (ny / len < 0.55) continue;
      const cyAvg = (ay + by + cy) / 3;
      const terra = terrainAt((ax + bx + cx) / 3, (az + bz + cz) / 3);
      if (cyAvg < terra + 0.2) continue;
      const tx0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / CELL));
      const tx1 = Math.min(w - 1, Math.floor((Math.max(ax, bx, cx) - x0) / CELL));
      const tz0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / CELL));
      const tz1 = Math.min(h - 1, Math.floor((Math.max(az, bz, cz) - z0) / CELL));
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-9) continue;
      for (let iz = tz0; iz <= tz1; iz++) {
        const pz = z0 + (iz + 0.5) * CELL;
        for (let ix = tx0; ix <= tx1; ix++) {
          const px = x0 + (ix + 0.5) * CELL;
          const wa = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / den;
          const wb = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / den;
          const wc = 1 - wa - wb;
          if (wa < -0.02 || wb < -0.02 || wc < -0.02) continue;
          const py = wa * ay + wb * by + wc * cy;
          const ground = terrainAt(px, pz);
          if (py < ground + 0.2) continue;
          const value = Math.round(py * PRECISION);
          const k = iz * w + ix;
          let list = lists[k];
          if (!list) lists[k] = list = [];
          if (list.length < 24) list.push(value);
          any = true;
        }
      }
    }
  }
  if (!any) continue;

  // Lista ordenada y sin alturas repetidas (tolerancia de un decímetro).
  const offsets = new Int32Array(w * h + 1);
  const heights = [];
  for (let k = 0; k < w * h; k++) {
    offsets[k] = heights.length;
    const list = lists[k];
    if (!list) continue;
    list.sort((a, b) => a - b);
    let last = null;
    for (const v of list) {
      if (last !== null && v - last < 2) continue;
      heights.push(v);
      last = v;
    }
  }
  offsets[w * h] = heights.length;
  if (!heights.length) continue;

  const hArr = Int16Array.from(heights);
  const offsetsBuf = Buffer.from(offsets.buffer, offsets.byteOffset, offsets.byteLength);
  const heightsBuf = Buffer.from(hArr.buffer, hArr.byteOffset, hArr.byteLength);
  const offsetsOff = byteOffset;
  chunks.push(offsetsBuf);
  byteOffset += offsetsBuf.byteLength;
  if (byteOffset % 4) {
    const pad = Buffer.alloc(4 - (byteOffset % 4));
    chunks.push(pad);
    byteOffset += pad.byteLength;
  }
  const heightsOff = byteOffset;
  chunks.push(heightsBuf);
  byteOffset += heightsBuf.byteLength;
  if (byteOffset % 4) {
    const pad = Buffer.alloc(4 - (byteOffset % 4));
    chunks.push(pad);
    byteOffset += pad.byteLength;
  }
  patches.push({ id: item.id, x0, z0, w, h, offsetsOff, heightsOff, total: heights.length });
  totalHeightsAll += heights.length;
}

fs.writeFileSync(path.join(dir, 'pisos.bin'), Buffer.concat(chunks));
const out = {
  version: 2,
  cell: CELL,
  precision: PRECISION,
  patches: patches.map((p) => ({
    id: p.id,
    x0: p.x0,
    z0: p.z0,
    w: p.w,
    h: p.h,
    offsetsOff: p.offsetsOff,
    heightsOff: p.heightsOff,
    total: p.total,
  })),
};
fs.writeFileSync(path.join(dir, 'pisos.json'), JSON.stringify(out));

meta.pisos = patches.length > 0;
meta.generado = new Date().toISOString();
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');

console.log(`pisos: ${patches.length} lugares · ${totalHeightsAll} alturas · ${(byteOffset / 1024).toFixed(0)} KB`);
