// Carga en el navegador un mapa horneado: meta.json + terreno.bin (+ colores,
// círculos de colisión y estructuras si el mapa los trae).
// Se cachea por id: en una misma sesión, todas las partidas del mismo mapa
// reutilizan los bytes ya descargados.

import { createBakedWorld } from '../../shared/mapabaked.js';

const cache = new Map();

export async function cargarMapa(id) {
  const cached = cache.get(id);
  if (cached) return cached;

  const metaUrl = new URL(`maps/${id}/meta.json`, document.baseURI).href;

  // El meta se revalida siempre; los binarios llevan la fecha de horneado en la
  // URL para que un mapa rehecho no se quede con los bytes viejos en caché.
  const metaRes = await fetch(metaUrl, { cache: 'no-cache' });
  if (!metaRes.ok) throw new Error(`No se pudo cargar el mapa «${id}» (${metaRes.status})`);
  const meta = await metaRes.json();
  const ver = encodeURIComponent(meta.generado || '0');
  const binUrl = new URL(`maps/${id}/terreno.bin?v=${ver}`, document.baseURI).href;

  const binRes = await fetch(binUrl);
  if (!binRes.ok) throw new Error(`No se pudo cargar el terreno de «${id}» (${binRes.status})`);
  const bin = await binRes.arrayBuffer();

  const cells = Number(meta.cells);
  const count = cells * cells;
  if (bin.byteLength !== count * 3) {
    throw new Error(`El terreno de «${id}» mide ${bin.byteLength} B y deberían ser ${count * 3} B`);
  }

  const heights = new Int16Array(bin.slice(0, count * 2));
  const biomes = new Uint8Array(bin.slice(count * 2));

  // Colores del mapa original (RGB lineal por celda), si el mapa los trae.
  let colors = null;
  if (meta.colores) {
    const colorUrl = new URL(`maps/${id}/colores.bin?v=${ver}`, document.baseURI).href;
    const colorRes = await fetch(colorUrl);
    if (!colorRes.ok) throw new Error(`No se pudieron cargar los colores del mapa «${id}» (${colorRes.status})`);
    const colorBin = await colorRes.arrayBuffer();
    if (colorBin.byteLength !== count * 3) {
      throw new Error(`Los colores de «${id}» miden ${colorBin.byteLength} B y deberían ser ${count * 3} B`);
    }
    colors = new Uint8Array(colorBin);
  }

  // Círculos de colisión de las estructuras ([x, z, r] en Float32).
  let circles = null;
  if (meta.circulos) {
    const circleUrl = new URL(`maps/${id}/circulos.bin?v=${ver}`, document.baseURI).href;
    const circleRes = await fetch(circleUrl);
    if (circleRes.ok) {
      const circleBin = await circleRes.arrayBuffer();
      if (circleBin.byteLength % 12 === 0) circles = new Float32Array(circleBin);
    }
  }

  // Pisos transitables de las estructuras (escalones, terrazas, puentes).
  let floors = null;
  if (meta.pisos) {
    const pUrl = new URL(`maps/${id}/pisos.json?v=${ver}`, document.baseURI).href;
    const pRes = await fetch(pUrl);
    if (pRes.ok) {
      const desc = await pRes.json();
      const pBinUrl = new URL(`maps/${id}/pisos.bin?v=${ver}`, document.baseURI).href;
      const pBinRes = await fetch(pBinUrl);
      if (pBinRes.ok) {
        const pBin = await pBinRes.arrayBuffer();
        floors = {
          ...desc,
          patches: (desc.patches || []).map((p) => ({
            ...p,
            offsets: new Int32Array(pBin.slice(p.offsetsOff, p.offsetsOff + (p.w * p.h + 1) * 4)),
            heights: new Int16Array(pBin.slice(p.heightsOff, p.heightsOff + p.total * 2)),
          })),
        };
      }
    }
  }

  // Geometría de lugares, puentes y vegetación (documento original).
  let estructuras = null;
  if (meta.estructuras) {
    const eUrl = new URL(`maps/${id}/estructuras.json?v=${ver}`, document.baseURI).href;
    const eRes = await fetch(eUrl);
    if (!eRes.ok) throw new Error(`No se pudieron cargar las estructuras de «${id}» (${eRes.status})`);
    const desc = await eRes.json();
    const eBinUrl = new URL(`maps/${id}/estructuras.bin?v=${ver}`, document.baseURI).href;
    const eBinRes = await fetch(eBinUrl);
    if (!eBinRes.ok) throw new Error(`No se pudo cargar la geometría de «${id}» (${eBinRes.status})`);
    const eBin = await eBinRes.arrayBuffer();
    estructuras = { desc, bin: eBin, base: new URL(`maps/${id}/`, document.baseURI).href };
  }

  // Sólido de colisión: tramos verticales por celda de 1 m y columnas de
  // árboles y rocas. Cliente y servidor usan exactamente los mismos bytes.
  let solid = null;
  if (meta.solido) {
    const sUrl = new URL(`maps/${id}/solido.json?v=${ver}`, document.baseURI).href;
    const sRes = await fetch(sUrl);
    if (sRes.ok) {
      const desc = await sRes.json();
      const sBinUrl = new URL(`maps/${id}/solido.bin?v=${ver}`, document.baseURI).href;
      const sBinRes = await fetch(sBinUrl);
      if (sBinRes.ok) {
        const sBin = await sBinRes.arrayBuffer();
        solid = {
          cell: desc.cell,
          precision: desc.precision,
          size: desc.size,
          keys: new Uint32Array(sBin, desc.keysOff, desc.count),
          starts: new Uint32Array(sBin, desc.startsOff, desc.count + 1),
          spans: new Int16Array(sBin, desc.spansOff, desc.spans * 2),
          trees: desc.treeCount ? new Float32Array(sBin, desc.treeOff, desc.treeCount * 4) : new Float32Array(0),
        };
      }
    }
  }

  const world = createBakedWorld(meta, heights, biomes, colors, circles, floors, solid);
  world.estructuras = estructuras;
  cache.set(id, world);
  return world;
}
