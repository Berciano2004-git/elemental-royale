// Carga en el navegador un mapa horneado: meta.json + terreno.bin.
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

  const world = createBakedWorld(meta, heights, biomes, colors);
  cache.set(id, world);
  return world;
}
