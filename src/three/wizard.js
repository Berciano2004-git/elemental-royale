// Mago del jugador: modelo con esqueleto y animaciones (public/models/mago.glb)
// más los gorros y bastones procedurales, que se cuelgan de sus huesos.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createGripFist } from './fist.js';

const MODEL_URL = `${import.meta.env.BASE_URL}models/mago.glb`;
// El modelo mide 4,5 unidades: con esta escala el mago queda en 2,2 u de alto,
// más o menos la cuarta parte de un árbol del mapa (6–11 u).
export const MODEL_SCALE = 0.49;
const HAT_SCALE = 0.35;
// La cabeza mide 0,36 de radio en las unidades de los gorros. Cada pieza baja
// su escala para apoyar el borde en el cráneo en vez de flotar: las capuchas
// necesitan algo más de holgura por el pelo, los sombreros de copa algo menos.
const HAT_FIT = {
  pointy: 0.8,
  wide: 0.84,
  horns: 0.88,
  leaves: 0.92,
  dark: 0.92,
  crystal: 0.88,
  crown: 0.87,
  viking: 0.88,
  laurel: 0.9,
  top: 0.85,
  earflap: 0.92,
  fur: 0.92,
};
const hatFit = (hat) => HAT_FIT[hat] ?? 0.86;

// En la hechicera no hay medidas por pieza: se mide la melena, se mide la
// abertura del gorro y se apoya uno sobre otro. Cualquier gorro nuevo entra por
// el mismo camino y queda asentado sin ajustarlo a ojo.
// Los gorros que cubren la coronilla bajan hasta la franja del flequillo (así
// asoman solo unos dedos de pelo); los abiertos (diadema, corona, laurel) se
// apoyan sobre el pelo de la frente. La abertura se iguala al ancho de la
// melena A ESA ALTURA, no al ancho máximo de toda la melena: antes los gorros
// quedaban más anchos que la cabeza y se veía un rodillo de pelo debajo.
const HAT_GRIP_Y = 0.235; // altura de la frente (gorros abiertos)
const HAT_GRIP_COVERED = 0.19; // altura del borde del flequillo (gorros que cubren)
const HAT_CLEARANCE = 1.03; // holgura de la abertura sobre la melena

// Contorno de la melena a una altura dada: medio ancho (x) y fondo de frente y
// nuca. Se mide sobre la malla real, así que un cambio de pelo lo sigue.
function hairBoundsAt(hair, y, band = 0.016) {
  let rx = 0;
  let front = 0;
  let back = 0;
  let found = 0;
  hair.traverse((object) => {
    if (!object.isMesh) return;
    const position = object.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - y) > band) continue;
      rx = Math.max(rx, Math.abs(position.getX(i)));
      const z = position.getZ(i);
      if (z >= 0) front = Math.max(front, z);
      else back = Math.max(back, -z);
      found++;
    }
  });
  return found ? { rx, front, back } : null;
}

// Abertura del gorro: radio menor de la cinta, la franja que rodea la cabeza
// (en unidades del gorro). Se descartan los remates interiores y las tapas.
function hatOpening(hatGroup) {
  const radii = [];
  hatGroup.traverse((object) => {
    if (!object.isMesh) return;
    const position = object.geometry.getAttribute('position');
    const e = object.matrix.elements;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const px = e[0] * x + e[4] * y + e[8] * z + e[12];
      const py = e[1] * x + e[5] * y + e[9] * z + e[13];
      const pz = e[2] * x + e[6] * y + e[10] * z + e[14];
      const radius = Math.hypot(px, pz);
      if (py >= -0.03 && py <= 0.04) radii.push(radius);
    }
  });
  let opening = Infinity;
  for (const radius of radii) {
    if (radius > 0.25 && radius < opening) opening = radius;
  }
  return Number.isFinite(opening) ? opening : 0;
}

// Coloca el gorro por contacto. La cinta apoya en la frente y la abertura se
// iguala al ancho de la melena: ni hundido ni flotando. El fondo se estira en
// z lo que la melena es más honda que ancha y se centra entre frente y nuca.
function fitHatToHead(hatGroup, hatPivot, hair, covered = false) {
  // Las gemas y remates sueltos se colocan con position/rotation: su matriz
  // local sigue siendo identidad hasta el primer render y falsearía la medida.
  hatGroup.traverse((object) => object.updateMatrix());
  const gripY = covered ? HAT_GRIP_COVERED : HAT_GRIP_Y;
  const bounds = hairBoundsAt(hair, gripY);
  const opening = hatOpening(hatGroup);
  if (!opening || !bounds || bounds.rx < 0.01) return;
  const scale = (bounds.rx * HAT_CLEARANCE) / opening;
  const depth = (bounds.front + bounds.back) / (2 * bounds.rx);
  hatGroup.userData.fitScale = scale;
  hatGroup.userData.fitDepth = depth;
  hatGroup.userData.fitGripY = gripY;
  setHatScale(hatGroup, scale, depth);
  hatPivot.position.y = gripY;
  hatPivot.position.z = (bounds.front - bounds.back) / 2;
}

// El alto manda el tamaño; la profundidad solo se estira para seguir la forma
// de la cabeza. Las piezas con cuernos o remates laterales no se deforman.
function setHatScale(group, scale, depth = 1) {
  group.scale.set(scale, scale, scale * depth);
}
const STAFF_SCALE = 0.62;
const STAFF_GRIP = 1.32;

// La mano del GLB es un guante abierto y el esqueleto solo tiene un hueso para
// los cuatro dedos, así que no puede cerrarse con animación. El puño se modela
// aparte (fist.js) y se cuelga del bastón; la mano original se encoge contra la
// muñeca para que no asome por debajo.
const HAND_HIDE_SCALE = 0.12;
const GRIP_PARENT = 1 / HAND_HIDE_SCALE;
// Distancia fija, en el marco del personaje, de la muñeca al centro del puño.
const GRIP_OFFSET = new THREE.Vector3(0, -0.015, 0.075);
// El origen del grupo del bastón queda por encima del centro del puño.
const GRIP_LIFT = 0.05;

const GEO = {
  shaft: new THREE.CylinderGeometry(0.06, 0.075, 2.85, 6),
  smallCyl: new THREE.CylinderGeometry(0.05, 0.05, 0.5, 5),
  orb: new THREE.OctahedronGeometry(0.26, 0),
  glow: new THREE.SphereGeometry(0.16, 8, 6),
  shadow: new THREE.CircleGeometry(1.15, 24),
  shard: new THREE.OctahedronGeometry(0.12, 0),
};

// Materiales por región de la malla que se tiñen con la apariencia elegida.
const TINTS = { Tunica: 'robe', Piel: 'skin', Pelo: 'hair' };
// Tono al que se acerca el cuero de los gorros cuando se tiñe.
const LEATHER_TONE = new THREE.Color('#4a3322');

// El GLB conserva el atlas de color original de la piel. El taller tiñe la piel
// recoloreando solo los píxeles cálidos de piel: el blanco del ojo, el iris, las
// cejas y los labios mantienen su color. Así el mago puede cambiar de tono sin
// convertirse en una cara monocroma. Se cachea por textura y tono.
const skinTintCache = new Map();
// El atlas facial contiene dos ojos. Al teñir la piel se protegen por color el
// blanco, el iris, la pupila y los labios; el resto de la isla facial sí cambia
// de tono, incluidos los píxeles claros que antes quedaban como un parche.
const SKIN_FACE_BOXES = [
  { u0: 0.70, u1: 0.82, v0: 0.58, v1: 0.70 },
  { u0: 0.50, u1: 0.66, v0: 0.76, v1: 0.90 },
];
// El iris y la pupila son oscuros como el pelo; esta máscara evita que el
// tinte del cabello cambie el color de los ojos.
const SKIN_EYE_MASKS = [
  { cx: 0.757, cy: 0.632, rx: 0.015, ry: 0.012 },
  { cx: 0.575, cy: 0.836, rx: 0.015, ry: 0.012 },
];
// Margen alrededor de las cajas de la cara dentro del cual el pelo pintado del
// atlas se considera patilla. En la hechicera se repinta como piel, porque su
// melena tapa el cuero cabelludo y esos mechones asomaban por delante.
const SKIN_HAIRLINE_PAD = 0.075;
// Sonrisa pintada del mago en cada isla de la cara. La hechicera lleva labios
// propios, así que esa línea se borra: si no, sus extremos asoman como una raya
// oscura en las mejillas más allá de las comisuras de los labios nuevos.
const SKIN_MOUTH_BOXES = [
  { u0: 0.7656, u1: 0.7969, v0: 0.6465, v1: 0.6631 },
  { u0: 0.5986, u1: 0.6123, v0: 0.8574, v1: 0.8623 },
];
function erasePaintedMouth(data, size) {
  const lumaAt = (x, y) => {
    const i = (y * size + x) * 4;
    return (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  };
  const mask = new Uint8Array(size * size);
  let any = false;
  for (const box of SKIN_MOUTH_BOXES) {
    const x0 = Math.floor(box.u0 * size);
    const x1 = Math.min(size - 1, Math.ceil(box.u1 * size));
    const y0 = Math.floor(box.v0 * size);
    const y1 = Math.min(size - 1, Math.ceil(box.v1 * size));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Solo el trazo suave de la sonrisa: el pelo oscuro del borde de la
        // isla queda fuera para no comerse el contorno.
        const luma = lumaAt(x, y);
        if (luma < 0.45 || luma >= 0.67) continue;
        mask[y * size + x] = 1;
        any = true;
      }
    }
  }
  if (!any) return;
  const out = new Uint8ClampedArray(data.length);
  out.set(data);
  const radius = Math.max(2, Math.round(size / 256));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!mask[y * size + x]) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= size || mask[ny * size + nx]) continue;
          if (lumaAt(nx, ny) <= 0.68) continue;
          const j = (ny * size + nx) * 4;
          r += data[j];
          g += data[j + 1];
          b += data[j + 2];
          n++;
        }
      }
      if (!n) continue;
      const j = (y * size + x) * 4;
      out[j] = r / n;
      out[j + 1] = g / n;
      out[j + 2] = b / n;
    }
  }
  data.set(out);
}
function tintSkinTexture(map, skinHex, hairHex, softBrows = false) {
  if (!map || !map.image || !map.image.width) return map;
  const key = `${map.uuid}:${skinHex}:${hairHex}:${softBrows ? 1 : 0}`;
  const cached = skinTintCache.get(key);
  if (cached) return cached;

  const size = Math.min(1024, map.image.width);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return map;
  context.drawImage(map.image, 0, 0, size, size);
  const image = context.getImageData(0, 0, size, size);
  const data = image.data;
  if (softBrows) erasePaintedMouth(data, size);
  const hex = /^#[0-9a-f]{6}$/i.test(skinHex) ? skinHex : '#f2c7a0';
  const tr = parseInt(hex.slice(1, 3), 16);
  const tg = parseInt(hex.slice(3, 5), 16);
  const tb = parseInt(hex.slice(5, 7), 16);
  const hair = /^#[0-9a-f]{6}$/i.test(hairHex) ? hairHex : '#6b3f28';
  const hr = parseInt(hair.slice(1, 3), 16);
  const hg = parseInt(hair.slice(3, 5), 16);
  const hb = parseInt(hair.slice(5, 7), 16);

  for (let i = 0; i < data.length; i += 4) {
    const pixel = i / 4;
    const x = pixel % size;
    const y = Math.floor(pixel / size);
    const u = x / size;
    const v = y / size;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    if (max === 0) continue;
    const min = Math.min(r, g, b);
    const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const saturation = (max - min) / max;

    // El pelo comparte el atlas de Piel desde que la cabeza es una sola malla.
    // Se distingue por ser oscuro y marrón; los tonos de piel son claros y los
    // labios tienen más saturación. El iris queda protegido por la máscara.
    const inEye = SKIN_EYE_MASKS.some((eye) => {
      const nx = (u - eye.cx) / eye.rx;
      const ny = (v - eye.cy) / eye.ry;
      return nx * nx + ny * ny <= 1;
    });
    // El atlas facial contiene ojos y boca. El pelo del flequillo y la nuca
    // queda fuera de esas cajas; así el tinte no alcanza los labios.
    const inFace = SKIN_FACE_BOXES.some((box) => u >= box.u0 && u <= box.u1 && v >= box.v0 && v <= box.v1);
    const hairLike = !inFace && !inEye && luma < 0.42 && saturation > 0.45 && saturation < 0.9
      && r > g && g > b * 1.25;
    if (hairLike) {
      const shade = Math.min(1.22, Math.max(0.34, 0.55 + (luma - 0.18) * 2.1));
      // Las patillas y el nacimiento del pelo pintados junto a la cara no se
      // ven con melena: sin repintarlos, quedan como un mechón corto suelto en
      // la sien, por delante del pelo largo.
      const nearFace = softBrows && SKIN_FACE_BOXES.some((box) => u >= box.u0 - SKIN_HAIRLINE_PAD
        && u <= box.u1 + SKIN_HAIRLINE_PAD && v >= box.v0 - SKIN_HAIRLINE_PAD && v <= box.v1 + SKIN_HAIRLINE_PAD);
      if (nearFace) {
        data[i] = Math.min(255, tr * shade);
        data[i + 1] = Math.min(255, tg * shade);
        data[i + 2] = Math.min(255, tb * shade);
      } else {
        data[i] = Math.min(255, hr * shade);
        data[i + 1] = Math.min(255, hg * shade);
        data[i + 2] = Math.min(255, hb * shade);
      }
      continue;
    }

    // En la isla facial se tiñe también la piel clara mate; fuera de ella se
    // mantiene el umbral conservador para no tocar el pelo ni la ropa.
    // En la hechicera las cejas pintadas del mago se aclaran hacia un marrón
    // ceniza: son el rasgo que más pesaba en la cara. El iris queda protegido
    // por la máscara de los ojos.
    if (softBrows && inFace && !inEye && luma < 0.34 && saturation > 0.15) {
      const mix = 0.5;
      data[i] = Math.round(r + (150 - r) * mix);
      data[i + 1] = Math.round(g + (112 - g) * mix);
      data[i + 2] = Math.round(b + (96 - b) * mix);
      continue;
    }

    const warm = r > b + (inFace ? 2 : 6) && r >= g - (inFace ? 8 : 4);
    if (inFace) {
      const eyeWhite = luma > 0.65 && saturation < 0.12;
      if (luma <= 0.2 || eyeWhite || saturation <= 0.02 || saturation >= 0.55 || !warm) continue;
    } else if (luma <= 0.22 || saturation <= 0.06 || saturation >= 0.58 || !warm) {
      continue;
    }
    const shade = Math.min(1.18, Math.max(0.32, luma / 0.72));
    data[i] = Math.min(255, tr * shade);
    data[i + 1] = Math.min(255, tg * shade);
    data[i + 2] = Math.min(255, tb * shade);
  }
  context.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = map.flipY;
  texture.colorSpace = map.colorSpace || THREE.SRGBColorSpace;
  texture.wrapS = map.wrapS;
  texture.wrapT = map.wrapT;
  texture.anisotropy = map.anisotropy;
  texture.minFilter = map.minFilter;
  texture.magFilter = map.magFilter;
  texture.needsUpdate = true;
  skinTintCache.set(key, texture);
  return texture;
}

// La hechicera usa la misma malla base que el mago, pero se le da una silueta
// propia sin separar el esqueleto ni duplicar animaciones: se estrechan la
// cintura y los hombros, se ensanchan las caderas y las mangas se afinan un
// poco en sección. La falda es una pieza
// aparte (createHechiceraSkirt): la túnica base tiene aberturas en los costados
// y alargarla dejaba ver el pantalón por ellas. La geometría se clona por
// instancia para que cada mago conserve su propia forma.
function smooth01(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

function shapeHechicera(geometry, skeleton) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  const skinIndex = geometry.getAttribute('skinIndex');
  const skinWeight = geometry.getAttribute('skinWeight');
  // Los vértices de la manga se reconocen por su peso en los huesos del brazo:
  // así se estrecha solo la manga y el torso conserva su curva en el hombro.
  const armJoints = new Set();
  if (skeleton && skinIndex && skinWeight) {
    skeleton.bones.forEach((bone, index) => {
      if (/^(UpperArm|Forearm|Hand)_[LR]$/.test(bone.name)) armJoints.add(index);
    });
  }
  const canShapeSleeves = armJoints.size > 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    // La máscara central deja las mangas fuera de las curvas del torso, que en
    // la pose de reposo quedan muy abiertas hacia los lados.
    const center = 1 - smooth01((Math.abs(x) - 0.32) / 0.2);
    // Curvas de campana en vez de franjas planas: el paso de cintura a cadera
    // y a hombros es continuo, sin abultamientos ni quiebres en los costados.
    const gauss = (v, c, w) => Math.exp(-(((v - c) / w) ** 2));
    const waist = gauss(y, 1.34, 0.15);
    const shoulders = gauss(y, 1.56, 0.09);
    const hips = gauss(y, 1.06, 0.14);
    const scaleX = 1 - 0.23 * waist * center - 0.16 * shoulders * center + 0.18 * hips * (1 - center * 0.35);
    const scaleZ = 1 - 0.13 * waist * center + 0.08 * hips;
    let nextY = y;
    let nextZ = z * scaleZ;
    if (canShapeSleeves) {
      let arm = 0;
      for (let k = 0; k < 4; k++) {
        if (armJoints.has(skinIndex.getComponent(i, k))) arm += skinWeight.getComponent(i, k);
      }
      if (arm > 0) {
        const ax = Math.abs(x);
        // La manga se estrecha un 16 % en sección (y/z) desde el hombro hasta el
        // antebrazo, con pivote en el eje del brazo (medido sobre la pose de
        // reposo). El puño queda como estaba para que la mano no asome por el
        // borde, y el peso de piel reparte el cambio en el hombro sin costura.
        const cuff = smooth01((0.80 - ax) / 0.12);
        const shrink = 1 - 0.16 * arm * cuff;
        if (shrink < 1) {
          const t = Math.min(1, Math.max(0, (ax - 0.30) / 0.42));
          const axisY = 1.444 - 0.052 * t;
          const axisZ = -0.034;
          nextY = axisY + (nextY - axisY) * shrink;
          nextZ = axisZ + (nextZ - axisZ) * shrink;
        }
      }
    }
    position.setXYZ(i, x * scaleX, nextY, nextZ);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

// La cara de la hechicera comparte la malla del mago, pero se afina la parte
// inferior para que la mandíbula y el mentón no tengan el mismo bloque angular.
// Solo se tocan vértices de la cabeza (la malla de piel de las manos queda por
// debajo), y los pesos, los huesos y las animaciones no cambian.
function shapeHechiceraFace(geometry) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (y < 1.55 || y > 1.91) continue;
    const jaw = smooth01((1.73 - y) / 0.1);
    const chin = smooth01((1.65 - y) / 0.09);
    const cheek = smooth01((y - 1.7) / 0.055) * (1 - smooth01((y - 1.81) / 0.055));
    // Un afilado intermedio: suficiente para suavizar la mandíbula sin dejar
    // un mentón puntiagudo ni una cara triangular.
    const taper = 1 - 0.1 * jaw - 0.06 * chin + 0.026 * cheek;
    const nextX = x * taper;
    // El mentón retrocede solo un pelo; el labio y la barbilla conservan su
    // curva para que la boca no parezca pegada sobre una cara plana.
    const nextZ = z - (z > 0.02 ? 0.003 * chin : 0);
    position.setXYZ(i, nextX, y, nextZ);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

// La cabeza del modelo trae un corte corto y puntiagudo modelado en la propia
// malla, así que no se puede quitar sin deformar el cráneo. La hechicera lleva
// encima una melena propia hecha de una sola cáscara continua: sigue el cráneo,
// tapa ese corte, cae hasta los hombros y deja libre la cara. Al ser una pieza
// cerrada y facetada se lee como volumen de pelo, no como mechones ni cables.
// Gorros que cubren la coronilla: con ellos la melena se recoge por dentro para
// que el gorro se vea entero y no asome por encima. Las cintas (diadema,
// corona y laurel) dejan el pelo a la vista y no lo recogen.
const OPEN_HATS = new Set(['crystal', 'crown', 'laurel']);
const coversCrown = (hat) => !!hat && !OPEN_HATS.has(hat);

function createHechiceraHair(color, underHat = false) {
  const SEG = 18;
  // Cada anillo: altura, media anchura, z de la nuca y z de la frente. El bajo
  // del flequillo se retrae hacia dentro del cráneo para abrir la cara, pero
  // mientras lo cubre la melena pasa por delante del pelo corto que el modelo
  // trae modelado en la propia cabeza (hasta z 0,15): si la frente quedaba más
  // atrás, esos mechones atravesaban el flequillo por las sienes.
  const rings = [
    [0.300, 0.040, -0.036, 0.060],
    [0.288, 0.082, -0.098, 0.108],
    [0.270, 0.106, -0.124, 0.122],
    [0.246, 0.126, -0.148, 0.146],
    [0.218, 0.137, -0.166, 0.152],
    [0.190, 0.146, -0.174, 0.160],
    [0.158, 0.149, -0.178, 0.166],
    [0.136, 0.151, -0.180, 0.166],
    // Dos anillos de transición: el borde inferior del flequillo baja hacia la
    // cara en pendiente, sin formar un alero plano sobre las cejas.
    [0.124, 0.150, -0.180, 0.146],
    [0.118, 0.148, -0.179, 0.104],
    [0.112, 0.144, -0.178, 0.014],
    [0.090, 0.145, -0.180, 0.000],
    [0.060, 0.144, -0.180, -0.012],
    [0.020, 0.141, -0.178, -0.024],
    [-0.020, 0.136, -0.174, -0.036],
    [-0.060, 0.129, -0.168, -0.048],
    [-0.100, 0.120, -0.160, -0.058],
    [-0.140, 0.108, -0.150, -0.068],
    [-0.180, 0.096, -0.136, -0.076],
    [-0.215, 0.080, -0.116, -0.082],
    [-0.245, 0.056, -0.090, -0.086],
  ];
  const hash = (a, b) => {
    const value = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return value - Math.floor(value);
  };
  const positions = [];
  const colors = [];
  const indices = [];
  for (let i = 0; i < rings.length; i++) {
    const [y, halfWidth, back, front] = rings[i];
    for (let j = 0; j < SEG; j++) {
      const angle = (j / SEG) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const noise = hash(i, j) - 0.5;
      // Un grano pequeño en radios y alturas rompe la elipse perfecta y da las
      // facetas del pelo; el color varía por vértice para que no parezca plástico.
      const grow = 1 + Math.abs(noise) * 0.035;
      let z = cos >= 0 ? front * cos : -back * cos;
      let nextY = y + noise * 0.006;
      // El bajo no es un corte recto: en los lados y delante la melena sube y
      // en la nuca cae más, que es lo que separa una melena de un casco.
      const depth = Math.min(1, Math.max(0, (0.1 - y) / 0.39));
      nextY += depth * depth * Math.pow((cos + 1) / 2, 1.3) * 0.15;
      if (i === 7) {
        // El flequillo no corta la frente en línea recta: cae más de un lado,
        // como una melena peinada de lado.
        nextY -= 0.013 * sin + 0.006 * Math.abs(sin);
        z -= Math.abs(sin) * 0.004;
      }
      // Bajo un gorro la parte de arriba se recoge: el pelo sigue ahí, pero
      // dentro de la copa, y el borde del gorro rodea la cabeza sin que la
      // melena lo engulla por detrás.
      // Bajo gorro se recoge también el anillo de 0,19 para que el borde del
      // gorro quede sobre pelo liso y el flequillo empiece justo debajo.
      const crown = underHat && y >= 0.18 ? 0.9 : 1;
      positions.push(halfWidth * sin * grow * crown, nextY, z * grow * crown);
      const shade = 0.78 + hash(j, i) * 0.22;
      colors.push(shade, shade, shade);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < SEG; j++) {
      const a0 = i * SEG + j;
      const a1 = i * SEG + ((j + 1) % SEG);
      const b0 = (i + 1) * SEG + j;
      const b1 = (i + 1) * SEG + ((j + 1) % SEG);
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  }
  // El copete y el bajo se cierran con un vértice: sin agujeros por los que se
  // vea el cráneo al inclinar la cabeza.
  const top = positions.length / 3;
  positions.push(0, 0.304, 0);
  colors.push(0.96, 0.96, 0.96);
  for (let j = 0; j < SEG; j++) indices.push(top, j, (j + 1) % SEG);
  const bottom = positions.length / 3;
  positions.push(0, -0.24, -0.088);
  colors.push(0.9, 0.9, 0.9);
  const last = (rings.length - 1) * SEG;
  for (let j = 0; j < SEG; j++) indices.push(bottom, last + j, last + ((j + 1) % SEG));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    // El pelo pintado del modelo ya viene sombreado; el tono crudo del taller
    // se oscurece un poco para que la melena no quede más clara que él.
    color: new THREE.Color(color || '#6b3f28').multiplyScalar(0.72),
    vertexColors: true,
    roughness: 0.66,
    metalness: 0,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'MelenaHechicera';
  const group = new THREE.Group();
  group.name = 'PeloHechicera';
  group.add(mesh);
  return { group, material };
}

// Falda de la hechicera: la túnica base termina en el muslo con aberturas en
// los costados, así que alargarla dejaba ver el pantalón por los lados. La
// falda es una pieza de una sola malla, con vuelo en A y pesos propios sobre
// el mismo esqueleto, para que siga las animaciones sin abrirse. Lleva tres
// zonas en la misma malla: la tela (con tono propio, más profundo que la
// túnica), un ribete de contraste en el bajo y una faja sobre la unión con la
// túnica. La tela lleva pliegues suaves de paño que nacen de la cadera y
// crecen hacia el bajo, siempre hacia fuera para no acercarse a los muslos.
function skirtTone(robe) {
  // Se oscurece en espacio lineal: el tono se mantiene profundo en cualquier
  // color elegido y sigue siendo el mismo tejido que la túnica.
  return new THREE.Color(robe || '#5b4bd6').multiplyScalar(0.74);
}

// La faja es cuero: una base marrón oscura que se acerca un poco al color del
// gorro para que combine con él, sea claro u oscuro.
function beltTone(hatColor) {
  return new THREE.Color('#59402d').lerp(new THREE.Color(hatColor || '#2b2440'), 0.18);
}

const TRIM_TONE = '#c9a45c';

function createHechiceraSkirt(robe, hatColor, source) {
  const SEG = 28;
  // Cada anillo: altura, medio ancho (x), fondo delantero (+z) y trasero (-z).
  // La cima queda metida bajo la túnica y la falda sale por fuera de su bajo,
  // abriéndose en A hasta por encima de la bota.
  const rings = [
    [1.100, 0.178, 0.150, 0.112],
    [1.045, 0.215, 0.180, 0.160],
    [0.990, 0.235, 0.195, 0.180],
    [0.930, 0.250, 0.205, 0.188],
    [0.860, 0.263, 0.213, 0.194],
    [0.780, 0.276, 0.221, 0.199],
    [0.700, 0.289, 0.229, 0.204],
    [0.625, 0.301, 0.236, 0.209],
    [0.565, 0.313, 0.242, 0.214],
  ];
  const centerZ = 0.012;
  const hash = (a, b) => {
    const value = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return value - Math.floor(value);
  };
  // Perfil de la tela a una altura dada: el ribete y el bajo de la faja se
  // apoyan en él para quedar por fuera sin atravesarla.
  const profileAt = (y) => {
    let i = 0;
    while (i < rings.length - 2 && y < rings[i + 1][0]) i++;
    const a = rings[i];
    const b = rings[i + 1];
    const t = Math.min(1, Math.max(0, (a[0] - y) / (a[0] - b[0])));
    return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
  };
  // El bajo cae un poco más en la espalda que delante, como una falda.
  const backDropAt = (y, cos) => smooth01((-cos + 0.2) / 1.2) * smooth01((0.9 - y) / 0.25) * 0.035;
  // Pliegues de paño: dos ondas suaves que se suman y giran un poco al bajar,
  // así las crestas no quedan como columnas rectas. La amplitud es 0 en la
  // cintura (bajo la faja) y máxima en el bajo. Solo suma radio hacia fuera:
  // el valle queda en el radio original, de modo que la falda no se estrecha
  // ni se acerca a los muslos respecto a la versión sin pliegues.
  const FOLD = 0.06;
  const foldAt = (y, angle) => {
    const t = smooth01((1.02 - y) / 0.42);
    if (t <= 0) return 0;
    const turn = (y - 0.8) * 2.2;
    const a = 0.5 + 0.5 * Math.cos(angle * 6 + 0.55);
    const b = 0.5 + 0.5 * Math.cos(angle * 4 - 1.2 + turn);
    return t * FOLD * (0.62 * a + 0.38 * b);
  };
  const positions = [];
  const colors = [];
  const indices = [];
  const pushVertex = (x, y, z, shade) => {
    positions.push(x, y, z);
    colors.push(shade, shade, shade);
  };
  const pushQuads = (ringA, ringB) => {
    for (let j = 0; j < SEG; j++) {
      const a0 = ringA + j;
      const a1 = ringA + ((j + 1) % SEG);
      const b0 = ringB + j;
      const b1 = ringB + ((j + 1) % SEG);
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  };

  // --- tela ---
  for (let i = 0; i < rings.length; i++) {
    const [y, rx, front, back] = rings[i];
    for (let j = 0; j < SEG; j++) {
      const angle = (j / SEG) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const noise = hash(i, j) - 0.5;
      const fold = foldAt(y, angle);
      const grow = (1 + fold) * (1 + noise * 0.01);
      const z = cos >= 0 ? front * cos : back * cos;
      const nextY = y - backDropAt(y, cos) + noise * 0.004;
      // El valle se oscurece y la cresta se aclara: el paño se lee aunque la
      // luz sea plana, sin el moteado de antes.
      pushVertex(rx * sin * grow, nextY, centerZ + z * grow, 0.84 + 0.16 * (fold / FOLD));
    }
  }
  for (let i = 0; i < rings.length - 1; i++) pushQuads(i * SEG, (i + 1) * SEG);
  // Cierre del bajo: el revés de la falda sube desde el bajo hacia el centro y
  // forma un fondo de tela que tapa el interior al mirar desde abajo. Las
  // piernas salen atravesándolo, igual que salían por la abertura del bajo.
  const hemRing = rings.length - 1;
  const hemBase = hemRing * SEG;
  const [, hemRX, hemFront, hemBack] = rings[hemRing];
  const underRows = [
    [0.590, 0.64],
    [0.612, 0.24],
  ];
  const underBase = positions.length / 3;
  for (let i = 0; i < underRows.length; i++) {
    const [y, scale] = underRows[i];
    for (let j = 0; j < SEG; j++) {
      const angle = (j / SEG) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const noise = hash(i + 31, j) - 0.5;
      const grow = 1 + foldAt(0.6, angle) * 0.4;
      const z = cos >= 0 ? hemFront * cos : hemBack * cos;
      pushVertex(hemRX * scale * sin * grow, y + noise * 0.003, centerZ + z * scale * grow, 0.74 + hash(j, i + 31) * 0.1);
    }
  }
  pushQuads(hemBase, underBase);
  pushQuads(underBase, underBase + SEG);
  const underCenter = positions.length / 3;
  pushVertex(0, 0.624, centerZ, 0.74);
  const lastUnder = underBase + SEG;
  for (let j = 0; j < SEG; j++) indices.push(underCenter, lastUnder + ((j + 1) % SEG), lastUnder + j);
  // Tapa superior cerrada bajo la túnica.
  const top = positions.length / 3;
  pushVertex(0, rings[0][0], centerZ, 0.92);
  for (let j = 0; j < SEG; j++) indices.push(top, j, (j + 1) % SEG);
  const fabricIndexCount = indices.length;

  // --- ribete del bajo ---
  // Banda aparte, unos milímetros por fuera de la tela, con su propio material
  // para que el contraste sea limpio y no un degradado.
  const trimBase = positions.length / 3;
  const trimRows = [0.604, 0.562];
  for (let i = 0; i < trimRows.length; i++) {
    const y = trimRows[i];
    const [rx, front, back] = profileAt(y);
    for (let j = 0; j < SEG; j++) {
      const angle = (j / SEG) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const noise = hash(i + 7, j) - 0.5;
      // El ribete copia el pliegue de la tela a su altura y además crece entre
      // un 3,1 y un 4,7 %; la tela crece como mucho un 0,5 % por el ruido, así
      // que el ribete siempre queda por fuera, también en las crestas.
      const grow = (1 + foldAt(y, angle)) * (1.035 + noise * 0.016);
      const z = cos >= 0 ? front * cos : back * cos;
      const nextY = y - backDropAt(y, cos) + noise * 0.003;
      pushVertex(rx * sin * grow, nextY, centerZ + z * grow, 0.88 + hash(j, i + 7) * 0.12);
    }
  }
  pushQuads(trimBase, trimBase + SEG);
  const trimIndexCount = indices.length - fabricIndexCount;

  // --- faja ---
  // Primer y último anillo son quillas interiores: se meten dentro de la
  // túnica y de la falda para que no quede rendija al mirar desde arriba.
  // Medidas tomadas de la túnica ya moldeada para quedar ~1 cm por fuera.
  const beltRings = [
    [1.126, 0.158, 0.145, 0.085],
    [1.122, 0.182, 0.169, 0.121],
    [1.092, 0.195, 0.176, 0.130],
    [1.062, 0.213, 0.184, 0.155],
    [1.040, 0.227, 0.189, 0.172],
    [1.036, 0.195, 0.160, 0.135],
  ];
  const beltBase = positions.length / 3;
  for (let i = 0; i < beltRings.length; i++) {
    const [y, rx, front, back] = beltRings[i];
    for (let j = 0; j < SEG; j++) {
      const angle = (j / SEG) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const noise = hash(i + 19, j) - 0.5;
      const grow = 1 + noise * 0.01;
      const z = cos >= 0 ? front * cos : back * cos;
      pushVertex(rx * sin * grow, y + noise * 0.002, centerZ + z * grow, 0.84 + hash(j, i + 19) * 0.16);
    }
  }
  for (let i = 0; i < beltRings.length - 1; i++) pushQuads(beltBase + i * SEG, beltBase + (i + 1) * SEG);
  const beltIndexCount = indices.length - fabricIndexCount - trimIndexCount;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const skeleton = source.skeleton;
  const boneIndex = (name) => skeleton.bones.findIndex((bone) => bone.name === name);
  const hips = boneIndex('Hips');
  const spine = boneIndex('Spine');
  const legL = boneIndex('UpperLeg_L');
  const legR = boneIndex('UpperLeg_R');
  const count = positions.length / 3;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3];
    const y = positions[v * 3 + 1];
    // Arriba manda el torso; abajo la falda sigue un poco a cada muslo según
    // su lado: el vuelo es amplio y no hace falta que se pegue a las piernas,
    // que darían una rigidez de tabla al levantar el muslo. La faja queda
    // entera por encima de y 1,0, así que se mueve solo con el torso.
    const follow = 0.65 * smooth01((1.0 - y) / 0.16);
    const gateL = Math.min(1, Math.max(0, 0.5 + x / 0.13));
    const torso = 1 - follow;
    skinIndices[v * 4] = spine;
    skinWeights[v * 4] = 0.5 * torso;
    skinIndices[v * 4 + 1] = hips;
    skinWeights[v * 4 + 1] = 0.5 * torso;
    skinIndices[v * 4 + 2] = legL;
    skinWeights[v * 4 + 2] = follow * gateL;
    skinIndices[v * 4 + 3] = legR;
    skinWeights[v * 4 + 3] = follow * (1 - gateL);
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.addGroup(0, fabricIndexCount, 0);
  geometry.addGroup(fabricIndexCount, trimIndexCount, 1);
  geometry.addGroup(fabricIndexCount + trimIndexCount, beltIndexCount, 2);
  const material = new THREE.MeshStandardMaterial({
    name: 'TelaHechicera',
    color: skirtTone(robe),
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const trimMaterial = new THREE.MeshStandardMaterial({
    name: 'RibeteHechicera',
    color: TRIM_TONE,
    vertexColors: true,
    roughness: 0.5,
    metalness: 0.18,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const beltMaterial = new THREE.MeshStandardMaterial({
    name: 'FajaHechicera',
    color: beltTone(hatColor),
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.03,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.SkinnedMesh(geometry, [material, trimMaterial, beltMaterial]);
  mesh.name = 'FaldaHechicera';
  mesh.frustumCulled = false;
  // La falda vive en el mismo espacio que la túnica: copia su transformación
  // local y su matriz de enlace para que el esqueleto la coloque en su sitio.
  mesh.position.copy(source.position);
  mesh.quaternion.copy(source.quaternion);
  mesh.scale.copy(source.scale);
  mesh.bind(skeleton, source.bindMatrix);
  return { mesh, materials: { fabric: material, trim: trimMaterial, belt: beltMaterial } };
}

// Tela de las piernas de la hechicera: un tono oscuro que conserva un poco el
// color de la túnica, para que las piernas se lean como medias o calzas.
function legTone(robe) {
  return new THREE.Color(robe || '#5b4bd6').lerp(new THREE.Color('#24232b'), 0.8);
}

// El pantalón y las botas comparten el material Detalle con el atlas original.
// Se separan los dos componentes grandes que van de la bota a la rodilla en un
// grupo propio con tela lisa oscura; botas, hebillas y cinturón no se tocan.
function splitHechiceraLegs(geometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!position || !index) return false;
  const count = position.count;
  const triCount = index.count / 3;
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let t = 0; t < triCount; t++) {
    const a = index.getX(t * 3);
    union(a, index.getX(t * 3 + 1));
    union(a, index.getX(t * 3 + 2));
  }
  const bounds = new Map();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    let item = bounds.get(root);
    if (!item) {
      item = { n: 0, yMin: Infinity, yMax: -Infinity };
      bounds.set(root, item);
    }
    const y = position.getY(i);
    item.n++;
    if (y < item.yMin) item.yMin = y;
    if (y > item.yMax) item.yMax = y;
  }
  // Las piernas son los dos componentes de ~370 vértices que nacen en la bota
  // (y ~0,46) y suben hasta media pierna (y ~0,73).
  const legs = new Set();
  for (const [root, item] of bounds) {
    if (item.n >= 300 && item.yMin > 0.4 && item.yMin < 0.52 && item.yMax > 0.68 && item.yMax < 0.8) legs.add(root);
  }
  if (!legs.size) return false;
  const legTris = [];
  const restTris = [];
  for (let t = 0; t < triCount; t++) {
    const a = index.getX(t * 3);
    const b = index.getX(t * 3 + 1);
    const c = index.getX(t * 3 + 2);
    const target = legs.has(find(a)) ? legTris : restTris;
    target.push(a, b, c);
  }
  const merged = new Uint32Array(legTris.length + restTris.length);
  merged.set(legTris, 0);
  merged.set(restTris, legTris.length);
  geometry.setIndex(new THREE.BufferAttribute(merged, 1));
  geometry.clearGroups();
  geometry.addGroup(0, legTris.length, 1);
  geometry.addGroup(legTris.length, restTris.length, 0);
  return true;
}

// Mide la curva de la cara para apoyar los labios y el rubor en ella. Se toman
// los vértices de la piel de la parte delantera de la cara, pasados al espacio
// del hueso `Head`, y se ajusta una superficie suave z(x, y) = a0 + a1·x² +
// a2·y + a3·y² + a4·x²·y por mínimos cuadrados. Un ajuste suave (y no la malla
// tal cual) evita que las piezas hereden las aristas de la cara baja en
// polígonos: siguen la curva sin doblarse ni cortarse en escalones. Con el
// modelo en reposo, la malla de piel y el hueso coinciden con la pose de enlace.
function fitHechiceraFace(skinMeshes, headBone) {
  if (!skinMeshes || !skinMeshes.length || !headBone) return null;
  let root = headBone;
  while (root.parent) root = root.parent;
  root.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const N = 5;
  const A = Array.from({ length: N }, () => new Array(N).fill(0));
  const B = new Array(N).fill(0);
  const pts = [];
  for (const mesh of skinMeshes) {
    if (!mesh.geometry) continue;
    const position = mesh.geometry.getAttribute('position');
    if (!position) continue;
    // Las posiciones guardadas están en la pose de enlace; applyBoneTransform
    // las pasa a la pose real que se dibuja. Sin esto la cara medida quedaba
    // varios milímetros por detrás de la cara que se ve y los labios se hundían.
    const skinned = mesh.isSkinnedMesh && mesh.skeleton && mesh.geometry.getAttribute('skinIndex');
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i);
      if (skinned) mesh.applyBoneTransform(i, point);
      mesh.localToWorld(point);
      headBone.worldToLocal(point);
      const x = point.x;
      const y = point.y;
      const z = point.z;
      if (z < 0.03 || Math.abs(x) > 0.1 || y < -0.01 || y > 0.12) continue;
      pts.push([x, y, z]);
      const t = [1, x * x, y, y * y, x * x * y];
      for (let a = 0; a < N; a++) {
        B[a] += t[a] * z;
        for (let b = 0; b < N; b++) A[a][b] += t[a] * t[b];
      }
    }
  }
  if (pts.length < 8) return null;
  // Eliminación de Gauss con pivote parcial.
  const M = A.map((row, i) => [...row, B[i]]);
  for (let col = 0; col < N; col++) {
    let pivot = col;
    for (let r = col + 1; r < N; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-9) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = col + 1; r < N; r++) {
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= N; c++) M[r][c] -= f * M[col][c];
    }
  }
  const coef = new Array(N).fill(0);
  for (let r = N - 1; r >= 0; r--) {
    let sum = M[r][N];
    for (let c = r + 1; c < N; c++) sum -= M[r][c] * coef[c];
    coef[r] = sum / M[r][r];
  }
  const [a0, a1, a2, a3, a4] = coef;
  const zAt = (x, y) => a0 + a1 * x * x + a2 * y + a3 * y * y + a4 * x * x * y;
  const mouthZ = zAt(0, 0.041);
  // Si el ajuste se va de lo razonable (otra malla de piel), se descarta y se
  // usa la curva fija que ya se usaba antes.
  if (!Number.isFinite(mouthZ) || mouthZ < 0.07 || mouthZ > 0.15) return null;
  // Cuánto sobresale la piel real por delante de la curva suave en las
  // mejillas: el rubor se separa esa holgura para quedar siempre por delante.
  const bulge = (x0, x1, y0, y1) => {
    let max = 0;
    for (const [x, y, z] of pts) {
      if (Math.abs(x) < x0 || Math.abs(x) > x1 || y < y0 || y > y1) continue;
      const d = z - zAt(x, y);
      if (d > max) max = d;
    }
    return max;
  };
  // Plano de los labios: envuelve la boca como un cilindro vertical (solo varía
  // con x) y se coloca por delante de la piel en toda la zona de la boca. Sin
  // pendiente en y, los dos labios miran hacia delante y reciben la misma luz
  // (con la pendiente de la cara el labio de arriba quedaba negro); la altura
  // de partida es la justa para tapar la piel, sin flotar en las comisuras.
  const WRAP = 16;
  let lipTop = 0;
  for (const [x, y, z] of pts) {
    if (Math.abs(x) > 0.036 || y < 0.03 || y > 0.052) continue;
    const need = z + WRAP * x * x;
    if (need > lipTop) lipTop = need;
  }
  const lipZ0 = Math.min(0.13, Math.max(0.105, lipTop + 0.0016));
  return {
    z: zAt,
    lipPlane: (x) => lipZ0 - WRAP * x * x,
    cheekLift: Math.min(0.01, Math.max(0.0012, bulge(0.036, 0.095, 0.05, 0.09) + 0.0012)),
  };
}

// Detalles de la cara que no existen en el atlas del mago: labios y un rubor
// tenue. Son piezas finas colgadas de `Head`, así que siguen la cabeza en todos
// los clips sin modificar el esqueleto ni la malla. Cada vértice se apoya en
// la superficie medida de la cara con un pequeño despegue para no parpadear.
function createHechiceraFaceDetails(skinMeshes, headBone) {
  const group = new THREE.Group();
  group.name = 'RostroHechicera';
  const materials = [];
  const face = fitHechiceraFace(skinMeshes, headBone);
  const faceZ = face ? face.z : null;
  const cheekLift = face ? face.cheekLift : 0.0012;
  // Curva fija de reserva: la cara cae hacia atrás en los lados, como un cilindro
  // de radio ~0,08 alrededor de la boca.
  const fallbackZ = (x, y) => 0.112 - 9.6 * x * x - 0.25 * (y - 0.041);
  const surfaceZ = (x, y, lift) => (faceZ ? faceZ(x, y) : fallbackZ(x, y)) + lift;
  // Labios y línea de boca usan el plano curvo medido en la boca: quedan por
  // delante de la piel y miran de frente, sin la pendiente de la cara.
  // Al correr la piel de la cara se deforma un poco y puede adelantarse a la
  // superficie medida en reposo; un despegue mínimo evita que el filtrum y la
  // nariz recorten los labios en plena zancada sin que se noten de perfil.
  const LIP_LIFT = 0.002;
  const lipZ = (x, y, extra = LIP_LIFT) => (face ? face.lipPlane(x) : fallbackZ(x, y)) + extra;
  const MOUTH_Y = 0.041;

  // El mago ya trae cejas pintadas y una boca dibujada. En vez de taparlas
  // con parches y poner unas segundas cejas encima, se conserva esa base y se
  // refuerza solo lo que aporta una lectura femenina: labios y rubor. Así no
  // hay dos cejas ni óvalos de piel flotando en la frente.
  // Los labios no usan luces: la boca queda muchas veces bajo la sombra del
  // ala del gorro o de la nariz, y el material con luz dejaba el labio de
  // arriba casi negro y el de abajo rosa vivo. Con color fijo (y un leve
  // sombreado por vértice: arriba y en las comisuras más oscuro) se leen del
  // mismo tono en cualquier pose y con cualquier gorro.
  const lipMat = new THREE.MeshBasicMaterial({
    color: '#9c4c57', vertexColors: true, side: THREE.DoubleSide,
  });
  const lipLineMat = new THREE.MeshBasicMaterial({ color: '#7c3742', side: THREE.DoubleSide });
  const blushMat = new THREE.MeshBasicMaterial({
    color: '#d97b86', map: getBlushTexture(), transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide,
  });
  materials.push(lipMat, lipLineMat, blushMat);

  // Labios: pieza fina que sigue la curva de la cara en cada vértice. La línea
  // central conserva la expresión de la boca pintada, pero el volumen y el
  // color son nuevos.
  const lipWidth = 0.054;
  const lipHeight = 0.016;
  // Labio superior con arco de Cupido (dos cumbres suaves y una muesca central)
  // y labio inferior más lleno en el centro: antes el borde de arriba era casi
  // recto y la boca se leía como un par de tiras planas.
  const lipShape = new THREE.Shape();
  lipShape.moveTo(-lipWidth / 2, 0);
  lipShape.quadraticCurveTo(-lipWidth * 0.4, lipHeight * 0.24, -lipWidth * 0.2, lipHeight * 0.58);
  lipShape.quadraticCurveTo(-lipWidth * 0.1, lipHeight * 0.68, 0, lipHeight * 0.36);
  lipShape.quadraticCurveTo(lipWidth * 0.1, lipHeight * 0.68, lipWidth * 0.2, lipHeight * 0.58);
  lipShape.quadraticCurveTo(lipWidth * 0.4, lipHeight * 0.24, lipWidth / 2, 0);
  lipShape.quadraticCurveTo(lipWidth * 0.36, -lipHeight * 0.42, lipWidth * 0.18, -lipHeight * 0.62);
  lipShape.quadraticCurveTo(0, -lipHeight * 0.72, -lipWidth * 0.18, -lipHeight * 0.62);
  lipShape.quadraticCurveTo(-lipWidth * 0.36, -lipHeight * 0.42, -lipWidth / 2, 0);
  const lipGeometry = new THREE.ShapeGeometry(lipShape, 8);
  const lipPosition = lipGeometry.getAttribute('position');
  const lipColors = [];
  for (let i = 0; i < lipPosition.count; i++) {
    const x = lipPosition.getX(i);
    const localY = lipPosition.getY(i);
    const y = MOUTH_Y + localY;
    lipPosition.setXYZ(i, x, y, lipZ(x, y));
    // El labio de arriba es más oscuro (es el que mira abajo), las comisuras se
    // apagan y el borde del labio inferior se funde con la piel.
    const upper = smooth01((localY - 0.0004) / 0.003);
    const side = Math.min(1, Math.abs(x) / (lipWidth / 2));
    const edge = smooth01((-localY - lipHeight * 0.4) / (lipHeight * 0.3));
    const shade = 1 - 0.17 * upper - 0.16 * side * side - 0.07 * edge;
    lipColors.push(shade, shade, shade);
  }
  lipGeometry.setAttribute('color', new THREE.Float32BufferAttribute(lipColors, 3));
  lipGeometry.computeVertexNormals();
  const lips = new THREE.Mesh(lipGeometry, lipMat);
  group.add(lips);

  // La línea de la boca también se apoya en la cara, para que no se separe de
  // los labios en los lados.
  const linePoints = [];
  for (let k = 0; k <= 4; k++) {
    const x = (k / 4 - 0.5) * lipWidth * 0.74;
    const y = MOUTH_Y - 0.001 * Math.sin((Math.PI * k) / 4);
    linePoints.push(new THREE.Vector3(x, y, lipZ(x, y, LIP_LIFT + 0.0008)));
  }
  const lipLine = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(linePoints), 8, 0.0006, 3, false),
    lipLineMat
  );
  group.add(lipLine);

  // Rubor: parche suave sobre cada mejilla. La textura tiene el borde
  // difuminado, así que no se ve un óvalo recortado, y cada vértice se apoya en
  // la piel para que el rubor siga la mejilla en vez de flotar en el perfil.
  const BLUSH_SEG = 18;
  const blushRX = 0.025;
  const blushRY = 0.014;
  for (const side of [-1, 1]) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const cx = side * 0.064;
    const cy = 0.07;
    const pushBlush = (dx, dy) => {
      const x = cx + dx * blushRX;
      const y = cy + dy * blushRY;
      positions.push(x, y, surfaceZ(x, y, cheekLift));
      uvs.push(0.5 + dx * 0.5, 0.5 + dy * 0.5);
    };
    pushBlush(0, 0);
    for (let ring = 1; ring <= 2; ring++) {
      for (let s = 0; s < BLUSH_SEG; s++) {
        const angle = (s / BLUSH_SEG) * Math.PI * 2;
        pushBlush(Math.cos(angle) * ring * 0.5, Math.sin(angle) * ring * 0.5);
      }
    }
    const ringStart = (ring) => 1 + (ring - 1) * BLUSH_SEG;
    for (let s = 0; s < BLUSH_SEG; s++) {
      indices.push(0, ringStart(1) + s, ringStart(1) + ((s + 1) % BLUSH_SEG));
    }
    for (let s = 0; s < BLUSH_SEG; s++) {
      const a0 = ringStart(1) + s;
      const a1 = ringStart(1) + ((s + 1) % BLUSH_SEG);
      const b0 = ringStart(2) + s;
      const b1 = ringStart(2) + ((s + 1) % BLUSH_SEG);
      indices.push(a0, b0, b1, a0, b1, a1);
    }
    const blushGeometry = new THREE.BufferGeometry();
    blushGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    blushGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    blushGeometry.setIndex(indices);
    blushGeometry.computeVertexNormals();
    group.add(new THREE.Mesh(blushGeometry, blushMat));
  }

  return { group, materials };
}

// Textura de rubor: blanca con alfa en degradado radial, para que el parche se
// funda con la piel en el borde en vez de dejar un corte limpio.
let blushTexture = null;
function getBlushTexture() {
  if (blushTexture) return blushTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  gradient.addColorStop(0.8, 'rgba(255,255,255,0.24)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  blushTexture = new THREE.CanvasTexture(canvas);
  return blushTexture;
}

let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.28, 'rgba(255,255,255,0.62)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

function lambert(color, extra = {}) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
}

// --------------------------------------------------------------- gorros
// Los gorros salen de la misma familia de materiales (fieltro teñible, cuero
// oscuro, latón envejecido y pespuntes) para que parezcan piezas del mismo
// taller. La textura es un gris claro con grano: el color del taller la tiñe y
// conserva las fibras y el desgaste.
let hatTexture = null;
function getHatTexture() {
  if (hatTexture) return hatTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#dad5cc';
  ctx.fillRect(0, 0, size, size);
  // Trama diagonal del fieltro: es lo que hace que la tela se lea como tela.
  ctx.lineWidth = 2;
  for (let i = -size; i < size * 2; i += 9) {
    ctx.strokeStyle = i % 18 ? 'rgba(255,255,255,0.12)' : 'rgba(58,48,38,0.1)';
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - size, size);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.06;
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 ? '#ffffff' : '#000000';
    ctx.fillRect(0, y, size, 1);
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const length = 5 + Math.random() * 13;
    const angle = (Math.random() - 0.5) * 0.6;
    const light = Math.random() < 0.5;
    ctx.lineWidth = 1 + Math.random();
    ctx.strokeStyle = `rgba(${light ? 255 : 40},${light ? 250 : 36},${light ? 240 : 30},${0.05 + Math.random() * 0.07})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    ctx.stroke();
  }
  for (let i = 0; i < 22; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const radius = 26 + Math.random() * 70;
    const dark = Math.random() < 0.65;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${dark ? 50 : 255},${dark ? 44 : 250},${dark ? 36 : 240},${dark ? 0.1 : 0.06})`);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  hatTexture = new THREE.CanvasTexture(canvas);
  hatTexture.colorSpace = THREE.SRGBColorSpace;
  hatTexture.wrapS = THREE.RepeatWrapping;
  hatTexture.wrapT = THREE.RepeatWrapping;
  hatTexture.repeat.set(1, 1);
  hatTexture.anisotropy = 4;
  return hatTexture;
}

// Cuero curtido: grano fino, manchas de curtido y grietas cortas. Se tiñe con
// el color del taller igual que el fieltro, así que conserva el tono elegido.
let leatherTexture = null;
function getLeatherTexture() {
  if (leatherTexture) return leatherTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d4cabb';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 7000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const radius = 2 + Math.random() * 4;
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,250,240,0.13)' : 'rgba(36,24,14,0.15)';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const radius = 30 + Math.random() * 70;
    const dark = Math.random() < 0.6;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${dark ? 42 : 255},${dark ? 30 : 246},${dark ? 18 : 232},${dark ? 0.15 : 0.08})`);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  ctx.strokeStyle = 'rgba(30,20,12,0.2)';
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const length = 4 + Math.random() * 11;
    const angle = Math.random() * Math.PI;
    ctx.lineWidth = 0.6 + Math.random() * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    ctx.stroke();
  }
  leatherTexture = new THREE.CanvasTexture(canvas);
  leatherTexture.colorSpace = THREE.SRGBColorSpace;
  leatherTexture.wrapS = THREE.RepeatWrapping;
  leatherTexture.wrapT = THREE.RepeatWrapping;
  leatherTexture.repeat.set(2, 2);
  leatherTexture.anisotropy = 4;
  return leatherTexture;
}

// Veta de madera: gris claro con fibras verticales. Se multiplica por el color
// elegido, así que el asta conserva el tono del taller y gana grano de cerca.
let woodTexture = null;
function getWoodTexture() {
  if (woodTexture) return woodTexture;
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8dfcf';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 130; i++) {
    const x = Math.random() * w;
    const y0 = Math.random() * h;
    const length = 26 + Math.random() * 100;
    const drift = (Math.random() - 0.5) * 10;
    const dark = Math.random() < 0.6;
    ctx.strokeStyle = dark
      ? `rgba(92,72,52,${0.05 + Math.random() * 0.15})`
      : `rgba(255,250,240,${0.05 + Math.random() * 0.1})`;
    ctx.lineWidth = 0.5 + Math.random() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.quadraticCurveTo(x + drift, y0 + length * 0.5, x + drift * 0.4, y0 + length);
    ctx.stroke();
  }
  for (let i = 0; i < 3; i++) {
    const x = 20 + Math.random() * (w - 40);
    const y = 40 + Math.random() * (h - 80);
    ctx.strokeStyle = 'rgba(74,54,36,0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(x, y, 2.4, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  woodTexture = new THREE.CanvasTexture(canvas);
  woodTexture.colorSpace = THREE.SRGBColorSpace;
  woodTexture.wrapS = THREE.RepeatWrapping;
  woodTexture.wrapT = THREE.RepeatWrapping;
  woodTexture.anisotropy = 4;
  return woodTexture;
}

function placed(geometry, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
  geometry.applyMatrix4(matrix);
  return geometry;
}

// Unidad de los gorros: la cabeza mide 0,36 de radio y la coronilla queda 0,19
// por encima de la línea de la frente, que es el origen de cada pieza.

// Cono curvado: la copa de un sombrero de fieltro no es un cono recto, la
// punta cae hacia un lado. Se construye con anillos sobre una curva y radio
// decreciente. `belly` controla lo llena que es la copa (0,7 = abombada).
function bentConeGeometry({ height, radius, tip = 0.04, bendX = 0, bendZ = 0, segments = 12, radial = 24, belly = 0.8 }) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(bendX * 0.12, height * 0.32, bendZ * 0.12),
    new THREE.Vector3(bendX * 0.5, height * 0.64, bendZ * 0.5),
    new THREE.Vector3(bendX, height, bendZ),
  ]);
  const frames = curve.computeFrenetFrames(segments, false);
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPointAt(t);
    const normal = frames.normals[i];
    const binormal = frames.binormals[i];
    const r = Math.max(tip, radius * Math.pow(1 - t, belly) + tip * (1 - t));
    for (let j = 0; j <= radial; j++) {
      const angle = (j / radial) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      positions.push(
        center.x + (normal.x * cos + binormal.x * sin) * r,
        center.y + (normal.y * cos + binormal.y * sin) * r,
        center.z + (normal.z * cos + binormal.z * sin) * r
      );
      uvs.push(j / radial, t);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Ala con grosor, caída y ondulación de fieltro. El borde sube ligeramente,
// como el de un sombrero de fieltro gastado.
function brimGeometry({ inner = 0.4, outer = 0.66, droop = 0.06, thickness = 0.03, wave = 0.025, radial = 40, phase = 0.4 }) {
  const middle = inner + (outer - inner) * 0.55;
  const points = [
    new THREE.Vector2(inner, thickness * 0.35),
    new THREE.Vector2(middle, thickness * 0.6),
    new THREE.Vector2(outer, thickness * 0.2 - droop),
    new THREE.Vector2(outer + thickness * 0.55, -droop + thickness * 0.28),
    new THREE.Vector2(outer - thickness * 0.2, -droop - thickness * 0.72),
    new THREE.Vector2(middle, -thickness * 0.85 - droop * 0.35),
    new THREE.Vector2(inner, -thickness * 0.55),
  ];
  const geometry = new THREE.LatheGeometry(points, radial);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const r = Math.hypot(x, z);
    const k = Math.min(1, Math.max(0, (r - inner) / (outer - inner)));
    const angle = Math.atan2(x, z);
    position.setY(i, position.getY(i) + Math.sin(angle * 3 + phase) * wave * k * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Casquete que sigue el cráneo: sirve de base al casco, a la diadema y a los
// gorros. Los pliegues laterales se apagan en el borde para que asiente.
function capShellGeometry({ radius = 0.4, height = 0.26, radial = 30, rings = 10, folds = 0, foldAmp = 0, phase = 0 }) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const theta = t * Math.PI * 0.5;
    const y = height * Math.sin(theta);
    for (let j = 0; j <= radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const fold = foldAmp * Math.sin(phi * folds + phase) * Math.sin(Math.PI * t);
      const r = (radius + fold) * Math.cos(theta);
      positions.push(Math.sin(phi) * r, y, Math.cos(phi) * r);
      uvs.push(j / radial, t);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// La abertura de la capucha se cierra en la frente y bajo la barbilla: es una
// elipse, no una ranura vertical. `gapAt` da la anchura de la abertura en cada
// altura de la calota.
function hoodGapAt(t, gap) {
  // La calota cubre la frente hasta la ceja; la abertura empieza ahí y sigue
  // abierta hasta el dobladillo.
  return gap * THREE.MathUtils.smoothstep(t, 0.55, 0.72);
}

// Capucha: calota con abertura facial elíptica y vuelo en la nuca.
function hoodShellGeometry({
  radius = 0.43, height = 0.245, gap = 2, flare = 0.12, radial = 34, rings = 16,
  folds = 0, foldAmp = 0, phase = 0,
}) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const thetaMax = Math.PI * 0.78;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const theta = t * thetaMax;
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);
    const width = hoodGapAt(t, gap);
    for (let j = 0; j <= radial; j++) {
      const phi = width / 2 + (j / radial) * (Math.PI * 2 - width);
      const fold = foldAmp * Math.sin(phi * folds + phase) * Math.sin(Math.PI * t);
      const r = radius * sinTheta * (1 + Math.max(0, -cosTheta) * flare) + fold;
      positions.push(Math.sin(phi) * r, height * cosTheta, Math.cos(phi) * r);
      uvs.push(j / radial, t);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Borde inferior de la capucha, para rematarlo con un dobladillo.
function hoodHemPoints({ radius, height, gap, flare = 0, radial = 34 }) {
  const theta = Math.PI * 0.78;
  const width = hoodGapAt(1, gap);
  const sinTheta = Math.sin(theta);
  const cosTheta = Math.cos(theta);
  const r = radius * sinTheta * (1 + Math.max(0, -cosTheta) * flare);
  const points = [];
  for (let j = 0; j <= radial; j++) {
    const phi = width / 2 + (j / radial) * (Math.PI * 2 - width);
    points.push(new THREE.Vector3(Math.sin(phi) * r, height * cosTheta, Math.cos(phi) * r));
  }
  return points;
}

// Borde de la abertura facial, para pasarlo por un dobladillo o pespunte.
function hoodRimPoints({ radius, height, gap, rings = 16, side = 1 }) {
  const points = [];
  const thetaMax = Math.PI * 0.78;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const theta = t * thetaMax;
    const width = hoodGapAt(t, gap) / 2;
    const phi = side > 0 ? width : Math.PI * 2 - width;
    points.push(new THREE.Vector3(
      Math.sin(phi) * Math.sin(theta) * radius,
      height * Math.cos(theta),
      Math.cos(phi) * Math.sin(theta) * radius
    ));
  }
  return points;
}

// Banda cónica: carrilleras, guardanuca, ribetes. `length` menor que 2π deja
// libre el rostro.
function bandGeometry({ radiusTop = 0.4, radiusBottom = 0.46, top = 0, bottom = -0.2, start = 0, length = Math.PI * 2, radial = 30, rings = 3, drop = 0 }) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = radiusTop + (radiusBottom - radiusTop) * t;
    for (let j = 0; j <= radial; j++) {
      const phi = start + (j / radial) * length;
      // `drop` hunde el borde en la nuca y lo sube hacia la cara.
      const y = top + (bottom - top) * t - drop * t * Math.cos(phi);
      positions.push(Math.sin(phi) * r, y, Math.cos(phi) * r);
      uvs.push(j / radial, t);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Arruga radial suave sobre una pieza ya construida: pliegues de paño y
// abolladuras de fieltro sin tocar la silueta.
function addFolds(geometry, { count = 7, amp = 0.012, phase = 0, from = 0, to = 0.3 } = {}) {
  const position = geometry.attributes.position;
  const span = Math.max(0.001, to - from);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const y = position.getY(i);
    if (y < from || y > to) continue;
    const r = Math.hypot(x, z);
    if (r < 0.02) continue;
    const ramp = Math.sin(Math.PI * Math.min(1, Math.max(0, (y - from) / span)));
    const delta = Math.sin(Math.atan2(x, z) * count + phase) * amp * ramp;
    const k = (r + delta) / r;
    position.setX(i, x * k);
    position.setZ(i, z * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Sombreado horneado en los vértices: caras que miran al suelo (el interior de
// las alas) más oscuras y un desgaste irregular. Es lo que separa una pieza de
// fieltro de un primitivo liso.
function shadeHatGeometry(geometry, { weather = 0.14, underside = 0.26 } = {}) {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const ny = normal ? normal.getY(i) : 0.4;
    const hash = Math.sin(x * 41.7 + y * 97.3 + z * 63.1) * 43758.5453;
    const noise = hash - Math.floor(hash) - 0.5;
    let shade = 1 - underside * Math.max(0, -ny);
    shade *= 1 + noise * weather;
    shade *= 0.94 + 0.06 * Math.min(1, Math.max(0, (y + 0.22) / 0.34));
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

// Hondón de fieltro: empuja una zona de la copa hacia dentro para que la pieza
// parezca moldeada a mano y no torneada.
function dentGeometry(geometry, { x = 0, y = 0.4, z = 0, radius = 0.24, depth = 0.05 } = {}) {
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const px = position.getX(i);
    const py = position.getY(i);
    const pz = position.getZ(i);
    const distance = Math.hypot(px - x, py - y, pz - z);
    if (distance > radius) continue;
    const falloff = Math.pow(Math.cos((distance / radius) * Math.PI * 0.5), 2);
    const r = Math.hypot(px, pz);
    if (r < 0.001) continue;
    const k = (r - depth * falloff) / r;
    position.setX(i, px * k);
    position.setZ(i, pz * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function tubeFromPoints(points, radius, radial = 4, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.25);
  return new THREE.TubeGeometry(curve, Math.max(12, points.length * 2), radius, radial, closed);
}

function ringPoints(radius, y, count = 40) {
  const points = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius));
  }
  return points;
}

function stitchRing(list, { radius, y, count, size = 0.018 }) {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const stitch = new THREE.BoxGeometry(size * 2.4, size * 0.55, size);
    placed(stitch, { x: Math.sin(angle) * radius, y, z: Math.cos(angle) * radius, ry: angle });
    list.push(stitch);
  }
}

// Pespuntes a lo largo de una costura o un dobladillo, orientados con la curva.
function stitchAlong(list, points, { count = 18, size = 0.011, closed = false } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.25);
  const spaced = curve.getSpacedPoints(Math.max(2, count));
  const tangent = new THREE.Vector3();
  for (let i = 0; i < spaced.length - 1; i++) {
    const point = spaced[i];
    curve.getTangentAt(i / (spaced.length - 1), tangent);
    const stitch = new THREE.BoxGeometry(size * 2.3, size * 0.5, size);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangent);
    stitch.applyQuaternion(quaternion);
    stitch.translate(point.x, point.y, point.z);
    list.push(stitch);
  }
}

let assetPromise = null;
function loadAsset() {
  if (!assetPromise) {
    assetPromise = new GLTFLoader().loadAsync(MODEL_URL).catch((error) => {
      assetPromise = null;
      throw error;
    });
  }
  return assetPromise;
}

const CLIPS = ['idle', 'walk', 'run', 'start', 'stop', 'cast', 'hit', 'death'];
const ONE_SHOT = new Set(['start', 'stop', 'cast', 'hit', 'death']);
// Duración del gesto de lanzamiento. Se usa para repartir la recogida, el
// impulso y la recuperación sin reiniciar el clip cuando llega la confirmación
// del servidor.
const CAST_DURATION = 1.1;
const HIT_DURATION = 0.45;
const tempEuler = new THREE.Euler();

// Alarga un hueso sobre el eje en el que nace su hijo, sin engordarlo. Las
// piernas y los brazos del rig crecen en ejes distintos (Y y X), así que el
// eje se deduce del propio esqueleto.
function stretchBone(bone, factor) {
  if (!bone) return;
  const child = bone.children.find((c) => c.isBone);
  if (!child) return;
  const d = child.position;
  const ax = Math.abs(d.x) >= Math.abs(d.y) && Math.abs(d.x) >= Math.abs(d.z) ? 'x' : Math.abs(d.y) >= Math.abs(d.z) ? 'y' : 'z';
  bone.scale.set(ax === 'x' ? factor : 1, ax === 'y' ? factor : 1, ax === 'z' ? factor : 1);
}

function percentToHex(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
}

export function createWizard(look) {
  const group = new THREE.Group();
  const rig = new THREE.Group();
  group.add(rig);
  const materials = [];
  const style = look.style === 'hechicera' ? 'hechicera' : 'mago';

  const hatColor = percentToHex(look.hatColor);
  const hatMat = new THREE.MeshStandardMaterial({
    color: hatColor,
    map: getHatTexture(),
    bumpMap: getHatTexture(),
    bumpScale: 0.06,
    roughness: 0.97,
    metalness: 0,
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // Cuero curtido: se tiñe con el color del taller, así que el tono elegido se
  // nota, pero la pieza se lee como cuero y no como plástico.
  const hatLeatherMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hatColor).lerp(LEATHER_TONE, 0.34),
    map: getLeatherTexture(),
    bumpMap: getLeatherTexture(),
    bumpScale: 0.07,
    roughness: 0.82,
    metalness: 0.03,
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // Cintas y ribetes: el mismo cuero, más oscuro, para que la silueta tenga
  // contraste aunque el gorro sea claro.
  const hatStrapMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hatColor).lerp(LEATHER_TONE, 0.58).multiplyScalar(0.9),
    map: getLeatherTexture(),
    bumpMap: getLeatherTexture(),
    bumpScale: 0.045,
    roughness: 0.78,
    metalness: 0.04,
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // Tela interior que asoma en los bordes: da grosor a las alas.
  const hatLiningMat = new THREE.MeshStandardMaterial({
    color: '#c2b294',
    // Un poco de emisión simula la luz que rebota dentro de la capucha; sin
    // ella el forro se lee como un agujero negro.
    emissive: new THREE.Color('#3d3527'),
    emissiveIntensity: 0.6,
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // Sin mapa de entorno, un metal muy metálico se ve negro: se queda en un
  // latón viejo con algo de difusión.
  const hatMetalMat = new THREE.MeshStandardMaterial({
    color: '#a8874f',
    roughness: 0.5,
    metalness: 0.22,
    flatShading: true,
  });
  const hatStitchMat = new THREE.MeshStandardMaterial({
    color: '#cdb98f',
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
  });
  // Pelo de la vuelta del cuero: no se tiñe, es el remate natural de la piel.
  const hatFurMat = new THREE.MeshStandardMaterial({
    color: '#a18a63',
    roughness: 0.95,
    metalness: 0,
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // Cuerno del casco vikingo: hueso claro, sin tinte, para que se lea contra el
  // latón y la tela del resto de piezas.
  const hatHornMat = new THREE.MeshStandardMaterial({
    color: '#dccbaa',
    roughness: 0.58,
    metalness: 0.03,
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const staffMat = lambert(look.staffColor);
  const magicMat = lambert(look.magic, { emissive: new THREE.Color(look.magic), emissiveIntensity: 0.4 });
  const darkMat = lambert('#1a1626');
  materials.push(hatMat, hatLeatherMat, hatStrapMat, hatLiningMat, hatMetalMat, hatStitchMat, hatFurMat, hatHornMat, staffMat, magicMat, darkMat);

  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
  const shadow = new THREE.Mesh(GEO.shadow, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  group.add(shadow);

  // ------------------------------------------------------------------ gorro
  const hatGroup = new THREE.Group();
  hatGroup.name = 'Gorro';
  setHatScale(hatGroup, HAT_SCALE * hatFit(look.hat));
  const hatPivot = new THREE.Group();
  hatPivot.name = 'GorroPivote';
  // La frente queda a 0,58 del mentón y la coronilla a 0,86: el borde de los
  // gorros apoya en la frente y la copa tiene que subir 0,35 para taparla. En
  // la hechicera el pivote se recoloca al medir la melena.
  hatPivot.position.y = 0.205;
  hatPivot.add(hatGroup);

  // Los gorros son piezas del mismo taller: fieltro teñible, cuero
  // curtido, ribetes cosidos y herrajes de latón. Cambian la forma, no el
  // lenguaje, y todas envuelven el cráneo en vez de posarse encima.
  const hatFelt = [];
  const hatLeather = [];
  const hatStrap = [];
  const hatLining = [];
  const hatMetal = [];
  const hatStitches = [];
  const hatFur = [];
  const hatHorn = [];
  const addHatPart = (list, geometry, options) => list.push(placed(geometry, options));
  // Cinta de cuero con sus dos ribetes cosidos.
  const addStrapBand = (radius, height, y, tube = 0.007) => {
    addHatPart(hatStrap, new THREE.CylinderGeometry(radius, radius * 1.008, height, 32, 1, true), { y });
    addHatPart(hatStrap, new THREE.TorusGeometry(radius + 0.001, tube, 4, 40), { y: y + height / 2, rx: Math.PI / 2 });
    addHatPart(hatStrap, new THREE.TorusGeometry(radius + 0.001, tube, 4, 40), { y: y - height / 2, rx: Math.PI / 2 });
  };
  const addBuckle = (y, z, width = 0.08) => {
    const height = width * 0.72;
    const bar = 0.013;
    addHatPart(hatMetal, new THREE.BoxGeometry(width, bar, 0.02), { y: y + height / 2, z });
    addHatPart(hatMetal, new THREE.BoxGeometry(width, bar, 0.02), { y: y - height / 2, z });
    addHatPart(hatMetal, new THREE.BoxGeometry(bar, height, 0.02), { x: -width / 2, y, z });
    addHatPart(hatMetal, new THREE.BoxGeometry(bar, height, 0.02), { x: width / 2, y, z });
  };
  // Borde enrollado del ala: le da grosor y remata la silueta.
  const addBrimEdge = (outer, y, tube = 0.016) => {
    addHatPart(hatStrap, new THREE.TorusGeometry(outer, tube, 5, 48), { y, rx: Math.PI / 2 });
  };
  // Pelo de la vuelta del rostro: mechones cónicos repartidos por el borde.
  const addFurAlong = (points, count = 34, length = 0.036, radius = 0.012) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const spaced = curve.getSpacedPoints(count);
    for (let i = 0; i < spaced.length; i++) {
      const point = spaced[i];
      const outward = new THREE.Vector3(point.x, 0.1, point.z).normalize();
      outward.x += (((i * 0.618) % 1) - 0.5) * 0.35;
      outward.z += (((i * 0.37) % 1) - 0.5) * 0.35;
      outward.y += 0.06 + ((i * 0.29) % 1) * 0.16;
      outward.normalize();
      const height = length * (0.7 + ((i * 0.53) % 1) * 0.6);
      const spike = new THREE.ConeGeometry(radius * (0.85 + ((i * 0.41) % 1) * 0.45), height, 5);
      spike.translate(0, height / 2, 0);
      spike.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), outward));
      spike.translate(point.x, point.y, point.z);
      hatFur.push(spike);
    }
  };
  // Pespunte del ala siguiendo su ondulación.
  const brimStitches = (inner, outer, radius, y, wave, phase = 0.4, count = 44) => {
    const points = [];
    const k = Math.min(1, Math.max(0, (radius - inner) / (outer - inner)));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      points.push(new THREE.Vector3(
        Math.sin(angle) * radius,
        y + Math.sin(angle * 3 + phase) * wave * k * k,
        Math.cos(angle) * radius
      ));
    }
    return points;
  };

  switch (look.hat) {
    case 'wide': {
      // Sombrero de caminante: ala ancha y caída, copa baja con el hundimiento
      // del fieltro y cordón de cuero anudado al lado.
      addHatPart(hatFelt, brimGeometry({ inner: 0.42, outer: 0.685, droop: 0.1, thickness: 0.04, wave: 0.058 }), { y: 0 });
      addBrimEdge(0.69, -0.108, 0.022);
      addHatPart(hatLining, new THREE.TorusGeometry(0.423, 0.01, 4, 40), { y: -0.014, rx: Math.PI / 2 });
      stitchAlong(hatStitches, brimStitches(0.42, 0.685, 0.646, -0.084, 0.048, 0.4, 52), { count: 52, size: 0.008, closed: true });
      const crown = new THREE.LatheGeometry([
        new THREE.Vector2(0.422, 0),
        new THREE.Vector2(0.424, 0.12),
        new THREE.Vector2(0.405, 0.24),
        new THREE.Vector2(0.335, 0.34),
        new THREE.Vector2(0.205, 0.392),
        new THREE.Vector2(0.075, 0.35),
        new THREE.Vector2(0, 0.328),
      ], 36);
      addFolds(crown, { count: 9, amp: 0.012, phase: 0.5, from: 0.03, to: 0.36 });
      dentGeometry(crown, { x: 0, y: 0.33, z: 0.24, radius: 0.2, depth: 0.04 });
      addHatPart(hatFelt, crown, {});
      // Cordón con nudo y dos cabos colgando por delante.
      addHatPart(hatStrap, new THREE.TorusGeometry(0.428, 0.019, 5, 44), { y: 0.078, rx: Math.PI / 2 });
      addHatPart(hatStrap, new THREE.SphereGeometry(0.028, 8, 6), { x: -0.285, y: 0.072, z: 0.315 });
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.011, 0.015, 0.2, 5), { x: -0.315, y: -0.02, z: 0.33, rz: 0.16, rx: 0.1 });
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.009, 0.012, 0.16, 5), { x: -0.245, y: -0.014, z: 0.352, rz: -0.22, rx: 0.12 });
      stitchRing(hatStitches, { radius: 0.425, y: 0.045, count: 30, size: 0.008 });
      break;
    }
    case 'horns': {
      // Casco de cuero hervido: calota de cuatro gajos con costura en relieve,
      // cinta de la frente con remaches y guardanuca con carrilleras. Sin
      // cuernos: es una pieza de armería, no un disfraz.
      addHatPart(hatLeather, new THREE.LatheGeometry([
        new THREE.Vector2(0.422, 0),
        new THREE.Vector2(0.425, 0.08),
        new THREE.Vector2(0.41, 0.18),
        new THREE.Vector2(0.355, 0.27),
        new THREE.Vector2(0.24, 0.34),
        new THREE.Vector2(0, 0.405),
      ], 32), {});
      for (let i = 0; i < 4; i++) {
        const phi = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const seam = [];
        for (let k = 0; k <= 7; k++) {
          const t = k / 7;
          const theta = t * Math.PI * 0.46;
          const radius = 0.425 - t * 0.31;
          seam.push(new THREE.Vector3(
            Math.sin(phi) * radius,
            0.004 + Math.sin(theta) * 0.39,
            Math.cos(phi) * radius
          ));
        }
        addHatPart(hatStrap, tubeFromPoints(seam, 0.015, 4), {});
        stitchAlong(hatStitches, seam.map((p) => p.clone().multiplyScalar(1.01)), { count: 10, size: 0.008 });
      }
      addStrapBand(0.43, 0.075, 0.026, 0.008);
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
        addHatPart(hatMetal, new THREE.SphereGeometry(0.014, 6, 4), {
          x: Math.sin(angle) * 0.435,
          y: 0.026,
          z: Math.cos(angle) * 0.435,
        });
      }
      // Una sola pieza de cuero para carrilleras y nuca, abierta en el rostro.
      addHatPart(hatLeather, bandGeometry({
        radiusTop: 0.425,
        radiusBottom: 0.49,
        top: -0.006,
        bottom: -0.21,
        start: 0.72,
        length: Math.PI * 2 - 1.44,
        radial: 36,
        rings: 4,
        drop: 0.055,
      }), {});
      const guardHem = [];
      for (let i = 0; i <= 22; i++) {
        const phi = 0.72 + (i / 22) * (Math.PI * 2 - 1.44);
        guardHem.push(new THREE.Vector3(
          Math.sin(phi) * 0.492,
          -0.212 - 0.055 * Math.cos(phi),
          Math.cos(phi) * 0.492
        ));
      }
      addHatPart(hatStrap, tubeFromPoints(guardHem, 0.012, 4), {});
      stitchAlong(hatStitches, guardHem, { count: 26, size: 0.008 });
      addHatPart(hatMetal, new THREE.BoxGeometry(0.085, 0.1, 0.018), { y: 0.0, z: 0.428, rx: -0.06 });
      break;
    }
    case 'leaves': {
      // Capucha de cuero: cubre cráneo y nuca, con dobladillo cosido en la
      // abertura del rostro y lazo al cuello.
      const radius = 0.452;
      const height = 0.4;
      const gap = 2.05;
      addHatPart(hatLeather, hoodShellGeometry({ radius, height, gap, flare: 0.1, rings: 16 }), {});
      // Forro claro por dentro: la abertura deja de ser un agujero negro.
      addHatPart(hatLining, hoodShellGeometry({ radius: radius * 0.988, height: height * 0.985, gap, flare: 0.1, rings: 14 }), {});
      for (const side of [1, -1]) {
        const rim = hoodRimPoints({ radius, height, gap, side, rings: 16 });
        addHatPart(hatStrap, tubeFromPoints(rim, 0.014, 5), {});
        stitchAlong(hatStitches, rim, { count: 22, size: 0.009 });
        addFurAlong(rim.slice(8), 30, 0.032, 0.011);
      }
      // Costura dorsal, de la coronilla a la nuca.
      const seam = [];
      for (let k = 0; k <= 7; k++) {
        const theta = (k / 7) * Math.PI * 0.62;
        seam.push(new THREE.Vector3(0, height * Math.cos(theta), -Math.sin(theta) * radius));
      }
      addHatPart(hatStrap, tubeFromPoints(seam, 0.012, 4), {});
      // Dobladillo del borde inferior, de mandíbula a mandíbula.
      const hem = hoodHemPoints({ radius, height, gap, flare: 0.1, radial: 26 });
      addHatPart(hatStrap, tubeFromPoints(hem, 0.013, 4), {});
      stitchAlong(hatStitches, hem, { count: 28, size: 0.009 });
      // Correa al cuello con pasador.
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.016, 0.018, 0.22, 5), { x: -0.06, y: -0.16, z: 0.285, rz: 1.32, rx: 0.3 });
      addHatPart(hatMetal, new THREE.BoxGeometry(0.038, 0.032, 0.024), { y: -0.185, z: 0.322 });
      break;
    }
    case 'dark': {
      // Capucha de paño: pliegues blandos, caída larga en la nuca y vueltas
      // cosidas. La forma es hermana de la capucha de cuero; el material, no.
      const radius = 0.462;
      const height = 0.405;
      const gap = 2.2;
      addHatPart(hatFelt, hoodShellGeometry({
        radius,
        height,
        gap,
        flare: 0.18,
        rings: 18,
        folds: 6,
        foldAmp: 0.012,
        phase: 0.6,
      }), {});
      addHatPart(hatLining, hoodShellGeometry({ radius: radius * 0.968, height: height * 0.98, gap, flare: 0.18, rings: 14 }), {});
      for (const side of [1, -1]) {
        const rim = hoodRimPoints({ radius, height, gap, side, rings: 18 });
        addHatPart(hatStrap, tubeFromPoints(rim, 0.016, 6), {});
        stitchAlong(hatStitches, rim, { count: 24, size: 0.01 });
      }
      // Falda de paño con pliegues sobre la nuca y los hombros.
      // Dobladillo del borde inferior y pasador al cuello.
      const hem = hoodHemPoints({ radius, height, gap, flare: 0.18, radial: 30 });
      addHatPart(hatStrap, tubeFromPoints(hem, 0.015, 4), {});
      stitchAlong(hatStitches, hem, { count: 30, size: 0.01 });
      addHatPart(hatMetal, new THREE.BoxGeometry(0.05, 0.034, 0.026), { y: -0.152, z: 0.33 });
      break;
    }
    case 'crystal': {
      // Diadema rúnica: casquete de cuero ceñido, aro de latón con placas y una
      // gema engastada. Se apoya en la cabeza, no flota.
      addHatPart(hatLeather, capShellGeometry({ radius: 0.416, height: 0.39, radial: 32, rings: 12 }), {});
      // Costura de unión de los dos gajos del casquete.
      const capSeam = [];
      for (let k = 0; k <= 8; k++) {
        const theta = (k / 8) * Math.PI * 0.46;
        capSeam.push(new THREE.Vector3(0, Math.sin(theta) * 0.39, -Math.cos(theta) * 0.416));
      }
      addHatPart(hatStrap, tubeFromPoints(capSeam, 0.009, 4), {});
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.42, 0.422, 0.05, 32, 1, true), { y: 0.014 });
      stitchRing(hatStitches, { radius: 0.422, y: 0.036, count: 34, size: 0.008 });
      addHatPart(hatMetal, new THREE.CylinderGeometry(0.422, 0.423, 0.055, 34, 1, true), { y: 0.095 });
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        addHatPart(hatMetal, new THREE.BoxGeometry(0.06, 0.075, 0.016), {
          x: Math.sin(angle) * 0.424,
          y: 0.095,
          z: Math.cos(angle) * 0.424,
          ry: angle,
        });
      }
      addHatPart(hatMetal, new THREE.CylinderGeometry(0.058, 0.05, 0.03, 8), { y: 0.1, z: 0.42, rx: Math.PI / 2, ry: 0.4 });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 0), magicMat);
      gem.position.set(0, 0.1, 0.434);
      gem.scale.set(0.78, 1.25, 0.7);
      hatGroup.add(gem);
      for (const side of [-1, 1]) {
        const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), magicMat);
        stud.position.set(side * 0.19, 0.1, 0.38);
        hatGroup.add(stud);
      }
      break;
    }
    case 'crown': {
      // Corona de rey mago: aro de latón con puntas, terciopelo por dentro y
      // gemas engastadas al frente. Se ciñe al cráneo en vez de flotar.
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.418, 0.424, 0.104, 34, 1, true), { y: 0.052 });
      addHatPart(hatMetal, new THREE.CylinderGeometry(0.426, 0.432, 0.1, 34, 1, true), { y: 0.052 });
      addHatPart(hatMetal, new THREE.TorusGeometry(0.432, 0.012, 4, 46), { y: 0.102, rx: Math.PI / 2 });
      addHatPart(hatMetal, new THREE.TorusGeometry(0.436, 0.013, 4, 46), { y: 0.002, rx: Math.PI / 2 });
      for (let i = 0; i < 8; i++) {
        const phi = (i / 8) * Math.PI * 2;
        addHatPart(hatMetal, new THREE.ConeGeometry(0.062, 0.13 + (i % 2) * 0.02, 4), {
          x: Math.sin(phi) * 0.43,
          y: 0.16 + (i % 2) * 0.01,
          z: Math.cos(phi) * 0.43,
          ry: phi,
          sz: 0.38,
        });
      }
      for (const [phi, size] of [[0, 0.03], [-0.5, 0.022], [0.5, 0.022], [-0.95, 0.016], [0.95, 0.016]]) {
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), magicMat);
        gem.position.set(Math.sin(phi) * 0.44, 0.052, Math.cos(phi) * 0.44);
        gem.scale.set(0.8, 1.2, 0.55);
        gem.rotation.y = phi;
        hatGroup.add(gem);
      }
      break;
    }
    case 'viking': {
      // Casco vikingo: calota de latón, banda de cuero con remaches, guardanuca
      // y nasal. Los cuernos salen del aro y curvan hacia arriba.
      addHatPart(hatMetal, capShellGeometry({ radius: 0.423, height: 0.33, radial: 32, rings: 10 }), {});
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.427, 0.437, 0.082, 32, 1, true), { y: 0.026 });
      addHatPart(hatStrap, new THREE.TorusGeometry(0.43, 0.009, 4, 44), { y: 0.066, rx: Math.PI / 2 });
      addHatPart(hatStrap, new THREE.TorusGeometry(0.44, 0.01, 4, 44), { y: -0.014, rx: Math.PI / 2 });
      addHatPart(hatStrap, bandGeometry({
        radiusTop: 0.43,
        radiusBottom: 0.472,
        top: -0.012,
        bottom: -0.19,
        start: 0.95,
        length: Math.PI * 2 - 1.9,
        radial: 32,
        rings: 3,
        drop: 0.05,
      }), {});
      for (let i = 0; i < 8; i++) {
        const phi = (i / 8) * Math.PI * 2 + 0.2;
        addHatPart(hatMetal, new THREE.SphereGeometry(0.014, 6, 4), {
          x: Math.sin(phi) * 0.441,
          y: 0.026,
          z: Math.cos(phi) * 0.441,
        });
      }
      // Nasal: tira de metal que baja por la frente hasta la nariz.
      addHatPart(hatMetal, new THREE.BoxGeometry(0.056, 0.13, 0.018), { y: -0.05, z: 0.418, rx: 0.05 });
      addHatPart(hatMetal, new THREE.ConeGeometry(0.031, 0.06, 4), { y: -0.135, z: 0.422, rx: Math.PI, ry: Math.PI / 4 });
      for (const side of [1, -1]) {
        const horn = bentConeGeometry({
          height: 0.3,
          radius: 0.075,
          tip: 0.014,
          bendX: -side * 0.13,
          bendZ: 0.025,
          segments: 9,
          radial: 14,
          belly: 0.62,
        });
        addHatPart(hatHorn, horn, { x: side * 0.39, y: 0.13, rz: -side * 1.16 });
        addHatPart(hatMetal, new THREE.CylinderGeometry(0.084, 0.078, 0.05, 12), {
          x: side * 0.398,
          y: 0.13,
          rz: -side * 1.16,
        });
      }
      break;
    }
    case 'laurel': {
      // Corona de laurel: aro fino de latón con hojas alternas y cintas al
      // final. Abre el frente para dejar ver la cara.
      addHatPart(hatMetal, new THREE.TorusGeometry(0.452, 0.012, 4, 48), { y: 0.008, rx: Math.PI / 2 });
      const gap = 0.5;
      const count = 16;
      for (let i = 0; i < count; i++) {
        const phi = gap + (i / (count - 1)) * (Math.PI * 2 - gap * 2);
        const side = i % 2 === 0 ? 1 : -1;
        // Indexada como el aro: mergeGeometries no mezcla mallas con y sin
        // índice, y la corona entera desaparecía al fusionar las hojas.
        const leaf = mergeVertices(new THREE.OctahedronGeometry(0.075, 0));
        addHatPart(hatMetal, leaf, {
          x: Math.sin(phi) * 0.458,
          y: 0.03 + (i % 2) * 0.03,
          z: Math.cos(phi) * 0.458,
          ry: phi,
          rz: side * 0.75,
          rx: -0.25,
          sx: 0.42,
          sy: 1.35,
          sz: 0.17,
        });
      }
      // Cintas anudadas en la nuca.
      addHatPart(hatStrap, new THREE.BoxGeometry(0.022, 0.13, 0.007), { x: -0.045, y: -0.04, z: -0.458, rz: 0.22, rx: 0.2 });
      addHatPart(hatStrap, new THREE.BoxGeometry(0.018, 0.11, 0.007), { x: 0.015, y: -0.055, z: -0.463, rz: -0.16, rx: 0.16 });
      addHatPart(hatMetal, new THREE.SphereGeometry(0.022, 8, 6), { y: 0.005, z: -0.458, sx: 1.1, sy: 0.8 });
      break;
    }
    case 'earflap': {
      // Casco de cuero cosido: calota de gajos, cresta remachada de la frente a
      // la nuca, orejeras que llegan a la mandíbula y vuelta cosida. Es la
      // pieza de viaje de las estepas, no un yelmo de guerra.
      addHatPart(hatLeather, capShellGeometry({ radius: 0.455, height: 0.385, radial: 30, rings: 12 }), {});
      // Cresta: la costura central que une los dos gajos de la calota.
      const crest = [];
      for (let k = 0; k <= 12; k++) {
        const theta = (k / 12) * Math.PI;
        crest.push(new THREE.Vector3(0, Math.sin(theta) * 0.388, Math.cos(theta) * 0.455));
      }
      addHatPart(hatStrap, tubeFromPoints(crest, 0.014, 4), {});
      stitchAlong(hatStitches, crest.map((p) => new THREE.Vector3(p.x, p.y + 0.009, p.z * 1.012)), { count: 18, size: 0.008 });
      // Vuelta de la frente, con sus dos ribetes y un remache a cada lado.
      addHatPart(hatLeather, new THREE.CylinderGeometry(0.458, 0.469, 0.062, 30, 1, true), { y: 0.012 });
      addHatPart(hatStrap, new THREE.TorusGeometry(0.461, 0.008, 4, 40), { y: 0.043, rx: Math.PI / 2 });
      addHatPart(hatStrap, new THREE.TorusGeometry(0.472, 0.009, 4, 40), { y: -0.019, rx: Math.PI / 2 });
      for (const side of [1, -1]) {
        const start = side > 0 ? Math.PI / 2 - 0.46 : -Math.PI / 2 - 0.46;
        // Orejera: media caña que baja pegada a la mejilla y cubre la oreja.
        addHatPart(hatLeather, bandGeometry({
          radiusTop: 0.45,
          radiusBottom: 0.46,
          top: -0.012,
          bottom: -0.248,
          start,
          length: 0.92,
          radial: 10,
          rings: 4,
        }), {});
        const hem = [];
        for (let i = 0; i <= 10; i++) {
          const phi = start + (i / 10) * 0.92;
          hem.push(new THREE.Vector3(Math.sin(phi) * 0.462, -0.25, Math.cos(phi) * 0.462));
        }
        addHatPart(hatStrap, tubeFromPoints(hem, 0.011, 4), {});
        stitchAlong(hatStitches, hem, { count: 11, size: 0.008 });
        addHatPart(hatMetal, new THREE.SphereGeometry(0.019, 6, 4), {
          x: Math.sin(start + 0.46) * 0.478,
          y: -0.09,
          z: Math.cos(start + 0.46) * 0.478,
        });
      }
      break;
    }
    case 'fur': {
      // Capucha de piel: el cuero cubre cráneo y nuca y el pelo hace la vuelta
      // del rostro y el dobladillo. El pelo no se tiñe; el cuero sí.
      const radius = 0.458;
      const height = 0.405;
      const gap = 2.05;
      addHatPart(hatLeather, hoodShellGeometry({ radius, height, gap, flare: 0.14, rings: 16 }), {});
      addHatPart(hatLining, hoodShellGeometry({ radius: radius * 0.985, height: height * 0.985, gap, flare: 0.14, rings: 14 }), {});
      for (const side of [1, -1]) {
        const rim = hoodRimPoints({ radius, height, gap, side, rings: 16 });
        addHatPart(hatStrap, tubeFromPoints(rim, 0.012, 5), {});
        // Vuelta de pelo que sigue la abertura del rostro.
        addFurAlong(rim.slice(4), 24, 0.055, 0.016);
      }
      const hem = hoodHemPoints({ radius, height, gap, flare: 0.14, radial: 28 });
      addHatPart(hatStrap, tubeFromPoints(hem, 0.014, 5), {});
      addFurAlong(hem, 30, 0.06, 0.017);
      stitchAlong(hatStitches, hem, { count: 26, size: 0.008 });
      break;
    }
    case 'top': {
      // Sombrero de copa: fieltro alto de copa recta, ala corta y cinta con
      // hebilla. La pieza más formal del taller.
      addHatPart(hatFelt, brimGeometry({ inner: 0.42, outer: 0.625, droop: 0.018, thickness: 0.032, wave: 0.014 }), { y: 0.003 });
      addBrimEdge(0.629, -0.02, 0.012);
      addHatPart(hatLining, new THREE.TorusGeometry(0.423, 0.008, 4, 42), { y: -0.006, rx: Math.PI / 2 });
      addHatPart(hatFelt, new THREE.CylinderGeometry(0.37, 0.392, 0.5, 34), { y: 0.25 });
      addHatPart(hatStrap, new THREE.CylinderGeometry(0.394, 0.398, 0.088, 34, 1, true), { y: 0.06 });
      addBuckle(0.06, 0.405, 0.072);
      stitchRing(hatStitches, { radius: 0.372, y: 0.492, count: 32, size: 0.008 });
      break;
    }
    case 'pointy':
    default: {
      // Sombrero de archimago: copa de fieltro con la punta doblada, ala corta
      // y cinta de cuero con hebilla.
      addHatPart(hatFelt, brimGeometry({ inner: 0.42, outer: 0.66, droop: 0.06, thickness: 0.042, wave: 0.038 }), { y: 0.005 });
      addBrimEdge(0.664, -0.066, 0.02);
      addHatPart(hatLining, new THREE.TorusGeometry(0.423, 0.008, 4, 40), { y: -0.008, rx: Math.PI / 2 });
      stitchAlong(hatStitches, brimStitches(0.42, 0.66, 0.632, -0.042, 0.03, 0.4, 46), { count: 46, size: 0.008, closed: true });
      const coneCrown = bentConeGeometry({ height: 0.62, radius: 0.425, tip: 0.05, bendX: 0.18, bendZ: -0.11, segments: 18, radial: 30, belly: 0.68 });
      addFolds(coneCrown, { count: 7, amp: 0.016, phase: 1.2, from: 0.06, to: 0.58 });
      dentGeometry(coneCrown, { x: 0.08, y: 0.32, z: 0.26, radius: 0.3, depth: 0.055 });
      addHatPart(hatFelt, coneCrown, { y: 0.005 });
      addHatPart(hatFelt, new THREE.SphereGeometry(0.052, 8, 6), { x: 0.203, y: 0.683, z: -0.122, sy: 0.58 });
      addStrapBand(0.438, 0.072, 0.052);
      addBuckle(0.052, 0.446, 0.08);
      stitchRing(hatStitches, { radius: 0.437, y: 0.086, count: 28, size: 0.008 });
      break;
    }
  }

  const addHatMesh = (parts, material) => {
    if (!parts.length) return;
    for (const part of parts) if (!part.attributes.color) shadeHatGeometry(part);
    const merged = mergeGeometries(parts, false);
    if (!merged) return;
    hatGroup.add(new THREE.Mesh(merged, material));
  };
  addHatMesh(hatFelt, hatMat);
  addHatMesh(hatLeather, hatLeatherMat);
  addHatMesh(hatStrap, hatStrapMat);
  addHatMesh(hatLining, hatLiningMat);
  addHatMesh(hatMetal, hatMetalMat);
  addHatMesh(hatFur, hatFurMat);
  addHatMesh(hatHorn, hatHornMat);
  addHatMesh(hatStitches, hatStitchMat);

  // ------------------------------------------------------------------ bastón
  const staffGroup = new THREE.Group();
  staffGroup.name = 'Baston';
  staffGroup.scale.setScalar(STAFF_SCALE);
  const staffArt = new THREE.Group();
  // El puño agarra algo por debajo de la punta: el bastón queda apoyado en el
  // suelo (o flotando apenas unos centímetros, siendo mágico) y no a la altura
  // de la cadera como un bastón de juguete.
  staffArt.position.y = -STAFF_GRIP - 0.1;
  staffGroup.add(staffArt);

  // Herrajes y cuero del asta: contera de latón, anillos y una empuñadura
  // envuelta, para que el bastón no sea un cilindro desnudo.
  const staffDeep = lambert(new THREE.Color(percentToHex(look.staffColor)).multiplyScalar(0.55));
  const staffWrapMat = lambert('#4a3322');
  const vineMat = lambert('#4e6b3a');
  const staffMetalMat = new THREE.MeshStandardMaterial({
    color: '#b08b4f',
    roughness: 0.42,
    metalness: 0.45,
    flatShading: true,
  });
  const staffIronMat = new THREE.MeshStandardMaterial({
    color: '#2b2733',
    roughness: 0.55,
    metalness: 0.4,
    flatShading: true,
  });
  staffMat.map = getWoodTexture();
  staffMat.bumpMap = staffMat.map;
  staffMat.bumpScale = 0.03;
  materials.push(staffDeep, staffWrapMat, staffMetalMat, staffIronMat, vineMat);

  // El asta se afina hacia la punta y lleva contera, puño envuelto y
  // abrazaderas de latón: la misma gramática en los seis bastones.
  // El asta es fina de verdad: si el puño es más grueso que la mano, el mago
  // no puede cerrar los dedos y parece que sostiene un poste, no un bastón.
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.04, 2.62, 7, 1), staffMat);
  shaft.position.y = 1.35;
  staffArt.add(shaft);

  const buttCap = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.038, 0.0),
    new THREE.Vector2(0.052, 0.04),
    new THREE.Vector2(0.055, 0.1),
    new THREE.Vector2(0.046, 0.18),
    new THREE.Vector2(0.0, 0.21),
  ], 10), staffMetalMat);
  buttCap.position.y = 0.035;
  staffArt.add(buttCap);

  for (const y of [0.95, 1.57]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.032, 10), staffMetalMat);
    band.position.y = y;
    staffArt.add(band);
  }
  // Puño: manguito de cuero con surcos y una costura en hélice. Se agarra con
  // la mano entera y se lee como cuero, no como una rosca metálica.
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0345, 0.037, 0.56, 9), staffWrapMat);
  sleeve.position.y = 1.29;
  staffArt.add(sleeve);
  for (let i = 0; i < 5; i++) {
    const groove = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0055, 4, 10), staffDeep);
    groove.rotation.x = Math.PI / 2;
    groove.position.y = 1.05 + i * 0.12;
    staffArt.add(groove);
  }
  const seam = [];
  for (let k = 0; k <= 24; k++) {
    const t = k / 24;
    const angle = t * Math.PI * 2 * 3.4;
    seam.push(new THREE.Vector3(Math.cos(angle) * 0.037, 1.02 + t * 0.54, Math.sin(angle) * 0.037));
  }
  staffArt.add(new THREE.Mesh(tubeFromPoints(seam, 0.008, 3), staffDeep));
  for (const [x, y, z, r] of [[0.028, 0.7, 0.008, 0.028], [-0.026, 2.2, -0.016, 0.022]]) {
    const knot = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 4), staffMat);
    knot.position.set(x, y, z);
    staffArt.add(knot);
  }

  // La gema es el único punto saturado del bastón: el emisivo va contenido para
  // que el tone mapping no la lave a blanco y el color se lea a distancia.
  const gemColor = new THREE.Color(look.magic);
  const orbMat = new THREE.MeshStandardMaterial({
    color: gemColor.clone().multiplyScalar(0.62),
    emissive: gemColor.clone(),
    emissiveIntensity: 0.38,
    roughness: 0.34,
    metalness: 0,
    flatShading: true,
  });
  materials.push(orbMat);

  // Cabeza del bastón: un engarce de latón y, sobre él, la gema. Todos
  // comparten el orden contera → asta → puño → abrazadera → engarce → gema,
  // y solo cambia la pieza que la sostiene, para que se lean como un taller.
  const headBase = 2.6;
  const addSocket = (radius = 0.095, height = 0.22, y = headBase) => {
    const cup = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.0, height * 0.02),
      new THREE.Vector2(radius * 0.66, 0.0),
      new THREE.Vector2(radius * 0.74, height * 0.1),
      new THREE.Vector2(radius * 0.86, height * 0.46),
      new THREE.Vector2(radius * 1.06, height * 0.72),
      new THREE.Vector2(radius * 1.02, height * 0.82),
      new THREE.Vector2(radius * 0.7, height * 0.86),
      new THREE.Vector2(radius * 0.56, height * 0.58),
      new THREE.Vector2(0.0, height * 0.44),
    ], 12), staffMetalMat);
    cup.position.y = y;
    staffArt.add(cup);
    return cup;
  };
  // Engaste de joyería: dientes cortos alrededor de la base de la gema.
  const addBezel = (radius, y, count = 6, height = 0.14, material = staffMetalMat) => {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.022, height, 4), material);
      tooth.position.set(Math.cos(angle) * radius, y + height * 0.5, Math.sin(angle) * radius);
      tooth.rotation.y = -angle;
      staffArt.add(tooth);
    }
  };
  const addGem = (y, size, tall = 1.5, { material = orbMat, shape = 'shard' } = {}) => {
    const gem = new THREE.Mesh(
      shape === 'orb' ? new THREE.IcosahedronGeometry(size, 0) : new THREE.OctahedronGeometry(size, 0),
      material
    );
    gem.position.y = y;
    if (shape === 'shard') gem.scale.set(0.78, tall, 0.78);
    staffArt.add(gem);
    return gem;
  };

  let orb = null;
  let glowAnchor = null;
  let glowScale = null;
  switch (look.staff) {
    case 'wood': {
      // Madera viva: raíces de la misma madera que abren la gema.
      addSocket(0.088, 0.22, 2.54);
      addBezel(0.118, 2.68, 5, 0.16, staffMat);
      orb = addGem(2.98, 0.2, 1.75);
      break;
    }
    case 'fire': {
      // Brasero de latón con una corona de llamas y un ascua encendida dentro.
      const bowl = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.09, 0.01),
        new THREE.Vector2(0.16, 0.08),
        new THREE.Vector2(0.185, 0.17),
        new THREE.Vector2(0.17, 0.19),
        new THREE.Vector2(0.1, 0.11),
        new THREE.Vector2(0, 0.08),
      ], 12), staffMetalMat);
      bowl.position.y = 2.56;
      staffArt.add(bowl);
      // Llama: perfil de gota (lleno en la base y afilado arriba), no una púa.
      const flameGeometry = (height, radius) => new THREE.LatheGeometry([
        new THREE.Vector2(0.0, 0),
        new THREE.Vector2(radius * 0.55, height * 0.07),
        new THREE.Vector2(radius, height * 0.34),
        new THREE.Vector2(radius * 0.78, height * 0.6),
        new THREE.Vector2(radius * 0.42, height * 0.82),
        new THREE.Vector2(radius * 0.14, height * 0.94),
        new THREE.Vector2(0.0, height),
      ], 7);
      const flameMat = new THREE.MeshStandardMaterial({
        color: gemColor.clone().multiplyScalar(0.6),
        emissive: gemColor.clone(),
        emissiveIntensity: 0.5,
        roughness: 0.72,
        metalness: 0,
        flatShading: true,
      });
      materials.push(flameMat);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + 0.5;
        const flame = new THREE.Mesh(
          flameGeometry(0.34 + (i % 2) * 0.12, 0.062 + (i % 2) * 0.012),
          flameMat
        );
        flame.position.set(Math.cos(angle) * 0.05, 2.71, Math.sin(angle) * 0.05);
        flame.rotation.set(Math.sin(angle) * 0.22, 0, -Math.cos(angle) * 0.22);
        staffArt.add(flame);
      }
      const core = new THREE.Mesh(flameGeometry(0.5, 0.045), orbMat);
      core.position.y = 2.72;
      staffArt.add(core);
      orb = addGem(2.86, 0.075, 1, { shape: 'orb' });
      glowAnchor = 2.98;
      glowScale = 0.52;
      break;
    }
    case 'ice': {
      // Abanico de esquirlas: una central alta y cuatro que abren el ramillete.
      addSocket(0.082, 0.19, 2.58);
      addBezel(0.11, 2.7, 6, 0.12);
      orb = addGem(3.04, 0.16, 2.4);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + 0.6;
        const shard = addGem(2.94 + (i % 2) * 0.04, 0.075, 2.1 + (i % 2) * 0.45);
        shard.position.x = Math.cos(angle) * 0.09;
        shard.position.z = Math.sin(angle) * 0.09;
        shard.rotation.set(Math.sin(angle) * 0.28, 0, -Math.cos(angle) * 0.28);
      }
      break;
    }
    case 'roots': {
      // Liana que sube por el asta y se enrosca en un nido de raíces.
      const vine = [];
      for (let k = 0; k <= 30; k++) {
        const t = k / 30;
        const angle = t * Math.PI * 2 * 3.2 + 0.6;
        const radius = 0.074 - t * 0.012;
        vine.push(new THREE.Vector3(Math.cos(angle) * radius, 1.62 + t * 0.94, Math.sin(angle) * radius));
      }
      staffArt.add(new THREE.Mesh(tubeFromPoints(vine, 0.019, 4), vineMat));
      addSocket(0.085, 0.22, 2.58);
      orb = addGem(2.94, 0.17, 1, { shape: 'orb' });
      // Nido: un anillo de raíz bajo la gema y cuatro puntas que la abrazan.
      const nest = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.026, 5, 14), vineMat);
      nest.position.y = 2.79;
      nest.rotation.x = Math.PI / 2;
      staffArt.add(nest);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + 0.9;
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.15, 4), staffDeep);
        claw.position.set(Math.cos(angle) * 0.135, 2.87, Math.sin(angle) * 0.135);
        claw.rotation.y = -angle;
        staffArt.add(claw);
      }
      break;
    }
    case 'dark': {
      // Hierro negro: la gema flota dentro de un anillo forjado, sin garra.
      addSocket(0.085, 0.2, 2.56);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.013, 5, 18), staffIronMat);
      ring.position.y = 2.98;
      ring.rotation.set(0.16, 0.42, 0.1);
      staffArt.add(ring);
      const keeper = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.013, 5, 10), staffMetalMat);
      keeper.position.y = 2.77;
      keeper.rotation.x = Math.PI / 2;
      staffArt.add(keeper);
      orb = addGem(2.98, 0.17, 1, { shape: 'orb' });
      break;
    }
    case 'spiral': {
      // Asta tallada en espiral: una arista de la misma madera da vueltas al
      // asta entera y remata en un engarce bajo, pegado a la gema.
      const coil = [];
      for (let k = 0; k <= 54; k++) {
        const t = k / 54;
        const angle = t * Math.PI * 2 * 7.4;
        const radius = 0.046 - t * 0.014;
        coil.push(new THREE.Vector3(Math.cos(angle) * radius, 0.34 + t * 2.02, Math.sin(angle) * radius));
      }
      staffArt.add(new THREE.Mesh(tubeFromPoints(coil, 0.013, 4), staffDeep));
      addSocket(0.072, 0.14, 2.58);
      addBezel(0.094, 2.66, 5, 0.11);
      orb = addGem(2.9, 0.18, 1.85);
      break;
    }
    case 'moon': {
      // Media luna de latón: dos cuernos que suben desde el engarce y abrazan
      // la gema por los lados, sin jaula ni garra.
      addSocket(0.075, 0.16, 2.56);
      const crescent = [];
      for (let k = 0; k <= 28; k++) {
        const a = -Math.PI * 0.78 + (k / 28) * Math.PI * 1.56;
        crescent.push(new THREE.Vector3(Math.sin(a) * 0.2, 2.86 - Math.cos(a) * 0.2, 0));
      }
      staffArt.add(new THREE.Mesh(tubeFromPoints(crescent, 0.021, 5), staffMetalMat));
      orb = addGem(2.86, 0.155, 1, { shape: 'orb' });
      break;
    }
    case 'sun': {
      // Disco solar: aro de latón con rayos alternos y la esfera encastrada en
      // el centro, delante del disco.
      addSocket(0.07, 0.14, 2.56);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.022, 20), staffMetalMat);
      disc.position.y = 2.9;
      disc.rotation.x = Math.PI / 2;
      staffArt.add(disc);
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2;
        const length = i % 2 === 0 ? 0.16 : 0.1;
        const ray = new THREE.Mesh(new THREE.ConeGeometry(0.028, length, 4), staffMetalMat);
        ray.position.set(
          Math.cos(angle) * (0.175 + length / 2),
          2.9 + Math.sin(angle) * (0.175 + length / 2),
          0
        );
        ray.rotation.z = angle - Math.PI / 2;
        staffArt.add(ray);
      }
      orb = addGem(2.9, 0.11, 1, { shape: 'orb' });
      orb.position.z = 0.045;
      break;
    }
    case 'crystal':
    default: {
      // Espolón de cristal engastado en latón, con dientes de joyería.
      addSocket(0.08, 0.26, 2.54);
      addBezel(0.12, 2.68, 6, 0.15);
      orb = addGem(2.98, 0.195, 2.05);
      break;
    }
  }
  if (!orb) {
    orb = new THREE.Mesh(GEO.glow, orbMat);
    orb.position.y = 2.98;
    staffArt.add(orb);
  }
  orb.name = 'Gema';

  const glowMat = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color: look.magic,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloMat = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color: look.magic,
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  materials.push(glowMat, haloMat);
  // El halo se ajusta al tamaño de la gema (el mismo brillo en una esquirla
  // alta que en un orbe) y se centra en ella, no en el engarce.
  orb.geometry.computeBoundingSphere();
  const gemRadius = orb.geometry.boundingSphere.radius * Math.max(orb.scale.x, orb.scale.y, orb.scale.z);
  const glowBase = glowScale ?? gemRadius * 1.6;
  const haloBase = glowBase * 1.45;
  const glow = new THREE.Sprite(glowMat);
  glow.position.copy(orb.position);
  if (glowAnchor !== null) glow.position.y = glowAnchor;
  glow.position.y += gemRadius * 0.12;
  glow.scale.setScalar(glowBase);
  staffArt.add(glow);
  const halo = new THREE.Sprite(haloMat);
  halo.position.copy(glow.position);
  halo.scale.setScalar(haloBase);
  staffArt.add(halo);

  // --------------------------------------------------------------- esqueleto
  let model = null;
  let mixer = null;
  let current = null;
  let headBone = null;
  let handBone = null;
  let skinMaterial = null;
  const skinMeshes = [];
  let tunicMesh = null;
  let skirtMaterials = null;
  let legMaterial = null;

  let fistGroup = null;
  let fistMaterial = null;
  let disposed = false;
  const actions = {};
  const bones = {};
  const glbBases = [];
  let boneAxes = [];
  let boneAxesOn = false;
  let adminCfg = null;
  let loadedOnce = false;
  let currentElement = null;

  function adminValue(key, fallback) {
    const value = adminCfg ? adminCfg[key] : undefined;
    return Number.isFinite(value) ? value : fallback;
  }

  function adminFlag(key, fallback) {
    const value = adminCfg ? adminCfg[key] : undefined;
    return typeof value === 'boolean' ? value : fallback;
  }
  // El bastón se coloca cada frame respecto a la muñeca, no respecto a la
  // orientación de la mano: así el asta sigue vertical y el puño no se separa
  // de la manga cuando el brazo gira.
  const gripWorld = new THREE.Vector3();
  const gripOffsetWorld = new THREE.Vector3();
  const gripQuat = new THREE.Quaternion();
  const rigQuat = new THREE.Quaternion();
  const handQuat = new THREE.Quaternion();
  let staffReady = false;

  function placeStaff(sway = 0, bob = 0) {
    if (!handBone) return;
    handBone.updateWorldMatrix(true, false);
    handBone.getWorldPosition(gripWorld);
    // Nadando el cuerpo va tumbado, pero el bastón se mantiene enhiesto y
    // fuera del agua: se toma el giro del grupo (solo el rumbo), no el del rig.
    if (swimLean > 0.25 && rig.parent) rig.parent.getWorldQuaternion(rigQuat);
    else rig.getWorldQuaternion(rigQuat);
    gripWorld.add(gripOffsetWorld.copy(GRIP_OFFSET).applyQuaternion(rigQuat));
    gripWorld.y += GRIP_LIFT + bob;
    staffGroup.position.copy(handBone.worldToLocal(gripWorld));
    tempEuler.set(sway * 0.6, 0, sway);
    gripQuat.setFromEuler(tempEuler).premultiply(rigQuat);
    handBone.getWorldQuaternion(handQuat);
    staffGroup.quaternion.copy(handQuat.invert().multiply(gripQuat));
  }

  // ------------------------------------------------------- ajustes de admin

  function applyAdminBody() {
    const s = adminValue('size.scale', 1);
    group.scale.set(s * adminValue('size.x', 1), s * adminValue('size.y', 1), s * adminValue('size.z', 1));
    if (headBone) headBone.scale.setScalar(adminValue('size.head', 1));
    if (bones.Spine) bones.Spine.scale.setScalar(adminValue('size.torso', 1));
    stretchBone(bones.UpperArm_L, adminValue('size.arms', 1));
    stretchBone(bones.UpperArm_R, adminValue('size.arms', 1));
    stretchBone(bones.UpperLeg_L, adminValue('size.legs', 1));
    stretchBone(bones.UpperLeg_R, adminValue('size.legs', 1));
    // Las piernas más largas hunden los pies: se sube el rig lo justo para que
    // la planta vuelva a tocar el suelo.
    legLift = (adminValue('size.legs', 1) - 1) * 0.79 * MODEL_SCALE;
    rig.position.y = legLift;
  }

  function applyAdminAppearance() {
    if (!adminCfg) return;
    const tint = {
      Tunica: percentToHex(adminCfg['look.robe']),
      Piel: percentToHex(adminCfg['look.skin']),
      Pelo: percentToHex(adminCfg['look.hair']),
      Detalle: adminCfg['look.detail'] === '#ffffff' ? null : percentToHex(adminCfg['look.detail']),
    };
    const finish = adminCfg['look.material'] || 'original';
    const styleProps = {
      mate: { roughness: 1, metalness: 0 },
      satinado: { roughness: 0.32, metalness: 0.16 },
      metalico: { roughness: 0.24, metalness: 0.82 },
    }[finish];
    const emissive = adminValue('look.emissive', 0);
    for (const base of glbBases) {
      const material = base.material;
      if (base.name === 'Piel') {
        // El tono va dentro del mapa: multiplicar además el color blanco de la
        // textura teñiría también ojos y labios. Se regenera solo si cambia.
        const next = tintSkinTexture(base.skinSource || material.map, tint.Piel, tint.Pelo);
        if (material.map !== next) {
          material.map = next;
          material.needsUpdate = true;
        }
        material.color.set('#ffffff');
        material.emissive.set(0x000000);
        material.emissiveIntensity = 0;
        material.roughness = styleProps ? styleProps.roughness : 0.96;
        material.metalness = styleProps ? styleProps.metalness : 0;
        continue;
      }
      const color = tint[base.name];
      if (color) material.color.set(color);
      else material.color.copy(base.color);
      if (styleProps) {
        material.roughness = styleProps.roughness;
        material.metalness = styleProps.metalness;
      } else {
        material.roughness = base.roughness;
        material.metalness = base.metalness;
      }
      if (material.emissive) {
        material.emissive.copy(material.color);
        material.emissiveIntensity = emissive;
      }
    }

    const robe = percentToHex(adminCfg['look.robe']);
    const hatColor = percentToHex(adminCfg['look.hatColor']);
    if (skirtMaterials) {
      const cloth = (material, color, roughness, metalness) => {
        material.color.copy(color);
        material.emissive.copy(color);
        material.emissiveIntensity = emissive;
        material.roughness = styleProps ? styleProps.roughness : roughness;
        material.metalness = styleProps ? styleProps.metalness : metalness;
      };
      cloth(skirtMaterials.fabric, skirtTone(robe), 0.88, 0);
      cloth(skirtMaterials.trim, new THREE.Color(TRIM_TONE), 0.5, 0.18);
      cloth(skirtMaterials.belt, beltTone(hatColor), 0.78, 0.03);
    }
    if (legMaterial) {
      const tone = legTone(robe);
      legMaterial.color.copy(tone);
      legMaterial.emissive.copy(tone);
      legMaterial.emissiveIntensity = emissive;
      legMaterial.roughness = styleProps ? styleProps.roughness : 0.92;
      legMaterial.metalness = styleProps ? styleProps.metalness : 0;
    }
    const staffColor = percentToHex(adminCfg['look.staffColor']);
    const magic = percentToHex(adminCfg['look.magic']);

    const orbColor = currentElement || magic;
    hatMat.color.set(hatColor);
    hatLeatherMat.color.set(hatColor).lerp(LEATHER_TONE, 0.34);
    hatStrapMat.color.set(hatColor).lerp(LEATHER_TONE, 0.58).multiplyScalar(0.9);
    staffMat.color.set(staffColor);
    magicMat.color.set(magic);
    magicMat.emissive.set(magic);
    magicMat.emissiveIntensity = 0.4 + emissive;
    darkMat.color.set(robe).multiplyScalar(0.35);
    orbMat.color.set(orbColor).multiplyScalar(0.62);
    orbMat.emissive.set(orbColor);
    glowMat.color.set(orbColor);
    haloMat.color.set(orbColor);

    hatPivot.visible = adminFlag('look.hatVisible', true);
    staffGroup.visible = adminFlag('look.staffVisible', true);
    if (fistMaterial) {
      fistMaterial.color.set(tint.Piel);
      fistMaterial.emissive.copy(fistMaterial.color).multiplyScalar(0.06);
      if (styleProps) {
        fistMaterial.roughness = styleProps.roughness;
        fistMaterial.metalness = styleProps.metalness;
      } else {
        fistMaterial.roughness = 0.92;
        fistMaterial.metalness = 0;
      }
    }
    shadow.visible = adminFlag('look.shadow', true) && !dead;
    setHatScale(
      hatGroup,
      (hatGroup.userData.fitScale ?? HAT_SCALE * hatFit(look.hat)) * adminValue('size.hat', 1),
      hatGroup.userData.fitDepth ?? 1
    );
    staffGroup.scale.setScalar(STAFF_SCALE * adminValue('size.staff', 1) * GRIP_PARENT);
  }

  function setBoneAxes(enabled) {
    const targets = Object.values(bones);
    if (!enabled) {
      if (!boneAxes.length) return;
      for (const helper of boneAxes) {
        helper.parent?.remove(helper);
        helper.geometry?.dispose();
        helper.material?.dispose();
      }
      boneAxes = [];
      boneAxesOn = false;
      return;
    }
    if (boneAxesOn && boneAxes.length === targets.length) return;
    for (const helper of boneAxes) {
      helper.parent?.remove(helper);
      helper.geometry?.dispose();
      helper.material?.dispose();
    }
    boneAxes = [];
    for (const bone of targets) {
      const helper = new THREE.AxesHelper(0.32);
      helper.material.depthTest = false;
      helper.material.transparent = true;
      helper.renderOrder = 50;
      bone.add(helper);
      boneAxes.push(helper);
    }
    boneAxesOn = true;
  }

  function clipSpeed(name) {
    let speed = adminValue('anim.master', 1);
    if (name === 'idle') speed *= adminValue('anim.idle', 1);
    else if (name === 'walk') speed *= adminValue('anim.walk', 1);
    else if (name === 'run') speed *= adminValue('anim.run', 1);
    else if (name === 'cast') speed *= adminValue('anim.cast', 1) * adminValue('magic.castSpeed', 1);
    return Math.max(0, speed);
  }

  function applyClipSpeeds() {
    for (const [name, action] of Object.entries(actions)) action.setEffectiveTimeScale(clipSpeed(name));
  }

  function play(name, fade = 0.18) {
    const next = actions[name];
    if (!next || next === current) return;
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(clipSpeed(name));
    next.setEffectiveWeight(1);
    // Andar y correr comparten la fase del paso: al cambiar de uno a otro el
    // pie que apoya no salta de sitio a mitad de zancada.
    const from = current ? current.getClip().name : null;
    if ((name === 'walk' || name === 'run') && (from === 'walk' || from === 'run')) {
      const fromDuration = current.getClip().duration || 1;
      const toDuration = next.getClip().duration || 1;
      next.time = ((current.time % fromDuration) / fromDuration) * toDuration;
    }
    const scale = adminValue('anim.transition', 0.18) / 0.18;
    if (current) next.crossFadeFrom(current, Math.max(0, fade * scale), false);
    next.play();
    current = next;
  }

  loadAsset()
    .then((gltf) => {
      if (disposed) return;
      model = cloneSkinned(gltf.scene);
      model.scale.setScalar(MODEL_SCALE);
      model.traverse((object) => {
        if (object.isMesh) {
          object.frustumCulled = false;
              if (style === 'hechicera' && (object.material?.name === 'Tunica' || object.material?.name === 'Piel')) {
            object.geometry = object.geometry.clone();
            if (object.material.name === 'Tunica') {
              tunicMesh = object;
              shapeHechicera(object.geometry, object.skeleton);
            } else shapeHechiceraFace(object.geometry);
          }
          const material = object.material.clone();
          const field = TINTS[material.name];
          if (field && look[field]) {
            // El pelo usa una textura neutra (luminancia) desde el GLB: así el
            // color elegido manda y las luces y sombras del mechón se conservan.
            material.color.set(look[field]);
          }
          let skinSource = null;
          if (material.name === 'Piel') {
            skinMaterial = material;
            skinMeshes.push(object);
            skinSource = material.map;
            // El mapa de normales añadía grano a la piel. El color viene del
            // atlas original; el tono del taller se aplica en el mapa, no
            // multiplicando toda la textura.
            material.normalMap = null;
            material.map = tintSkinTexture(skinSource, percentToHex(look.skin), percentToHex(look.hair), style === 'hechicera');
            material.color.set('#ffffff');
            material.emissive.set(0x000000);
            material.emissiveIntensity = 0;
            material.roughness = 0.96;
            material.metalness = 0;
          }
          material.roughness = Math.min(1, material.roughness ?? 0.9);
          if (style === 'hechicera' && material.name === 'Detalle') {
            object.geometry = object.geometry.clone();
            if (splitHechiceraLegs(object.geometry)) {
              legMaterial = new THREE.MeshStandardMaterial({
                name: 'PiernasHechicera',
                color: legTone(percentToHex(look.robe || '#5b4bd6')),
                roughness: 0.92,
                metalness: 0,
                flatShading: true,
                side: THREE.DoubleSide,
              });
              materials.push(legMaterial);
              object.material = [material, legMaterial];
            } else object.material = material;
          } else object.material = material;
          materials.push(material);
          glbBases.push({
            material,
            name: material.name,
            color: material.color.clone(),
            emissive: material.emissive ? material.emissive.clone() : new THREE.Color(0x000000),
            emissiveIntensity: material.emissiveIntensity ?? 0,
            roughness: material.roughness ?? 0.9,
            metalness: material.metalness ?? 0,
            skinSource,
          });
        }
        if (object.isBone) {
          bones[object.name] = object;
          if (object.name === 'Head') headBone = object;
          if (object.name === 'Hand_L') handBone = object;
        }
      });
      rig.add(model);
      loadedOnce = true;
      if (style === 'hechicera' && headBone) {
        // La melena se apoya encima del corte del modelo; sin ella la cabeza
        // se sigue leyendo como la del mago.
        const hair = createHechiceraHair(look.hair || '#6b3f28', coversCrown(look.hat));
        headBone.add(hair.group);
        materials.push(hair.material);
        // Con la melena ya construida se mide y se apoya el gorro encima.
        fitHatToHead(hatGroup, hatPivot, hair.group, coversCrown(look.hat));
        const face = createHechiceraFaceDetails(skinMeshes, headBone);
        headBone.add(face.group);
        materials.push(...face.materials);
        if (tunicMesh) {
          const skirt = createHechiceraSkirt(
            percentToHex(look.robe || '#5b4bd6'),
            percentToHex(look.hatColor || '#2b2440'),
            tunicMesh
          );
          tunicMesh.parent.add(skirt.mesh);
          skirtMaterials = skirt.materials;
          materials.push(skirtMaterials.fabric, skirtMaterials.trim, skirtMaterials.belt);
        }
      }
      if (headBone) headBone.add(hatPivot);
      if (handBone) {
        handBone.add(staffGroup);
        // La mano abierta se oculta encogiéndola contra la muñeca. El bastón
        // compensa la escala para conservar su tamaño y su distancia al puño.
        handBone.scale.setScalar(HAND_HIDE_SCALE);
        staffGroup.scale.setScalar(STAFF_SCALE * GRIP_PARENT);
      }
      // El puño se cuelga del bastón, no de la mano: así el asta queda dentro
      // de la palma y los dedos la envuelven en todo el rango de la muñeca.
      if (skinMaterial) {
        fistGroup = createGripFist({ color: percentToHex(look.skin) });
        fistMaterial = fistGroup.userData.material;
        fistMaterial.emissive.copy(fistMaterial.color).multiplyScalar(0.06);
        fistMaterial.emissiveIntensity = 1;
        // El puño se centra a la altura de la muñeca, sobre el manguito del
        // asta, no al pie del bastón.
        fistGroup.position.y = -0.05;
        // El grupo del bastón viene escalado por el modelo; el puño se modela
        // en unidades de mundo para conservar la proporción con la mano.
        fistGroup.scale.setScalar(1 / (STAFF_SCALE * MODEL_SCALE));
        staffGroup.add(fistGroup);
        materials.push(fistMaterial);
      }
      applyAdminAppearance();
      applyAdminBody();
      applyClipSpeeds();
      if (adminFlag('debug.bones', false)) setBoneAxes(true);

      mixer = new THREE.AnimationMixer(model);
      for (const name of CLIPS) {
        const clip = THREE.AnimationClip.findByName(gltf.animations, name);
        if (!clip) continue;
        const action = mixer.clipAction(clip);
        if (ONE_SHOT.has(name)) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        actions[name] = action;
      }      applyClipSpeeds();
      play('idle', 0);
      mixer.update(0);

      model.updateMatrixWorld(true);
      if (handBone) {
        staffReady = true;
        placeStaff();
      }
    })
    .catch((error) => {
      console.error('No se pudo cargar el mago:', error);
    });

  let castTimer = 0;
  // Ventana en la que el evento del servidor se considera el eco del casteo
  // que el cliente ya anticipó. Un casteo nuevo del jugador la reinicia.
  let castConfirm = 0;
  let hitTimer = 0;
  let startTimer = 0;
  let stopTimer = 0;
  let wasMoving = false;
  let dead = false;
  // Inclinación del cuerpo al nadar, suavizada para no dar un tirón en la orilla.
  let swimLean = 0;
  // Salto: la escena entrega la altura y la velocidad reales; aquí se convierten
  // en recogida de piernas al subir, extensión al caer y flexión al aterrizar.
  let airBlend = 0;
  let airRise = 0;
  let lastAirVy = 0;
  let landKick = 0;
  let wasAirborne = false;
  // Pisada: se lee la fase del propio clip, así el peso cae cuando el pie toca
  // el suelo y no con un temporizador aparte que se desincroniza al correr.
  let stepPhase = 0;
  let stepIndex = -1;
  let stepCount = 0;
  let strideW = 0;
  let legLift = 0;

  // Mirada. Los ojos van pintados en la cara, así que el gesto nace del cuello:
  // la cabeza abre el giro, el pecho lo acompaña un poco y, quieto, el mago
  // reparte miradas a los lados en lugar de quedarse siempre de frente. Sin
  // esto la cara se quedaba clavada aunque el cuerpo apuntara a otro lado.
  const GAZE_YAW = 0.52;
  const GAZE_PITCH = 0.26;
  let gazeTargetYaw = 0;
  let gazeTargetPitch = 0;
  let gazeYaw = 0;
  let gazePitch = 0;
  let gazeHold = 0;
  let glanceTimer = 1.4 + Math.random() * 2.4;

  // Los gestos procedurales se suman a la pose del clip con rotateX/Y/Z. Si el
  // clip no anima ese hueso, la rotación se queda pegada en el hueso y se iría
  // sumando fotograma a fotograma: el mago acababa girando sobre su propia
  // cadera al quedarse quieto. Se guarda la pose limpia justo después del mixer
  // y se restaura antes del siguiente, así cada fotograma parte de cero.
  const poseBones = [
    'Hips', 'Spine', 'Chest', 'Neck', 'Head',
    'UpperLeg_L', 'UpperLeg_R', 'LowerLeg_L', 'LowerLeg_R',
    'UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R',
  ];
  const basePose = new Map();

  function restorePose() {
    for (const [bone, quaternion] of basePose) bone.quaternion.copy(quaternion);
  }

  function snapshotPose() {
    for (const name of poseBones) {
      const bone = bones[name];
      if (!bone) continue;
      let quaternion = basePose.get(bone);
      if (!quaternion) {
        quaternion = new THREE.Quaternion();
        basePose.set(bone, quaternion);
      }
      quaternion.copy(bone.quaternion);
    }
  }

  function updateGaze(dt, moving) {
    const gain = adminFlag('anim.secondary', true) ? adminValue('anim.head', 1) : 0;
    if (dead) {
      gazeTargetYaw = 0;
      gazeTargetPitch = 0;
      gazeHold = 0;
    } else if (gazeHold > 0) {
      // Mirada fijada desde fuera (el taller, por ejemplo).
      gazeHold = Math.max(0, gazeHold - dt);
    } else if (!moving) {
      glanceTimer -= dt;
      if (glanceTimer <= 0) {
        glanceTimer = 2.4 + Math.random() * 3.6;
        if (Math.random() < 0.38) {
          // Revisa el bastón de reojo.
          gazeTargetYaw = (Math.random() < 0.5 ? 1 : -1) * 0.44;
          gazeTargetPitch = 0.2;
        } else {
          gazeTargetYaw = (Math.random() * 2 - 1) * 0.4;
          gazeTargetPitch = (Math.random() * 2 - 1) * 0.09;
        }
      }
    } else {
      // Al andar vuelve al frente, con un poco más de prisa que un giro normal.
      const back = Math.min(1, dt * 2.6);
      gazeTargetYaw *= 1 - back;
      gazeTargetPitch *= 1 - back;
    }
    const ease = 1 - Math.exp(-dt * (gazeHold > 0 ? 8.5 : 4));
    gazeYaw += (gazeTargetYaw - gazeYaw) * ease;
    gazePitch += (gazeTargetPitch - gazePitch) * ease;
    if (!bones.Head) return;
    bones.Head.rotateY(gazeYaw * gain);
    bones.Head.rotateX(-gazePitch * gain);
    bones.Spine?.rotateY(gazeYaw * gain * 0.16);
  }

  // Cuerpo al andar. El clip mueve los pies, pero el peso, la cadera y los
  // hombros apenas se notaban y el mago patinaba como un maniquí. Aquí se
  // endereza la espalda y el peso cae sobre el pie que apoya.
  function applyStride(dt, moving, running, air) {
    const amp = adminFlag('anim.secondary', true) ? adminValue('anim.step', 1) : 0;
    const target = moving && air < 0.5 ? (running ? 1 : 0.72) : 0;
    strideW += (target - strideW) * Math.min(1, dt * (target > strideW ? 9 : 5));
    const walking = current && (current.getClip().name === 'walk' || current.getClip().name === 'run');
    if (walking) {
      const duration = current.getClip().duration || 1;
      const phase = (current.time / duration) % 1;
      stepPhase = phase;
      // Dos apoyos por ciclo. El contador deja que el sonido del paso caiga
      // exactamente cuando el pie toca el suelo.
      const index = Math.floor(phase * 2);
      if (index !== stepIndex) {
        if (stepIndex >= 0) stepCount++;
        stepIndex = index;
      }
    } else {
      stepIndex = -1;
      stepPhase += (0 - stepPhase) * Math.min(1, dt * 4);
    }
    const w = strideW * amp;
    if (w <= 0.001) return;
    const p = stepPhase * Math.PI * 2;
    // Al esprintar el centro de gravedad se adelanta: el torso se inclina y el
    // cuello compensa para no perder la mirada al frente.
    if (running) {
      bones.Spine?.rotateX(-0.08 * w);
      bones.Chest?.rotateX(-0.05 * w);
      bones.Neck?.rotateX(0.05 * w);
    }
    // La cadera baja en el apoyo y sube al pasar el pie; sin esto el mago
    // flota por el mapa con las piernas moviéndose debajo.
    const ground = 0.5 + 0.5 * Math.cos(p * 2);
    rig.position.y = legLift - 0.065 * ground * w * (running ? 1.25 : 1);
    const sway = Math.sin(p);
    // Erguido: se quita la chepa del clip, el pecho sale y la cabeza queda
    // nivelada para que no parezca que mira el suelo.
    bones.Spine?.rotateX(-0.2 * w);
    bones.Chest?.rotateX(-0.13 * w);
    // El cuello se endereza para mirar al frente, no al suelo.
    bones.Neck?.rotateX(-0.1 * w);
    // Peso sobre el pie que apoya y hombros en contra del giro de la cadera.
    bones.Hips?.rotateZ(sway * 0.075 * w);
    bones.Spine?.rotateZ(-sway * 0.04 * w);
    bones.Chest?.rotateY(-sway * 0.1 * w);
    bones.Head?.rotateY(sway * 0.022 * w);
  }

  // Salto: piernas recogidas al subir, casi extendidas al caer, y una flexión
  // corta al aterrizar proporcional a la velocidad del golpe. Se aplica sobre
  // la pose que dejó el mixer, así que no ensucia los clips ni se acumula.
  function applyAirPose(air, rise, crouch) {
    const amp = adminValue('anim.air', 1);
    if (amp <= 0.001) return;
    if (air > 0.001) {
      const up = Math.max(0, rise);
      const down = Math.max(0, -rise);
      const w = air * amp;
      // Recogida: la rodilla sube por delante y el talón se mete debajo, como
      // cuando se salta de verdad. Al caer las piernas se abren para buscar
      // el suelo.
      bones.UpperLeg_L?.rotateX((-0.95 * up - 0.22 * down) * w);
      bones.UpperLeg_R?.rotateX((-0.7 * up + 0.12 * down) * w);
      bones.LowerLeg_L?.rotateX((1.5 * up + 0.4 * down) * w);
      bones.LowerLeg_R?.rotateX((1.25 * up + 0.48 * down) * w);
      // Brazos: el libre sube y el del bastón se recoge para que el asta no
      // pegue con la cabeza.
      bones.UpperArm_R?.rotateZ(-0.5 * w);
      bones.UpperArm_R?.rotateX(-0.35 * w);
      bones.Forearm_R?.rotateX(-0.5 * w);
      bones.UpperArm_L?.rotateZ(0.22 * w);
      bones.UpperArm_L?.rotateX(-0.3 * w);
      bones.Forearm_L?.rotateX(-0.35 * w);
      bones.Spine?.rotateX((0.08 * up - 0.06 * down) * w);
      bones.Chest?.rotateX(0.05 * up * w);
      // Al caer mira el punto de aterrizaje, no el horizonte.
      bones.Neck?.rotateX((0.2 * down - 0.12 * up) * w);
    }
    if (crouch > 0.001) {
      const c = crouch * amp;
      bones.UpperLeg_L?.rotateX(-0.62 * c);
      bones.UpperLeg_R?.rotateX(-0.58 * c);
      bones.LowerLeg_L?.rotateX(1.05 * c);
      bones.LowerLeg_R?.rotateX(0.98 * c);
      bones.Spine?.rotateX(0.3 * c);
      bones.Chest?.rotateX(0.14 * c);
      bones.Neck?.rotateX(-0.26 * c);
      bones.UpperArm_L?.rotateX(0.34 * c);
      bones.UpperArm_R?.rotateX(0.3 * c);
      rig.position.y = legLift - 0.32 * c;
    }
  }

  // Nado: el cuerpo se inclina, la mano libre barre el agua, las piernas
  // patalean y la cabeza se levanta para no tragar agua. Se suma después del
  // mixer igual que el resto de gestos procedurales.
  function applySwimPose(time) {
    if (!adminFlag('anim.secondary', true) || dead) return;
    if (adminValue('anim.master', 1) <= 0.001) return;
    const amp = adminValue('anim.accessory', 1);
    if (amp <= 0.001) return;
    const stroke = Math.sin(time * 2.6);
    bones.Spine?.rotateX(0.24 + stroke * 0.04);
    bones.Chest?.rotateX(0.1);
    bones.Neck?.rotateX(-0.5);
    bones.Head?.rotateX(-0.28);
    // La mano izquierda sostiene el bastón: se mueve poco para que el asta no
    // barra el agua ni cruce el cuerpo.
    if (bones.UpperArm_L) {
      bones.UpperArm_L.rotateZ((0.6 + stroke * 0.06) * amp);
      bones.UpperArm_L.rotateX((-0.42 - stroke * 0.1) * amp);
      bones.Forearm_L?.rotateX(-0.3 * amp);
    }
    // La derecha es la que nada: barre por delante del pecho y vuelve.
    if (bones.UpperArm_R) {
      bones.UpperArm_R.rotateZ((-0.35 - stroke * 0.2) * amp);
      bones.UpperArm_R.rotateY((0.5 + stroke * 0.55) * amp);
      bones.UpperArm_R.rotateX((-0.3 - Math.max(0, stroke) * 0.35) * amp);
      bones.Forearm_R?.rotateX((-0.5 - Math.max(0, stroke) * 0.4) * amp);
    }
    const kick = Math.sin(time * 5.4);
    bones.UpperLeg_L?.rotateX((kick * 0.34 - 0.05) * amp);
    bones.UpperLeg_R?.rotateX((-kick * 0.34 - 0.05) * amp);
    bones.LowerLeg_L?.rotateX((0.24 - kick * 0.2) * amp);
    bones.LowerLeg_R?.rotateX((0.24 + kick * 0.2) * amp);
  }

  // Movimiento secundario procedural: se suma DESPUÉS del mixer, así que no
  // ensucia los clips ni se acumula entre fotogramas.
  function applySecondary(time, moving, running) {
    if (!adminFlag('anim.secondary', true) || dead) return;
    if (adminValue('anim.master', 1) <= 0.001) return;
    const gait = (moving ? (running ? 11 : 7) : 1.6) * adminValue('anim.master', 1);
    const swing = Math.sin(time * gait);
    const armAmt = (adminValue('anim.arm', 1) - 1) * 0.16;
    if (armAmt) {
      bones.UpperArm_L?.rotateY(swing * armAmt);
      bones.UpperArm_R?.rotateY(-swing * armAmt);
    }
    const torsoAmt = (adminValue('anim.torso', 1) - 1) * 0.05;
    if (torsoAmt) {
      bones.Spine?.rotateZ(Math.sin(time * gait * 0.5 + 0.3) * torsoAmt);
      bones.Spine?.rotateX(Math.sin(time * gait + 0.8) * torsoAmt * 0.6);
    }
    const headAmt = (adminValue('anim.head', 1) - 1) * 0.09;
    if (headAmt) {
      bones.Head?.rotateY(Math.sin(time * 0.9 + 0.5) * headAmt);
      bones.Head?.rotateX(Math.sin(time * 0.7) * headAmt * 0.6);
    }
    const clothAmt = (adminValue('anim.cloth', 1) - 1) * 0.06;
    if (clothAmt) bones.Hips?.rotateZ(Math.sin(time * gait + 0.4) * clothAmt);
  }

  // Fases del lanzamiento sobre la pose del clip: recogida, golpe y vuelta.
  // El clip ya mueve el brazo; esta capa añade el peso del torso, el contragolpe
  // de la cabeza y la mano libre, que es lo que separa un gesto de un maniquí.
  function applyCastPose() {
    const amp = adminFlag('anim.secondary', true) ? adminValue('anim.castBody', 1) : 0;
    if (amp <= 0.001 || castTimer <= 0) return;
    const p = 1 - Math.min(1, castTimer / CAST_DURATION);
    const wind = Math.min(1, p / 0.3);
    const snap = Math.min(1, Math.max(0, (p - 0.3) / 0.12));
    const settle = Math.min(1, Math.max(0, (p - 0.42) / 0.5));
    const windAmt = Math.sin((wind * Math.PI) / 2) * (1 - snap);
    const snapAmt = Math.sin((snap * Math.PI) / 2) * (1 - settle);
    const w = amp;
    bones.Spine?.rotateY(-0.16 * windAmt * w + 0.12 * snapAmt * w);
    bones.Chest?.rotateY(-0.1 * windAmt * w + 0.08 * snapAmt * w);
    bones.Spine?.rotateX(0.1 * windAmt * w - 0.14 * snapAmt * w);
    bones.Chest?.rotateX(0.06 * windAmt * w - 0.08 * snapAmt * w);
    bones.Head?.rotateY(0.06 * windAmt * w - 0.04 * snapAmt * w);
    // El brazo del bastón sube al cargar y acompaña el impulso al soltar.
    bones.UpperArm_L?.rotateX(-0.34 * windAmt * w + 0.42 * snapAmt * w);
    bones.UpperArm_L?.rotateZ(0.12 * windAmt * w - 0.1 * snapAmt * w);
    bones.Forearm_L?.rotateX(-0.18 * windAmt * w + 0.26 * snapAmt * w);
    // La mano libre apunta al objetivo y frena el retroceso.
    bones.UpperArm_R?.rotateX(-0.2 * windAmt * w + 0.3 * snapAmt * w);
    bones.UpperArm_R?.rotateZ(-0.08 * windAmt * w + 0.12 * snapAmt * w);
    bones.Forearm_R?.rotateX(-0.16 * windAmt * w);
  }

  // Reacción al daño: el pecho se echa atrás, la cabeza rompe la línea y los
  // brazos pierden la pose de reposo. Se apaga en medio segundo para que una
  // ráfaga no deje al mago doblado de forma permanente.
  function applyHitPose() {
    const amp = adminFlag('anim.secondary', true) ? adminValue('anim.hitBody', 1) : 0;
    if (amp <= 0.001 || hitTimer <= 0) return;
    const p = 1 - Math.min(1, hitTimer / HIT_DURATION);
    const snap = Math.sin(Math.min(1, p * 2.4) * (Math.PI / 2));
    const fade = Math.max(0, 1 - p * 1.55);
    const w = amp * snap * fade;
    bones.Spine?.rotateX(0.22 * w);
    bones.Chest?.rotateX(0.12 * w);
    bones.Head?.rotateX(-0.24 * w);
    bones.UpperArm_L?.rotateX(0.18 * w);
    bones.UpperArm_R?.rotateX(0.2 * w);
    bones.Hips?.rotateZ(0.05 * w);
  }

  const api = {
    group,
    rig,
    look,
    shadow,
    get loaded() {
      return !!model;
    },
    get dead() {
      return dead;
    },
    get clip() {
      return current ? current.getClip().name : null;
    },
    // Pisadas completadas y fase del ciclo: la escena usa el contador para
    // que el sonido del paso caiga justo en el apoyo del pie.
    get steps() {
      return stepCount;
    },
    get stepPhase() {
      return stepPhase;
    },
    get airborne() {
      return airBlend > 0.35;
    },
    get clipInfo() {
      if (!current) return { name: null, time: 0, duration: 1, paused: adminFlag('anim.paused', false) };
      const duration = current.getClip().duration || 1;
      return {
        name: current.getClip().name,
        time: current.time / duration,
        duration,
        paused: adminFlag('anim.paused', false),
      };
    },
    get castPhase() {
      return castTimer > 0 ? 1 - Math.min(1, castTimer / CAST_DURATION) : 0;
    },
    get height() {
      return 4.5 * MODEL_SCALE * group.scale.y + rig.position.y * group.scale.y;
    },
    get bones() {
      return bones;
    },
    applyAdmin(cfg) {
      adminCfg = cfg;
      applyAdminBody();
      applyAdminAppearance();
      applyClipSpeeds();
      setBoneAxes(adminFlag('debug.bones', false));
    },
    playClip(name) {
      if (!actions[name]) return;
      play(name, 0.1);
      if (current) {
        current.reset();
        current.enabled = true;
        current.setEffectiveTimeScale(clipSpeed(name));
        current.play();
      }
      mixer?.update(0);
    },
    restartClip() {
      if (current) current.time = 0;
      mixer?.update(0);
    },
    scrub(fraction) {
      if (!current || !mixer) return;
      const duration = current.getClip().duration || 1;
      current.enabled = true;
      current.paused = false;
      current.play();
      current.time = Math.max(0, Math.min(1, fraction)) * duration;
      mixer.update(0);
    },
    stepClip(seconds) {
      if (!current) return;
      const duration = current.getClip().duration || 1;
      api.scrub(current.time / duration + seconds / duration);
    },
    setElement(cssColor) {
      currentElement = cssColor;
      orbMat.color.set(cssColor).multiplyScalar(0.62);
      orbMat.emissive.set(cssColor);
      glowMat.color.set(cssColor);
      haloMat.color.set(cssColor);
    },
    flashCast(fromServer = false) {
      // El cliente arranca el gesto al pulsar y el servidor confirma poco
      // después. Ese eco no debe reiniciar el clip; un segundo casteo real sí.
      if (fromServer && castConfirm > 0) return;
      castTimer = CAST_DURATION;
      castConfirm = 0.45;
    },
    flashHit() {
      if (hitTimer > HIT_DURATION * 0.55) return;
      hitTimer = HIT_DURATION;
    },
    setDead() {
      dead = true;
    },
    setGaze(yaw, pitch = 0) {
      gazeTargetYaw = Math.max(-GAZE_YAW, Math.min(GAZE_YAW, yaw));
      gazeTargetPitch = Math.max(-GAZE_PITCH, Math.min(GAZE_PITCH, pitch));
      gazeHold = 0.25;
    },
    clearGaze() {
      gazeTargetYaw = 0;
      gazeTargetPitch = 0;
      gazeHold = 0;
      glanceTimer = 1.4 + Math.random() * 2.4;
    },
    update(dt, time, moving, running = false, swimming = false, motion = null) {
      castTimer = Math.max(0, castTimer - dt);
      castConfirm = Math.max(0, castConfirm - dt);
      hitTimer = Math.max(0, hitTimer - dt);
      startTimer = Math.max(0, startTimer - dt);
      stopTimer = Math.max(0, stopTimer - dt);

      // Arranque y frenada: clips de un disparo que empalman con el ciclo.
      if (moving !== wasMoving) {
        if (moving) startTimer = 0.34;
        else stopTimer = 0.32;
        wasMoving = moving;
      }

      // Salto: la altura y la velocidad vertical vienen de la escena, que es
      // quien integra la misma gravedad que el servidor.
      const airborne = !!(motion && motion.airborne) && !swimming && !dead;
      const vy = motion && Number.isFinite(motion.vy) ? motion.vy : 0;
      const vy0 = motion && motion.vy0 > 1 ? motion.vy0 : 1;
      airRise = Math.max(-1.4, Math.min(1, vy / vy0));
      if (airborne) {
        airBlend += (1 - airBlend) * Math.min(1, dt * 16);
        lastAirVy = vy;
      } else {
        if (wasAirborne) {
          // El golpe se mide con la velocidad de caída: un salto corto no hunde
          // al mago como una caída desde lo alto.
          landKick = Math.min(1.25, Math.max(0.32, -lastAirVy / vy0));
        }
        airBlend += (0 - airBlend) * Math.min(1, dt * 12);
        lastAirVy = 0;
      }
      wasAirborne = airborne;
      landKick = Math.max(0, landKick - dt * 3.2);
      const crouch = landKick * landKick * (3 - 2 * landKick);

      const paused = adminFlag('anim.paused', false);
      const forced = adminCfg && adminCfg['anim.clip'] !== 'auto' ? adminCfg['anim.clip'] : null;
      const forcedAction = forced ? actions[forced] : null;

      if (dead) {
        play('death', 0.12);
        shadow.visible = false;
        glow.visible = false;
      } else if (mixer) {
        shadow.visible = adminFlag('look.shadow', true) && !swimming;
        if (forcedAction) play(forced, 0.12);
        else if (hitTimer > 0) play('hit', 0.1);
        else if (castTimer > 0) play('cast', 0.14);
        else if (swimming) play('idle', 0.3);
        else if (airborne) play('idle', 0.14);
        else if (startTimer > 0) play('start', 0.1);
        else if (stopTimer > 0) play('stop', 0.1);
        else if (moving) play(running ? 'run' : 'walk', 0.18);
        else play('idle', 0.22);
      }

      // El cuerpo se inclina al entrar en el agua y se endereza al salir. Con
      // cada brazada rueda un poco, como un nadador de verdad.
      const leanTarget = swimming && !dead ? 1.15 : 0;
      swimLean += (leanTarget - swimLean) * Math.min(1, dt * 3.6);
      rig.rotation.x = swimLean;
      rig.rotation.z = Math.sin(time * 2.6 + 0.6) * 0.07 * (swimLean / 1.15);

      if (mixer && !paused) {
        restorePose();
        mixer.update(dt);
        snapshotPose();
        rig.position.y = legLift;
        if (swimming && castTimer <= 0 && hitTimer <= 0) applySwimPose(time);
        else {
          applyStride(dt, moving, running, airBlend);
          applyAirPose(airBlend, airRise, crouch);
          applySecondary(time, moving, running);
        }
        // Estas capas van después del mixer y antes de la mirada: así el gesto
        // de casteo y el golpe se suman a la pose sin acumularse entre frames.
        if (castTimer > 0) applyCastPose();
        if (hitTimer > 0) applyHitPose();
        updateGaze(dt, moving);
      }

      const access = adminFlag('anim.secondary', true) ? adminValue('anim.accessory', 1) : 0;
      // La carga del hechizo eleva el bastón y lo devuelve al soltar; el brillo
      // del orbe sube con la misma curva para que el gesto tenga una lectura
      // clara desde la cámara de juego.
      const castT = castTimer > 0 ? 1 - Math.min(1, castTimer / CAST_DURATION) : 0;
      const castPulse = castT > 0 ? Math.sin(Math.min(1, castT / 0.45) * Math.PI) : 0;
      if (staffReady) {
        // El bastón se mece lo justo; el puño va con él, así que el agarre no
        // se rompe nunca.
        const sway = (Math.sin(time * 1.15) * 0.012 + Math.sin(time * 0.47 + 1.3) * 0.006) * access;
        const bob = Math.sin(time * 1.55 + 0.4) * 0.009 * access;
        placeStaff(sway + castPulse * 0.018, bob + castPulse * 0.14);
      }

      if (hatPivot.parent && !dead) {
        hatGroup.rotation.y = Math.sin(time * 0.8) * 0.04 * access;
      }

      if (!dead) {
        const magicGlow = adminValue('look.magicGlow', 1);
        const charge = castPulse * Math.max(0.4, magicGlow);
        glow.scale.setScalar(glowBase * (1 + Math.sin(time * 3) * 0.05) * magicGlow * (1 + charge * 0.55));
        glow.material.opacity = Math.min(1, (0.42 + charge * 0.34) * magicGlow);
        halo.scale.setScalar(haloBase * (1 + Math.sin(time * 1.7 + 0.8) * 0.05) * magicGlow * (1 + charge * 0.5));
        halo.material.opacity = Math.min(1, (0.09 + charge * 0.12) * magicGlow);
        orbMat.emissiveIntensity = 0.38 * magicGlow + charge * 1.5;
        orb.rotation.y = time * (0.9 + charge * 2.4);
        orb.rotation.x = Math.sin(time * 0.7) * 0.06;
      }
    },
    dispose() {
      disposed = true;
      setBoneAxes(false);
      if (mixer) mixer.stopAllAction();
      for (const material of materials) material.dispose();
      shadowMat.dispose();
      group.clear();
      model = null;
      mixer = null;
      headBone = null;
      handBone = null;
    },
  };
  return api;
}
