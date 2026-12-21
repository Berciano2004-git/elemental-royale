// HUD: barras, poderes, enfriamientos, tormenta, minimapa, avisos y nombres.

import {
  ELEMENTS,
  HALF_WORLD,
  MATCH_PLAYERS,
  RARITIES,
  WORLD_SIZE,
  comboFor,
} from '../shared/constants.js';
import { placeName } from '../shared/placeNames.js';

const ICONS = {
  fire: '🔥', water: '💧', wind: '🌀', earth: '🪨',
  lightning: '⚡', ice: '❄️', nature: '🌿', dark: '🌑',
};
const ABILITY_KEYS = ['Clic izq', 'Clic der', '4', '5'];
const REGION_NAMES = {
  forest: 'Bosque de Elda',
  grass: 'Praderas Verdes',
  desert: 'Desierto Ardiente',
  beach: 'Costa Dorada',
  highland: 'Tierras Altas',
  mountain: 'Picos Nublados',
  snow: 'Cumbres Heladas',
  water: 'Mar Esmeralda',
};

const $ = (id) => document.getElementById(id);

function cssColor(hex) {
  return '#' + hex.toString(16).padStart(6, '0');
}

function rgba(hex, alpha) {
  const value = typeof hex === 'number' ? hex : parseInt(hex.replace('#', ''), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class HUD {
  constructor() {
    this.root = $('hud');
    this.hpFill = $('hp-fill');
    this.shieldFill = $('shield-fill');
    this.hpText = $('hp-text');
    this.manaFill = $('mana-fill');
    this.manaText = $('mana-text');
    this.staminaFill = $('stamina-fill');
    this.aliveCount = $('alive-count');
    this.stormStatus = $('storm-status');
    this.stormSub = $('storm-sub');
    this.stormPill = $('storm-pill');
    this.stormPhase = $('storm-phase');
    this.matchTimer = $('match-timer');
    this.minimap = $('minimap');
    this.minimapContext = this.minimap.getContext('2d');
    this.regionLabel = $('minimap-region');
    this.playerName = $('hud-player-name');
    this.killsLabel = $('hud-kills');
    this.killfeed = $('killfeed');
    this.toasts = $('toasts');
    this.spectate = $('spectate-banner');
    this.aimCursor = $('aim-cursor');
    this.hitmarker = $('hitmarker');
    this.damageFlash = $('damage-flash');
    this.damageDir = $('damage-dir');
    this.stormOverlay = $('storm-overlay');
    this.nameplateLayer = $('nameplates');
    this.abilityHints = $('ability-hints');
    this.comboCard = $('combo-card');
    this.comboName = $('combo-name');
    this.comboHint = $('combo-hint');
    this.comboCd = $('combo-cd');
    this.slots = [...document.querySelectorAll('.power-slot')];
    this.nameplates = new Map();
    this.lastSelf = null;
    this.snap = null;
    this.selfId = 0;
    this.pickups = null;
    this.minimapBg = null;
    this.mapOverlay = $('world-map');
    this.mapCanvas = $('world-map-canvas');
    this.mapContext = this.mapCanvas ? this.mapCanvas.getContext('2d') : null;
    this.mapOpen = false;
    this.places = [];
    this.stormAmount = 0;
    this.slotCache = [null, null];
    this.slotCdCache = [null, null];
    // El velo de recarga no cambia nunca: se fija una sola vez en lugar de
    // reescribir el estilo en cada instantánea.
    for (const slot of this.slots) slot.querySelector('.ps-cd').style.background = 'rgba(4, 7, 18, 0.68)';
    this.comboCd.style.background = 'rgba(4, 7, 18, 0.68)';
    this.toastQueue = [];
    this.aimColor = '#f3c96b';
    this.damageTimer = null;
  }

  show(visible) {
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      this.aimCursor.classList.add('hidden');
      this.nameplateLayer.innerHTML = '';
      this.nameplates.clear();
    }
  }

  reset() {
    this.toggleWorldMap(false);
    this.slotCache = [null, null];
    this.slotCdCache = [null, null];
    this.lastSelf = null;
    this.snap = null;
    this.pickups = null;
    this.killfeed.innerHTML = '';
    this.toasts.innerHTML = '';
    this.spectate.classList.add('hidden');
    this.aimCursor.classList.add('hidden');
    this.stormOverlay.style.opacity = '0';
    this.damageDir.innerHTML = '';
    this.nameplateLayer.innerHTML = '';
    this.nameplates.clear();
    this.playerName.textContent = 'Mago';
    this.killsLabel.textContent = '0 eliminaciones';
    this.killsLabel.classList.remove('bump');
    this.lastKills = 0;
    this.aliveCount.textContent = String(MATCH_PLAYERS);
    this.matchTimer.textContent = '00:00';
    this.manaFill.style.width = '100%';
    this.hpFill.style.width = '100%';
    this.shieldFill.style.width = '0%';
    this.staminaFill.style.width = '100%';
    this.hpText.textContent = '100 / 100';
    this.manaText.textContent = '100';
    this.regionLabel.textContent = 'La isla';
    this.updateSlotEmpty(0);
    this.updateSlotEmpty(1);
    this.comboCard.className = 'combo-card locked';
    this.comboName.textContent = 'Combinación';
    this.comboHint.textContent = 'Equipa dos elementos';
    this.comboCd.classList.remove('show');
    this.abilityHints.innerHTML = '<span>Busca cristales de poder por la isla</span>';
    this.minimapContext.clearRect(0, 0, this.minimap.width, this.minimap.height);
    this.minimapContext.fillStyle = '#152238';
    this.minimapContext.fillRect(0, 0, this.minimap.width, this.minimap.height);
  }

  setPlayerName(name) {
    this.playerName.textContent = name;
  }

  setMinimapWorld(canvas, worldSize = WORLD_SIZE) {
    this.minimapBg = canvas;
    // El tamaño lo pone el mapa: 2400 en el procedural, 8000 en uno importado.
    this.worldSize = worldSize;
    this.halfWorld = worldSize / 2;
  }

  setRegion(regionKey) {
    this.regionLabel.textContent = REGION_NAMES[regionKey] || 'La isla';
  }

  // Lugares del mapa importado para rotular el minimapa y el mapa grande.
  setPlaces(landmarks) {
    this.places = (landmarks || [])
      .filter((l) => l && Number.isFinite(l.x) && Number.isFinite(l.z))
      .map((l) => ({ id: l.id, name: placeName(l.id), x: l.x, z: l.z }));
  }

  toggleWorldMap(force) {
    const open = typeof force === 'boolean' ? force : !this.mapOpen;
    this.mapOpen = open;
    this.mapOverlay?.classList.toggle('hidden', !open);
    return open;
  }

  drawPlaceLabels(ctx, toMap, { size, font, big = false }) {
    if (!this.places.length) return;
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const place of this.places) {
      const pos = toMap(place.x, place.z);
      if (pos.x < 2 || pos.y < 2 || pos.x > size - 2 || pos.y > size - 2) continue;
      // En el minimapa solo se rotulan los lugares principales: los 20 puntos
      // de interés se ven como puntos y su nombre sale en el mapa grande.
      if (!big && place.id.startsWith('poi')) {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 1.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 240, 190, 0.9)';
        ctx.fill();
        continue;
      }
      ctx.lineWidth = big ? 3 : 2;
      ctx.strokeStyle = 'rgba(8, 10, 24, 0.9)';
      ctx.strokeText(place.name, pos.x, pos.y);
      ctx.fillStyle = big ? '#ffe7a8' : 'rgba(255, 244, 214, 0.95)';
      ctx.fillText(place.name, pos.x, pos.y);
    }
    ctx.restore();
  }

  drawWorldMap(snap, selfId) {
    const ctx = this.mapContext;
    if (!ctx || !this.mapOpen) return;
    const size = this.mapCanvas.width;
    const worldSize = this.worldSize || WORLD_SIZE;
    const scale = size / worldSize;
    const half = worldSize / 2;
    const toMap = (x, z) => ({ x: (x + half) * scale, y: (z + half) * scale });
    if (this.minimapBg) {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(this.minimapBg, 0, 0, size, size);
    } else {
      ctx.fillStyle = '#152238';
      ctx.fillRect(0, 0, size, size);
    }
    const storm = snap?.storm;
    if (storm) {
      const center = toMap(storm.cx, storm.cz);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.arc(center.x, center.y, storm.r * scale, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 6, 40, 0.45)';
      ctx.fill('evenodd');
      ctx.restore();
      if (storm.next) {
        const next = toMap(storm.next.x, storm.next.z);
        ctx.beginPath();
        ctx.setLineDash([8, 8]);
        ctx.strokeStyle = 'rgba(143, 232, 255, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.arc(next.x, next.y, storm.next.r * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(189, 139, 255, 0.95)';
      ctx.lineWidth = 3.5;
      ctx.arc(center.x, center.y, storm.r * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const place of this.places) {
      const pos = toMap(place.x, place.z);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe08a';
      ctx.fill();
    }
    this.drawPlaceLabels(ctx, toMap, { size, font: 'bold 13px sans-serif', big: true });
    if (snap) {
      for (const p of snap.players) {
        if (!p.al) continue;
        const pos = toMap(p.x, p.z);
        if (p.i === selfId) {
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(p.yaw || 0);
          ctx.beginPath();
          ctx.moveTo(0, -11);
          ctx.lineTo(8, 8);
          ctx.lineTo(-8, 8);
          ctx.closePath();
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#1a1230';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 120, 120, 0.95)';
          ctx.fill();
        }
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('N', size - 14, 20);
  }

  update(snap, selfId, pickups = null) {
    this.snap = snap;
    this.selfId = selfId;
    if (pickups) this.pickups = pickups;
    const self = snap.players.find((p) => p.i === selfId);
    if (!self) return;
    this.lastSelf = self;

    // La vida máxima la fija la sala (50–200), así que las barras y el texto se
    // miden contra ese tope y no contra 100.
    const maxHp = Math.max(1, self.mh || 100);
    const hp = Math.max(0, Math.min(maxHp, self.hp));
    this.hpFill.style.width = `${(hp / maxHp) * 100}%`;
    this.shieldFill.style.width = `${Math.min(100, self.sh || 0)}%`;
    this.hpText.textContent = `${Math.ceil(hp)} / ${maxHp}`;
    this.manaFill.style.width = `${Math.max(0, Math.min(100, self.mn))}%`;
    this.manaText.textContent = `${Math.round(self.mn)}`;
    this.staminaFill.style.width = `${Math.max(0, Math.min(100, self.st))}%`;
    this.killsLabel.textContent = self.k === 1 ? '1 eliminación' : `${self.k} eliminaciones`;
    // Al sumar una eliminación el contador se nota: sin esto, en pantallas
    // pequeñas (donde la lista de bajas está oculta) parece que no cuenta.
    if (self.k > (this.lastKills ?? 0)) {
      this.killsLabel.classList.remove('bump');
      void this.killsLabel.offsetWidth;
      this.killsLabel.classList.add('bump');
    }
    this.lastKills = self.k;
    this.aliveCount.textContent = snap.alive;

    this.matchTimer.textContent = this.formatTime(snap.time);
    this.updateStorm(snap, self);
    this.updatePowers(self, snap);
    this.drawMinimap(snap);
  }

  updateStorm(snap, self) {
    const storm = snap.storm;
    if (!storm) return;
    const phase = Math.min(storm.total, storm.phase + 1);
    this.stormPhase.textContent = phase;
    const dist = Math.hypot(self.x - storm.cx, self.z - storm.cz);
    const outside = dist > storm.r - 4;
    // Metros hasta el borde: el radio del círculo no dice cuánto hay que
    // correr, así que el HUD muestra la distancia real que falta.
    const edge = Math.max(0, Math.round(dist - storm.r));
    let status = '';
    let sub = '';
    if (outside) {
      status = `¡Fuera de la tormenta! −${storm.dps} vida/s`;
      sub = `Corre al círculo seguro: ${edge} m`;
    } else if (storm.mode === 'wait') {
      const next = storm.next;
      const nextEdge = next
        ? Math.max(0, Math.round(Math.hypot(self.x - next.x, self.z - next.z) - next.r))
        : 0;
      status = `La tormenta se cierra en ${Math.ceil(storm.timer)}s`;
      sub = next ? `Siguiente círculo a ${nextEdge} m` : 'Prepárate';
    } else if (storm.mode === 'shrink') {
      status = `¡La tormenta avanza! ${Math.ceil(storm.timer)}s`;
      sub = `Te quedan ${Math.max(0, Math.round(storm.r - dist))} m de margen`;
    } else {
      status = 'Tormenta final';
      sub = `Daño ${storm.dps}/s · no hay refugio`;
    }
    if (status !== this.stormStatus.textContent) this.stormStatus.textContent = status;
    if (sub !== this.stormSub.textContent) this.stormSub.textContent = sub;
    this.stormPill.classList.toggle('danger', outside || storm.mode === 'shrink');
    const intensity = outside ? Math.min(1, 0.35 + Math.min(0.65, (dist - storm.r) / 220)) : 0;
    this.stormAmount = intensity;
    this.stormOverlay.style.opacity = String(intensity);
  }

  updatePowers(self, snap) {
    for (let i = 0; i < 2; i++) {
      const slot = self.sl[i];
      const cd = self.cd[i];
      if (!slot) this.updateSlotEmpty(i);
      else this.updateSlot(i, slot, cd, self.act === i);
    }

    const a = self.sl[0];
    const b = self.sl[1];
    const combo = a && b ? comboFor(a.e, b.e) : null;
    if (combo) {
      this.comboName.textContent = combo.name;
      const ready = self.cc <= 0 && self.mn >= combo.mana;
      this.comboCard.className = `combo-card ${ready ? 'ready' : 'locked'}`;
      this.comboHint.textContent =
        self.cc > 0
          ? `Se recarga en ${Math.ceil(self.cc)}s`
          : self.mn < combo.mana
            ? `Necesitas ${combo.mana} de maná`
            : `${combo.mana} maná · pulsa 3`;
      this.comboCd.classList.toggle('show', self.cc > 0);
      this.comboCd.textContent = self.cc > 0 ? Math.ceil(self.cc) : '';
    } else {
      this.comboCard.className = 'combo-card locked';
      this.comboName.textContent = 'Combinación';
      this.comboHint.textContent = 'Equipa dos elementos';
      this.comboCd.classList.remove('show');
    }

    const activeSlot = self.sl[self.act];
    if (activeSlot) {
      const meta = ELEMENTS[activeSlot.e];
      const abilities = meta.abilities;
      const cds = self.cd[self.act] || [0, 0, 0, 0];
      this.abilityHints.innerHTML = abilities
        .map((ability, index) => {
          const remaining = cds[index] > 0 ? ` · ${Math.ceil(cds[index])}s` : '';
          return `<span><b>${ABILITY_KEYS[index]}</b> ${ability.name}${remaining}</span>`;
        })
        .join('');
    } else {
      this.abilityHints.innerHTML = '<span>Busca cristales de poder por la isla</span>';
    }
    void snap;
  }

  updateSlot(index, slot, cd, active) {
    const el = this.slots[index];
    const meta = ELEMENTS[slot.e];
    const key = `${slot.e}|${slot.r}|${active ? 1 : 0}`;
    // El contenido del hueco solo se reescribe cuando cambia el poder, la
    // rareza o el hueco activo: antes se tocaba el DOM veinte veces por segundo.
    if (this.slotCache[index] !== key) {
      this.slotCache[index] = key;
      const color = cssColor(meta.color);
      el.classList.remove('empty');
      el.classList.toggle('active', active);
      el.style.setProperty('--slot-color', color);
      el.style.setProperty('--slot-glow', rgba(meta.color, 0.18));
      el.style.setProperty('--slot-soft', rgba(meta.color, 0.14));
      el.style.setProperty('--slot-line', rgba(meta.color, 0.35));
      el.querySelector('.ps-key').textContent = String(index + 1);
      el.querySelector('.ps-icon').textContent = ICONS[slot.e];
      el.querySelector('.ps-name').textContent = meta.name;
      const rarity = RARITIES[slot.r] || RARITIES.common;
      el.querySelector('.ps-sub').textContent = `${rarity.name} · ${meta.abilities.length} hechizos`;
    }
    // La cuenta atrás solo se pinta cuando cambia el segundo entero.
    const remaining = Math.ceil(Math.max(0, ...(Array.isArray(cd) ? cd : [0])));
    if (this.slotCdCache[index] !== remaining) {
      this.slotCdCache[index] = remaining;
      const overlay = el.querySelector('.ps-cd');
      overlay.classList.toggle('show', remaining > 0);
      overlay.textContent = remaining > 0 ? String(remaining) : '';
    }
  }

  updateSlotEmpty(index) {
    if (this.slotCache[index] === 'empty') return;
    this.slotCache[index] = 'empty';
    this.slotCdCache[index] = 0;
    const el = this.slots[index];
    el.classList.add('empty');
    el.classList.remove('active');
    el.style.removeProperty('--slot-color');
    el.style.removeProperty('--slot-glow');
    el.style.removeProperty('--slot-soft');
    el.style.removeProperty('--slot-line');
    el.querySelector('.ps-key').textContent = String(index + 1);
    el.querySelector('.ps-icon').textContent = '·';
    el.querySelector('.ps-name').textContent = 'Sin poder';
    el.querySelector('.ps-sub').textContent = index === 0 ? 'Clic izquierdo' : 'Clic derecho';
    const overlay = el.querySelector('.ps-cd');
    overlay.classList.remove('show');
    overlay.textContent = '';
  }

  setSpectate(name) {
    if (name) {
      this.spectate.innerHTML = '';
      this.spectate.append('Observando a ');
      const strong = document.createElement('strong');
      strong.textContent = name;
      this.spectate.append(strong);
      this.spectate.classList.remove('hidden');
    } else {
      this.spectate.classList.add('hidden');
    }
  }

  pushFeed(name, by, cause) {
    const item = document.createElement('div');
    item.className = 'feed-item';
    if (by) {
      const killer = document.createElement('strong');
      killer.textContent = by;
      const verb = document.createElement('span');
      verb.textContent = ' derrotó a ';
      const victim = document.createElement('span');
      victim.className = 'victim';
      victim.textContent = name;
      item.append(killer, verb, victim);
    } else {
      const victim = document.createElement('span');
      victim.className = 'victim';
      victim.textContent = name;
      const causeText = document.createElement('span');
      causeText.textContent = ` cayó por ${cause || 'la tormenta'}`;
      item.append(victim, causeText);
    }
    this.killfeed.prepend(item);
    while (this.killfeed.children.length > 5) this.killfeed.lastElementChild.remove();
    setTimeout(() => {
      item.style.opacity = '0';
      setTimeout(() => item.remove(), 500);
    }, 6000);
  }

  toast(text, color = '#f3c96b') {
    const item = document.createElement('div');
    item.className = 'toast';
    item.textContent = text;
    item.style.setProperty('--toast-color', color);
    item.style.setProperty('--toast-glow', rgba(color, 0.22));
    this.toasts.appendChild(item);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild.remove();
    setTimeout(() => {
      item.classList.add('fade');
      setTimeout(() => item.remove(), 500);
    }, 2200);
  }

  setAim(x, y, color, visible) {
    this.aimCursor.classList.toggle('hidden', !visible);
    if (!visible) return;
    this.aimPoint = { x, y };
    this.aimCursor.style.transform = `translate(${x}px, ${y}px)`;
    if (color && color !== this.aimColor) {
      this.aimColor = color;
      this.aimCursor.style.setProperty('--aim-color', color);
      this.aimCursor.style.setProperty('--aim-glow', rgba(color, 0.45));
    }
  }

  // Marcador de impacto: cuatro ticks y un golpe de escala en el punto de mira
  // cuando el daño que acaba de saltar es del jugador.
  hitmark() {
    const el = this.hitmarker;
    if (!el) return;
    const x = this.aimPoint ? this.aimPoint.x : window.innerWidth / 2;
    const y = this.aimPoint ? this.aimPoint.y : window.innerHeight / 2;
    el.style.transform = `translate(${x}px, ${y}px)`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.hitmarkTimer);
    this.hitmarkTimer = setTimeout(() => el.classList.remove('show'), 190);
  }

  // Daño direccional: una marca en el borde de la pantalla señala de dónde
  // llega el golpe. `angle` es el rumbo del atacante respecto a la vista (0
  // delante, +π/2 derecha, ±π detrás), así que el borde de arriba es «delante»
  // y el de abajo «detrás» sin tener que mirar el registro.
  hitFrom(angle) {
    const layer = this.damageDir;
    if (!layer || !Number.isFinite(angle)) return;
    // Elipse del borde: los lados se pegan a los bordes laterales. En
    // vertical se mide el HUD de abajo, porque en ventanas estrechas la vida
    // y los poderes suben mucho y la marca de atrás no puede taparlos.
    const halfH = window.innerHeight / 2;
    const rx = Math.max(90, window.innerWidth / 2 - 76);
    const ry = Math.max(90, Math.min(halfH - 122, this.bottomHudTop() - 34 - halfH));
    const x = Math.sin(angle) * rx;
    const y = -Math.cos(angle) * ry;
    // Un golpe repetido desde el mismo lado refresca la marca en vez de
    // apilar otra justo encima.
    const bucket = String(Math.round(angle / 0.35));
    for (const old of [...layer.children]) {
      if (old.dataset.bucket === bucket) old.remove();
    }
    const mark = document.createElement('div');
    mark.className = 'dmg-dir';
    mark.dataset.bucket = bucket;
    mark.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${angle.toFixed(3)}rad)`;
    layer.appendChild(mark);
    while (layer.children.length > 4) layer.firstElementChild.remove();
    setTimeout(() => mark.remove(), 1200);
  }

  // Borde superior de los paneles de abajo (vida y poderes). El aviso de
  // daño usa esta altura para no caer encima de ellos.
  bottomHudTop() {
    let top = Infinity;
    for (const selector of ['.hud-bottom-left', '.hud-bottom-right']) {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      if (rect && rect.height > 0) top = Math.min(top, rect.top);
    }
    return top;
  }

  flashDamage() {
    const el = this.damageFlash;
    el.style.transition = 'none';
    el.style.opacity = '0.9';
    clearTimeout(this.damageTimer);
    this.damageTimer = setTimeout(() => {
      el.style.transition = 'opacity 0.55s ease';
      el.style.opacity = '0';
    }, 40);
  }

  updateNameplates(entries) {
    const seen = new Set();
    for (const entry of entries) {
      seen.add(entry.id);
      let node = this.nameplates.get(entry.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'nameplate';
        const name = document.createElement('div');
        name.className = 'np-name';
        const bar = document.createElement('div');
        bar.className = 'np-bar';
        const fill = document.createElement('div');
        fill.className = 'np-fill';
        bar.appendChild(fill);
        node.append(name, bar);
        this.nameplateLayer.appendChild(node);
        this.nameplates.set(entry.id, { node, name, fill });
      }
      const parts = this.nameplates.get(entry.id);
      if (!parts.name.dataset.id) {
        parts.name.textContent = entry.name;
        if (entry.bot) {
          const bot = document.createElement('span');
          bot.textContent = ' · IA';
          bot.style.color = '#8e99bd';
          bot.style.fontSize = '8px';
          parts.name.appendChild(bot);
        }
        parts.name.dataset.id = '1';
      }
      if (!entry.visible) {
        parts.node.style.display = 'none';
        continue;
      }
      parts.node.style.display = 'flex';
      parts.node.style.transform = `translate(${entry.x}px, ${entry.y}px) translate(-50%, -100%)`;
      parts.fill.style.width = `${Math.max(0, Math.min(100, entry.hp))}%`;
    }
    for (const [id, parts] of this.nameplates) {
      if (seen.has(id)) continue;
      parts.node.remove();
      this.nameplates.delete(id);
    }
  }

  drawMinimap(snap) {
    const ctx = this.minimapContext;
    const size = this.minimap.width;
    const scale = size / (this.worldSize || WORLD_SIZE);
    if (this.minimapBg) {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(this.minimapBg, 0, 0, size, size);
    } else {
      ctx.fillStyle = '#152238';
      ctx.fillRect(0, 0, size, size);
    }
    const half = this.halfWorld || HALF_WORLD;
    const toMap = (x, z) => ({
      x: (x + half) * scale,
      y: (z + half) * scale,
    });
    const storm = snap.storm;
    if (storm) {
      // Zona oscura fuera de la tormenta.
      const center = toMap(storm.cx, storm.cz);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      const r = storm.r * scale;
      ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 6, 40, 0.52)';
      ctx.fill('evenodd');
      ctx.restore();

      if (storm.next) {
        const next = toMap(storm.next.x, storm.next.z);
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(143, 232, 255, 0.85)';
        ctx.lineWidth = 1.2;
        ctx.arc(next.x, next.y, storm.next.r * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(189, 139, 255, 0.95)';
      ctx.lineWidth = 2;
      ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Cristales cercanos: el radar del minimapa ayuda a decidir si merece la
    // pena desviarse antes de que el círculo se cierre.
    if (this.pickups && this.pickups.length) {
      const self = snap.players.find((p) => p.i === this.selfId);
      const cx = self ? self.x : 0;
      const cz = self ? self.z : 0;
      const reach = 620;
      for (const pickup of this.pickups) {
        if (pickup.kind !== 'power' && pickup.kind !== 'heal') continue;
        const dx = pickup.x - cx;
        const dz = pickup.z - cz;
        if (dx * dx + dz * dz > reach * reach) continue;
        const pos = toMap(pickup.x, pickup.z);
        if (pickup.kind === 'heal') {
          ctx.fillStyle = 'rgba(123, 255, 207, 0.9)';
          ctx.fillRect(pos.x - 1.1, pos.y - 1.1, 2.2, 2.2);
          continue;
        }
        const meta = ELEMENTS[pickup.element] || ELEMENTS.fire;
        const size = pickup.rarity === 'epic' || pickup.rarity === 'legendary' ? 2.4 : 1.7;
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y - size);
        ctx.lineTo(pos.x + size, pos.y);
        ctx.lineTo(pos.x, pos.y + size);
        ctx.lineTo(pos.x - size, pos.y);
        ctx.closePath();
        ctx.fillStyle = rgba(meta.color, 0.9);
        ctx.fill();
      }
    }
    for (const p of snap.players) {
      if (!p.al) continue;
      const pos = toMap(p.x, p.z);
      if (p.i === this.selfId) {
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(p.yaw || 0);
        ctx.beginPath();
        ctx.moveTo(0, -5.5);
        ctx.lineTo(4, 4);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fillStyle = '#ffe08a';
        ctx.shadowColor = '#ffcf5e';
        ctx.shadowBlur = 9;
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 120, 120, 0.95)';
        ctx.fill();
      }
    }
    this.drawPlaceLabels(ctx, toMap, { size, font: 'bold 8px sans-serif' });
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText('N', size - 12, 12);
  }

  formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
}

export const hud = new HUD();
