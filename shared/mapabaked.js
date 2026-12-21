// Mundo a partir de un mapa horneado: rejilla de alturas, biomas y colisiones.
// Sustituye a createWorld(seed) cuando la partida corre en un mapa importado.
// Servidor y cliente cargan los mismos bytes, así que ven lo mismo y colisionan
// contra lo mismo; el servidor sigue siendo el único que decide el movimiento.

export const BIOME_NAMES = ['water', 'beach', 'desert', 'grass', 'forest', 'highland', 'mountain', 'snow'];

// Humedad aproximada por bioma: el render la usa para mezclar los dos tonos.
const BIOME_MOISTURE = [0.5, 0.55, 0.22, 0.5, 0.74, 0.44, 0.4, 0.4];

export function createBakedWorld(meta, heights, biomes, colors = null, circlesRaw = null, floorsRaw = null) {
  const size = meta.size;
  const halfSize = size / 2;
  const cells = meta.cells;
  const cell = size / cells;
  const precision = meta.precision || 10;
  const seaLevel = meta.seaLevel ?? 0;
  const maxSlope = meta.maxSlope ?? 0.62;
  const colliders = meta.colisiones || [];
  const spawns = meta.apariciones || [];
  // Circulos de colision de las estructuras del mapa importado ([x, z, r]...).
  // Van en una rejilla espacial: son miles y no se pueden recorrer en cada paso.
  const circles = circlesRaw && circlesRaw.length >= 3 ? circlesRaw : null;
  const circleCount = circles ? Math.floor(circles.length / 3) : 0;
  const CG = 32;
  const CGN = circleCount ? Math.ceil(size / CG) : 0;
  const circleGrid = circleCount ? new Map() : null;
  if (circleGrid) {
    for (let i = 0; i < circleCount; i++) {
      const cx = circles[i * 3];
      const cz = circles[i * 3 + 1];
      const r = Math.min(40, circles[i * 3 + 2]) + 4;
      const x0 = Math.max(0, Math.floor((cx - r + halfSize) / CG));
      const x1 = Math.min(CGN - 1, Math.floor((cx + r + halfSize) / CG));
      const z0 = Math.max(0, Math.floor((cz - r + halfSize) / CG));
      const z1 = Math.min(CGN - 1, Math.floor((cz + r + halfSize) / CG));
      for (let gz = z0; gz <= z1; gz++) {
        for (let gx = x0; gx <= x1; gx++) {
          const k = gz * CGN + gx;
          let list = circleGrid.get(k);
          if (!list) circleGrid.set(k, (list = []));
          list.push(i);
        }
      }
    }
  }

  function rawHeight(ix, iz) {
    const x = ix < 0 ? 0 : ix >= cells ? cells - 1 : ix;
    const z = iz < 0 ? 0 : iz >= cells ? cells - 1 : iz;
    return heights[z * cells + x] / precision;
  }

  // Interpolación bilineal: con celdas de 10-16 m el terreno se ve suave y el
  // mago no nota escalones al caminar.
  function terrainAt(x, z) {
    const fx = (x + halfSize) / cell - 0.5;
    const fz = (z + halfSize) / cell - 0.5;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h00 = rawHeight(ix, iz);
    const h10 = rawHeight(ix + 1, iz);
    const h01 = rawHeight(ix, iz + 1);
    const h11 = rawHeight(ix + 1, iz + 1);
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  // Pisos de estructuras (escalones, terrazas, suelos, tejados y puentes). Van
  // en parches locales de 2 m y cada celda guarda una lista ordenada de alturas:
  // una ciudad puede tener suelo a nivel del terreno y tejado encima.
  const floorPatches = floorsRaw && Array.isArray(floorsRaw.patches) ? floorsRaw.patches : [];
  const floorCell = floorsRaw?.cell || 2;
  const floorPrecision = floorsRaw?.precision || 10;
  const floorBucket = 128;
  const floorIndex = new Map();
  for (let i = 0; i < floorPatches.length; i++) {
    const p = floorPatches[i];
    const x1 = p.x0 + p.w * floorCell;
    const z1 = p.z0 + p.h * floorCell;
    const bx0 = Math.floor(p.x0 / floorBucket);
    const bx1 = Math.floor(x1 / floorBucket);
    const bz0 = Math.floor(p.z0 / floorBucket);
    const bz1 = Math.floor(z1 / floorBucket);
    for (let bz = bz0; bz <= bz1; bz++) {
      for (let bx = bx0; bx <= bx1; bx++) {
        const key = bz * 100000 + bx;
        let list = floorIndex.get(key);
        if (!list) floorIndex.set(key, (list = []));
        list.push(i);
      }
    }
  }

  // Puentes: perfil del arco para la barrera de barandillas y el piso limpio.
  const bridges = floorsRaw && Array.isArray(floorsRaw.bridges) ? floorsRaw.bridges : [];
  function bridgeDeckY(b, lx) {
    const prof = b.profile;
    if (!prof || !prof.length) return null;
    const f = (lx - b.prof0) / b.profStep;
    const i = Math.max(0, Math.min(prof.length - 2, Math.floor(f)));
    const t = Math.max(0, Math.min(1, f - i));
    const a = prof[i] / floorPrecision;
    const c = prof[Math.min(prof.length - 1, i + 1)] / floorPrecision;
    return a + (c - a) * t;
  }

  // Las barandillas de un puente no se atraviesan: si el mago va a la altura
  // de la pasarela, la banda lateral junto a los remates le frena. Un nadador
  // que pasa por debajo (muy lejos de esa altura) no se ve afectado.
  function bridgeRailBlocked(x, z, fromY) {
    if (!bridges.length) return false;
    for (const b of bridges) {
      const dx = x - b.x;
      const dz = z - b.z;
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      if (lx < b.minX - 0.2 || lx > b.maxX + 0.2) continue;
      const az = Math.abs(lz);
      if (az < b.inner || az > b.outer) continue;
      const deck = bridgeDeckY(b, lx);
      if (typeof fromY === 'number' && deck !== null && Math.abs(fromY - deck) > 2.2) continue;
      return true;
    }
    return false;
  }

  function floorLayersAt(x, z) {
    if (!floorPatches.length) return null;
    const list = floorIndex.get(Math.floor(z / floorBucket) * 100000 + Math.floor(x / floorBucket));
    if (!list) return null;
    for (let n = 0; n < list.length; n++) {
      const p = floorPatches[list[n]];
      const ix = Math.floor((x - p.x0) / floorCell);
      const iz = Math.floor((z - p.z0) / floorCell);
      if (ix < 0 || iz < 0 || ix >= p.w || iz >= p.h) continue;
      const k = iz * p.w + ix;
      const a = p.offsets[k];
      const b = p.offsets[k + 1];
      if (b <= a) return null;
      return { heights: p.heights, a, b };
    }
    return null;
  }

  // Piso más alto que el mago alcanza desde `refY` (deja subir escalones de
  // hasta 1,35 u). Sin referencia devuelve el piso más bajo de la celda.
  const FLOOR_STEP = 1.35;
  function floorAt(x, z, refY = null, step = FLOOR_STEP) {
    const layers = floorLayersAt(x, z);
    if (!layers) return null;
    if (refY === null || refY === undefined) return layers.heights[layers.a] / floorPrecision;
    const limit = refY + step;
    let best = null;
    for (let k = layers.a; k < layers.b; k++) {
      const v = layers.heights[k] / floorPrecision;
      if (v <= limit) best = v;
      else break;
    }
    return best;
  }

  // Altura del suelo que pisa el mago. Con `refY` sube por escalones y ignora
  // los tejados que quedan por encima de su cabeza; sin `refY` se queda en el
  // terreno para cámaras y cálculos generales.
  function heightAt(x, z, refY = undefined) {
    const base = terrainAt(x, z);
    if (refY === undefined) return base;
    const floor = floorAt(x, z, refY);
    return floor !== null && floor > base ? floor : base;
  }

  function biomeIndexAt(x, z) {
    const ix = Math.max(0, Math.min(cells - 1, Math.round((x + halfSize) / cell - 0.5)));
    const iz = Math.max(0, Math.min(cells - 1, Math.round((z + halfSize) / cell - 0.5)));
    return biomes[iz * cells + ix] || 0;
  }

  function biomeAt(x, z) {
    return BIOME_NAMES[biomeIndexAt(x, z)] || 'grass';
  }

  function sampleAt(x, z) {
    const height = heightAt(x, z);
    const ix = Math.max(0, Math.min(cells - 1, Math.round((x + halfSize) / cell - 0.5)));
    const iz = Math.max(0, Math.min(cells - 1, Math.round((z + halfSize) / cell - 0.5)));
    const cellIndex = iz * cells + ix;
    const index = biomes[cellIndex] || 0;
    const result = {
      x,
      z,
      elev: height,
      height,
      biome: BIOME_NAMES[index] || 'grass',
      moisture: BIOME_MOISTURE[index] ?? 0.5,
    };
    if (colors) {
      // Color exacto del mapa importado (RGB lineal por celda).
      const c = cellIndex * 3;
      result.color = [colors[c] / 255, colors[c + 1] / 255, colors[c + 2] / 255];
    }
    return result;
  }

  function depthAt(x, z) {
    return seaLevel - terrainAt(x, z);
  }

  function isWater(x, z) {
    return depthAt(x, z) > 0.02;
  }

  // Pendiente en metros por metro. Se mide en un radio corto para no bloquear
  // laderas suaves por una piedra suelta.
  function slopeAt(x, z) {
    const d = 4;
    const gx = terrainAt(x + d, z) - terrainAt(x - d, z);
    const gz = terrainAt(x, z + d) - terrainAt(x, z - d);
    return Math.hypot(gx, gz) / (2 * d);
  }

  function inBounds(x, z, pad = 10) {
    return x > -halfSize + pad && x < halfSize - pad && z > -halfSize + pad && z < halfSize - pad;
  }

  function colliderBlocked(x, z, radius = 2) {
    for (const c of colliders) {
      const dx = x - c.x;
      const dz = z - c.z;
      if (c.t === 'cyl') {
        const rr = (c.r || 4) + radius * 0.6;
        if (dx * dx + dz * dz < rr * rr) return true;
        continue;
      }
      // Caja girada: se pasa el punto al espacio local del muro.
      const cos = Math.cos(-(c.rot || 0));
      const sin = Math.sin(-(c.rot || 0));
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const hx = (c.hx || 4) + radius * 0.6;
      const hz = (c.hz || 4) + radius * 0.6;
      if (Math.abs(lx) < hx && Math.abs(lz) < hz) return true;
    }
    if (circleGrid) {
      const gx = Math.floor((x + halfSize) / CG);
      const gz = Math.floor((z + halfSize) / CG);
      if (gx >= 0 && gz >= 0 && gx < CGN && gz < CGN) {
        const list = circleGrid.get(gz * CGN + gx);
        if (list) {
          const pad = radius * 0.6;
          for (let k = 0; k < list.length; k++) {
            const i = list[k] * 3;
            const dx = x - circles[i];
            const dz = z - circles[i + 1];
            const rr = circles[i + 2] + pad;
            if (dx * dx + dz * dz < rr * rr) return true;
          }
        }
      }
    }
    return false;
  }

  function terrainBlocked(x, z) {
    if (!inBounds(x, z)) return true;
    const h = terrainAt(x, z);
    if (h < seaLevel + 0.5) return true;
    return slopeAt(x, z) > maxSlope;
  }

  function canStand(x, z, radius = 2) {
    // Dentro de una estructura (bajo un tejado, en una terraza, escalera o
    // puente) se puede estar aunque los círculos de colisión del documento
    // tapicen el interior; la altura la decide floorAt/heightAt.
    if (floorLayersAt(x, z)) return inBounds(x, z);
    if (terrainBlocked(x, z)) return false;
    const r = radius * 0.55;
    if (
      terrainBlocked(x + r, z) ||
      terrainBlocked(x - r, z) ||
      terrainBlocked(x, z + r) ||
      terrainBlocked(x, z - r)
    ) {
      return false;
    }
    return !colliderBlocked(x, z, radius);
  }

  function canSwim(x, z, radius = 2) {
    if (!inBounds(x, z)) return false;
    const r = radius * 0.55;
    if (depthAt(x, z) < 0.14) return false;
    if (
      depthAt(x + r, z) < 0.14 ||
      depthAt(x - r, z) < 0.14 ||
      depthAt(x, z + r) < 0.14 ||
      depthAt(x, z - r) < 0.14
    ) {
      return false;
    }
    return !colliderBlocked(x, z, radius);
  }

  function canWade(x, z, radius = 2) {
    if (!inBounds(x, z)) return false;
    const r = radius * 0.55;
    const wadeable = (d) => d > -1.7 && d < 1.5;
    if (!wadeable(depthAt(x, z))) return false;
    if (
      !wadeable(depthAt(x + r, z)) ||
      !wadeable(depthAt(x - r, z)) ||
      !wadeable(depthAt(x, z + r)) ||
      !wadeable(depthAt(x, z - r))
    ) {
      return false;
    }
    return !colliderBlocked(x, z, radius);
  }

  return {
    baked: true,
    hasColors: !!colors,
    hasCircles: circleCount > 0,
    mapId: meta.id || null,
    name: meta.name || meta.id || 'Mapa',
    size,
    halfSize,
    waterSurface: seaLevel,
    seaLevel,
    props: [],
    landmarks: [],
    structures: colliders,
    spawns,
    heightAt,
    floorAt,
    sampleAt,
    biomeAt,
    depthAt,
    isWater,
    slopeAt,
    canStand,
    canSwim,
    canWade,
    bridgeRailBlocked,
    colliderBlocked,
    terrainBlocked,
    inBounds,
  };
}
