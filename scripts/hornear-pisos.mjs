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
const bridgesOut = [];
let byteOffset = 0;
let totalHeightsAll = 0;

for (const item of desc.landmarks || []) {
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

// Puentes: solo la pasarela ancha (sin barandillas, postes ni remates) es
// piso transitable. Se hornea una superficie limpia que sigue el arco visible,
// con una sola altura por celda para que el mago no trepe por adorno.
const BRIDGE_FLOOR_HALF = 2.8; // media anchura con piso
const BRIDGE_RAIL_INNER = 2.4; // desde aquí empieza la barrera de barandillas
const BRIDGE_RAIL_OUTER = 4.3;
const BRIDGE_APRON = 4.0; // rampa de entrada en cada extremo, hasta el terreno
for (const item of desc.bridges || []) {
  const cos = Math.cos(item.ry || 0);
  const sin = Math.sin(item.ry || 0);
  const tris = [];
  let minLx = Infinity;
  let maxLx = -Infinity;
  let maxLy = -Infinity;
  for (const role of ROLES) {
    const e = item.roles[role];
    if (!e) continue;
    const pos = new Int16Array(bin, e.po, e.v * 3);
    const idx = e.it === 'u16' ? new Uint16Array(bin, e.io, e.tri * 3) : new Uint32Array(bin, e.io, e.tri * 3);
    const q = e.q * 32767 * item.sc;
    const v = new Float32Array(e.v * 3);
    for (let i = 0; i < e.v; i++) {
      v[i * 3] = (pos[i * 3] / 32767) * q;
      v[i * 3 + 1] = (pos[i * 3 + 1] / 32767) * q + item.y;
      v[i * 3 + 2] = (pos[i * 3 + 2] / 32767) * q;
    }
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
      const ax = v[ia], ay = v[ia + 1], az = v[ia + 2];
      const bx = v[ib], by = v[ib + 1], bz = v[ib + 2];
      const cx = v[ic], cy = v[ic + 1], cz = v[ic + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-6 || ny / len < 0.8) continue;
      const zspan = Math.max(az, bz, cz) - Math.min(az, bz, cz);
      if (zspan < 5.5) continue; // paneles anchos de la pasarela
      tris.push([ax, ay, az, bx, by, bz, cx, cy, cz]);
      for (const lx of [ax, bx, cx]) {
        if (lx < minLx) minLx = lx;
        if (lx > maxLx) maxLx = lx;
      }
      for (const ly of [ay, by, cy]) if (ly > maxLy) maxLy = ly;
    }
  }
  if (!tris.length || !Number.isFinite(minLx)) continue;

  const deckY = (lx, lz = 0) => {
    const x = Math.max(minLx, Math.min(maxLx, lx));
    let best = null;
    for (const t of tris) {
      const ax = t[0], ay = t[1], az = t[2], bx = t[3], by = t[4], bz = t[5], cx = t[6], cy = t[7], cz = t[8];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-9) continue;
      const wa = ((bz - cz) * (x - cx) + (cx - bx) * (lz - cz)) / den;
      const wb = ((cz - az) * (x - cx) + (ax - cx) * (lz - cz)) / den;
      const wc = 1 - wa - wb;
      if (wa < -0.02 || wb < -0.02 || wc < -0.02) continue;
      const y = wa * ay + wb * by + wc * cy;
      if (best === null || y > best) best = y;
    }
    return best !== null ? best : maxLy;
  };

  // Perfil del arco para la barrera de barandillas.
  const profStep = 2;
  const profile = [];
  for (let lx = minLx; lx <= maxLx + 1e-6; lx += profStep) profile.push(Math.round(deckY(lx) * PRECISION));

  const INNER = BRIDGE_FLOOR_HALF;
  let minXw = Infinity, maxXw = -Infinity, minZw = Infinity, maxZw = -Infinity;
  for (const lx of [minLx - BRIDGE_APRON, maxLx + BRIDGE_APRON]) {
    for (const lz of [-INNER, INNER]) {
      const wx = lx * cos + lz * sin + item.x;
      const wz = -lx * sin + lz * cos + item.z;
      minXw = Math.min(minXw, wx); maxXw = Math.max(maxXw, wx);
      minZw = Math.min(minZw, wz); maxZw = Math.max(maxZw, wz);
    }
  }
  const bx0 = Math.floor(minXw / CELL) * CELL;
  const bz0 = Math.floor(minZw / CELL) * CELL;
  const bw = Math.ceil((maxXw - bx0) / CELL) + 1;
  const bh = Math.ceil((maxZw - bz0) / CELL) + 1;
  const lists = new Array(bw * bh);
  for (let iz = 0; iz < bh; iz++) {
    for (let ix = 0; ix < bw; ix++) {
      const wx = bx0 + (ix + 0.5) * CELL;
      const wz = bz0 + (iz + 0.5) * CELL;
      const dx = wx - item.x, dz = wz - item.z;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lz) > INNER) continue;
      if (lx < minLx - BRIDGE_APRON || lx > maxLx + BRIDGE_APRON) continue;
      let yy;
      if (lx < minLx || lx > maxLx) {
        // Rampa de entrada: baja del extremo de la pasarela al terreno.
        const edge = lx < minLx ? minLx : maxLx;
        const t = Math.min(1, Math.max(0, (Math.abs(lx) - Math.abs(edge)) / BRIDGE_APRON));
        const deckEdge = deckY(edge, 0);
        const terr = terrainAt(wx, wz);
        yy = deckEdge + (terr - deckEdge) * t;
      } else {
        yy = deckY(lx, Math.max(-INNER, Math.min(INNER, lz)));
      }
      lists[iz * bw + ix] = [Math.round(yy * PRECISION)];
    }
  }
  const offsets = new Int32Array(bw * bh + 1);
  const heights = [];
  for (let k = 0; k < bw * bh; k++) {
    offsets[k] = heights.length;
    if (lists[k]) heights.push(lists[k][0]);
  }
  offsets[bw * bh] = heights.length;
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
  patches.push({ id: item.id || `puente-${item.i}`, x0: bx0, z0: bz0, w: bw, h: bh, offsetsOff, heightsOff, total: heights.length });
  totalHeightsAll += heights.length;
  bridgesOut.push({
    x: item.x,
    z: item.z,
    ry: item.ry || 0,
    cos,
    sin,
    minX: minLx,
    maxX: maxLx,
    inner: BRIDGE_RAIL_INNER,
    outer: BRIDGE_RAIL_OUTER,
    prof0: minLx,
    profStep,
    profile,
  });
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
  bridges: bridgesOut,
};
fs.writeFileSync(path.join(dir, 'pisos.json'), JSON.stringify(out));

meta.pisos = patches.length > 0;
meta.generado = new Date().toISOString();
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');

console.log(`pisos: ${patches.length} lugares · ${totalHeightsAll} alturas · ${(byteOffset / 1024).toFixed(0)} KB`);
