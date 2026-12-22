// Mundo 3D procedural: isla con bosques, playas, montañas, desierto y lugares especiales.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ELEMENTS, RARITIES, WORLD_SIZE } from '../../shared/constants.js';
import { WATER_SURFACE, terrainSample } from '../../shared/worldgen.js';

const BIOME_COLORS = {
  water: [0x2b6270, 0x1d4b5c],
  beach: [0xe8d6a0, 0xcfba7f],
  desert: [0xdfb872, 0xcaa25c],
  grass: [0x6cb84a, 0x58a03b],
  forest: [0x3f8a35, 0x2f702b],
  highland: [0x8d8a63, 0x73714f],
  mountain: [0x8f8678, 0x777061],
  snow: [0xedf3f6, 0xd9e5e8],
};

const MINIMAP_COLORS = {
  water: [26, 66, 92],
  beach: [220, 203, 148],
  desert: [216, 176, 110],
  grass: [103, 159, 73],
  forest: [61, 122, 56],
  highland: [139, 135, 104],
  mountain: [122, 117, 107],
  snow: [232, 238, 240],
};

const propGeometryCache = new Map();
const propMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function transform(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
}

function colorized(geometry, color, matrix) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (geo !== geometry) geometry.dispose();
  geo.applyMatrix4(matrix);
  const count = geo.attributes.position.count;
  const c = new THREE.Color(color);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  return geo;
}

function propGeometry(type) {
  if (propGeometryCache.has(type)) return propGeometryCache.get(type);
  let parts = [];
  switch (type) {
    case 'tree':
      parts = [
        colorized(new THREE.CylinderGeometry(0.36, 0.55, 3.4, 6), 0x6f4c2e, transform(0, 1.7, 0)),
        colorized(new THREE.IcosahedronGeometry(2.15, 0), 0x4a8a3e, transform(0, 4.9, 0)),
        colorized(new THREE.IcosahedronGeometry(1.55, 0), 0x5ea946, transform(1.2, 4.25, 0.5)),
        colorized(new THREE.IcosahedronGeometry(1.4, 0), 0x3f7a37, transform(-1.15, 5.5, -0.35)),
      ];
      break;
    case 'pine': {
      parts = [
        colorized(new THREE.CylinderGeometry(0.3, 0.44, 2.4, 6), 0x5c4128, transform(0, 1.2, 0)),
        colorized(new THREE.ConeGeometry(2.1, 3.4, 7), 0x2f6b3d, transform(0, 3.8, 0)),
        colorized(new THREE.ConeGeometry(1.55, 2.8, 7), 0x357846, transform(0, 5.5, 0)),
        colorized(new THREE.ConeGeometry(1.0, 2.2, 7), 0x3d8a50, transform(0, 7.1, 0)),
      ];
      break;
    }
    case 'palm': {
      parts = [
        colorized(new THREE.CylinderGeometry(0.28, 0.42, 4.4, 6), 0x8a6335, transform(0.15, 2.2, 0, 0, 0, -0.12)),
      ];
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        parts.push(
          colorized(
            new THREE.ConeGeometry(0.55, 3.4, 4),
            0x52974a,
            transform(Math.cos(angle) * 1.15, 4.3, Math.sin(angle) * 1.15, 1.22, -angle, 0)
          )
        );
      }
      parts.push(colorized(new THREE.SphereGeometry(0.34, 7, 5), 0x6b4a2c, transform(0, 4.35, 0)));
      break;
    }
    case 'bush':
      parts = [
        colorized(new THREE.IcosahedronGeometry(0.95, 0), 0x548f3f, transform(0, 0.8, 0)),
        colorized(new THREE.IcosahedronGeometry(0.68, 0), 0x67a44a, transform(0.65, 0.6, 0.25)),
        colorized(new THREE.IcosahedronGeometry(0.58, 0), 0x487f38, transform(-0.5, 0.55, -0.35)),
      ];
      break;
    case 'cactus':
      parts = [
        colorized(new THREE.CylinderGeometry(0.42, 0.5, 2.7, 7), 0x4d8b4a, transform(0, 1.35, 0)),
        colorized(new THREE.CylinderGeometry(0.24, 0.24, 1.1, 6), 0x4d8b4a, transform(0.6, 1.9, 0, 0, 0, -1.1)),
        colorized(new THREE.CylinderGeometry(0.2, 0.2, 0.9, 6), 0x4d8b4a, transform(-0.52, 1.55, 0, 0, 0, 1.15)),
        colorized(new THREE.SphereGeometry(0.14, 6, 5), 0xffd36b, transform(0, 2.8, 0)),
      ];
      break;
    case 'rock':
      parts = [
        colorized(new THREE.DodecahedronGeometry(1.55, 0), 0x8a8478, transform(0, 1.0, 0, 0.2, 0.4, 0.1)),
        colorized(new THREE.DodecahedronGeometry(0.9, 0), 0x726c62, transform(1.1, 0.5, 0.5, 0.4, 1, 0.2)),
      ];
      break;
    case 'stone':
      parts = [
        colorized(new THREE.IcosahedronGeometry(1.3, 0), 0x8e897d, transform(0, 0.7, 0, 0.4, 0.8, 0.1)),
      ];
      break;
    case 'pillar':
      parts = [
        colorized(new THREE.CylinderGeometry(0.8, 1.05, 5.0, 8), 0xb7ad94, transform(0, 2.5, 0)),
        colorized(new THREE.BoxGeometry(2.0, 0.4, 2.0), 0xc7bca1, transform(0, 0.2, 0)),
        colorized(new THREE.BoxGeometry(1.9, 0.38, 1.9), 0xa79d86, transform(0, 4.9, 0, 0, 0.2, 0.03)),
      ];
      break;
    case 'hut':
      parts = [
        colorized(new THREE.BoxGeometry(6, 3.4, 5), 0x9b7b52, transform(0, 1.7, 0)),
        colorized(new THREE.ConeGeometry(5.2, 2.9, 4), 0x6b4b2c, transform(0, 4.85, 0, 0, Math.PI / 4, 0)),
        colorized(new THREE.BoxGeometry(1.5, 2.1, 0.2), 0x3a2b1c, transform(0, 1.1, 2.56)),
        colorized(new THREE.BoxGeometry(0.9, 0.8, 0.15), 0xffd27a, transform(2.0, 1.9, 2.53)),
      ];
      break;
    case 'tower': {
      parts = [
        colorized(new THREE.CylinderGeometry(3.4, 4.2, 14, 10), 0xb3a791, transform(0, 7, 0)),
        colorized(new THREE.CylinderGeometry(4.4, 4.4, 0.9, 10), 0x928774, transform(0, 14.3, 0)),
        colorized(new THREE.CylinderGeometry(3.8, 4.0, 3, 10), 0xa29883, transform(0, 16.2, 0)),
        colorized(new THREE.ConeGeometry(4.9, 7, 8), 0x5b4a8f, transform(0, 21.7, 0)),
        colorized(new THREE.BoxGeometry(1.4, 2.4, 0.3), 0xffd77e, transform(0, 11.5, 3.9)),
        colorized(new THREE.BoxGeometry(1.4, 2.4, 0.3), 0xffd77e, transform(2.6, 9.2, 2.9, 0, 0.75, 0)),
      ];
      break;
    }
    case 'brazier':
      parts = [
        colorized(new THREE.CylinderGeometry(1.0, 1.35, 1.0, 8), 0x958b78, transform(0, 0.5, 0)),
        colorized(new THREE.CylinderGeometry(0.75, 0.6, 0.3, 8), 0x7c7362, transform(0, 1.05, 0)),
        colorized(new THREE.SphereGeometry(0.62, 8, 6), 0xffb43c, transform(0, 1.25, 0)),
      ];
      break;
    case 'volcano':
      parts = [
        colorized(new THREE.ConeGeometry(17, 22, 11), 0x54463c, transform(0, 11, 0)),
        colorized(new THREE.CylinderGeometry(4.6, 5.2, 1.2, 9), 0x3a2c26, transform(0, 21.4, 0)),
        colorized(new THREE.CircleGeometry(3.4, 16), 0xff5a1f, transform(0, 21.95, 0, -Math.PI / 2)),
      ];
      break;
    default:
      parts = [colorized(new THREE.IcosahedronGeometry(1.2, 0), 0x8a8478, transform(0, 0.7, 0))];
  }
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  merged.computeVertexNormals();
  propGeometryCache.set(type, merged);
  return merged;
}

// ------------------------------------------------------------------ ayudas

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Constructor mínimo de mallas fusionadas, como el B del documento original:
// cada pieza se separa en triángulos, se le calcula la normal por cara y se
// guarda su color (hex sRGB pasado a lineal) con el mismo jitter determinista.
class GeoBuilder {
  constructor() {
    this.parts = [];
    this.jit = 0;
    this.sd = 12345;
  }

  add(geo, hex, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(transform(x, y, z, rx, ry, rz, sx, sy, sz));
    g.computeVertexNormals();
    const pa = g.attributes.position.array;
    const na = g.attributes.normal.array;
    const c = new THREE.Color(hex);
    let cr = c.r;
    let cg = c.g;
    let cb = c.b;
    if (this.jit) {
      this.sd = (this.sd * 16807 + 11) % 2147483647;
      const j = 1 + (this.sd / 2147483647 - 0.5) * this.jit;
      const t = ((this.sd >> 3) & 7) / 7 - 0.5;
      cr *= j * (1 + t * this.jit * 0.4);
      cg *= j;
      cb *= j * (1 - t * this.jit * 0.4);
    }
    for (let i = 0; i < pa.length; i += 3) {
      this.parts.push(pa[i], pa[i + 1], pa[i + 2], na[i], na[i + 1], na[i + 2], cr, cg, cb);
    }
    g.dispose();
    return this;
  }

  build() {
    const n = this.parts.length / 9;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = i * 9;
      pos[i * 3] = this.parts[o];
      pos[i * 3 + 1] = this.parts[o + 1];
      pos[i * 3 + 2] = this.parts[o + 2];
      nor[i * 3] = this.parts[o + 3];
      nor[i * 3 + 1] = this.parts[o + 4];
      nor[i * 3 + 2] = this.parts[o + 5];
      col[i * 3] = this.parts[o + 6];
      col[i * 3 + 1] = this.parts[o + 7];
      col[i * 3 + 2] = this.parts[o + 8];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// Textura radial blanca para la bruma, la espuma y los halos.
function makeRadialTexture(alpha = 0.9) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gr = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  gr.addColorStop(0, `rgba(255,255,255,${alpha})`);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

// Textura de halo del color pedido (makeMagicFX del documento original).
function makeHaloTexture(col) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gr = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  gr.addColorStop(0, col);
  gr.addColorStop(0.35, col);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

// Halos de la ciudad tal cual el documento original (buildMedievalCity + makeMagicFX).
const CITY_GLOWS = [
  [0, 62, 0, 34, '#ffe9a8'],
  [0, 62, 0, 12, '#fff6dc'],
  [0, 62, 0, 56, '#ffcf70'],
  [-3.2, 4.2, 61.6, 7, '#ffb060'],
  [3.2, 4.2, 61.6, 7, '#ffb060'],
  [0, 18, 0, 26, '#ffd9a0'],
];

// Lago, arroyo y cascada del documento original (STR tras streamInit()).
const STREAM = {
  pond: {
    x: -1320.2220893141944,
    z: -3115.8373205741627,
    R: 62,
    h: 98.30490333192787,
    s: -38.97374840510366,
    La: 53.8086009898962,
    ux: -0.7213873210309515,
    uz: 0.6925318281897135,
  },
  P: [
    { x: -1359.038931830719, z: -3078.573151758299, bed: 98.15490333192787, h: 98.30490333192787, sl: 7, w: 22 },
    { x: -1365.5314177199978, z: -3072.3403653045916, bed: -3, h: 94.56186778627203, sl: 7, w: 24 },
  ],
  f: 0,
};

// --------------------------------------------------------------------- mundo

export class WorldView {
  // `worldData` es un mundo de shared/worldgen.js o de shared/mapabaked.js: los
  // dos exponen size, heightAt, sampleAt y waterSurface, así que el render no
  // distingue si el mapa es procedural o importado.
  constructor(worldData, quality = 'medium') {
    this.worldData = worldData;
    this.seed = worldData.seed ?? 0;
    this.quality = quality;
    this.size = worldData.size || WORLD_SIZE;
    this.half = this.size / 2;
    this.group = new THREE.Group();
    this.heightAt = (x, z) => worldData.heightAt(x, z);
    this.sampleAt = (x, z) =>
      worldData.sampleAt ? worldData.sampleAt(x, z) : terrainSample(x, z, this.seed);
    this.landmarks = [];
    this.propBlocks = [];
    this.storm = { cx: 0, cz: 0, r: this.size * 0.73, next: null };
    this.stormTarget = { cx: 0, cz: 0, r: this.size * 0.73, next: null };
    this.buildTerrain();
    this.buildMapObjects();
    this.buildStreamFX();
    this.buildStructures();
    this.buildWater();
    this.buildSky();
    this.buildProps();
    this.buildPickups();
    this.buildStorm();
    this.minimap = this.buildMinimap();
  }

  attach(scene) {
    scene.add(this.group);
  }

  detach(scene) {
    scene.remove(this.group);
  }

  buildTerrain() {
    // El cuadro se mantiene parecido al del mapa procedural; el tope evita que
    // un mapa de 8 km genere una malla de medio millón de vértices.
    const base = this.quality === 'low' ? 96 : this.quality === 'high' ? 190 : 140;
    // Un mapa importado con color exacto merece más detalle: el tope normal se
    // queda en triángulos de 25 m y se pierden los caminos y las vetas.
    const tope = this.worldData.hasColors ? 640 : 320;
    const segments = Math.min(tope, Math.round(base * (this.size / WORLD_SIZE)));
    const geo = new THREE.PlaneGeometry(this.size, this.size, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const position = geo.attributes.position;
    const colors = new Float32Array(position.count * 3);
    const color = new THREE.Color();
    const rockColor = new THREE.Color(0x8b8275);
    const temp = new THREE.Color();

    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const sample = this.sampleAt(x, z);
      position.setY(i, sample.height);
      if (sample.color) {
        // Color exacto del mapa importado (RGB lineal por celda).
        color.setRGB(sample.color[0], sample.color[1], sample.color[2], THREE.LinearSRGBColorSpace);
      } else {
        const palette = BIOME_COLORS[sample.biome] || BIOME_COLORS.grass;
        const noise = Math.sin(x * 0.13 + z * 0.31) * 0.5 + Math.sin(x * 0.041 - z * 0.083) * 0.5;
        const t = Math.min(1, Math.max(0, 0.5 + noise * 0.35 + (sample.moisture - 0.5) * 0.35));
        color.setHex(palette[0]).lerp(temp.setHex(palette[1]), t);
      }
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    // Las pendientes fuertes se ven como roca desnuda. En un mapa importado
    // con color exacto no se toca: el color ya viene con su roca y su ceniza.
    if (!this.worldData.hasColors) {
      const normals = geo.attributes.normal;
      for (let i = 0; i < position.count; i++) {
        const slope = 1 - normals.getY(i);
        if (slope > 0.16) {
          const k = Math.min(0.85, (slope - 0.16) * 2.4);
          color.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]).lerp(rockColor, k);
          colors[i * 3] = color.r;
          colors[i * 3 + 1] = color.g;
          colors[i * 3 + 2] = color.b;
        }
      }
    }
    geo.attributes.color.needsUpdate = true;

    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.terrain = new THREE.Mesh(geo, material);
    this.terrain.receiveShadow = false;
    this.group.add(this.terrain);
  }

  // Lugares, puentes y vegetación de un mapa importado: la geometría sale del
  // documento original y viaja en estructuras.bin + estructuras.json.
  buildMapObjects() {
    const data = this.worldData.estructuras;
    if (!data || !data.desc || !data.bin) return;
    const { desc, bin } = data;
    const base = data.base || document.baseURI;

    // Materiales del documento original (boot0): piedra, follaje, ventanas y
    // cristal, con las mismas luces y especificaciones que el mapa importado.
    const stdMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x0c0c0c, shininess: 10 });
    const folMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x000000, shininess: 2, side: THREE.DoubleSide });
    const basicMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const cryMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xcccccc, shininess: 80 });
    // El cristal del original emite un poco de su propio color (CRY_E).
    cryMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor * 0.3;'
      );
    };
    const mats = { std: stdMat, fol: folMat, basic: basicMat, cry: cryMat };

    // Posición cuantizada (Int16 normalizado) y color sRGB en bytes que se pasan
    // a lineal. Las caras se separan en triángulos y se calculan sus normales,
    // igual que hace el constructor de geometrías del documento original.
    const buildMesh = (entry, material) => {
      const pos = new Int16Array(bin, entry.po, entry.v * 3);
      const colSrc = new Uint8Array(bin, entry.co, entry.v * 3);
      const col = new Float32Array(entry.v * 3);
      for (let i = 0; i < entry.v * 3; i++) {
        const c = colSrc[i] / 255;
        col[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }
      const idx = entry.it === 'u16'
        ? new Uint16Array(bin, entry.io, entry.tri * 3)
        : new Uint32Array(bin, entry.io, entry.tri * 3);
      const src = new THREE.BufferGeometry();
      src.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
      src.setAttribute('color', new THREE.BufferAttribute(col, 3));
      src.setIndex(new THREE.BufferAttribute(idx, 1));
      const g = src.toNonIndexed();
      src.dispose();
      g.computeVertexNormals();
      g.computeBoundingSphere();
      return new THREE.Mesh(g, material);
    };
    const addItem = (item) => {
      for (const role in item.roles) {
        const entry = item.roles[role];
        const mesh = buildMesh(entry, mats[role] || stdMat);
        mesh.position.set(item.x, item.y, item.z);
        if (item.ry) mesh.rotation.y = item.ry;
        mesh.scale.setScalar(entry.q * 32767 * item.sc);
        this.group.add(mesh);
      }
    };
    // Halos aditivos de la ciudad, como makeMagicFX en el documento original.
    const haloCache = {};
    const addGlows = (item, list) => {
      const sc = item.sc || 1;
      const grp = new THREE.Group();
      grp.position.set(item.x, item.y, item.z);
      list.forEach((q, i) => {
        const tex = haloCache[q[4]] || (haloCache[q[4]] = makeHaloTexture(q[4]));
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.7,
          fog: false,
        }));
        sp.position.set(q[0] * sc, q[1] * sc, q[2] * sc);
        const k = q[3] * sc;
        sp.scale.set(k, k, 1);
        sp.userData.ph = i * 1.7 + item.x * 0.01;
        grp.add(sp);
      });
      this.group.add(grp);
      this.magicFX = this.magicFX || [];
      this.magicFX.push({ group: grp, x: item.x, z: item.z });
    };
    for (const item of desc.landmarks || []) {
      addItem(item);
      if (item.id === 'ciudad') addGlows(item, CITY_GLOWS);
    }
    for (const item of desc.bridges || []) addItem(item);

    // Árboles, arbustos, rocas y cactus: instanciados por bloques de 500 m para
    // poder ocultar los bloques lejanos (el documento también los corta lejos).
    const f32 = (off, count) => new Float32Array(bin, off, count);
    const trunkGeo = {};
    const leafGeo = {};
    for (const k in desc.trunks || {}) {
      const e = desc.trunks[k];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(f32(e.po, e.v * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(f32(e.no, e.v * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(f32(e.co, e.v * 3), 3));
      g.computeBoundingSphere();
      trunkGeo[k] = g;
    }
    for (const k in desc.leaves || {}) {
      const e = desc.leaves[k];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(f32(e.po, e.v * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(f32(e.no, e.v * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(f32(e.co, e.v * 3), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(f32(e.uo, e.v * 2), 2));
      g.computeBoundingSphere();
      leafGeo[k] = g;
    }
    const texLoader = new THREE.TextureLoader();
    const leafMats = {};
    for (const name of desc.tex || []) {
      const mat = new THREE.MeshPhongMaterial({
        vertexColors: true,
        specular: 0x000000,
        shininess: 1,
        side: THREE.DoubleSide,
        alphaTest: name === 'pine' ? 0.32 : 0.5,
      });
      texLoader.load(new URL(`tex/${name}.png`, base).href, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        mat.map = tex;
        mat.needsUpdate = true;
      });
      leafMats[name] = mat;
    }
    if (leafMats.oak && !leafMats.bush) leafMats.bush = leafMats.oak;
    const trunkMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x080808, shininess: 8 });

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (const blk of desc.blocks || []) {
      const grp = new THREE.Group();
      for (const key in blk.items) {
        const it = blk.items[key];
        const arr = f32(it.off, it.n * 8);
        const mk = (geom, mat) => {
          const im = new THREE.InstancedMesh(geom, mat, it.n);
          for (let i = 0; i < it.n; i++) {
            const o = i * 8;
            dummy.position.set(arr[o], arr[o + 1], arr[o + 2]);
            dummy.rotation.set(0, arr[o + 3], 0);
            dummy.scale.setScalar(arr[o + 4]);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
            tint.setRGB(arr[o + 5], arr[o + 6], arr[o + 7]);
            im.setColorAt(i, tint);
          }
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          im.frustumCulled = false;
          return im;
        };
        if (trunkGeo[key]) grp.add(mk(trunkGeo[key], trunkMat));
        if (leafGeo[key] && leafMats[key]) grp.add(mk(leafGeo[key], leafMats[key]));
      }
      grp.visible = false;
      this.group.add(grp);
      this.propBlocks.push({ group: grp, x: blk.cx, z: blk.cz });
    }
  }

  // Lago, arroyo y cascada: copia directa de makeStreamFX/updateStreamFX del
  // documento original, con los datos exactos que calcula su streamInit().
  buildStreamFX() {
    const idos = (this.worldData.estructuras?.desc?.landmarks || []).map((l) => l.id);
    if (!idos.includes('ciudad')) return;
    const P = STREAM.P;
    const N = P.length;
    const f = STREAM.f;
    if (!N) return;
    const heightAt = (x, z) => this.heightAt(x, z);
    const group = new THREE.Group();
    this.group.add(group);
    const uniforms = { uTime: { value: 0 } };
    this.streamUniforms = uniforms;
    const WMAT = new THREE.MeshPhongMaterial({
      color: new THREE.Color(0x1f86ae),
      transparent: true,
      opacity: 0.8,
      specular: 0xffffff,
      shininess: 220,
      depthWrite: false,
    });
    const pos = [], idx = [], uv = [];
    const side = (i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(N - 1, i + 1)];
      const dxe = b.x - a.x, dze = b.z - a.z, l = Math.hypot(dxe, dze) || 1;
      return [-dze / l, dxe / l];
    };
    for (let i = 0; i < N; i++) {
      const p = P[i], sd = side(i), ww = p.w + 0.5, y = p.bed - 0.45;
      pos.push(p.x + sd[0] * ww, y, p.z + sd[1] * ww, p.x - sd[0] * ww, y, p.z - sd[1] * ww);
      uv.push(0, i, 1, i);
      if (i < N - 1 && i !== f) {
        const b = i * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, WMAT);
      m.renderOrder = 1;
      m.frustumCulled = false;
      group.add(m);
    }
    /* cascada */
    const A = P[f], B = P[f + 1], sd = side(f), w = A.w + 0.2;
    const dx = B.x - A.x, dz = B.z - A.z, dl = Math.hypot(dx, dz) || 1;
    const ty = A.bed - 0.2, by = 0.35;
    const NC = 10, NR = 34, LEAD = 5;
    const fpos = [], fuv = [], fidx = [];
    const ux = dx / dl, uz = dz / dl, REACH = 7;
    for (let r = 0; r <= NR; r++) {
      const v = r / NR;
      let out, y;
      if (r < LEAD) {
        out = -4 * (1 - r / LEAD);
        y = ty + 0.03;
      } else {
        const u = (r - LEAD) / (NR - LEAD);
        out = REACH * u + 3.4 * Math.pow(Math.sin(Math.PI * u), 0.8) + 6.5 * Math.pow(u, 4);
        y = ty + (by - ty) * (1 - Math.pow(1 - u, 0.3333));
      }
      const ww = w * 0.93 * (1 + 0.04 * v);
      for (let c = 0; c <= NC; c++) {
        const uu = (c / NC) * 2 - 1;
        fpos.push(A.x + ux * out + sd[0] * ww * uu, y, A.z + uz * out + sd[1] * ww * uu);
        fuv.push(c / NC, v);
      }
    }
    for (let r = 0; r < NR; r++) {
      for (let c = 0; c < NC; c++) {
        const a = r * (NC + 1) + c, b = a + 1, d = a + NC + 1, e = d + 1;
        fidx.push(a, d, b, b, d, e);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fg.setIndex(fidx);
    const FSH = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
    const FFR = [
      'uniform float uTime;uniform float uW;uniform float uL;varying vec2 vUv;',
      'float h1(float n){return fract(sin(n*12.9898)*43758.5453);}',
      'float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h1(i.x+i.y*57.0),h1(i.x+1.0+i.y*57.0),f.x),mix(h1(i.x+(i.y+1.0)*57.0),h1(i.x+1.0+(i.y+1.0)*57.0),f.x),f.y);}',
      'void main(){float x=vUv.x*uW,y=vUv.y*uL;',
      'float s1=n2(vec2(x*.55,y*.045-uTime*1.1));float s2=n2(vec2(x*1.4+9.0,y*.09-uTime*1.7));float s3=n2(vec2(x*3.2+3.0,y*.2-uTime*2.6));',
      'float st=s1*.5+s2*.32+s3*.2;st=smoothstep(.28,.9,st);',
      'float ed=.1+.12*n2(vec2(y*.15,uTime*.3));float e=smoothstep(.0,ed,vUv.x)*smoothstep(1.0,1.0-ed,vUv.x);',
      'float top=smoothstep(.0,.04,vUv.y);float lip=smoothstep(.1,.0,vUv.y);float base=smoothstep(.72,1.0,vUv.y);',
      'float churn=n2(vec2(x*1.1,y*.5-uTime*3.0));',
      'float foam=clamp(st*.45+base*(.4+.3*churn)+lip*.3,0.0,1.0);',
      'vec3 deep=vec3(.5,.76,.88),lite=vec3(.96,.99,1.0);vec3 col=mix(deep,lite,foam);',
      'float a=(.8+.2*foam)*e*top;gl_FragColor=vec4(col,a*(.92-.18*(1.0-vUv.y)*0.0));}',
    ].join('\n');
    const mkFall = (sc, off) => {
      const m = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: { uTime: uniforms.uTime, uW: { value: w * 2 * sc }, uL: { value: Math.abs(ty - by) } },
        vertexShader: FSH,
        fragmentShader: FFR,
      });
      const o = new THREE.Mesh(fg, m);
      o.renderOrder = 2;
      o.frustumCulled = false;
      o.position.set(ux * off, 0, uz * off);
      group.add(o);
      return o;
    };
    mkFall(1, 0);
    mkFall(0.8, 1.0);
    /* espuma al pie */
    {
      const NS = 36, fx0 = B.x + ux * REACH * 0.9, fz0 = B.z + uz * REACH * 0.9;
      const fpp = [fx0, by - 0.2, fz0], fix = [], Rr = w * 1.5;
      for (let k = 0; k < NS; k++) {
        const an = (k / NS) * 6.2832;
        fpp.push(fx0 + Math.cos(an) * Rr * 1.15, by - 0.2, fz0 + Math.sin(an) * Rr * 0.9);
        fix.push(0, 1 + ((k + 1) % NS), 1 + k);
      }
      const fgg = new THREE.BufferGeometry();
      fgg.setAttribute('position', new THREE.Float32BufferAttribute(fpp, 3));
      fgg.setIndex(fix);
      const uvs = [0.5, 0.5];
      for (let k = 0; k < NS; k++) uvs.push(0, 0);
      fgg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      const foamShader = [
        'uniform float uTime;varying vec3 vP;',
        'float h1(float n){return fract(sin(n*12.9898)*43758.5453);}',
        'float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h1(i.x+i.y*57.0),h1(i.x+1.0+i.y*57.0),f.x),mix(h1(i.x+(i.y+1.0)*57.0),h1(i.x+1.0+(i.y+1.0)*57.0),f.x),f.y);}',
        'void main(){float d=length(vP.xz-vec2(' + fx0.toFixed(2) + ',' + fz0.toFixed(2) + '))/' + Rr.toFixed(2) + ';float n=n2(vP.xz*.35+vec2(uTime*.6,-uTime*.5));float a=(1.0-smoothstep(.15,1.1,d))*(.55+.6*n);gl_FragColor=vec4(vec3(.95,.99,1.0),clamp(a,0.0,.9));}',
      ].join('\n');
      const fmm = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: { uTime: uniforms.uTime, uR: { value: Rr } },
        vertexShader: 'varying vec3 vP;uniform float uR;void main(){vP=position-vec3(modelMatrix[3].xyz);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: foamShader,
      });
      const fo = new THREE.Mesh(fgg, fmm);
      fo.renderOrder = 3;
      fo.frustumCulled = false;
      group.add(fo);
    }
    /* laguito de montaña */
    const pd = STREAM.pond;
    {
      const NP = 56, pp = [pd.x, pd.h - 0.4, pd.z], ix = [];
      const rimR = [];
      const dA = Math.atan2(P[0].z - pd.z, P[0].x - pd.x);
      const La = Math.hypot(P[0].x - pd.x, P[0].z - pd.z);
      for (let k = 0; k < NP; k++) {
        const an = (k / NP) * 6.2832;
        let pr = pd.R * (1 + 0.16 * Math.sin(3 * an + pd.s) + 0.1 * Math.sin(5 * an + 2 * pd.s) + 0.05 * Math.sin(9 * an + pd.s * 3)) * 1.0;
        {
          let hit = false;
          const lim = pr * 1.012;
          for (let rr = lim * 0.3; rr <= lim; rr += 1.2) {
            if (heightAt(pd.x + Math.cos(an) * rr, pd.z + Math.sin(an) * rr) < pd.h - 9) {
              pr = Math.max(lim * 0.3, rr - 2);
              hit = true;
              break;
            }
          }
          if (!hit) pr = lim;
        }
        const cs = Math.cos(an - dA);
        if (cs > 0.25) pr = Math.min(pr, (La + 0.8) / cs);
        rimR.push([an, pr]);
        pp.push(pd.x + Math.cos(an) * pr, pd.h - 0.4, pd.z + Math.sin(an) * pr);
        ix.push(0, 1 + ((k + 1) % NP), 1 + k);
      }
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
      pg.setIndex(ix);
      pg.computeVertexNormals();
      const pm = new THREE.Mesh(pg, WMAT);
      pm.renderOrder = 1;
      pm.frustumCulled = false;
      group.add(pm);
      try {
        const cp = pp.slice(), cc = [0.02, 0.2, 0.4];
        for (let k = 1; k <= NP; k++) cp[k * 3 + 1] += 0.04;
        cp[1] += 0.04;
        for (let k = 0; k < NP; k++) cc.push(0.22, 0.68, 0.72);
        const cg = new THREE.BufferGeometry();
        cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
        cg.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
        cg.setIndex(ix);
        const cm = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, fog: true }));
        cm.renderOrder = 1;
        cm.frustumCulled = false;
        group.add(cm);
      } catch (e) { console.error(e); }
      try {
        /* borde de piedra del laguito y labio del aliviadero */
        const sb = new GeoBuilder(), rq2 = mulberry32(909);
        sb.jit = 0.16;
        const SC = [0x8d8678, 0x9a9384, 0x7a7568, 0xa39c8c, 0x6f6a5f];
        const dod = (r) => new THREE.DodecahedronGeometry(r, 0);
        const stone = (x, z, sz) => {
          const y = heightAt(x, z);
          sb.add(dod(sz), SC[(rq2() * 5) | 0], x, y - sz * 0.12, z, 1.5 + rq2() * 0.5, 0.62 + rq2() * 0.2, 1.1 + rq2() * 0.3, rq2() * 6.28, (rq2() - 0.5) * 0.25, (rq2() - 0.5) * 0.25);
        };
        for (let k = 0; k < rimR.length; k++) {
          const an = rimR[k][0], pr = rimR[k][1];
          if (Math.cos(an - dA) > 0.9) continue;
          for (let j = 0; j < 3; j++) {
            const a2 = an + (rq2() - 0.5) * 0.09, r2 = pr + 0.2 + rq2() * 1.2;
            stone(pd.x + Math.cos(a2) * r2, pd.z + Math.sin(a2) * r2, 0.8 + rq2() * 1.1);
          }
          if (k % 2 === 0) {
            const r2 = pr + 1.8 + rq2() * 1.5;
            stone(pd.x + Math.cos(an) * r2, pd.z + Math.sin(an) * r2, 0.5 + rq2() * 0.6);
          }
        }
        const ux2 = Math.cos(dA), uz2 = Math.sin(dA), px2 = -uz2, pz2 = ux2, aw = P[0].w;
        for (let sdd = -1; sdd <= 1; sdd += 2) {
          for (let t = -3; t <= 3; t += 1.3) {
            for (let j = 0; j < 2; j++) {
              const e = aw * (0.96 + rq2() * 0.18) + j * 1.6;
              const xx = P[0].x + ux2 * t + px2 * sdd * e, zz = P[0].z + uz2 * t + pz2 * sdd * e;
              const yy = heightAt(xx, zz) - (t > 4 ? (0.6 * (t - 4)) / 2 : 0);
              const sz = 1.1 + rq2() * 1.3;
              sb.add(dod(sz), SC[(rq2() * 5) | 0], xx, yy - sz * 0.12, zz, 1.5 + rq2() * 0.5, 0.62 + rq2() * 0.2, 1.1 + rq2() * 0.3, rq2() * 6.28, (rq2() - 0.5) * 0.25, (rq2() - 0.5) * 0.25);
            }
          }
        }
        const sm2 = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x222222, shininess: 14 });
        const smesh = new THREE.Mesh(sb.build(), sm2);
        smesh.frustumCulled = false;
        smesh.renderOrder = 2;
        group.add(smesh);
      } catch (e) { console.error(e); }
      try {
        /* orilla del laguito: rocas, juncos y nenúfares */
        const bb = new GeoBuilder(), rq = mulberry32(4242);
        bb.jit = 0.18;
        const cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n);
        const cone = (r, h, n) => new THREE.ConeGeometry(r, h, n);
        for (let k = 0; k < 70; k++) {
          const an = rq() * 6.2832;
          const pr = pd.R * (1 + 0.16 * Math.sin(3 * an + pd.s) + 0.1 * Math.sin(5 * an + 2 * pd.s) + 0.05 * Math.sin(9 * an + pd.s * 3));
          const ddx2 = Math.cos(an), ddz2 = Math.sin(an);
          if (Math.cos(an - Math.atan2(P[1].z - pd.z, P[1].x - pd.x)) > 0.88) continue;
          const rr = pr * (0.97 + rq() * 0.14), x = pd.x + ddx2 * rr, z = pd.z + ddz2 * rr;
          const hh0 = heightAt(x, z);
          if (k % 3 === 0) {
            const sz = 0.9 + rq() * 1.5;
            bb.add(new THREE.DodecahedronGeometry(sz, 0), rq() < 0.5 ? 0x7d786b : 0x8f897d, x, hh0 + 0.2, z, 1.2, 0.7, 1, rq() * 3);
          } else {
            for (let i = 0; i < 5; i++) {
              const hh = 2.2 + rq() * 2.2;
              bb.add(cone(0.09, hh, 4), i % 2 ? 0x5f8a3a : 0x7a9a44, x + (rq() - 0.5) * 1.6, hh0 + hh / 2, z + (rq() - 0.5) * 1.6, 1, 1, 1, 0, (rq() - 0.5) * 0.25, (rq() - 0.5) * 0.25);
            }
          }
        }
        for (let k = 0; k < 26; k++) {
          const an = rq() * 6.2832, d = rq() * pd.R * 0.85;
          const x = pd.x + Math.cos(an) * d, z = pd.z + Math.sin(an) * d;
          bb.add(cyl(1, 1, 0.05, 10), 0x3f8a3a, x, pd.h - 0.28, z, 0.8 + rq() * 0.7, 1, 0.8 + rq() * 0.7);
          if (rq() < 0.35) bb.add(cone(0.22, 0.35, 5), 0xffc0ee, x, pd.h - 0.1, z);
        }
        const dm = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x111111, shininess: 10 });
        const dmesh = new THREE.Mesh(bb.build(), dm);
        dmesh.frustumCulled = false;
        dmesh.renderOrder = 2;
        group.add(dmesh);
      } catch (e) { console.error(e); }
    }
    /* bruma de la cascada */
    const mistTex = makeRadialTexture(0.9);
    const mist = [];
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, color: 0xeaf6ff, transparent: true, opacity: 0.1, depthWrite: false, fog: true }));
      const k = i / 14, kk = ((i * 5) % 14) / 14;
      sp.position.set(B.x + ux * (6 + kk * 10) + (k - 0.5) * sd[0] * w * 2.2, B.bed + 6 + (i % 4) * 6, B.z + uz * (6 + kk * 10) + (k - 0.5) * sd[1] * w * 2.2);
      sp.scale.set(26 + kk * 22, 20 + kk * 14, 1);
      sp.userData = { y: sp.position.y, ph: i * 1.7 };
      group.add(sp);
      mist.push(sp);
    }
    try {
      /* humo, espuma y salpicaduras al pie de la cascada */
      const cx0 = B.x + ux * 4.5, cz0 = B.z + uz * 4.5, hw = w * 0.85, rr = mulberry32(6061);
      const base = { x: cx0, z: cz0 };
      const fog = [];
      for (let i = 0; i < 48; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, color: 0xf2faff, transparent: true, opacity: 0, depthWrite: false, fog: true }));
        sp.renderOrder = 6;
        sp.frustumCulled = false;
        group.add(sp);
        fog.push({ sp, ph: rr(), lat: (rr() * 2 - 1) * hw, sp2: 0.07 + rr() * 0.06, out: 2 + rr() * 9, sz: 16 + rr() * 22, rise: 16 + rr() * 16 });
      }
      const rings = [];
      const rg = new THREE.PlaneGeometry(2, 2);
      rg.rotateX(-Math.PI / 2);
      for (let i = 0; i < 28; i++) {
        const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: mistTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: true }));
        m.renderOrder = 4;
        m.frustumCulled = false;
        group.add(m);
        rings.push({ m, ph: rr(), lat: (rr() * 2 - 1) * hw * 1.1, out: -2 + rr() * 12, sp2: 0.18 + rr() * 0.12, sz: 10 + rr() * 14 });
      }
      const NSP = 520, spos = new Float32Array(NSP * 3), sdata = new Float32Array(NSP * 4);
      for (let i = 0; i < NSP; i++) {
        sdata[i * 4] = rr() * 2 - 1;
        sdata[i * 4 + 1] = rr();
        sdata[i * 4 + 2] = rr();
        sdata[i * 4 + 3] = rr() * 1.4;
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(spos, 3));
      sg.setAttribute('aS', new THREE.BufferAttribute(sdata, 4));
      const sprayUniforms = {
        uTime: uniforms.uTime,
        uPx: { value: 600 },
        uC: { value: new THREE.Vector3(cx0, 0.4, cz0) },
        uD: { value: new THREE.Vector3(ux, 0, uz) },
        uSd: { value: new THREE.Vector3(sd[0], 0, sd[1]) },
        uW: { value: hw },
      };
      const particleMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms: sprayUniforms,
        vertexShader: 'attribute vec4 aS;uniform float uTime;uniform float uPx;uniform vec3 uC;uniform vec3 uD;uniform vec3 uSd;uniform float uW;varying float vA;void main(){float per=1.5+aS.w;float t=fract(uTime/per+aS.y);vec3 p=uC+uSd*aS.x*uW+uD*(aS.z*12.0*t-1.0);p.y+=(14.0+22.0*aS.z)*t*(1.0-t)+.3;vec4 mv=viewMatrix*vec4(p,1.0);gl_Position=projectionMatrix*mv;gl_PointSize=clamp((.7+1.1*aS.z)*uPx/-mv.z,1.5,9.0);vA=smoothstep(.0,.08,t)*(1.0-t*t);}',
        fragmentShader: 'varying float vA;void main(){vec2 c=gl_PointCoord-.5;float d=length(c);if(d>.5)discard;gl_FragColor=vec4(vec3(.95,.98,1.0),smoothstep(.5,.1,d)*vA*.85);}',
      });
      const pts = new THREE.Points(sg, particleMat);
      pts.frustumCulled = false;
      pts.renderOrder = 7;
      group.add(pts);
      this.stream = { mist, fog, rings, spray: pts, sprayUniforms, base, ux, uz, sx: sd[0], sz: sd[1] };
    } catch (e) {
      console.error(e);
      this.stream = { mist, fog: null, rings: null, spray: null, base: null };
    }
  }

  // Animación de la cascada (updateStreamFX del documento original).
  updateStreamFX(t, camera, renderer) {
    const S = this.stream;
    if (!S) return;
    const cam = camera ? camera.position : null;
    if (S.fog && S.base && cam) {
      const dv = Math.hypot(cam.x - S.base.x, cam.z - S.base.z), vis = dv < 4200;
      for (const f of S.fog) {
        f.sp.visible = vis;
        if (!vis) continue;
        const a = (t * f.sp2 + f.ph) % 1;
        f.sp.position.set(S.base.x + S.ux * (f.out + a * 14) + S.sx * f.lat, 1 + a * f.rise, S.base.z + S.uz * (f.out + a * 14) + S.sz * f.lat);
        const k = f.sz * (0.5 + a * 1.3);
        f.sp.scale.set(k, k * 0.8, 1);
        f.sp.material.opacity = 0.34 * Math.sin(Math.PI * Math.min(1, a * 1.05)) * (1 - a * 0.4);
      }
      for (const r of S.rings) {
        r.m.visible = vis;
        if (!vis) continue;
        const a = (t * r.sp2 + r.ph) % 1;
        r.m.position.set(S.base.x + S.ux * r.out + S.sx * r.lat, 0.22, S.base.z + S.uz * r.out + S.sz * r.lat);
        const k = r.sz * (0.4 + a * 1.4);
        r.m.scale.set(k, 1, k);
        r.m.material.opacity = 0.5 * Math.sin(Math.PI * a);
      }
      if (S.spray) {
        S.spray.visible = vis;
        if (renderer && renderer.domElement) S.sprayUniforms.uPx.value = (renderer.domElement.height || 600) * 0.9;
      }
    }
    if (S.mist) {
      S.mist.forEach((sp) => {
        sp.position.y = sp.userData.y + Math.sin(t * 0.9 + sp.userData.ph) * 0.9;
        sp.material.opacity = 0.08 + 0.03 * Math.sin(t * 1.3 + sp.userData.ph);
      });
    }
  }

  // Torres y muros de un mapa importado: se dibujan con la misma paleta de
  // piedra del resto del juego y su colisión vive en el mundo compartido.
  buildStructures() {
    const list = this.worldData.structures || [];
    if (!list.length) return;
    const stone = new THREE.MeshLambertMaterial({ color: 0x9a917f, flatShading: true });
    const dark = new THREE.MeshLambertMaterial({ color: 0x6f6659, flatShading: true });
    for (const c of list) {
      const h = c.h || 10;
      const y = this.heightAt(c.x, c.z);
      let mesh;
      if (c.t === 'cyl') {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry((c.r || 5) * 0.78, c.r || 5, h, 8), stone);
      } else {
        mesh = new THREE.Mesh(new THREE.BoxGeometry((c.hx || 4) * 2, h, (c.hz || 4) * 2), stone);
        mesh.rotation.y = c.rot || 0;
      }
      mesh.position.set(c.x, y + h / 2 - 1, c.z);
      this.group.add(mesh);
      if (c.t === 'cyl') {
        const cap = new THREE.Mesh(new THREE.ConeGeometry((c.r || 5) * 1.15, h * 0.28, 8), dark);
        cap.position.set(c.x, y + h + h * 0.14 - 1, c.z);
        this.group.add(cap);
      }
    }
  }

  buildWater() {
    const geometry = new THREE.PlaneGeometry(this.size * 1.5, this.size * 1.5, 70, 70);
    geometry.rotateX(-Math.PI / 2);
    this.waterMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(0x1b4f66) },
        uShallow: { value: new THREE.Color(0x53c7d6) },
        uFog: { value: new THREE.Color(0xcfe7f2) },
        uFogNear: { value: 650 },
        uFogFar: { value: 1850 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying float vWave;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vec3 p = position;
          float w = sin(p.x * 0.055 + uTime * 1.1) * 0.24 + sin(p.z * 0.043 - uTime * 0.8) * 0.19;
          p.y += w;
          vWave = w;
          vUv = uv;
          vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      // La niebla se aplica a mano: el agua no la hereda y sin ella el mar corta
      // el horizonte con una banda de rayas.
      fragmentShader: /* glsl */ `
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uFog;
        uniform float uFogNear;
        uniform float uFogFar;
        varying float vWave;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          float t = smoothstep(-0.3, 0.32, vWave);
          vec3 color = mix(uDeep, uShallow, t);
          float sparkle = smoothstep(0.22, 0.38, vWave) * 0.35;
          color += sparkle;
          float fog = smoothstep(uFogNear, uFogFar, distance(vWorld, cameraPosition));
          color = mix(color, uFog, fog);
          gl_FragColor = vec4(color, mix(0.84, 0.97, fog));
        }
      `,
    });
    this.water = new THREE.Mesh(geometry, this.waterMaterial);
    this.water.position.y = WATER_SURFACE;
    this.group.add(this.water);
  }

  buildSky() {
    const geometry = new THREE.SphereGeometry(this.size * 1.35, 32, 20);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x5c9fdd) },
        uBottom: { value: new THREE.Color(0xd8ecf4) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uBottom;
        varying vec3 vPos;
        void main() {
          float h = normalize(vPos).y;
          vec3 color = mix(uBottom, uTop, smoothstep(-0.02, 0.65, h));
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(geometry, material);
    this.group.add(this.sky);

    // El mapa importado usa el cielo, el sol y el hemisférico del documento
    // original a las 10:00 (setHour(10) con SUN.d), no la luz del mapa propio.
    // Así la ciudad y la cascada se ven como al importarlas.
    this.importedLook = (this.worldData.estructuras?.desc?.landmarks || []).some((l) => l.id === 'ciudad');
    if (this.importedLook) {
      material.uniforms.uTop.value.set(0x3b75c1);
      material.uniforms.uBottom.value.set(0xafcce3);
      this.hemi = new THREE.HemisphereLight(0xb8d4f2, 0x616f3f, 0.385);
      this.sun = new THREE.DirectionalLight(0xfff5e4, 1.485);
      this.sunDir = new THREE.Vector3(-0.1039, 0.8059, 0.5829);
    } else {
      this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x51603c, 1.25);
      this.sun = new THREE.DirectionalLight(0xfff2d2, 1.9);
      this.sun.position.set(520, 760, 340);
      this.sun.target.position.set(0, 0, 0);
    }
    this.group.add(this.hemi);
    this.group.add(this.sun);
    this.group.add(this.sun.target);
  }

  buildProps() {
    if (!this.props || this.propMeshes) return;
    const groups = new Map();
    for (const prop of this.props) {
      if (!groups.has(prop.type)) groups.set(prop.type, []);
      groups.get(prop.type).push(prop);
    }
    this.propMeshes = [];
    for (const [type, list] of groups) {
      const geometry = propGeometry(type);
      const mesh = new THREE.InstancedMesh(geometry, propMaterial, list.length);
      const matrix = new THREE.Matrix4();
      const quat = new THREE.Quaternion();
      const euler = new THREE.Euler();
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        euler.set(0, p.rot, 0);
        quat.setFromEuler(euler);
        matrix.compose(new THREE.Vector3(p.x, p.y, p.z), quat, new THREE.Vector3(p.s, p.s, p.s));
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.userData.shared = true;
      this.group.add(mesh);
      this.propMeshes.push(mesh);
    }

    // Brasas de los braseros y del volcán.
    const glowMat = new THREE.SpriteMaterial({
      color: 0xffb04a,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.glowMaterial = glowMat;
    const glowTexture = makeGlowTexture();
    glowMat.map = glowTexture;
    for (const p of this.props || []) {
      if (p.type === 'brazier') {
        const sprite = new THREE.Sprite(glowMat);
        sprite.position.set(p.x, p.y + p.s * 1.5, p.z);
        sprite.scale.setScalar(p.s * 3.2);
        this.group.add(sprite);
      }
    }
  }

  // Se llama cuando llega la lista real de props del servidor/mundo compartido.
  setProps(props, landmarks) {
    this.props = props;
    this.landmarks = landmarks || [];
    this.buildProps();
  }

  buildPickups() {
    this.pickups = new PickupView(this);
    this.group.add(this.pickups.group);
  }

  buildStorm() {
    const wallGeometry = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true);
    this.stormMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      // Muro de tormenta: cortina oscura de nubes violáceas con remolinos y
      // rayos claros a escala métrica, para que tenga detalle tanto de lejos
      // como cuando se acerca. Antes el patrón iba en UV (se estiraba con el
      // radio de la tormenta) y el color claro sobre el cielo lo volvía una
      // gasa lavanda plana de cerca. Solo se desvanece a menos de 7 m, cuando
      // la cámara ya está pegada o cruzando el muro.
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          float h = vUv.y;
          float wx = vWorld.x;
          float wz = vWorld.z;
          float t = uTime;
          float dist = distance(vWorld, cameraPosition);
          // De cerca manda el patrón en metros (remolinos y bolsas de nubes de
          // ~10–25 m); de lejos se cambia a un patrón estable en UV para que
          // no parpadee en el horizonte.
          float detail = 1.0 - smoothstep(900.0, 3600.0, dist);
          float swirlFar = 0.5 + 0.25 * sin(h * 19.0 - t * 1.5 + sin(vUv.x * 26.0 + t * 0.35) * 2.1);
          float swirlNear = sin(wx * 0.075 + wz * 0.06 + h * 21.0 + t * 0.8)
                          + sin(wz * 0.12 - wx * 0.095 - h * 33.0 - t * 1.15)
                          + sin((wx + wz) * 0.17 + h * 48.0 + t * 0.55);
          swirlNear = swirlNear / 3.0 * 0.5 + 0.5;
          float swirl = mix(swirlFar, swirlNear, detail);
          float band = 0.5 + 0.5 * sin(h * 44.0 - t * 1.7 + sin((wx - wz) * 0.05 + t * 0.5) * 2.0);
          float streak = smoothstep(0.55, 0.86, swirl) * (0.35 + 0.65 * band);
          // Chispas de rayo en vertical, finas y onduladas.
          float bolt = pow(max(0.0, sin(wx * 0.085 + wz * 0.065 + sin(h * 15.0 + t * 1.1) * 2.4 + t * 1.25)), 8.0);
          bolt *= detail * (0.45 + 0.55 * band);
          float crown = smoothstep(0.6, 1.0, h);
          float edge = smoothstep(0.0, 0.06, h) * smoothstep(1.0, 0.92, h);
          vec3 dark = vec3(0.07, 0.025, 0.17);
          vec3 mid = vec3(0.25, 0.085, 0.48);
          vec3 glow = vec3(0.68, 0.46, 1.0);
          vec3 color = mix(dark, mid, 0.28 + swirl * 0.5 + band * 0.14);
          color += glow * (streak * 0.55 + bolt * 0.95 + crown * 0.14);
          float near = smoothstep(1.5, 7.0, dist);
          float far = 1.0 - smoothstep(5200.0, 9000.0, dist);
          float alpha = (0.7 + streak * 0.18 + bolt * 0.08) * edge * near * far;
          gl_FragColor = vec4(color, alpha);
        }
      `,
    });
    this.stormWall = new THREE.Mesh(wallGeometry, this.stormMaterial);
    this.stormWall.position.y = 95;
    this.stormWall.scale.set(1750, 230, 1750);
    this.stormWall.renderOrder = 2;
    this.group.add(this.stormWall);

    const ringGeo = new THREE.RingGeometry(0.994, 1.0, 160);
    ringGeo.rotateX(-Math.PI / 2);
    this.stormRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xc48bff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.stormRing.position.y = 2.5;
    this.group.add(this.stormRing);

    const nextGeo = new THREE.RingGeometry(0.995, 1.0, 160);
    nextGeo.rotateX(-Math.PI / 2);
    this.nextRing = new THREE.Mesh(
      nextGeo,
      new THREE.MeshBasicMaterial({
        color: 0x8fe8ff,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.nextRing.position.y = 3;
    this.group.add(this.nextRing);
  }

  setStorm(storm) {
    if (!storm) return;
    this.stormTarget.cx = storm.cx;
    this.stormTarget.cz = storm.cz;
    this.stormTarget.r = storm.r;
    this.stormTarget.next = storm.next;
  }

  // La niebla del juego crece con el mapa; el agua es un ShaderMaterial y no la
  // hereda, así que se le pasa a mano para que el mar se funda con el horizonte.
  setFog(fog) {
    if (!fog || !this.waterMaterial) return;
    this.waterMaterial.uniforms.uFog.value.copy(fog.color);
    this.waterMaterial.uniforms.uFogNear.value = fog.near;
    this.waterMaterial.uniforms.uFogFar.value = fog.far;
  }

  buildMinimap() {
    const size = 150;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(size, size);
    const step = this.size / size;
    const lin2s = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const x = -this.size / 2 + (px + 0.5) * step;
        const z = -this.size / 2 + (py + 0.5) * step;
        const sample = this.sampleAt(x, z);
        // Con color exacto del mapa importado se pinta ese color, pasado a sRGB.
        const base = sample.color
          ? [lin2s(sample.color[0]) * 255, lin2s(sample.color[1]) * 255, lin2s(sample.color[2]) * 255]
          : MINIMAP_COLORS[sample.biome] || MINIMAP_COLORS.grass;
        const shade = sample.color ? 1 : 1 - Math.min(0.32, Math.max(0, sample.height) / 120);
        const noise = sample.color ? 0 : (Math.sin(x * 0.31 + z * 0.17) + Math.sin(x * 0.07 - z * 0.09)) * 3;
        const idx = (py * size + px) * 4;
        image.data[idx] = Math.max(0, Math.min(255, base[0] * shade + noise));
        image.data[idx + 1] = Math.max(0, Math.min(255, base[1] * shade + noise));
        image.data[idx + 2] = Math.max(0, Math.min(255, base[2] * shade + noise));
        image.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  update(dt, time, camera = null, renderer = null) {
    if (this.importedLook && camera) {
      // El sol sigue a la cámara con la dirección fija del documento original.
      this.sun.target.position.copy(camera.position);
      this.sun.position.copy(camera.position).addScaledVector(this.sunDir, 2400);
    }
    if (this.magicFX && camera) {
      for (const o of this.magicFX) {
        const d = Math.hypot(camera.position.x - o.group.position.x, camera.position.z - o.group.position.z);
        o.group.visible = d < 2600;
        if (!o.group.visible) continue;
        for (const m of o.group.children) m.material.opacity = 0.5 + 0.2 * Math.sin(time * 1.5 + m.userData.ph);
      }
    }
    if (this.streamUniforms) {
      this.streamUniforms.uTime.value = time;
      this.updateStreamFX(time, camera, renderer);
    }
    if (this.propBlocks.length && camera) {
      // La vegetación solo se dibuja en los bloques cercanos a la cámara, como
      // el LOD de props del documento original.
      const cx = camera.position.x;
      const cz = camera.position.z;
      for (const b of this.propBlocks) {
        const dx = b.x - cx;
        const dz = b.z - cz;
        b.group.visible = dx * dx + dz * dz < 950 * 950;
      }
    }
    if (this.waterMaterial) this.waterMaterial.uniforms.uTime.value = time;
    if (this.stormMaterial) this.stormMaterial.uniforms.uTime.value = time;
    // La cúpula sigue a la cámara: si se queda centrada en el mapa, al caminar
    // hacia el borde su cara lejana cae fuera del plano lejano y aparece un
    // agujero negro en el cielo.
    if (camera && this.sky) this.sky.position.copy(camera.position);
    if (this.pickups) this.pickups.update(time, camera);
    const t = Math.min(1, dt * 3.2);
    this.storm.cx += (this.stormTarget.cx - this.storm.cx) * t;
    this.storm.cz += (this.stormTarget.cz - this.storm.cz) * t;
    this.storm.r += (this.stormTarget.r - this.storm.r) * t;
    this.stormWall.position.x = this.storm.cx;
    this.stormWall.position.z = this.storm.cz;
    this.stormWall.scale.x = this.storm.r;
    this.stormWall.scale.z = this.storm.r;
    this.stormRing.position.x = this.storm.cx;
    this.stormRing.position.z = this.storm.cz;
    this.stormRing.scale.set(this.storm.r, 1, this.storm.r);
    if (this.stormTarget.next) {
      this.nextRing.visible = true;
      this.nextRing.position.x = this.stormTarget.next.x;
      this.nextRing.position.z = this.stormTarget.next.z;
      this.nextRing.scale.set(this.stormTarget.next.r, 1, this.stormTarget.next.r);
    } else {
      this.nextRing.visible = false;
    }
    if (this.pickups) {
      this.pickups.group.visible = true;
    }
  }

  dispose() {
    if (this.pickups) this.pickups.dispose();
    this.group.traverse((object) => {
      if (object.userData.shared) return;
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        for (const m of mats) {
          if (m === propMaterial) continue;
          m.dispose();
        }
      }
    });
    if (this.glowMaterial && this.glowMaterial !== propMaterial) this.glowMaterial.dispose();
  }
}

// -------------------------------------------------------------------- botín

const PICKUP_MAX = 220;
const RARITY_SCALE = { common: 0.82, uncommon: 0.9, rare: 1.0, epic: 1.08, legendary: 1.2 };

// Símbolos dibujados en lienzo: uno por elemento y otro para los cristales de
// vida. Se dibujan en blanco con un contorno oscuro para que se lean sobre
// cualquier color de cristal.
const GLYPH_KEYS = ['fire', 'water', 'wind', 'earth', 'lightning', 'ice', 'nature', 'dark', 'heal'];
const glyphTextureCache = new Map();

function glyphTexture(key) {
  if (glyphTextureCache.has(key)) return glyphTextureCache.get(key);
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.translate(size / 2, size / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const trace = () => {
    ctx.beginPath();
    switch (key) {
      case 'water':
        // Gota: punta arriba y base redonda.
        ctx.moveTo(0, -46);
        ctx.bezierCurveTo(24, -10, 36, 6, 36, 20);
        ctx.arc(0, 20, 36, 0, Math.PI);
        ctx.bezierCurveTo(-36, 6, -24, -10, 0, -46);
        break;
      case 'wind': {
        // Espiral: la silueta de un remolino.
        for (let i = 0; i <= 26; i++) {
          const t = i / 26;
          const angle = -1.9 + t * 5.2;
          const radius = 5 + t * 33;
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius * 0.86;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        break;
      }
      case 'lightning':
        // Rayo en zigzag.
        ctx.moveTo(6, -46);
        ctx.lineTo(-18, -2);
        ctx.lineTo(2, -2);
        ctx.lineTo(-8, 46);
        ctx.lineTo(24, 4);
        ctx.lineTo(4, 4);
        ctx.lineTo(18, -46);
        ctx.closePath();
        break;
      case 'ice':
        // Copo de seis brazos.
        for (let i = 0; i < 6; i++) {
          const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
          const x = Math.cos(angle) * 42;
          const y = Math.sin(angle) * 42;
          ctx.moveTo(0, 0);
          ctx.lineTo(x, y);
          ctx.moveTo(x * 0.55 + Math.cos(angle + 0.9) * 12, y * 0.55 + Math.sin(angle + 0.9) * 12);
          ctx.lineTo(x * 0.55, y * 0.55);
          ctx.lineTo(x * 0.55 + Math.cos(angle - 0.9) * 12, y * 0.55 + Math.sin(angle - 0.9) * 12);
        }
        break;
      case 'nature':
        // Hoja con nervio central.
        ctx.moveTo(0, -44);
        ctx.bezierCurveTo(40, -20, 34, 22, 0, 44);
        ctx.bezierCurveTo(-34, 22, -40, -20, 0, -44);
        ctx.closePath();
        break;
      case 'dark':
        // Luna menguante.
        ctx.arc(0, 0, 40, Math.PI * 0.45, Math.PI * 1.55);
        ctx.bezierCurveTo(-6, 22, -6, -22, 17, -36);
        ctx.closePath();
        break;
      case 'earth':
        // Montaña de dos picos.
        ctx.moveTo(-40, 28);
        ctx.lineTo(-8, -20);
        ctx.lineTo(2, -2);
        ctx.lineTo(14, -34);
        ctx.lineTo(40, 28);
        ctx.closePath();
        break;
      case 'heal':
        // Cruz de vida.
        ctx.moveTo(-10, -34);
        ctx.lineTo(10, -34);
        ctx.lineTo(10, -10);
        ctx.lineTo(34, -10);
        ctx.lineTo(34, 10);
        ctx.lineTo(10, 10);
        ctx.lineTo(10, 34);
        ctx.lineTo(-10, 34);
        ctx.lineTo(-10, 10);
        ctx.lineTo(-34, 10);
        ctx.lineTo(-34, -10);
        ctx.lineTo(-10, -10);
        ctx.closePath();
        break;
      default:
        // Llama con la punta curvada.
        ctx.moveTo(0, -46);
        ctx.bezierCurveTo(22, -14, 34, 8, 16, 30);
        ctx.bezierCurveTo(6, 43, -14, 42, -22, 27);
        ctx.bezierCurveTo(-34, 6, -12, -10, -5, -25);
        ctx.bezierCurveTo(0, -14, 6, -12, 10, -22);
        ctx.bezierCurveTo(13, -30, 6, -38, 0, -46);
        break;
    }
  };

  ctx.shadowColor = 'rgba(255,255,255,0.7)';
  ctx.shadowBlur = 10;
  trace();
  if (key === 'wind' || key === 'ice') {
    // La espiral y el copo son solo trazo: contorno ancho y línea blanca encima.
    ctx.strokeStyle = 'rgba(9,14,28,0.72)';
    ctx.lineWidth = 13;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(9,14,28,0.72)';
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  glyphTextureCache.set(key, texture);
  return texture;
}

export class PickupView {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.items = new Map();
    this.dummy = new THREE.Object3D();
    const geometry = new THREE.OctahedronGeometry(0.8, 0);

    // El cristal es translúcido para que el símbolo se vea dentro.
    this.core = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        toneMapped: false,
      }),
      PICKUP_MAX
    );
    this.core.count = 0;
    this.core.frustumCulled = false;
    this.core.renderOrder = 1;
    this.group.add(this.core);

    this.halo = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      PICKUP_MAX
    );
    this.halo.count = 0;
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 0;
    this.group.add(this.halo);

    // Glifos: un plano por elemento que siempre mira a la cámara, así el
    // símbolo se lee desde cualquier ángulo.
    this.glyphs = new Map();
    const glyphGeometry = new THREE.PlaneGeometry(1.5, 1.5);
    for (const key of GLYPH_KEYS) {
      const mesh = new THREE.InstancedMesh(
        glyphGeometry,
        new THREE.MeshBasicMaterial({
          map: glyphTexture(key),
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
        PICKUP_MAX
      );
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.glyphs.set(key, mesh);
      this.group.add(mesh);
    }
    this.order = [];
  }

  setAll(list) {
    this.items.clear();
    for (const p of list) this.items.set(p.id, { ...p });
    this.rebuild();
  }

  add(p) {
    if (this.items.size >= PICKUP_MAX) return;
    this.items.set(p.id, { ...p });
    this.rebuild();
  }

  remove(id) {
    if (this.items.delete(id)) this.rebuild();
  }

  rebuild() {
    this.order = [...this.items.values()];
    const count = Math.min(this.order.length, PICKUP_MAX);
    this.core.count = count;
    this.halo.count = count;
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = this.order[i];
      if (p.kind === 'heal') color.setHex(0x7bffcf);
      else color.setHex((ELEMENTS[p.element] || ELEMENTS.fire).color);
      this.core.setColorAt(i, color);
      if (p.kind === 'heal') color.setHex(0x9dffe4);
      else color.setHex((RARITIES[p.rarity] || RARITIES.common).color);
      this.halo.setColorAt(i, color);
    }
    if (this.core.instanceColor) this.core.instanceColor.needsUpdate = true;
    if (this.halo.instanceColor) this.halo.instanceColor.needsUpdate = true;
    for (const p of this.order) {
      if (p.y == null) p.y = this.world.heightAt(p.x, p.z);
    }
    this.update(0);
  }

  update(time, camera = null) {
    if (!this.order) return;
    const count = this.core.count;
    const seen = Object.fromEntries(GLYPH_KEYS.map((key) => [key, 0]));
    for (const mesh of this.glyphs.values()) mesh.count = 0;
    const view = camera ? camera.quaternion : null;
    for (let i = 0; i < count; i++) {
      const p = this.order[i];
      const scale = p.kind === 'heal' ? 0.8 : RARITY_SCALE[p.rarity] || 0.9;
      const y = (p.y || 0) + 1.55 + Math.sin(time * 2 + i * 1.7) * 0.16;
      this.dummy.position.set(p.x, y, p.z);
      this.dummy.rotation.set(0.2, time * 1.1 + i * 0.8, 0);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      this.core.setMatrixAt(i, this.dummy.matrix);
      this.dummy.scale.setScalar(scale * (1.75 + Math.sin(time * 3 + i) * 0.12));
      this.dummy.rotation.y = -time * 0.6 + i;
      this.dummy.updateMatrix();
      this.halo.setMatrixAt(i, this.dummy.matrix);

      const key = p.kind === 'heal' ? 'heal' : ELEMENTS[p.element] ? p.element : 'fire';
      const glyph = this.glyphs.get(key);
      if (glyph && seen[key] < PICKUP_MAX) {
        const index = seen[key]++;
        glyph.count = index + 1;
        this.dummy.position.set(p.x, y, p.z);
        if (view) this.dummy.quaternion.copy(view);
        else this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(scale * 1.02);
        this.dummy.updateMatrix();
        glyph.setMatrixAt(index, this.dummy.matrix);
      }
    }
    this.core.instanceMatrix.needsUpdate = true;
    this.halo.instanceMatrix.needsUpdate = true;
    for (const mesh of this.glyphs.values()) {
      if (mesh.count > 0) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.core.geometry.dispose();
    this.core.material.dispose();
    this.halo.material.dispose();
    for (const mesh of this.glyphs.values()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.glyphs.clear();
  }
}

let glowTextureCache = null;
export function makeGlowTexture() {
  if (glowTextureCache) return glowTextureCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.82)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  glowTextureCache = texture;
  return glowTextureCache;
}
