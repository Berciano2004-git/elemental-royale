// Punto de entrada del cliente: conecta menús, red, entrada, HUD y escena 3D.

import { GameView } from './three/gameview.js';
import { createWizardPreview } from './preview.js';
import { Net } from './net.js';
import { SoundEngine } from './audio.js';
import { hud } from './hud.js';
import { ui } from './ui.js';
import { ELEMENTS, RARITIES, comboFor, elementCss } from '../shared/constants.js';
import { biomeAt } from '../shared/worldgen.js';
import { createAdminPanel } from './admin/panel.js';
import './admin/admin.css';

const app = document.getElementById('app');
const sceneCanvas = document.getElementById('scene');
const swimCineEl = document.getElementById('swim-cine');
const initialSettings = ui.getSettings();

const preview = createWizardPreview();
const audio = new SoundEngine();
const net = new Net();
const gameView = new GameView(sceneCanvas, initialSettings.quality);
gameView.camera.position.set(0, 90, 60);

let inMatch = false;
let loadingMatch = false;
let joined = false;
let matchEnded = false;
let paused = false;
let selfId = 0;
let clientId = 0;
let lastSnapshot = null;
let selfSnapshot = null;
let previousHp = 100;
let wasAlive = true;
let inputTimer = null;
let lookTimer = null;
let nameTimer = null;
let lastFootsteps = 0;
let regionTimer = 0;
let lastSpectateName = null;
let lastFrame = performance.now();
let fpsValue = 60;
let frameMs = 16.7;
let fpsFrames = 0;
let fpsAccum = 0;
let serverAllowsAdmin = false;
let serverError = '';
let tuneTimer = 0;
// Aviso de carga y pasos ajenos: se compara la recarga de cada hechizo con la
// del fotograma anterior y se frena el sonido de pasos para que diez magos a
// la vez no saturen el mezclador.
let chargeCds = [[0, 0, 0, 0], [0, 0, 0, 0]];
let chargeCueAt = -1000;
let lastRemoteStepAt = -1000;
// Identidad de la sesión para recuperar el mismo mago si se cae la conexión:
// vive en la pestaña, así que dos pestañas no se pisan al reconectar.
const SESSION_KEY = 'elementalRoyale.session';
const RECONNECT_WINDOW = 45;
let sessionToken = '';
try {
  sessionToken = sessionStorage.getItem(SESSION_KEY) || '';
  if (!sessionToken) {
    sessionToken = crypto.randomUUID?.() || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_KEY, sessionToken);
  }
} catch {
  sessionToken = `t${Date.now().toString(36)}`;
}
let roomCode = '';
// Verdadero mientras el botón «Jugar» negocia la conexión: así un cierre
// durante un reintento no manda al jugador al menú con un error encima.
let joining = false;
const reconnect = { active: false, left: 0, ticker: 0, retry: 0 };
const roomCodeOf = (raw) => String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
let mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let orbiting = false;
const keys = new Set();

// La cinemática la dirige la escena (cámara); la interfaz solo abre y cierra
// las barras y el rótulo del plano.
window.addEventListener('wizard:cinematic', (event) => {
  const detail = event.detail || {};
  if (detail.kind !== 'swim' || !swimCineEl) return;
  const start = detail.phase === 'start';
  swimCineEl.classList.toggle('active', start);
  if (start) audio.splash();
});

audio.setVolume(initialSettings.volume);
audio.setMuted(initialSettings.muted);

// ------------------------------------------------------------------ admin

let admin = null;
admin = createAdminPanel({
  getInitialLook: () => ui.getLook(),
  applyValues: (values) => applyAdminValues(values),
  onOpenChange: (open) => {
    if (open) {
      keys.clear();
      orbiting = false;
      // El panel necesita el cursor: se suelta el puntero de la vista en
      // primera persona y se recupera al volver a la partida con un clic.
      document.exitPointerLock?.();
    }
  },
  debugInfo: () => {
    const self = gameView.states.get(selfId);
    const info = self?.model.clipInfo || { time: 0, duration: 1 };
    return {
      fps: fpsValue,
      frameMs,
      x: self?.x ?? gameView.selfPred.x,
      z: self?.z ?? gameView.selfPred.z,
      y: self?.model.group.position.y ?? 0,
      yaw: self?.yaw ?? 0,
      speed: gameView.selfMoving ? Math.hypot(gameView.mvX, gameView.mvZ) : 0,
      clip: self?.model.clip,
      clipTime: info.time,
      castPhase: self?.model.castPhase || 0,
      animPaused: !!admin?.values['anim.paused'],
      alive: !!self?.alive,
      frozen: gameView.frozen,
      server: serverAllowsAdmin,
      draws: gameView.renderer.info.render.calls,
      triangles: gameView.renderer.info.render.triangles,
      particles: gameView.effects?.particles.particles.length ?? 0,
      projectiles: gameView.effects?.projectiles.size ?? 0,
      zones: gameView.effects?.zones.size ?? 0,
      renderScale: gameView.renderScale,
      quality: gameView.quality,
      measuredFps: gameView.measuredFps,
      inMatch,
    };
  },
  scrub: (fraction) => gameView.states.get(selfId)?.model.scrub(fraction),
  restartAnimation: () => gameView.states.get(selfId)?.model.restartClip(),
  stepAnimation: (seconds) => gameView.states.get(selfId)?.model.stepClip(seconds),
  playClip: (name) => gameView.states.get(selfId)?.model.playClip(name),
  resumeAnimation: () => gameView.states.get(selfId)?.model.applyAdmin(admin.values),
  resetCamera: () => gameView.resetCamera(),
  teleport: (x, z) => requestTeleport({ x, z }),
  resetPosition: () => requestTeleport({ reset: true }),
  syncServer: () => {
    sendAdminTune();
    return serverAllowsAdmin;
  },
});

function applyAdminValues(values) {
  gameView.setAdmin(values);
  if (admin && Math.abs((values['camera.distance'] ?? 0) - gameView.zoom) > 0.01) {
    admin.setExternal({ 'camera.distance': gameView.zoom });
  }
  preview.applyAdmin?.(values);
  const self = gameView.states.get(selfId);
  if (self) self.model.applyAdmin(values);
  scheduleAdminTune();
}

// El taller y el panel de administración comparten los mismos colores. Si al
// elegir un tono solo se reconstruía la vista previa, el panel volvía a
// empujar su copia antigua y el pelo (o la túnica) recuperaba el color
// anterior. Se sincronizan los dos lados antes de repintar.
function lookColorValues(look) {
  return {
    'look.robe': look.robe,
    'look.hatColor': look.hatColor,
    'look.staffColor': look.staffColor,
    'look.skin': look.skin,
    'look.hair': look.hair,
    'look.magic': look.magic,
  };
}

function syncLookColors(look) {
  const colors = lookColorValues(look);
  admin?.setExternal(colors);
  applyAdminValues({ ...admin.values, ...colors });
}

function adminTunePayload() {
  const v = admin.values;
  return {
    walkSpeed: v['move.walkSpeed'],
    runMult: v['move.runMultiplier'],
    accel: v['move.accel'],
    decel: v['move.decel'],
    strafe: v['move.strafe'],
    back: v['move.back'],
    airControl: v['move.airControl'],
    jumpHeight: v['physics.enabled'] ? v['jump.height'] : 0,
    jumpDuration: v['jump.duration'],
    fallForce: v['jump.fallForce'],
    maxHeight: v['jump.maxHeight'],
    radius: v['physics.capsuleRadius'] * v['size.scale'] * Math.max(v['size.x'], v['size.z']),
    mass: v['physics.mass'],
    power: v['magic.power'],
    projSpeed: v['magic.projectileSpeed'],
    projSize: v['magic.projectileSize'],
    cooldown: v['magic.cooldown'],
    range: v['magic.range'],
    duration: v['magic.duration'],
    manaCost: v['magic.manaCost'],
    manaRegen: v['magic.manaRegen'],
  };
}

function sendAdminTune() {
  if (!serverAllowsAdmin || !inMatch || !net.connected) return;
  net.send('adminTune', { tune: adminTunePayload() });
}

function scheduleAdminTune() {
  if (!serverAllowsAdmin || !inMatch) return;
  clearTimeout(tuneTimer);
  tuneTimer = setTimeout(sendAdminTune, 140);
}

gameView.onAdminValueChange = (patch) => admin?.setExternal(patch);

function requestTeleport(payload) {
  if (!inMatch || !net.connected || !serverAllowsAdmin) return Promise.resolve(null);
  return new Promise((resolve) => {
    let timer = 0;
    const handler = (msg) => {
      clearTimeout(timer);
      net.handlers.delete('adminTeleport');
      resolve(!!msg.ok);
      if (!msg.ok && msg.msg) admin.notify(msg.msg, 'error');
    };
    net.on('adminTeleport', handler);
    net.send('adminTeleport', payload);
    timer = setTimeout(() => {
      net.handlers.delete('adminTeleport');
      resolve(false);
    }, 1800);
  });
}

// ------------------------------------------------------------------- menús

function mountPreviewForScreen(screen) {
  const targets = {
    home: 'preview-home',
    customize: 'preview-editor',
    lobby: 'preview-lobby',
  };
  const id = targets[screen];
  if (!id) return;
  const element = document.getElementById(id);
  if (!element) return;
  preview.mount(element);
  preview.setLook(ui.getLook());
  preview.setElement(null);
}

ui.init({
  onScreen: (screen) => mountPreviewForScreen(screen),
  onLook: (look) => {
    syncLookColors(look);
    preview.setLook(look);
    if (joined && !inMatch) {
      clearTimeout(lookTimer);
      lookTimer = setTimeout(() => net.send('look', { look }), 220);
    }
  },
  onPreviewElement: (color) => preview.setElement(color),
  onName: (name) => {
    hud.setPlayerName(name || 'Mago');
    if (joined && !inMatch) {
      clearTimeout(nameTimer);
      nameTimer = setTimeout(() => net.send('join', { name, look: ui.getLook() }), 320);
    }
  },
  onSettings: (settings) => {
    audio.setVolume(settings.volume);
    audio.setMuted(settings.muted);
    gameView.setQuality(settings.quality);
  },
  play: joinGame,
  start: () => net.send('start'),
  // Solo el anfitrión puede cambiar las reglas; el servidor ignora al resto y
  // devuelve las definitivas en el siguiente `lobby`.
  onRules: (rules) => {
    if (joined && !inMatch) net.send('rules', { rules });
  },
  again: () => {
    ui.showScreen('lobby');
    ui.setLobbyStatus('Preparando la siguiente ronda…');
    ui.showWaiting(true);
  },
  resume: () => setPaused(false),
  leave: leaveToHome,
  quit: quitGame,
  onResumePause: () => setPaused(true),
  uiClick: () => {
    audio.unlock();
    audio.uiClick();
  },
});

function quitGame() {
  audio.uiClick();
  ui.toast('Cierra la pestaña del navegador para salir del juego.');
  try {
    window.close();
  } catch {
    /* los navegadores suelen bloquearlo */
  }
}

async function joinGame() {
  audio.unlock();
  if (joined) {
    if (!inMatch) ui.showScreen('lobby');
    return;
  }
  ui.setPlayBusy(true);
  ui.setConnection('Conectando con la sala…');
  serverError = '';
  joining = true;
  try {
    // El túnel público a veces devuelve un 502 suelto al abrir el WebSocket. En
    // vez de dejar al jugador en el menú con un error, se reintenta solo.
    for (let intento = 1; ; intento++) {
      try {
        await net.connect();
        break;
      } catch (error) {
        if (intento >= 4 || serverError) throw error;
        ui.setConnection(`Reintentando la conexión (${intento + 1}/4)…`);
        await new Promise((resolve) => setTimeout(resolve, 700 * intento));
      }
    }
    joined = true;
    roomCode = ui.getRoom();
    net.send('join', { name: ui.getName(), look: ui.getLook(), room: roomCode, token: sessionToken, rules: ui.getRules() });
    ui.showScreen('lobby');
    ui.setLobbyStatus('Conectando con la sala…');
    ui.setConnection('');
    audio.setMusicMode('menu');
    audio.startMusic();
  } catch (error) {
    console.error(error);
    ui.setConnection('No se pudo conectar al servidor. Comprueba que esté arrancado e inténtalo de nuevo.', true);
  } finally {
    joining = false;
    ui.setPlayBusy(false);
  }
}

function leaveToHome() {
  stopInputLoop();
  net.close();
  serverAllowsAdmin = false;
  admin.setServer(false);
  joined = false;
  inMatch = false;
  loadingMatch = false;
  matchEnded = false;
  paused = false;
  wasAlive = true;
  keys.clear();
  gameView.clearMatch();
  hud.show(false);
  hud.reset();
  hud.setSpectate(null);
  app.classList.remove('playing');
  ui.hidePause();
  ui.showWaiting(false);
  ui.setConnection('');
  ui.showScreen('home');
  audio.setMusicMode('menu');
  audio.startMusic();
  audio.setStormIntensity(0);
}

function setPaused(value) {
  if (!inMatch || matchEnded) {
    paused = false;
    ui.showPause(false);
    return;
  }
  paused = value;
  ui.showPause(value);
  if (value) {
    keys.clear();
    orbiting = false;
    swimCineEl?.classList.remove('active');
    gameView.skipCine();
    document.exitPointerLock?.();
  } else if (gameView.firstPerson && document.pointerLockElement !== sceneCanvas) {
    // Al reanudar en primera persona se recupera el puntero: el clic del botón
    // cuenta como gesto del usuario y el navegador lo permite.
    requestLookLock();
  }
}

function requestLookLock() {
  const request = sceneCanvas.requestPointerLock?.();
  // En navegadores antiguos devuelve undefined; en los nuevos, una promesa
  // que se rechaza si el documento aún no puede capturar el puntero.
  request?.catch?.(() => {});
}

// ------------------------------------------------------------------- red

net.on('welcome', (msg) => {
  clientId = msg.id;
  serverError = '';
  serverAllowsAdmin = !!msg.admin;
  admin.setServer(serverAllowsAdmin);
  ui.setSelfClientId(msg.id);
  if (msg.room) roomCode = roomCodeOf(msg.room);
  if (msg.name) {
    ui.adoptName?.(msg.name);
    hud.setPlayerName(msg.name);
  }
  if (msg.resumed) {
    finishReconnect();
  } else if (reconnect.active) {
    // El servidor ya no guardaba este mago (se agotó el plazo, murió o la
    // partida terminó): se queda en la sala esperando la siguiente ronda.
    resetToLobby('Tu partida anterior ya había terminado. Esperas a la siguiente ronda.');
  }
});

net.on('admin', (msg) => {
  if (typeof msg.enabled === 'boolean') {
    serverAllowsAdmin = msg.enabled;
    admin.setServer(msg.enabled);
  }
});

net.on('lobby', (msg) => {
  if (inMatch) return;
  joined = true;
  ui.setSelfClientId(clientId);
  ui.showLobby(msg, clientId);
  if (gameView.matchActive) {
    gameView.clearMatch();
    app.classList.remove('playing');
  }
});

net.on('start', (msg) => {
  void startMatch(msg);
});

net.on('snap', (msg) => {
  if (!inMatch || loadingMatch) return;
  if (!gameView.world) return;
  gameView.applySnapshot(msg);
  lastSnapshot = msg;
  selfSnapshot = msg.players.find((p) => p.i === selfId) || null;
  hud.update(msg, selfId, gameView.world?.pickups?.order);
  processFx(msg.fx || []);
  if (selfSnapshot) {
    const totalHp = selfSnapshot.hp + selfSnapshot.sh;
    if (totalHp < previousHp - 0.5) {
      hud.flashDamage();
      gameView.states.get(selfId)?.model.flashHit();
    }
    previousHp = totalHp;
    const alive = !!selfSnapshot.al;
    if (wasAlive && !alive) {
      hud.setSpectate('…');
      audio.death();
      previousHp = 0;
    }
    wasAlive = alive;
  }
  if (msg.storm && selfSnapshot) {
    const distance = Math.hypot(selfSnapshot.x - msg.storm.cx, selfSnapshot.z - msg.storm.cz);
    const outside = distance > msg.storm.r;
    const near = Math.max(0, 1 - (msg.storm.r - distance) / 260);
    audio.setStormIntensity(outside ? 1 : near * 0.35);
  }
});

net.on('end', (msg) => {
  if (!inMatch) return;
  inMatch = false;
  matchEnded = true;
  loadingMatch = false;
  stopInputLoop();
  const duration = lastSnapshot?.time || 0;
  hud.show(false);
  hud.setSpectate(null);
  app.classList.remove('playing');
  gameView.clearMatch();
  setPaused(false);
  ui.showWaiting(false);
  ui.showEnd(msg, duration, ui.getName());
  audio.setStormIntensity(0);
  audio.stopMusic();
  if (msg.you?.place === 1) audio.victory();
  else audio.defeat();
  previousHp = 100;
  wasAlive = false;
});

net.on('notice', (msg) => {
  if (!msg.msg) return;
  if (inMatch) hud.toast(msg.msg, '#9feaff');
  else ui.setLobbyStatus(msg.msg);
});

net.on('error', (msg) => {
  // Se guarda el motivo para que el cierre inmediato de la conexión no lo
  // sustituya por un «no se pudo conectar» genérico (por ejemplo, sala llena).
  serverError = msg.msg || 'Error de conexión';
  ui.setConnection(serverError, true);
  ui.setPlayBusy(false);
});

net.onClose((manual, wasConnected) => {
  stopInputLoop();
  serverAllowsAdmin = false;
  admin.setServer(false);
  joined = false;
  if (manual) {
    clearReconnectTimers();
    ui.hideReconnect();
    return;
  }
  // A mitad de partida el servidor guarda el mago unos segundos: se intenta
  // volver a él antes que mandar al jugador al menú y perder la ronda.
  if (inMatch && !matchEnded) {
    beginReconnect();
    return;
  }
  if (joining) {
    ui.setConnection('Reconectando con la sala…');
    return;
  }
  resetToHome(
    serverError ||
      (wasConnected ? 'Se perdió la conexión con la partida.' : 'No se pudo conectar con el servidor.')
  );
});

// ------------------------------------------------------------ reconexión

function clearReconnectTimers() {
  clearInterval(reconnect.ticker);
  clearTimeout(reconnect.retry);
  reconnect.ticker = 0;
  reconnect.retry = 0;
  reconnect.active = false;
}

function resetToHome(message) {
  inMatch = false;
  loadingMatch = false;
  paused = false;
  gameView.clearMatch();
  hud.show(false);
  hud.reset();
  hud.setSpectate(null);
  app.classList.remove('playing');
  ui.hidePause();
  ui.showWaiting(false);
  ui.showScreen('home');
  ui.setConnection(message, true);
  serverError = '';
  audio.setStormIntensity(0);
}

function beginReconnect() {
  if (reconnect.active) return;
  reconnect.active = true;
  reconnect.left = RECONNECT_WINDOW;
  ui.showReconnect(`Reconectando… ${reconnect.left} s`);
  audio.setStormIntensity(0);
  void attemptReconnect();
  reconnect.ticker = setInterval(() => {
    if (!reconnect.active) return;
    reconnect.left -= 1;
    if (reconnect.left <= 0) {
      stopReconnect('No se pudo recuperar la conexión. Vuelve a entrar cuando tengas red.');
      return;
    }
    ui.showReconnect(`Reconectando… ${reconnect.left} s`);
  }, 1000);
}

async function attemptReconnect() {
  if (!reconnect.active) return;
  try {
    await net.connect();
    net.send('join', { name: ui.getName(), look: ui.getLook(), room: roomCode, token: sessionToken, rules: ui.getRules() });
  } catch {
    /* se reintenta abajo */
  }
  if (!reconnect.active) return;
  reconnect.retry = setTimeout(() => void attemptReconnect(), 2200);
}

function finishReconnect() {
  clearReconnectTimers();
  ui.hideReconnect();
  joined = true;
  serverError = '';
  hud.toast('Conexión recuperada', '#8fe8ff');
}

function resetToLobby(message) {
  clearReconnectTimers();
  ui.hideReconnect();
  inMatch = false;
  loadingMatch = false;
  matchEnded = false;
  paused = false;
  joined = true;
  wasAlive = true;
  keys.clear();
  gameView.clearMatch();
  hud.show(false);
  hud.reset();
  hud.setSpectate(null);
  app.classList.remove('playing');
  ui.hidePause();
  ui.showWaiting(false);
  ui.showScreen('lobby');
  if (message) ui.toast(message);
  audio.setStormIntensity(0);
  audio.setMusicMode('menu');
}

function stopReconnect(message) {
  clearReconnectTimers();
  ui.hideReconnect();
  resetToHome(message || 'Se perdió la conexión con la partida.');
}

async function startMatch(msg) {
  ui.hideReconnect();
  inMatch = true;
  loadingMatch = true;
  matchEnded = false;
  paused = false;
  wasAlive = true;
  previousHp = 100;
  selfId = msg.you;
  lastSnapshot = null;
  selfSnapshot = null;
  keys.clear();
  setPaused(false);
  ui.showWaiting(false);
  ui.showPause(false);
  ui.showScreen('loading');
  ui.setLoadingTip('Tejiendo bosques, desiertos, montañas y mares…');
  hud.reset();
  hud.show(false);
  app.classList.remove('playing');
  const selfInfo = (msg.players || []).find((p) => p.id === selfId);
  if (selfInfo) hud.setPlayerName(selfInfo.name);
  audio.setMusicMode('battle');
  audio.startMusic();

  try {
    await gameView.startMatch(msg);
  } catch (error) {
    console.error(error);
    ui.setConnection('No se pudo generar el mundo. Inténtalo de nuevo.', true);
    inMatch = false;
    loadingMatch = false;
    ui.showScreen('home');
    return;
  }

  loadingMatch = false;
  resetChargeCues();
  applyAdminValues(admin.values);
  sendAdminTune();
  app.classList.add('playing');
  ui.hideScreens();
  hud.show(true);
  hud.setMinimapWorld(gameView.world.minimap, gameView.world.size);
  hud.setPlaces(gameView.worldData?.estructuras?.desc?.landmarks || []);
  hud.setPlayerName(selfInfo?.name || ui.getName() || 'Mago');
  hud.toast(
    msg.resume ? 'De vuelta en la partida. Tu mago sigue en pie' : 'Recoge cristales y combina dos elementos',
    '#8fe8ff'
  );
  ui.setConnection('');
  startInputLoop();
  sendInput();
  // La primera persona es la vista principal: se pide el ratón al entrar y, si
  // el navegador no lo concede (la ronda empezó sin clic), se avisa de que un
  // clic en la escena lo captura.
  if (gameView.firstPerson) {
    requestLookLock();
    setTimeout(() => {
      if (inMatch && !paused && !matchEnded && gameView.firstPerson && document.pointerLockElement !== sceneCanvas) {
        hud.toast('Haz clic para mirar con el ratón · V cambia a tercera persona', '#8fe8ff');
      }
    }, 400);
  }
}

// --------------------------------------------------------------- entrada

function isTyping() {
  const element = document.activeElement;
  return element && (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT');
}

window.addEventListener('keydown', (event) => {
  if (isTyping()) return;
  if (admin.isOpen()) return;
  if (event.code === 'Escape') {
    if (hud.mapOpen) {
      event.preventDefault();
      hud.toggleWorldMap(false);
      return;
    }
    if (inMatch && !matchEnded) {
      event.preventDefault();
      setPaused(!paused);
    }
    return;
  }
  if (!inMatch || matchEnded) return;
  if (event.code === 'KeyM') {
    event.preventDefault();
    if (hud.toggleWorldMap()) hud.drawWorldMap(lastSnapshot, selfId);
    return;
  }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(event.code)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(event.code);
  if (paused) return;
  if (event.code === 'KeyV') toggleView();
  else if (event.code === 'Digit1') sendSelect(0);
  else if (event.code === 'Digit2') sendSelect(1);
  else if (event.code === 'Digit3') sendCombo();
  else if (event.code === 'Digit4') castActive(2);
  else if (event.code === 'Digit5') castActive(3);
  else if (event.code === 'Space') {
    if (gameView.skipCine()) return;
    if (gameView.jump()) {
      net.send('jump');
      audio.jump();
    }
  } else if (event.code === 'Tab') {
    // Los ajustes anuncian Tab como «ver el grimorio»: se pausa y se abre la
    // colección; al cerrarla se vuelve al menú de pausa.
    event.preventDefault();
    setPaused(true);
    ui.openCollection('pause');
  }
});

window.addEventListener('keyup', (event) => {
  keys.delete(event.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  orbiting = false;
});

window.addEventListener('mouseup', (event) => {
  if (event.button === 1) orbiting = false;
});

window.addEventListener('mousemove', (event) => {
  mouse.x = event.clientX;
  mouse.y = event.clientY;
  if (orbiting) {
    const sensitivity = gameView.adminValue('camera.sensitivity', 1);
    gameView.orbitBy(
      (event.movementX || 0) * 0.0045 * sensitivity,
      -(event.movementY || 0) * 0.0035 * sensitivity
    );
    return;
  }
  // Si el navegador no concede el bloqueo del puntero (iframe, permisos),
  // mover el ratón sigue girando la vista; el primer clic vuelve a pedirlo.
  if (!gameView.firstPerson || paused || admin.isOpen() || ui.currentScreen() !== 'none') return;
  gameView.look(event.movementX || 0, event.movementY || 0);
});

// Si el navegador suelta el puntero (Esc, cambio de ventana), la partida se
// pausa igual que con Esc: sin bloqueo la cámara dejaría de responder.
document.addEventListener('pointerlockchange', () => {
  if (!gameView.firstPerson || document.pointerLockElement === sceneCanvas) return;
  if (paused || matchEnded || admin.isOpen() || ui.currentScreen() !== 'none') return;
  setPaused(true);
});

function toggleView() {
  if (!inMatch || matchEnded) return;
  const firstPerson = gameView.toggleFirstPerson();
  if (firstPerson) {
    requestLookLock();
    hud.toast('Primera persona · V cambia a tercera persona', '#8fe8ff');
  } else {
    document.exitPointerLock?.();
    hud.toast('Tercera persona · V vuelve a primera persona', '#8fe8ff');
  }
}

sceneCanvas.addEventListener('contextmenu', (event) => event.preventDefault());
sceneCanvas.addEventListener('auxclick', (event) => {
  if (event.button === 1) event.preventDefault();
});
sceneCanvas.addEventListener('mousedown', (event) => {
  if (!inMatch || loadingMatch || paused || matchEnded || admin.isOpen()) return;
  if (ui.currentScreen() !== 'none') return;
  // Botón central: orbitar la vista elevada sin lanzar ningún hechizo.
  if (event.button === 1) {
    if (gameView.firstPerson) return;
    event.preventDefault();
    orbiting = true;
    return;
  }
  if (!selfSnapshot || !selfSnapshot.al) return;
  if (event.button !== 0 && event.button !== 2) return;
  event.preventDefault();
  // El primer clic en primera persona captura el puntero en vez de lanzar.
  if (gameView.firstPerson && document.pointerLockElement !== sceneCanvas) {
    requestLookLock();
    return;
  }
  castActive(event.button === 0 ? 0 : 1);
});

// Lanza uno de los cuatro hechizos del elemento activo. Comparten la misma
// validación que usa el servidor: sin poder, sin maná o en recarga no sale.
function castActive(ability) {
  if (!selfSnapshot || !selfSnapshot.al) return;
  const slot = selfSnapshot.act;
  const power = selfSnapshot.sl[slot];
  if (!power) {
    hud.toast('Necesitas un poder. Busca un cristal elemental.', '#f3c96b');
    return;
  }
  const cds = selfSnapshot.cd[slot] || [0, 0, 0, 0];
  if (cds[ability] > 0) return;
  if (selfSnapshot.rt) {
    hud.toast('Estás inmovilizado', '#9feaff');
    return;
  }
  if (selfSnapshot.mn < ELEMENTS[power.e].abilities[ability].mana) {
    hud.toast('Maná insuficiente', '#82d8ff');
    return;
  }
  net.send('cast', {
    slot,
    ability,
    ax: gameView.aim.x,
    az: gameView.aim.z,
  });
  const state = gameView.states.get(selfId);
  state?.model.flashCast();
  // En primera persona el báculo retrocede con el lanzamiento: se dispara aquí
  // para que el gesto se vea al instante y no al volver la confirmación.
  gameView.kickCast(0.9);
  audio.cast(power.e);
}

window.addEventListener('wheel', (event) => {
  if (!inMatch || admin.isOpen() || ui.currentScreen() !== 'none') return;
  gameView.setZoom(event.deltaY > 0 ? 2.2 : -2.2);
});

function sendSelect(slot) {
  if (!selfSnapshot || !selfSnapshot.sl[slot]) return;
  net.send('select', { slot });
  audio.uiClick();
}

function sendCombo() {
  if (!selfSnapshot) return;
  const a = selfSnapshot.sl[0];
  const b = selfSnapshot.sl[1];
  if (!a || !b) {
    hud.toast('Necesitas dos elementos equipados', '#f3c96b');
    return;
  }
  const combo = comboFor(a.e, b.e);
  if (!combo) return;
  if (selfSnapshot.cc > 0) {
    hud.toast(`La combinación se recarga en ${Math.ceil(selfSnapshot.cc)}s`, '#f3c96b');
    return;
  }
  if (selfSnapshot.mn < combo.mana) {
    hud.toast('Maná insuficiente para la combinación', '#82d8ff');
    return;
  }
  net.send('combo', { ax: gameView.aim.x, az: gameView.aim.z });
  gameView.states.get(selfId)?.model.flashCast();
  audio.combo();
}

function movementInput() {
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  return {
    up,
    down,
    left,
    right,
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}

function sendInput() {
  if (!inMatch || loadingMatch || matchEnded || paused || admin.isOpen() || admin.isFrozen()) {
    net.send('input', { mx: 0, mz: 0, ax: gameView.aim.x, az: gameView.aim.z, sprint: false });
    return;
  }
  const input = movementInput();
  // El servidor mueve con el vector en coordenadas del mundo: se gira aquí
  // con el rumbo de la cámara para que W vaya siempre hacia delante.
  const move = gameView.worldInput(input);
  net.send('input', {
    mx: move.mx,
    mz: move.mz,
    ax: gameView.aim.x,
    az: gameView.aim.z,
    sprint: input.sprint,
  });
}

function startInputLoop() {
  stopInputLoop();
  inputTimer = setInterval(sendInput, 50);
}

function stopInputLoop() {
  if (inputTimer) clearInterval(inputTimer);
  inputTimer = null;
}

// --------------------------------------------------------------- efectos

function selfPosition() {
  return gameView.selfPred || { x: 0, z: 0 };
}

// Punto del mundo de un efecto: el audio coloca el sonido allí y lo atenúa
// con la distancia a la cámara.
const fxAt = (fx) => ({ x: fx.x, z: fx.z });

function processFx(fxList) {
  for (const fx of fxList) {
    switch (fx.k) {
      // Los sonidos ajenos llegan desde su posición en el mundo: el audio
      // los coloca a izquierda o derecha y los apaga con la distancia. Los
      // tuyos suenan centrados, porque no tiene sentido situarlos alrededor.
      case 'cast':
        audio.cast(fx.el, fx.i === selfId ? null : fxAt(fx));
        break;
      case 'boom':
        audio.impact('fire', fxAt(fx));
        break;
      case 'quake':
        audio.impact('earth', fxAt(fx));
        break;
      case 'splash':
        audio.impact('water', fxAt(fx));
        break;
      case 'gust':
        audio.impact('wind', fxAt(fx));
        break;
      case 'hit':
        audio.hit(fxAt(fx));
        // Marcador de impacto: si el daño es tuyo, la mira avisa. Si el daño
        // es tuyo *recibido*, el borde de la pantalla dice de dónde viene.
        if (fx.o && fx.o === selfId) hud.hitmark();
        else if (fx.i === selfId && Number.isFinite(fx.sx) && Number.isFinite(fx.sz)) {
          hud.hitFrom(gameView.angleTo(fx.sx, fx.sz));
        }
        break;
      case 'death':
        hud.pushFeed(fx.name, fx.by, fx.cause);
        audio.death(fx.i === selfId ? null : fxAt(fx));
        if (fx.by) {
          hud.toast(`${fx.by} ha eliminado a ${fx.name}`, '#ff9aa8');
        }
        break;
      case 'pickup':
        if (fx.i === selfId) {
          const meta = ELEMENTS[fx.el];
          const rarity = RARITIES[fx.rarity] || RARITIES.common;
          hud.toast(`Has recogido ${meta.name} · ${rarity.name}`, elementCss(fx.el));
        }
        audio.pickup(fx.rarity, fx.i === selfId ? null : fxAt(fx));
        break;
      case 'heal':
        if (fx.i === selfId) hud.toast('Cristal de vida · +28', '#7bffcf');
        audio.heal(fx.i === selfId ? null : fxAt(fx));
        break;
      case 'combo':
        if (fx.i === selfId) hud.toast(`¡${fx.name}!`, '#f3c96b');
        audio.combo(fx.i === selfId ? null : fxAt(fx));
        break;
      default:
        break;
    }
  }
}

// ------------------------------------------------------------------ bucle

function updateNameplates() {
  if (!inMatch || !gameView.worldData) return;
  const entries = [];
  const cameraPosition = gameView.camera.position;
  for (const state of gameView.states.values()) {
    if (state.isSelf || !state.alive) continue;
    const distance = Math.hypot(cameraPosition.x - state.x, cameraPosition.z - state.z);
    if (distance > 780) continue;
    const screen = gameView.project(state.x, state.model.group.position.y + (state.model.height || 4.5), state.z);
    const onScreen =
      screen.visible &&
      screen.x > -80 &&
      screen.x < window.innerWidth + 80 &&
      screen.y > -40 &&
      screen.y < window.innerHeight + 80;
    entries.push({
      id: state.id,
      name: state.name,
      bot: state.bot,
      hp: (state.hp / (state.maxHp || 100)) * 100,
      x: screen.x,
      y: screen.y,
      visible: onScreen,
    });
  }
  hud.updateNameplates(entries);
}

function updateSpectate() {
  if (!selfSnapshot || selfSnapshot.al) {
    hud.setSpectate(null);
    lastSpectateName = null;
    return;
  }
  const alive = [...gameView.states.values()].filter((s) => s.alive);
  alive.sort((a, b) => b.kills - a.kills);
  const target = alive[0];
  const name = target ? target.name : null;
  if (name !== lastSpectateName) {
    lastSpectateName = name;
    if (name) hud.setSpectate(name);
  }
}

// Pasos ajenos: cada mago avanza su contador al apoyar el pie. Se oye el
// paso de quien está cerca, en su posición, con su paneo y su volumen.
function updateRemoteSteps(nowMs) {
  const ear = gameView.camera.position;
  for (const state of gameView.states.values()) {
    if (state.isSelf || !state.alive) continue;
    const steps = state.model.steps;
    const seen = state.lastSteps ?? steps;
    state.lastSteps = steps;
    if (steps <= seen) continue;
    if (Math.hypot(ear.x - state.x, ear.z - state.z) > 500) continue;
    if (nowMs - lastRemoteStepAt < 45) continue;
    lastRemoteStepAt = nowMs;
    audio.footstep({ x: state.x, z: state.z });
  }
}

function resetChargeCues() {
  chargeCds = [[0, 0, 0, 0], [0, 0, 0, 0]];
  chargeCueAt = -1000;
}

// Aviso de carga: cuando la recarga de un hechizo del elemento que llevas en
// la mano llega a cero, suena el aviso de ese elemento. Se compara con el
// fotograma anterior porque la instantánea solo llega a 20 Hz.
function updateChargeCues(nowMs) {
  const snap = selfSnapshot;
  if (!snap || !snap.cd || !snap.al) return;
  for (let slot = 0; slot < 2; slot++) {
    const power = snap.sl[slot];
    const cds = snap.cd[slot] || [];
    for (let ability = 0; ability < 4; ability++) {
      const value = Number(cds[ability]) || 0;
      const previous = chargeCds[slot][ability];
      chargeCds[slot][ability] = value;
      if (value > 0.02 || previous <= 0.02) continue;
      if (!power || slot !== snap.act) continue;
      if (paused || admin.isOpen() || admin.isFrozen()) continue;
      if (nowMs - chargeCueAt < 300) continue;
      chargeCueAt = nowMs;
      audio.ready(power.e);
    }
  }
}

function updateAimCursor() {
  const active = selfSnapshot && selfSnapshot.al ? selfSnapshot.sl[selfSnapshot.act] : null;
  const color = active ? elementCss(active.e) : '#f3c96b';
  const visible =
    inMatch &&
    !loadingMatch &&
    !matchEnded &&
    !paused &&
    ui.currentScreen() === 'none' &&
    !!selfSnapshot &&
    !!selfSnapshot.al;
  // En primera persona la cruz vive en el centro: ahí apunta la cámara.
  const aimX = gameView.firstPerson ? window.innerWidth / 2 : mouse.x;
  const aimY = gameView.firstPerson ? window.innerHeight / 2 : mouse.y;
  hud.setAim(aimX, aimY, color, visible);
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;

  // El oído sigue a la cámara, también en el menú: sin esto los sonidos del
  // mundo se colocarían respecto a un punto fijo y girar no cambiaría nada.
  audio.setListener(gameView.listener());

  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    fpsValue = fpsFrames / fpsAccum;
    frameMs = 1000 / Math.max(1, fpsValue);
    fpsFrames = 0;
    fpsAccum = 0;
  }

  if (gameView.matchActive) {
    const blocked = paused || admin.isOpen() || admin.isFrozen();
    gameView.input = blocked ? { up: false, down: false, left: false, right: false, sprint: false } : movementInput();
    if (!blocked) {
      gameView.orbitStep(
        dt,
        keys.has('KeyQ'),
        keys.has('KeyE'),
        keys.has('KeyR'),
        keys.has('KeyF')
      );
    }
    gameView.update(dt, mouse);
    updateNameplates();
    updateSpectate();
    updateAimCursor();
    if (hud.mapOpen) hud.drawWorldMap(lastSnapshot, selfId);

    // El sonido del paso sale del propio ciclo de andar: suena cuando el pie
    // apoya y el ritmo cambia solo al pasar de caminar a correr.
    const selfModel = gameView.states.get(selfId)?.model;
    const steps = selfModel ? selfModel.steps : 0;
    if (!selfModel || steps < lastFootsteps) lastFootsteps = steps;
    if (!paused && steps !== lastFootsteps) {
      lastFootsteps = steps;
      audio.footstep();
    }

    updateRemoteSteps(now);
    updateChargeCues(now);

    regionTimer += dt;
    if (regionTimer > 1.2 && gameView.seed != null) {
      regionTimer = 0;
      const pos = selfPosition();
      const biome = biomeAt(pos.x, pos.z, gameView.seed);
      hud.setRegion(biome);
    }
  }
}

requestAnimationFrame(loop);

window.addEventListener('beforeunload', () => {
  net.close();
});

// Consola de depuración (útil para pruebas y para curiosos).
window.__elemental = {
  gameView,
  hud,
  ui,
  net,
  audio,
  preview,
  admin,
  get state() {
    return {
      inMatch,
      loadingMatch,
      joined,
      paused,
      matchEnded,
      selfId,
      clientId,
      snapshot: lastSnapshot,
      self: selfSnapshot,
    };
  },
  get keys() {
    return [...keys];
  },
};
