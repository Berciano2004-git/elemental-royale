// Carga de mapas horneados en el servidor. Los archivos viven en
// assets/maps/<id>/ y se leen una sola vez por proceso: cada sala comparte el
// mismo mundo, que es inmutable.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBakedWorld } from '../shared/mapabaked.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = new Map();

export function mapDir(id, base = root) {
  return path.join(base, 'assets', 'maps', id);
}

export function loadBakedMap(id, base = root) {
  if (!id) throw new Error('Falta el identificador del mapa');
  const cached = cache.get(id);
  if (cached) return cached;

  const dir = mapDir(id, base);
  const metaPath = path.join(dir, 'meta.json');
  const binPath = path.join(dir, 'terreno.bin');
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    throw new Error(`No existe el mapa «${id}»: horneálo con npm run mapa:hornear`);
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const cells = Number(meta.cells);
  const buffer = fs.readFileSync(binPath);
  const expected = cells * cells * 3;
  if (buffer.length !== expected) {
    throw new Error(`terreno.bin de «${id}» mide ${buffer.length} B y deberían ser ${expected} B`);
  }

  // Copia alineada: Int16Array exige un offset par y el Buffer no lo garantiza.
  const heightBytes = buffer.subarray(0, cells * cells * 2);
  const heights = new Int16Array(heightBytes.buffer.slice(heightBytes.byteOffset, heightBytes.byteOffset + heightBytes.length));
  const biomes = new Uint8Array(buffer.subarray(cells * cells * 2));

  // Colores del mapa original (RGB lineal por celda), si el mapa los trae.
  let colors = null;
  if (meta.colores) {
    const colorPath = path.join(dir, 'colores.bin');
    if (!fs.existsSync(colorPath)) throw new Error(`Falta colores.bin en el mapa «${id}»`);
    const colorBuffer = fs.readFileSync(colorPath);
    if (colorBuffer.length !== cells * cells * 3) {
      throw new Error(`colores.bin de «${id}» mide ${colorBuffer.length} B y deberían ser ${cells * cells * 3} B`);
    }
    colors = new Uint8Array(colorBuffer);
  }

  // Circulos de colision de las estructuras del mapa importado.
  let circles = null;
  if (meta.circulos) {
    const circlePath = path.join(dir, 'circulos.bin');
    if (fs.existsSync(circlePath)) {
      const circleBuffer = fs.readFileSync(circlePath);
      if (circleBuffer.length % 12 === 0) {
        circles = new Float32Array(circleBuffer.buffer.slice(circleBuffer.byteOffset, circleBuffer.byteOffset + circleBuffer.length));
      }
    }
  }

  // Pisos transitables de las estructuras (escalones, terrazas, puentes).
  let floors = null;
  if (meta.pisos) {
    const pJsonPath = path.join(dir, 'pisos.json');
    const pBinPath = path.join(dir, 'pisos.bin');
    if (fs.existsSync(pJsonPath) && fs.existsSync(pBinPath)) {
      const desc = JSON.parse(fs.readFileSync(pJsonPath, 'utf8'));
      const pBuffer = fs.readFileSync(pBinPath);
      floors = {
        ...desc,
        patches: (desc.patches || []).map((p) => ({
          ...p,
          offsets: new Int32Array(
            pBuffer.buffer.slice(pBuffer.byteOffset + p.offsetsOff, pBuffer.byteOffset + p.offsetsOff + (p.w * p.h + 1) * 4)
          ),
          heights: new Int16Array(
            pBuffer.buffer.slice(pBuffer.byteOffset + p.heightsOff, pBuffer.byteOffset + p.heightsOff + p.total * 2)
          ),
        })),
      };
    }
  }

  const world = createBakedWorld(meta, heights, biomes, colors, circles, floors);
  // Lugares del mapa importado: el servidor los necesita para repartir tesoros
  // temáticos y bots; los datos completos de la malla no se cargan aquí.
  if (meta.estructuras) {
    const ePath = path.join(dir, 'estructuras.json');
    if (fs.existsSync(ePath)) {
      try {
        const desc = JSON.parse(fs.readFileSync(ePath, 'utf8'));
        world.landmarks = (desc.landmarks || []).map((l) => ({ id: l.id, x: l.x, z: l.z }));
      } catch {
        /* sin lugares */
      }
    }
  }
  cache.set(id, world);
  return world;
}

export function listMaps(base = root) {
  const dir = path.join(base, 'assets', 'maps');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'meta.json')))
    .map((entry) => entry.name);
}
