// Interfaz de menús, personalización, sala, colección y resultados.

import {
  COMBOS,
  DEFAULT_ROOM_RULES,
  ELEMENTS,
  HAT_COLORS,
  HATS,
  HAIR_COLORS,
  MAGIC_COLORS,
  MATCH_PLAYERS,
  RARITIES,
  ROBE_COLORS,
  ROOM_BOTS_MAX,
  ROOM_BOTS_MIN,
  ROOM_HP_OPTIONS,
  ROOM_STORM_PACES,
  SKIN_COLORS,
  STAFF_COLORS,
  STAVES,
  STYLES,
  defaultLook,
  elementCss,
  randomLook,
  sanitizeRoomRules,
} from '../shared/constants.js';

const $ = (id) => document.getElementById(id);
const ICONS = {
  fire: '🔥', water: '💧', wind: '🌀', earth: '🪨',
  lightning: '⚡', ice: '❄️', nature: '🌿', dark: '🌑',
};
const ABILITY_KEYS = ['LMB', 'RMB', '4', '5'];

const STORAGE = {
  name: 'elementalRoyale.name',
  look: 'elementalRoyale.look',
  settings: 'elementalRoyale.settings',
  room: 'elementalRoyale.room',
  rules: 'elementalRoyale.rules',
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

function storeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento no disponible */
  }
}

// ------------------------------------------------------------------ sala

// Código corto, sin distinguir mayúsculas: se escribe en el menú o llega en la
// URL (?sala=ABC123). Se guarda para que recargar no te saque del grupo.
function normalizeRoom(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function savedRoom() {
  try {
    return normalizeRoom(localStorage.getItem(STORAGE.room) || '');
  } catch {
    return '';
  }
}

function rememberRoom(code) {
  try {
    if (code) localStorage.setItem(STORAGE.room, code);
    else localStorage.removeItem(STORAGE.room);
  } catch {
    /* almacenamiento no disponible */
  }
}

const screenNames = ['home', 'customize', 'collection', 'settings', 'lobby', 'loading', 'end'];
const screens = Object.fromEntries(screenNames.map((name) => [name, $(`screen-${name}`)]));

let callbacks = {};
let currentScreen = 'home';
let returnScreen = 'home';
let collectionReturn = 'home';
let settingsReturn = 'home';
let customizeReturn = 'home';
let lobbyData = null;
let selfClientId = 0;
let pauseOpen = false;
let waitingOpen = false;
let saveTimer = null;
let nameTimer = null;
let statusTimer = null;

let look = loadJSON(STORAGE.look, defaultLook());
let name = (() => {
  try {
    return localStorage.getItem(STORAGE.name) || '';
  } catch {
    return '';
  }
})();
let settings = loadJSON(STORAGE.settings, { volume: 0.65, muted: false, quality: 'medium' });
// Reglas que se proponen al crear la sala. El servidor las valida y las adopta
// solo para la primera persona que entra; el resto se suma a ellas.
let roomRules = sanitizeRoomRules(loadJSON(STORAGE.rules, DEFAULT_ROOM_RULES));

function saveLook() {
  storeJSON(STORAGE.look, look);
}

function saveName() {
  try {
    localStorage.setItem(STORAGE.name, name);
  } catch {
    /* ignorar */
  }
}

function saveSettings() {
  storeJSON(STORAGE.settings, settings);
}

function showScreen(next) {
  for (const key of screenNames) {
    screens[key].classList.toggle('hidden', key !== next);
  }
  currentScreen = next;
  callbacks.onScreen?.(next);
}

function hideScreens() {
  for (const key of screenNames) screens[key].classList.add('hidden');
  currentScreen = 'none';
  callbacks.onScreen?.('none');
}

function flashSaveTag() {
  const tag = $('save-tag');
  tag.classList.add('show');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => tag.classList.remove('show'), 1200);
}

function commitLook() {
  saveLook();
  flashSaveTag();
  callbacks.onLook?.(look);
}

function syncNameInputs() {
  $('input-name').value = name;
  $('customize-name').value = name;
  $('home-wizard-name').textContent = name || 'Mago Errante';
  $('lobby-wizard-name').textContent = name || 'Mago Errante';
}

function setLook(nextLook) {
  look = { ...defaultLook(), ...nextLook };
  syncCustomizer();
  saveLook();
  callbacks.onLook?.(look);
}

function setElementPreview(element) {
  callbacks.onPreviewElement?.(element ? elementCss(element) : null);
}

function openCustomize(from) {
  customizeReturn = from || currentScreen;
  hidePause();
  hideWaiting();
  syncCustomizer();
  showScreen('customize');
}

function closeCustomize() {
  saveLook();
  const target = customizeReturn;
  if (target === 'lobby') {
    showScreen('lobby');
    if (lobbyData?.inProgress) showWaiting(true);
  } else if (target === 'home') {
    showScreen('home');
  } else {
    showScreen('home');
  }
}

function openCollection(from) {
  collectionReturn = from || currentScreen;
  if (from === 'pause') hidePause();
  showScreen('collection');
}

function closeCollection() {
  if (collectionReturn === 'pause') {
    hideScreens();
    callbacks.onResumePause?.();
  } else {
    showScreen(collectionReturn === 'collection' ? 'home' : collectionReturn);
  }
}

function openSettings(from) {
  settingsReturn = from || currentScreen;
  showScreen('settings');
}

function closeSettings() {
  showScreen(settingsReturn || 'home');
}

// ------------------------------------------------------------ personalización

const FIELD_LABELS = {
  robe: 'Túnica',
  hatColor: 'Sombrero',
  staffColor: 'Bastón',
  magic: 'Magia',
  hair: 'Cabello',
  skin: 'Piel',
};

function buildSwatches(containerId, colors, field) {
  const container = $(containerId);
  container.innerHTML = '';
  for (const color of colors) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch';
    button.style.background = color;
    button.dataset.color = color;
    button.title = color;
    button.setAttribute('aria-label', `${FIELD_LABELS[field] || 'Color'} ${color}`);
    button.addEventListener('click', () => {
      look[field] = color;
      syncCustomizer();
      commitLook();
    });
    container.appendChild(button);
  }
}

// Cada punto lleva directo a esa pieza: además de los botones ‹ ›, se puede
// pulsar el punto concreto y se alcanza también con el teclado.
function buildStyles() {
  const container = $('style-toggle');
  container.innerHTML = '';
  for (const style of STYLES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'style-option';
    button.dataset.style = style.id;
    button.textContent = style.name;
    button.setAttribute('aria-label', `Estilo ${style.name}`);
    button.addEventListener('click', () => {
      if (look.style === style.id) return;
      look.style = style.id;
      syncCustomizer();
      commitLook();
      callbacks.uiClick?.();
    });
    container.appendChild(button);
  }
}

function buildDots(containerId, items, field) {
  const container = $(containerId);
  container.innerHTML = '';
  for (const item of items) {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'dot';
    dot.dataset.id = item.id;
    dot.title = item.name;
    dot.setAttribute('aria-label', item.name);
    dot.addEventListener('click', () => {
      if (look[field] === item.id) return;
      look[field] = item.id;
      syncCustomizer();
      commitLook();
      callbacks.uiClick?.();
    });
    container.appendChild(dot);
  }
}

function syncCustomizer() {
  const style = STYLES.find((s) => s.id === look.style) || STYLES[0];
  $('style-name').textContent = style.name;
  for (const button of $('style-toggle').children) {
    const on = button.dataset.style === style.id;
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const hatIndex = Math.max(0, HATS.findIndex((h) => h.id === look.hat));
  const staffIndex = Math.max(0, STAVES.findIndex((s) => s.id === look.staff));
  $('hat-name').textContent = HATS[hatIndex].name;
  $('staff-name').textContent = STAVES[staffIndex].name;
  for (const dot of $('hat-dots').children) {
    const on = dot.dataset.id === look.hat;
    dot.classList.toggle('active', on);
    dot.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const dot of $('staff-dots').children) {
    const on = dot.dataset.id === look.staff;
    dot.classList.toggle('active', on);
    dot.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  const fields = [
    ['robe-swatches', 'robe'],
    ['hatcolor-swatches', 'hatColor'],
    ['staffcolor-swatches', 'staffColor'],
    ['magic-swatches', 'magic'],
    ['hair-swatches', 'hair'],
    ['skin-swatches', 'skin'],
  ];
  for (const [containerId, field] of fields) {
    for (const swatch of $(containerId).children) {
      const on = swatch.dataset.color === look[field];
      swatch.classList.toggle('active', on);
      swatch.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  $('home-wizard-name').textContent = name || 'Mago Errante';
  $('customize-name').value = name;
  callbacks.onLook?.(look);
}

function cycleHat(direction) {
  let index = HATS.findIndex((h) => h.id === look.hat);
  index = (index + direction + HATS.length) % HATS.length;
  look.hat = HATS[index].id;
  syncCustomizer();
  commitLook();
}

function cycleStaff(direction) {
  let index = STAVES.findIndex((s) => s.id === look.staff);
  index = (index + direction + STAVES.length) % STAVES.length;
  look.staff = STAVES[index].id;
  syncCustomizer();
  commitLook();
}

// ------------------------------------------------------------------ reglas

function isHost() {
  return !!lobbyData && selfClientId === lobbyData.hostId;
}

function syncRuleLabels() {
  $('rule-bots-value').textContent = String(roomRules.bots);
}

// Los controles solo se pueden tocar en el lobby y solo si eres el anfitrión:
// las reglas se fijan al crear la sala y se aplican a todos.
function syncRuleControls() {
  const host = isHost();
  const locked = !host || !!lobbyData?.inProgress;
  for (const id of ['rule-bots', 'rule-hp', 'rule-storm']) $(id).disabled = locked;
  const state = $('rules-state');
  state.textContent = lobbyData?.inProgress
    ? 'Fijadas para esta partida'
    : locked
      ? 'Las decide el anfitrión'
      : 'Tú decides: valen para todos';
  state.classList.toggle('mine', !locked);
}

function applyRoomRules(next) {
  roomRules = sanitizeRoomRules(next);
  storeJSON(STORAGE.rules, roomRules);
  syncRuleLabels();
}

function buildRoomRules() {
  const hp = $('rule-hp');
  hp.innerHTML = '';
  for (const value of ROOM_HP_OPTIONS) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = `${value} de vida`;
    hp.appendChild(option);
  }
  const storm = $('rule-storm');
  storm.innerHTML = '';
  for (const [key, pace] of Object.entries(ROOM_STORM_PACES)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = pace.name;
    storm.appendChild(option);
  }
  const bots = $('rule-bots');
  bots.min = String(ROOM_BOTS_MIN);
  bots.max = String(ROOM_BOTS_MAX);

  const commit = () => {
    applyRoomRules({ bots: bots.value, hp: hp.value, storm: storm.value });
    callbacks.onRules?.(roomRules);
  };
  bots.addEventListener('input', commit);
  hp.addEventListener('change', commit);
  storm.addEventListener('change', commit);
}

// ------------------------------------------------------------------ lobby

function avatarStyle(player) {
  const robe = player.look?.robe || '#5b4bd6';
  const hat = player.look?.hatColor || '#2b2440';
  return `--av-a:${robe};--av-b:${hat};`;
}

function showLobby(data, clientId) {
  lobbyData = data;
  selfClientId = clientId ?? selfClientId ?? 0;
  const players = data.players || [];
  const capacity = data.capacity || MATCH_PLAYERS;
  $('lobby-count').textContent = `${players.length} / ${capacity}`;
  $('lobby-bots').textContent = data.bots ?? Math.max(0, capacity - players.length);
  if (data.rules) {
    roomRules = sanitizeRoomRules(data.rules);
    // No se pisan los controles mientras el anfitrión los está moviendo.
    if (document.activeElement !== $('rule-bots')) $('rule-bots').value = String(roomRules.bots);
    if (document.activeElement !== $('rule-hp')) $('rule-hp').value = String(roomRules.hp);
    if (document.activeElement !== $('rule-storm')) $('rule-storm').value = roomRules.storm;
    syncRuleLabels();
  }
  syncRuleControls();
  $('lobby-countdown').textContent = data.inProgress ? '…' : String(data.countdown ?? 0);
  $('lobby-title').textContent = data.inProgress ? 'Partida en curso' : 'Reuniendo magos…';
  const list = $('lobby-player-list');
  list.innerHTML = '';
  for (const player of players) {
    const row = document.createElement('div');
    row.className = 'lobby-player';
    const avatar = document.createElement('div');
    avatar.className = 'lobby-avatar';
    avatar.style.cssText = avatarStyle(player);
    avatar.textContent = '✦';
    const text = document.createElement('strong');
    text.textContent = player.name;
    row.append(avatar, text);
    if (player.id === selfClientId) {
      const chip = document.createElement('span');
      chip.className = 'you';
      chip.textContent = 'TÚ';
      row.appendChild(chip);
    } else if (player.id === data.hostId) {
      const chip = document.createElement('span');
      chip.className = 'you';
      chip.textContent = 'ANFITRIÓN';
      row.appendChild(chip);
    }
    list.appendChild(row);
  }
  if (players.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'fineprint';
    empty.textContent = 'Conectando con la sala…';
    list.appendChild(empty);
  }
  // La sala pública puede repartirse en MAIN, MAIN2, MAIN3…: todas se muestran
  // como públicas, sin código que copiar.
  const normalized = normalizeRoom(data.room);
  const publicRoom = normalized === 'MAIN' || /^MAIN\d+$/.test(normalized);
  const room = publicRoom ? '' : normalized;
  $('lobby-code').textContent = room || 'PÚBLICA';
  // Cualquiera de la sala puede arrancar: si el grupo ya está listo, nadie
  // tiene que esperar a que el anfitrión se decida.
  $('btn-start').classList.toggle('hidden', !!data.inProgress);
  $('lobby-status').textContent = data.inProgress
    ? 'La partida ya está en curso. Entrarás en la siguiente ronda; puedes personalizar a tu mago mientras esperas.'
    : room
      ? `Sala privada ${room}. Comparte el código o el enlace y pulsad «Jugar ya» cuando estéis todos.`
      : 'Sala pública. Comparte el enlace con tus amigos o pulsa «Jugar ya» para empezar ya contra los magos IA.';
  $('lobby-wizard-name').textContent = name || 'Tu mago';
  const editing = ['customize', 'collection', 'settings'].includes(currentScreen);
  if (!editing) showWaiting(!!data.inProgress);
  if (!editing) {
    showScreen('lobby');
  }
}

function showWaiting(visible) {
  waitingOpen = visible;
  $('waiting-overlay').classList.toggle('hidden', !visible);
}

function showReconnect(text) {
  const banner = $('reconnect-banner');
  if (!banner) return;
  $('reconnect-text').textContent = text;
  banner.classList.remove('hidden');
}

function hideReconnect() {
  $('reconnect-banner')?.classList.add('hidden');
}

function setLobbyStatus(text) {
  $('lobby-status').textContent = text;
}

// ---------------------------------------------------------------- resultados

function showEnd(data, duration, selfName) {
  const victory = data.you?.place === 1;
  hidePause();
  hideWaiting();
  $('end-icon').textContent = victory ? '🏆' : '☠';
  $('end-eyebrow').textContent = victory ? 'VICTORIA' : 'FIN DE LA PARTIDA';
  $('end-title').textContent = victory ? '¡Último mago en pie!' : 'Derrotado';
  $('end-subtitle').textContent = victory
    ? 'La isla entera se rinde ante tu magia.'
    : data.winner
      ? `Ganador: ${data.winner.name} con ${data.winner.kills} eliminaciones.`
      : 'La tormenta arcana lo ha consumido todo.';
  $('end-place').textContent = `#${data.you?.place ?? 2}`;
  $('end-kills').textContent = String(data.you?.kills ?? 0);
  $('end-time').textContent = formatDuration(duration);
  const top = $('end-top');
  top.innerHTML = '';
  for (const row of data.top || []) {
    const item = document.createElement('div');
    item.className = 'end-row';
    const pos = document.createElement('span');
    pos.className = 'pos';
    pos.textContent = `#${row.place ?? '?'}`;
    const who = document.createElement('strong');
    who.textContent = row.name;
    const kills = document.createElement('span');
    kills.textContent = `${row.kills} eliminaciones`;
    item.append(pos, who, kills);
    if (selfName && row.name === selfName) {
      const you = document.createElement('span');
      you.className = 'you';
      you.textContent = 'TÚ';
      item.appendChild(you);
    }
    top.appendChild(item);
  }
  showScreen('end');
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function showPause(visible) {
  pauseOpen = visible;
  $('pause').classList.toggle('hidden', !visible);
}

function hidePause() {
  showPause(false);
}

function hideWaiting() {
  showWaiting(false);
}

// ------------------------------------------------------------------ colección

function buildCollection() {
  const grid = $('collection-grid');
  grid.innerHTML = '';
  for (const [key, meta] of Object.entries(ELEMENTS)) {
    const color = elementCss(key);
    const card = document.createElement('article');
    card.className = 'element-card';
    card.style.setProperty('--el-glow', `${color}55`);
    card.style.setProperty('--el-soft', `${color}22`);
    card.style.setProperty('--el-line', `${color}66`);
    card.innerHTML = `
      <div class="element-card-head">
        <div class="element-orb">${ICONS[key]}</div>
        <div><h3>${meta.name}</h3><p class="element-passive">${meta.passive}</p></div>
      </div>
    `;
    for (let index = 0; index < meta.abilities.length; index++) {
      const ability = meta.abilities[index];
      const line = document.createElement('div');
      line.className = 'ability-line';
      line.innerHTML = `
        <div class="ability-key">${ABILITY_KEYS[index] || index + 1}</div>
        <div>
          <strong>${ability.name}</strong>
          <p>${ability.desc}</p>
          <div class="ability-stats">${ability.cd}s de recarga · ${ability.mana} maná${ability.range ? ` · alcance ${ability.range}` : ' · área personal'}</div>
        </div>
      `;
      card.appendChild(line);
    }
    grid.appendChild(card);
  }

  const rarityCard = document.createElement('article');
  rarityCard.className = 'element-card';
  rarityCard.style.setProperty('--el-glow', 'rgba(243,201,107,0.25)');
  rarityCard.style.setProperty('--el-soft', 'rgba(243,201,107,0.12)');
  rarityCard.style.setProperty('--el-line', 'rgba(243,201,107,0.3)');
  rarityCard.innerHTML = `
    <div class="element-card-head">
      <div class="element-orb">✦</div>
      <div><h3>Rarezas</h3><p class="element-passive">Cuanto más raro, más potencia. Ninguna es invencible.</p></div>
    </div>
  `;
  for (const [key, rarity] of Object.entries(RARITIES)) {
    const line = document.createElement('div');
    line.className = 'ability-line';
    const color = '#' + rarity.color.toString(16).padStart(6, '0');
    line.innerHTML = `
      <div class="ability-key" style="color:${color};border-color:${color}66">${key === 'common' ? 'C' : key === 'uncommon' ? 'U' : key === 'rare' ? 'R' : key === 'epic' ? 'E' : 'L'}</div>
      <div><strong style="color:${color}">${rarity.name}</strong><p>Multiplicador de daño ×${rarity.power.toFixed(2)}. Aparece con más frecuencia en cofres de lugares especiales.</p></div>
    `;
    rarityCard.appendChild(line);
  }
  grid.appendChild(rarityCard);

  const combosSection = document.createElement('div');
  combosSection.style.gridColumn = '1 / -1';
  combosSection.innerHTML = '<div class="eyebrow" style="margin-bottom:10px">Combinaciones elementales · tecla 3</div>';
  const comboGrid = document.createElement('div');
  comboGrid.className = 'combo-grid';
  for (const [pair, combo] of Object.entries(COMBOS)) {
    const [a, b] = pair.split('+');
    const tile = document.createElement('div');
    tile.className = 'combo-tile';
    tile.innerHTML = `
      <span>${ELEMENTS[a].name} + ${ELEMENTS[b].name}</span>
      <strong>${combo.name}</strong>
      <p>${combo.desc}</p>
      <p style="color:#8f9ac0;margin-top:6px">${combo.cd}s de recarga · ${combo.mana} maná</p>
    `;
    comboGrid.appendChild(tile);
  }
  combosSection.appendChild(comboGrid);
  grid.appendChild(combosSection);
}

// ------------------------------------------------------------------ ajustes

function syncSettings() {
  $('volume').value = String(Math.round(settings.volume * 100));
  $('mute').checked = !!settings.muted;
  $('quality').value = settings.quality || 'medium';
}

// ------------------------------------------------------------------- init

export const ui = {
  init(handlers) {
    callbacks = handlers || {};

    buildSwatches('robe-swatches', ROBE_COLORS, 'robe');
    buildSwatches('hatcolor-swatches', HAT_COLORS, 'hatColor');
    buildSwatches('staffcolor-swatches', STAFF_COLORS, 'staffColor');
    buildSwatches('magic-swatches', MAGIC_COLORS, 'magic');
    buildSwatches('hair-swatches', HAIR_COLORS, 'hair');
    buildSwatches('skin-swatches', SKIN_COLORS, 'skin');
    buildStyles();
    buildDots('hat-dots', HATS, 'hat');
    buildDots('staff-dots', STAVES, 'staff');
    buildCollection();
    buildRoomRules();
    syncSettings();
    syncNameInputs();
    syncCustomizer();
    syncRuleLabels();
    $('rule-hp').value = String(roomRules.hp);
    $('rule-storm').value = roomRules.storm;
    $('rule-bots').value = String(roomRules.bots);

    $('btn-play').addEventListener('click', () => {
      callbacks.uiClick?.();
      callbacks.play?.();
    });
    $('btn-customize').addEventListener('click', () => openCustomize('home'));
    $('btn-customize-2').addEventListener('click', () => openCustomize('home'));
    $('btn-collection').addEventListener('click', () => openCollection('home'));
    $('btn-settings').addEventListener('click', () => openSettings('home'));
    $('btn-quit').addEventListener('click', () => callbacks.quit?.());
    $('btn-collection-close').addEventListener('click', closeCollection);
    $('btn-settings-close').addEventListener('click', closeSettings);
    $('btn-save-look').addEventListener('click', closeCustomize);
    $('btn-random-look').addEventListener('click', () => {
      look = randomLook();
      syncCustomizer();
      commitLook();
      callbacks.uiClick?.();
    });
    $('hat-prev').addEventListener('click', () => cycleHat(-1));
    $('hat-next').addEventListener('click', () => cycleHat(1));
    $('staff-prev').addEventListener('click', () => cycleStaff(-1));
    $('staff-next').addEventListener('click', () => cycleStaff(1));
    $('btn-start').addEventListener('click', () => {
      callbacks.uiClick?.();
      callbacks.start?.();
    });
    $('btn-copy-room').addEventListener('click', async () => {
      const code = normalizeRoom($('input-room').value);
      const base = `${location.origin}${location.pathname}`;
      const text = code ? `${base}?sala=${code}` : base;
      const button = $('btn-copy-room');
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = '¡Copiado!';
      } catch {
        button.textContent = code ? `sala ${code}` : 'Copia la URL';
      }
      setTimeout(() => {
        button.textContent = 'Copiar enlace';
      }, 1800);
    });
    $('btn-again').addEventListener('click', () => callbacks.again?.());
    $('btn-lobby-customize').addEventListener('click', () => openCustomize('lobby'));
    $('btn-wait-customize').addEventListener('click', () => openCustomize('lobby'));
    $('btn-resume').addEventListener('click', () => callbacks.resume?.());
    $('btn-leave').addEventListener('click', () => callbacks.leave?.());
    $('btn-pause-collection').addEventListener('click', () => {
      hidePause();
      openCollection('pause');
    });
    $('volume').addEventListener('input', (event) => {
      settings.volume = Number(event.target.value) / 100;
      saveSettings();
      callbacks.onSettings?.(settings);
    });
    $('mute').addEventListener('change', (event) => {
      settings.muted = event.target.checked;
      saveSettings();
      callbacks.onSettings?.(settings);
    });
    $('quality').addEventListener('change', (event) => {
      settings.quality = event.target.value;
      saveSettings();
      callbacks.onSettings?.(settings);
    });

    // El código puede llegar en el enlace compartido; si llega, manda sobre el
    // guardado y se recuerda para la próxima vez.
    const roomFromUrl = normalizeRoom(new URLSearchParams(location.search).get('sala'));
    if (roomFromUrl) rememberRoom(roomFromUrl);
    $('input-room').value = roomFromUrl || savedRoom();
    $('input-room').addEventListener('input', (event) => {
      const code = normalizeRoom(event.target.value);
      event.target.value = code;
      rememberRoom(code);
    });

    const handleName = (value) => {
      name = value.slice(0, 20);
      saveName();
      syncNameInputs();
      clearTimeout(nameTimer);
      nameTimer = setTimeout(() => callbacks.onName?.(name), 450);
    };
    $('input-name').addEventListener('input', (event) => handleName(event.target.value));
    $('customize-name').addEventListener('input', (event) => handleName(event.target.value));

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && document.activeElement === $('input-name')) {
        $('input-name').blur();
      }
      if (event.key === 'Enter' && document.activeElement === $('customize-name')) {
        $('customize-name').blur();
      }
    });

    showScreen('home');
  },

  showScreen,
  hideScreens,
  showLobby,
  showWaiting,
  hideWaiting,
  showReconnect,
  hideReconnect,
  getRoom: () => normalizeRoom($('input-room').value),
  getRules: () => ({ ...roomRules }),
  showEnd,
  showPause,
  hidePause,
  setLobbyStatus,
  setConnection(text, isError = false) {
    const el = $('connection-status');
    // Un aviso temporal anterior no debe ocultar un mensaje de error nuevo.
    clearTimeout(statusTimer);
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    el.classList.toggle('error', isError);
    el.textContent = text;
  },
  setLoadingTip(text) {
    $('loading-tip').textContent = text;
  },
  setPlayBusy(busy) {
    const button = $('btn-play');
    button.disabled = busy;
    button.style.opacity = busy ? '0.65' : '1';
    button.querySelector('.arrow').textContent = busy ? '…' : '➜';
  },
  openCustomize,
  openCollection,
  openSettings,
  getName: () => name,
  getLook: () => look,
  getSettings: () => ({ ...settings }),
  setSelfClientId(id) {
    selfClientId = id;
    if (lobbyData) showLobby(lobbyData, id);
  },
  getSelfClientId: () => selfClientId,
  isPaused: () => pauseOpen,
  currentScreen: () => currentScreen,
  toast: (text) => {
    const el = $('connection-status');
    clearTimeout(statusTimer);
    el.textContent = text;
    el.classList.remove('hidden', 'error');
    statusTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  },
  // Si el jugador no ha escrito un nombre, se adopta el que asigna el servidor
  // para que los menús y la partida muestren el mismo.
  adoptName(serverName) {
    if (name || !serverName) return;
    name = String(serverName).slice(0, 20);
    saveName();
    syncNameInputs();
  },
  previewLook: (nextLook) => setLook(nextLook),
  previewElement: (element) => setElementPreview(element),
};
