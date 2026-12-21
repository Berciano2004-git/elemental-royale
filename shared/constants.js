// Constantes compartidas entre servidor y cliente.

import { COMBOS, ELEMENTS, ELEMENT_KEYS, comboFor } from './spellbook.js';

export { COMBOS, ELEMENTS, ELEMENT_KEYS, comboFor };

export const GAME_NAME = 'Elemental Royale';
export const WORLD_SIZE = 2400;
export const HALF_WORLD = WORLD_SIZE / 2;

export const MAX_HP = 100;
export const MAX_MANA = 100;
export const MAX_STAMINA = 100;
// Velocidad punta al caminar. Se sube despacio (ver stepMotion): el mago pesa,
// arranca y frena con inercia en vez de cambiar de dirección al instante.
// Marcha tranquila: con el mago a escala humana por la isla de 8 km, correr
// a 64 u/s se sentía como volar. Ahora se recorre a pie con calma.
export const PLAYER_SPEED = 24;
// El mago mide unos 2,2 u de alto (un árbol mediano mide 4 veces eso), así que
// su radio de colisión también es pequeño.
export const PLAYER_RADIUS = 0.65;
export const MATCH_PLAYERS = 15;
// Tope de duración de una partida. Con el ritmo de tormenta por defecto la
// final llega antes; el tope solo evita rondas eternas si nadie se encuentra.
export const MATCH_MAX_TIME = 540;

// Nado: se activa cuando el cuerpo queda por debajo de la superficie. La
// velocidad baja y no se puede correr ni saltar, así que cruzar un lago es una
// decisión táctica y no un atajo gratis.
export const SWIM_DEPTH = 0.32;
export const SWIM_SPEED_MULT = 0.5;

export const TICK_RATE = 30;
export const SNAPSHOT_RATE = 20;
export const LOBBY_TIME = 15;

// Ritmo por defecto, ya pausado: la tormenta da tiempo a explorar y a pelear
// sin que la partida se resuelva en el primer minuto. El ritmo se puede ajustar
// por sala (ver ROOM_STORM_PACES). Los tiempos van un 60 % más lentos que antes
// para que una partida en el mapa de 8 km dé tiempo a recorrerlo.
export const STORM_PHASES = [
  { wait: 96, shrink: 61, radius: 1000, dps: 3 },
  { wait: 64, shrink: 51, radius: 720, dps: 5 },
  { wait: 51, shrink: 42, radius: 470, dps: 8 },
  { wait: 43, shrink: 34, radius: 290, dps: 12 },
  { wait: 34, shrink: 27, radius: 150, dps: 16 },
  { wait: 26, shrink: 19, radius: 60, dps: 24 },
];

// ------------------------------------------------------------------ reglas de sala

// Se fijan al crear la sala y las aplica el servidor: cuántos magos IA rellenan
// las plazas libres, con cuánta vida se empieza y a qué ritmo se cierra la
// tormenta. Con 0 bots, una sala de dos amigos es un duelo sin relleno.
export const ROOM_BOTS_MIN = 0;
export const ROOM_BOTS_MAX = 14;
export const ROOM_HP_OPTIONS = [50, 75, 100, 150, 200];
export const ROOM_STORM_PACES = {
  tranquila: { name: 'Tranquila', time: 1.6, dps: 0.7 },
  normal: { name: 'Normal', time: 1, dps: 1 },
  rapida: { name: 'Rápida', time: 0.7, dps: 1.2 },
};
export const DEFAULT_ROOM_RULES = { bots: 14, hp: 100, storm: 'normal' };

// `base` son las reglas vigentes: un campo inválido o ausente no las resetea,
// simplemente se ignora. Así un cliente viejo o malicioso no puede tumbar la
// configuración de la sala enviando basura en un solo campo.
export function sanitizeRoomRules(raw, base = DEFAULT_ROOM_RULES) {
  const out = { ...DEFAULT_ROOM_RULES, ...(base || {}) };
  if (!raw || typeof raw !== 'object') return out;
  const bots = Math.round(Number(raw.bots));
  if (Number.isFinite(bots)) out.bots = Math.max(ROOM_BOTS_MIN, Math.min(ROOM_BOTS_MAX, bots));
  const hp = Number(raw.hp);
  if (ROOM_HP_OPTIONS.includes(hp)) out.hp = hp;
  if (ROOM_STORM_PACES[raw.storm]) out.storm = raw.storm;
  return out;
}

export function stormPaceName(pace) {
  return (ROOM_STORM_PACES[pace] || ROOM_STORM_PACES.normal).name;
}

// Fases escaladas al ritmo elegido. Los radios no cambian: solo el tiempo que
// tarda cada cierre y el daño de la tormenta.
export function stormPhasesFor(pace) {
  const preset = ROOM_STORM_PACES[pace] || ROOM_STORM_PACES.normal;
  return STORM_PHASES.map((phase) => ({
    ...phase,
    wait: Math.round(phase.wait * preset.time),
    shrink: Math.round(phase.shrink * preset.time),
    dps: Math.round(phase.dps * preset.dps * 10) / 10,
  }));
}

export const ABILITY_COUNT = 4;

// Ajuste global de combate: los hechizos hacen un 28 % menos de daño y ningún
// impacto individual puede superar este tope, de modo que una sola habilidad
// no elimine a un mago con la vida llena.
export const DAMAGE_SCALE = 0.72;
export const MAX_HIT_DAMAGE = 30;

export function elementCss(key) {
  const meta = ELEMENTS[key] || ELEMENTS.fire;
  return '#' + meta.color.toString(16).padStart(6, '0');
}

export const RARITIES = {
  common: { name: 'Común', color: 0xcbd5e1, power: 1, weight: 48 },
  uncommon: { name: 'Poco común', color: 0x5fd47a, power: 1.09, weight: 26 },
  rare: { name: 'Raro', color: 0x4aa3ff, power: 1.18, weight: 15 },
  epic: { name: 'Épico', color: 0xb35cff, power: 1.27, weight: 8 },
  legendary: { name: 'Legendario', color: 0xffc247, power: 1.38, weight: 3 },
};

export const RARITY_KEYS = Object.keys(RARITIES);

// Los ids son históricos (se guardan en los aspectos): las piezas son, en este
// orden, sombrero de fieltro, sombrero de ala ancha, casco de cuero, capucha de
// cuero con vuelta de pelo, capucha de paño y diadema sobre casquete.
export const HATS = [
  { id: 'pointy', name: 'Sombrero de archimago' },
  { id: 'wide', name: 'Sombrero de caminante' },
  { id: 'horns', name: 'Casco de cuero' },
  { id: 'leaves', name: 'Capucha de cuero' },
  { id: 'dark', name: 'Capucha de paño' },
  { id: 'crystal', name: 'Diadema rúnica' },
  { id: 'crown', name: 'Corona de rey mago' },
  { id: 'viking', name: 'Casco vikingo' },
  { id: 'laurel', name: 'Aro de laurel' },
  { id: 'top', name: 'Sombrero de copa' },
  { id: 'earflap', name: 'Casco de cuero con orejeras' },
  { id: 'fur', name: 'Capucha de piel' },
];

export const STAVES = [
  { id: 'wood', name: 'Bastón de madera' },
  { id: 'crystal', name: 'Bastón de cristal' },
  { id: 'fire', name: 'Bastón de fuego' },
  { id: 'ice', name: 'Bastón de hielo' },
  { id: 'roots', name: 'Bastón de raíces' },
  { id: 'dark', name: 'Bastón oscuro' },
  { id: 'spiral', name: 'Bastón de espiral' },
  { id: 'moon', name: 'Bastón de media luna' },
  { id: 'sun', name: 'Bastón de sol' },
];

export const ROBE_COLORS = [
  '#5b4bd6', '#2f8f6e', '#c0392b', '#d99a2b', '#2b6cb0',
  '#8e44ad', '#d35480', '#3c4a5a', '#7bbf4a', '#e8e0c8',
  '#1f2937', '#ef8bb5',
];

export const HAT_COLORS = [
  '#2b2440', '#3d2b56', '#1f2937', '#123f3a', '#5a1f24',
  '#e8e0c8', '#d9a441', '#7b3fa0', '#2f8f6e', '#0d4f78',
];

export const STAFF_COLORS = [
  '#8a5a2b', '#d8d2c0', '#3b3b46', '#c9a227', '#6b4a8a',
  '#a0522d', '#e8e0c8', '#5a1f24',
];

export const MAGIC_COLORS = [
  '#63e6ff', '#ffb347', '#ff6b8a', '#a6ff7a', '#c184ff',
  '#ffe066', '#7dd3fc', '#f5f5f5',
];

export const SKIN_COLORS = ['#f2c7a0', '#d99b6c', '#b5794f', '#8a5a3b', '#6b3f28'];
export const HAIR_COLORS = ['#2b2440', '#6b3f28', '#c9a227', '#e8e0c8', '#a33b3b', '#5b4bd6'];

// Estilos de personaje. Solo cambian la silueta y el pelo; no tocan ninguna
// estadística ni la simulación del servidor.
export const STYLES = [
  { id: 'mago', name: 'Mago' },
  { id: 'hechicera', name: 'Hechicera' },
];

export function defaultLook() {
  return {
    style: 'mago',
    robe: '#5b4bd6',
    hat: 'pointy',
    hatColor: '#2b2440',
    staff: 'crystal',
    staffColor: '#8a5a2b',
    magic: '#63e6ff',
    skin: '#f2c7a0',
    hair: '#6b3f28',
  };
}

export function randomLook(rand = Math.random) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  return {
    style: pick(STYLES).id,
    robe: pick(ROBE_COLORS),
    hat: pick(HATS).id,
    hatColor: pick(HAT_COLORS),
    staff: pick(STAVES).id,
    staffColor: pick(STAFF_COLORS),
    magic: pick(MAGIC_COLORS),
    skin: pick(SKIN_COLORS),
    hair: pick(HAIR_COLORS),
  };
}

const NAME_A = [
  'Astra', 'Bruma', 'Ceniza', 'Duna', 'Eira', 'Faro', 'Grim', 'Hielo',
  'Iris', 'Jade', 'Kael', 'Luna', 'Mira', 'Nube', 'Orion', 'Pico',
  'Quark', 'Runa', 'Sable', 'Tilo', 'Umbra', 'Vega', 'Wisp', 'Yara', 'Zafiro',
];
const NAME_B = [
  'el Errante', 'la Sabia', 'Tormenta', 'de Cristal', 'el Veloz',
  'Sombraverde', 'el Antiguo', 'de Fuego', 'la Bruma', 'el Sabio',
];

export function randomWizardName(rand = Math.random) {
  const a = NAME_A[Math.floor(rand() * NAME_A.length)];
  const b = NAME_B[Math.floor(rand() * NAME_B.length)];
  return `${a} ${b}`;
}
