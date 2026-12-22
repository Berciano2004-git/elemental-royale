// Escena de partida: cámara en primera persona (vista principal) con tercera persona
// elevada como vista secundaria, mundo, magos, hechizos y predicción local.

import * as THREE from 'three';
import {
  ELEMENTS,
  HALF_WORLD,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SWIM_DEPTH,
  SWIM_SPEED_MULT,
} from '../../shared/constants.js';
import { isSwimmingAt, normalizeInput, stepMotion } from '../../shared/movement.js';
import { createWorld } from '../../shared/worldgen.js';
import { cargarMapa } from './mapas.js';
import { WorldView } from './world.js';
import { EffectsView } from './effects.js';
import { createWizard, MODEL_SCALE } from './wizard.js';
import { Viewmodel } from './viewmodel.js';

const UP = new THREE.Vector3(0, 1, 0);

export class GameView {
  constructor(canvas, quality = 'medium') {
    this.canvas = canvas;
    this.quality = quality;
    // Resolución interna independiente del preset: la calidad adaptativa baja
    // el coste de fragmentos sin cambiar geometría, efectos ni reglas.
    this.basePixelRatio = 1.5;
    this.renderScale = 1;
    this.perfAccum = 0;
    this.perfFrames = 0;
    this.measuredFps = 60;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcfe7f2, 650, 1850);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 4200);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.setQuality(quality);
    this.clock = new THREE.Clock();
    this.zoom = 30;
    this.admin = null;
    this.onAdminValueChange = null;
    this.jumpY = 0;
    this.jumpV = 0;
    this.mvX = 0;
    this.mvZ = 0;
    this.frozen = false;
    this.debugGroup = null;
    this.debugAxes = null;
    this.debugCapsule = null;
    this.debugPropTimer = 0;
    this.debugProps = [];
    this.debugSignature = null;
    this.fps = 60;
    this.aim = new THREE.Vector3(0, 0, 10);
    this.aimMarker = null;
    this.world = null;
    this.worldData = null;
    this.effects = null;
    this.states = new Map();
    this.selfId = 0;
    this.selfPred = { x: 0, z: 0 };
    this.selfMoving = false;
    this.jumpTimer = 0;
    // Nado: estado local, mezcla de la cámara de agua y estela.
    this.swimming = false;
    this.wasSwimming = false;
    this.swimCam = 0;
    this.swimWake = 0;
    this.swimCine = null;
    this.swimCineCooldown = 0;
    this.lastSnapshot = null;
    this.input = { up: false, down: false, left: false, right: false, sprint: false };
    // Cámara en primera persona (vista principal de la partida): se mira con el
    // ratón (puntero bloqueado) y el hechizo sale hacia donde se mira, no hacia
    // el cursor de la pantalla. La tercera persona elevada es la vista secundaria.
    this.firstPerson = false;
    this.fpYaw = 0;
    this.fpPitch = -0.05;
    this.fpBob = 0;
    this.fpTurn = 0;
    this.viewmodel = null;
    // Cámara elevada: órbita alrededor del mago. `camYaw` es el rumbo desde
    // el que se coloca la cámara (0 = al sur, mirando al norte) y `camPitch`
    // su elevación. No se desplaza con el cursor: el encuadre queda fijo en
    // el mago y el punto de mira solo decide hacia dónde se lanza.
    this.camYaw = 0;
    this.camPitch = (54.8 * Math.PI) / 180;
    this.camPitchSource = 54.8;
    this.camTurn = 0;
    this.spectateId = 0;
    this.matchActive = false;
    this.time = 0;
    this.stormCollisionMemo = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(quality) {
    this.quality = quality;
    const ratio = quality === 'high' ? 2 : quality === 'low' ? 1 : 1.5;
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, ratio);
    this.renderer.setPixelRatio(this.basePixelRatio * this.renderScale);
    this.resize();
    this.applyEffectBudget();
  }

  // Presupuesto de adornos por preset. Los proyectiles, las zonas de daño y
  // los avisos del meteorito nunca se recortan: solo humo, chispas y marcas.
  applyEffectBudget() {
    if (!this.effects) return;
    const preset = this.quality === 'low'
      ? { particles: 420, puffs: 40, decals: 10 }
      : this.quality === 'high'
        ? { particles: 1500, puffs: 96, decals: 26 }
        : { particles: 980, puffs: 76, decals: 20 };
    const custom = (key, fallback) => {
      const value = this.adminValue(key, 0);
      return value > 0 ? value : fallback;
    };
    this.effects.setBudget({
      particles: custom('magic.maxParticles', preset.particles),
      puffs: custom('magic.smoke', preset.puffs),
      decals: custom('magic.decals', preset.decals),
      lightPower: this.adminValue('magic.lightPower', 1),
    });
    // Mantiene el tamaño físico de las partículas al cambiar de resolución.
    this.effects.particles.setPixelRatio(this.basePixelRatio * this.renderScale);
  }

  // Calidad adaptativa opcional: cada dos segundos se mide el ritmo real y se
  // mueve la resolución interna entre el 70 % y el 100 %. No toca la densidad
  // de partículas ni la distancia de las zonas, para que la información de
  // combate siga siendo la misma en cualquier equipo.
  adaptQuality(dt) {
    if (!this.adminFlag('graphics.adaptive', false) || document.hidden) {
      this.perfAccum = 0;
      this.perfFrames = 0;
      if (this.renderScale !== 1) {
        this.renderScale = 1;
        this.renderer.setPixelRatio(this.basePixelRatio);
      }
      return;
    }
    this.perfAccum += dt;
    this.perfFrames++;
    if (this.perfAccum < 2) return;
    this.measuredFps = this.perfFrames / this.perfAccum;
    this.perfAccum = 0;
    this.perfFrames = 0;
    let next = this.renderScale;
    if (this.measuredFps < 50) next = Math.max(0.7, next - 0.1);
    else if (this.measuredFps > 58) next = Math.min(1, next + 0.05);
    if (Math.abs(next - this.renderScale) > 0.001) {
      this.renderScale = next;
      this.renderer.setPixelRatio(this.basePixelRatio * this.renderScale);
    }
  }

  adminValue(key, fallback) {
    const value = this.admin ? this.admin[key] : undefined;
    return Number.isFinite(value) ? value : fallback;
  }

  adminFlag(key, fallback) {
    const value = this.admin ? this.admin[key] : undefined;
    return typeof value === 'boolean' ? value : fallback;
  }

  sizeXZ() {
    return this.adminValue('size.scale', 1) * Math.max(this.adminValue('size.x', 1), this.adminValue('size.z', 1));
  }

  collisionRadius() {
    return this.adminValue('physics.capsuleRadius', PLAYER_RADIUS) * this.sizeXZ();
  }

  characterScaleY() {
    return this.adminValue('size.scale', 1) * this.adminValue('size.y', 1);
  }

  setAdmin(values) {
    this.admin = values || null;
    const fov = this.adminValue('camera.fov', 52) + (this.firstPerson ? 12 : 0);
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // La inclinación del panel solo se aplica cuando cambia de verdad: R/F
    // pueden ajustar la vista en plena partida sin que el panel la reimponga.
    const pitchDeg = this.adminValue('camera.pitch', 54.8);
    if (pitchDeg !== this.camPitchSource) {
      this.camPitchSource = pitchDeg;
      this.camPitch = (pitchDeg * Math.PI) / 180;
    }
    const min = this.adminValue('camera.minDistance', 18);
    const max = Math.max(min + 1, this.adminValue('camera.maxDistance', 60));
    this.zoom = Math.max(min, Math.min(max, this.adminValue('camera.distance', this.zoom)));
    this.setFrozen(this.adminFlag('debug.freeze', false));
    if (this.effects) {
      this.effects.particles.intensity = this.adminValue('magic.vfx', 1);
      this.effects.projectileScale = this.adminValue('magic.projectileSize', 1);
      this.applyEffectBudget();
    }
    if (!this.adminFlag('graphics.adaptive', false) && this.renderScale !== 1) {
      this.renderScale = 1;
      this.renderer.setPixelRatio(this.basePixelRatio);
    }
    const signature = [
      this.adminFlag('debug.skeleton', false),
      this.adminFlag('debug.axes', false),
      this.adminFlag('debug.colliders', false),
      this.collisionRadius().toFixed(2),
      this.adminValue('physics.capsuleHeight', 3.2).toFixed(2),
    ].join('|');
    if (signature !== this.debugSignature) {
      this.debugSignature = signature;
      this.applyDebugVisuals();
    }
  }

  setFrozen(frozen) {
    this.frozen = !!frozen;
    if (this.frozen) {
      this.mvX = 0;
      this.mvZ = 0;
    }
  }

  // La niebla y el plano lejano siguen la escala del mapa: con 8 km, la niebla
  // del mapa pequeño dejaría el horizonte a media isla.
  applyWorldScale(size, worldData = null) {
    // El mapa importado lleva la niebla del documento original (setHour(10)).
    const imported = !!(worldData && worldData.estructuras);
    this.scene.fog = new THREE.Fog(imported ? 0xa1c2df : 0xcfe7f2, size * 0.27, size * 0.77);
    this.renderer.toneMappingExposure = imported ? 1.0 : 0.98;
    this.camera.far = size * 1.6;
    this.camera.updateProjectionMatrix();
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  async startMatch(data) {
    this.clearMatch();
    this.seed = data.seed;
    this.selfId = data.you;
    this.time = 0;
    this.matchActive = true;
    // Con mapa importado el terreno viaja horneado; si no, se genera con la semilla.
    this.worldData = data.map ? await cargarMapa(data.map) : createWorld(data.seed);
    this.applyWorldScale(this.worldData.size || 2400, this.worldData);

    // La construcción es síncrona para que la partida no se quede colgada
    // si la pestaña está en segundo plano (los temporizadores se pausan).
    this.world = new WorldView(this.worldData, this.quality);
    this.world.setFog(this.scene.fog);
    this.world.setProps(this.worldData.props, this.worldData.landmarks);
    this.world.setStorm(data.storm);
    this.world.attach(this.scene);
    this.world.pickups.setAll(data.pickups || []);

    this.effects = new EffectsView(this.scene, this.world);
    this.effects.particles.intensity = this.adminValue('magic.vfx', 1);
    this.effects.projectileScale = this.adminValue('magic.projectileSize', 1);
    this.applyEffectBudget();

    const selfInfo = (data.players || []).find((p) => p.id === this.selfId);
    if (selfInfo) {
      this.selfPred.x = selfInfo.x;
      this.selfPred.z = selfInfo.z;
      this.aim.set(selfInfo.x, 0, selfInfo.z + 12);
    }
    this.jumpY = 0;
    this.jumpV = 0;
    this.mvX = 0;
    this.mvZ = 0;
    this.swimming = false;
    this.wasSwimming = false;
    this.swimCam = 0;
    this.swimWake = 0;
    this.swimCine = null;
    this.swimCineCooldown = 0;
    this.debugProps = [];
    this.camYaw = 0;
    this.camPitchSource = this.adminValue('camera.pitch', 54.8);
    this.camPitch = (this.camPitchSource * Math.PI) / 180;
    this.camTurn = 0;

    for (const info of data.players || []) {
      const isSelf = info.id === this.selfId;
      const model = createWizard(info.look);
      const height = this.worldData.heightAt(info.x, info.z);
      model.group.position.set(info.x, height, info.z);
      this.scene.add(model.group);
      this.states.set(info.id, {
        id: info.id,
        name: info.name,
        bot: info.bot,
        look: info.look,
        model,
        x: info.x,
        z: info.z,
        targetX: info.x,
        targetZ: info.z,
        yaw: 0,
        targetYaw: 0,
        jumpY: 0,
        targetJumpY: 0,
        prevJumpY: 0,
        hp: info.mh || 100,
        maxHp: info.mh || 100,
        shield: 0,
        alive: true,
        kills: 0,
        element: null,
        isSelf,
        deadAt: -1,
        slots: [null, null],
        active: 0,
        swimBlend: 0,
      });
    }

    // Modelo en primera persona: brazos y báculo colgados de la cámara.
    if (!this.viewmodel) this.viewmodel = new Viewmodel(this.renderer);
    const selfLookInfo = (data.players || []).find((p) => p.id === data.you);
    this.viewmodel.setLook(selfLookInfo?.look || this.states.get(data.you)?.look || null);

    this.buildAimMarker();
    this.buildSelfMarker();
    // La partida empieza en primera persona; la tercera persona queda en V.
    this.toggleFirstPerson(true);
    const selfState = this.states.get(this.selfId);
    this.fpYaw = selfState ? selfState.yaw : 0;
    this.fpPitch = -0.05;
    this.camera.position.set(this.selfPred.x, 70, this.selfPred.z + 40);
    this.lastSnapshot = null;
    this.spectateId = this.selfId;
    this.updateCamera(1, true);
    this.debugSignature = null;
    this.applyDebugVisuals();
    this.render();
  }

  buildSelfMarker() {
    if (this.selfMarker) {
      this.scene.remove(this.selfMarker);
      this.selfMarker.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    const geometry = new THREE.RingGeometry(1.25, 1.55, 36);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: 0xf3c96b,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.selfMarkerMaterial = material;
    this.selfMarker = new THREE.Mesh(geometry, material);
    this.scene.add(this.selfMarker);
  }

  buildAimMarker() {
    if (this.aimMarker) {
      this.scene.remove(this.aimMarker);
      this.aimMarker.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    const group = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.8, 1.0, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    group.add(ring);
    const dotGeo = new THREE.CircleGeometry(0.22, 16);
    dotGeo.rotateX(-Math.PI / 2);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.y = 0.02;
    group.add(dot);
    this.aimMarker = group;
    this.aimRing = ringMat;
    this.aimDot = dotMat;
    this.scene.add(group);
  }

  setAimColor(color) {
    if (!this.aimMarker) return;
    this.aimRing.color.set(color);
    this.aimDot.color.set(color);
  }

  applySnapshot(snap) {
    this.lastSnapshot = snap;
    if (!this.world) return;
    this.world.setStorm(snap.storm);
    for (const p of snap.players) {
      const state = this.states.get(p.i);
      if (!state) continue;
      state.targetX = p.x;
      state.targetZ = p.z;
      state.targetYaw = p.yaw;
      state.targetJumpY = Number.isFinite(p.j) ? p.j : 0;
      state.hp = p.hp;
      state.maxHp = p.mh || state.maxHp;
      state.shield = p.sh;
      state.kills = p.k;
      state.slots = p.sl;
      state.active = p.act;
      const slot = p.sl[p.act];
      const element = slot ? slot.e : null;
      if (element !== state.element) {
        state.element = element;
        state.model.setElement(element ? ELEMENTS[element].color : state.look.magic);
      }
      if (state.alive && !p.al) {
        state.alive = false;
        state.deadAt = this.time;
        state.model.setDead();
      } else if (!state.alive && p.al) {
        state.alive = true;
        state.deadAt = -1;
      }
      if (p.i === this.selfId) {
        this.selfSnapshot = p;
        const dist = Math.hypot(p.x - this.selfPred.x, p.z - this.selfPred.z);
        if (dist > 45) {
          this.selfPred.x = p.x;
          this.selfPred.z = p.z;
        } else if (dist > 5) {
          this.selfPred.x += (p.x - this.selfPred.x) * 0.22;
          this.selfPred.z += (p.z - this.selfPred.z) * 0.22;
        }
      }
    }

    for (const fx of snap.fx || []) {
      if (fx.k === 'take') {
        this.world.pickups.remove(fx.id);
      } else if (fx.k === 'spawnPickup') {
        this.world.pickups.add(fx.p);
      } else if (fx.k === 'cast') {
        const state = this.states.get(fx.i);
        if (state) state.model.flashCast(true);
      } else if (fx.k === 'hit') {
        // Todos los clientes ven la reacción del objetivo, no solo quien lanzó.
        const target = this.states.get(fx.i);
        if (target && target.alive) target.model.flashHit();
      }
    }
    this.effects.processFx(snap.fx || []);
    this.effects.syncProjectiles(snap.projs || [], 0.016);
    this.effects.syncZones(snap.zones || [], 0.016);
  }

  computeAim(clientX, clientY) {
    // Primera persona: el punto de mira sale del rumbo de la cabeza, no de un
    // rayo al suelo. Antes, al mirar por encima del horizonte el rayo no
    // cortaba el terreno, el punto se quedaba en el sitio y el mago dejaba de
    // girar (y de moverse en la dirección de la vista).
    if (this.firstPerson) {
      this.aimFromYaw(this.fpYaw);
      return this.aim;
    }
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const plane = new THREE.Plane();
    const point = new THREE.Vector3();
    let guess = this.worldData ? this.worldData.heightAt(this.selfPred.x, this.selfPred.z) : 0;
    let hit = false;
    for (let i = 0; i < 4; i++) {
      plane.setFromNormalAndCoplanarPoint(UP, new THREE.Vector3(0, guess, 0));
      if (!raycaster.ray.intersectPlane(plane, point)) break;
      hit = true;
      if (this.worldData) guess = this.worldData.heightAt(point.x, point.z);
    }
    if (!hit || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
      // Cursor sobre el cielo o fuera del terreno: manda el rumbo de la cámara.
      this.aimFromYaw(this.viewYaw());
      return this.aim;
    }
    const half = this.worldData?.halfSize ?? HALF_WORLD;
    this.aim.set(
      Math.max(-half + 20, Math.min(half - 20, point.x)),
      0,
      Math.max(-half + 20, Math.min(half - 20, point.z))
    );
    return this.aim;
  }

  aimFromYaw(yaw, distance = 60) {
    const half = this.worldData?.halfSize ?? HALF_WORLD;
    this.aim.set(
      Math.max(-half + 20, Math.min(half - 20, this.selfPred.x + Math.sin(yaw) * distance)),
      0,
      Math.max(-half + 20, Math.min(half - 20, this.selfPred.z + Math.cos(yaw) * distance))
    );
    return this.aim;
  }

  // Rumbo horizontal de la vista. El mago encara su punto de mira y el vector
  // de movimiento se gira con este ángulo, así que cámara, WASD y hechizos
  // comparten siempre el mismo «adelante».
  viewYaw() {
    return this.firstPerson ? this.fpYaw : this.camYaw + Math.PI;
  }

  // Oído para el audio posicional: la cámara y sus vectores «derecha» y
  // «adelante» en el plano. El paneo y la distinción delante/detrás de cada
  // sonido del mundo salen de aquí, así que girar la vista mueve también los
  // sonidos.
  listener() {
    const yaw = this.viewYaw();
    return {
      x: this.camera.position.x,
      z: this.camera.position.z,
      rx: Math.cos(yaw),
      rz: -Math.sin(yaw),
      fx: Math.sin(yaw),
      fz: Math.cos(yaw),
    };
  }

  // Rumbo de un punto del mundo respecto a la vista, en radianes: 0 delante,
  // +π/2 a la derecha y ±π detrás. El aviso de daño lo usa para elegir el
  // borde de la pantalla que corresponde al atacante.
  angleTo(x, z) {
    const ear = this.listener();
    const dx = x - ear.x;
    const dz = z - ear.z;
    if (Math.hypot(dx, dz) < 1) return 0;
    return Math.atan2(dx * ear.rx + dz * ear.rz, dx * ear.fx + dz * ear.fz);
  }

  // Vector de movimiento en coordenadas del mundo a partir de las teclas.
  // Arriba es «hacia donde miro»; el servidor recibe este vector ya girado.
  worldInput(input = this.input) {
    const forward = (input.up ? 1 : 0) - (input.down ? 1 : 0);
    const side = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (!forward && !side) return { mx: 0, mz: 0 };
    const yaw = this.viewYaw();
    return normalizeInput(
      Math.sin(yaw) * forward - Math.cos(yaw) * side,
      Math.cos(yaw) * forward + Math.sin(yaw) * side
    );
  }

  // Órbita de la cámara elevada (arrastre con el botón central, Q/E y R/F).
  orbitBy(deltaYaw, deltaPitch = 0) {
    if (this.firstPerson || !this.matchActive || this.swimCine) return false;
    this.camYaw += deltaYaw;
    this.camPitch = THREE.MathUtils.clamp(
      this.camPitch + deltaPitch,
      (20 * Math.PI) / 180,
      (80 * Math.PI) / 180
    );
    if (this.camYaw > Math.PI) this.camYaw -= Math.PI * 2;
    else if (this.camYaw < -Math.PI) this.camYaw += Math.PI * 2;
    this.camTurn = 0.45;
    return true;
  }

  orbitStep(dt, left, right, up, down) {
    if (this.firstPerson || !this.matchActive) return;
    const speed = 1.9 * this.adminValue('camera.sensitivity', 1);
    let yaw = 0;
    let pitch = 0;
    if (left) yaw += 1;
    if (right) yaw -= 1;
    if (up) pitch += 1;
    if (down) pitch -= 1;
    if (!yaw && !pitch) return;
    this.orbitBy(yaw * speed * dt, pitch * speed * 0.55 * dt);
  }

  update(dt, mouse) {
    this.time += dt;
    this.adaptQuality(dt);
    this.camTurn = Math.max(0, this.camTurn - dt);
    if (!this.matchActive || !this.world) {
      this.render();
      return;
    }
    const time = this.time;
    if (mouse && this.worldData) this.computeAim(mouse.x, mouse.y);

    const selfState = this.states.get(this.selfId);
    const snap = this.lastSnapshot;
    const selfSnap = this.selfSnapshot;

    // Predicción local del movimiento. Usa exactamente el mismo modelo de
    // aceleración que el servidor para que las instantáneas no tire del mago.
    if (selfState && selfState.alive && selfSnap) {
      // WASD relativos a la cámara: W va hacia donde se mira, también en
      // primera persona. Antes el input viajaba en ejes del mundo y al girar
      // la vista el mago seguía caminando hacia el norte.
      const input = this.worldInput();
      const aimYaw = Math.atan2(this.aim.x - this.selfPred.x, this.aim.z - this.selfPred.z);
      let mx = input.mx;
      let mz = input.mz;
      const strafe = this.adminValue('move.strafe', 1);
      const back = this.adminValue('move.back', 1);
      if (strafe !== 1 || back !== 1) {
        const fx = Math.sin(aimYaw);
        const fz = Math.cos(aimYaw);
        const rx = Math.cos(aimYaw);
        const rz = -Math.sin(aimYaw);
        const forward = mx * fx + mz * fz;
        const right = mx * rx + mz * rz;
        mx = fx * (forward < 0 ? forward * back : forward) + rx * right * strafe;
        mz = fz * (forward < 0 ? forward * back : forward) + rz * right * strafe;
      }

      // Mismo criterio que el servidor: al hundirse por debajo del umbral se
      // entra en nado, se pierde sprint y salto, y la velocidad baja.
      const selfRefY = typeof this.selfGroundY === 'number' ? this.selfGroundY : selfState.lastGroundY;
      const swimming = isSwimmingAt(this.worldData, this.selfPred.x, this.selfPred.z, selfRefY, SWIM_DEPTH);
      this.swimming = swimming;
      let speed = this.adminValue('move.walkSpeed', PLAYER_SPEED);
      if (swimming) {
        speed *= SWIM_SPEED_MULT;
        this.jumpY = 0;
        this.jumpV = 0;
      } else {
        if (Array.isArray(selfSnap.sl) && selfSnap.sl.some((s) => s && s.e === 'wind')) speed *= 1.1;
        if (this.input.sprint && selfSnap.st > 2) speed *= this.adminValue('move.runMultiplier', 1.35);
      }
      // El servidor manda el factor exacto (barro, muro, ola, vórtice…):
      // antes el cliente usaba un 0,62 fijo y la predicción se adelantaba a
      // la instantánea, con tirones al salir de una zona lenta.
      if (selfSnap.sf > 0) speed *= selfSnap.sf;
      // Inmovilizado por raíces, hielo o prisión: el servidor manda y la
      // predicción no debe seguir deslizando al mago.
      if (selfSnap.rt) speed = 0;
      if (this.frozen) {
        mx = 0;
        mz = 0;
      }

      // Misma función que corre el servidor: si la predicción usara otra
      // fórmula, cada instantánea corregiría al mago a tirones.
      const body = {
        x: this.selfPred.x,
        z: this.selfPred.z,
        mvX: this.mvX,
        mvZ: this.mvZ,
        groundY: typeof this.selfGroundY === 'number' ? this.selfGroundY : selfState.lastGroundY,
      };
      const step = stepMotion(
        this.worldData,
        body,
        mx,
        mz,
        speed,
        {
          accel: this.adminValue('move.accel', 150),
          decel: this.adminValue('move.decel', 130),
          airControl: this.adminValue('move.airControl', 0.35),
          radius: this.collisionRadius(),
          airborne: this.jumpY > 0.01,
          swimming,
        },
        dt
      );
      this.selfPred.x = body.x;
      this.selfPred.z = body.z;
      this.mvX = body.mvX;
      this.mvZ = body.mvZ;
      this.selfGroundY = body.groundY;
      this.selfMoving = step.moving;
      selfState.targetYaw = aimYaw;
      selfState.x = this.selfPred.x;
      selfState.z = this.selfPred.z;
      let yawDiff = selfState.targetYaw - selfState.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      selfState.yaw += yawDiff * Math.min(1, dt * this.adminValue('move.turnSpeed', 9));

      // Salto balístico compartido con el servidor: altura y duración definen
      // la gravedad, y la caída puede ser más contundente que la subida.
      if (this.jumpY > 0 || this.jumpV !== 0) {
        if (this.adminFlag('physics.enabled', true)) {
          const h = this.adminValue('jump.height', 1.6);
          const t = Math.max(0.1, this.adminValue('jump.duration', 0.8));
          const g = (8 * h) / (t * t);
          const fall = this.jumpV < 0 ? this.adminValue('jump.fallForce', 1.25) : 1;
          this.jumpV -= g * fall * dt;
          this.jumpY += this.jumpV * dt;
          const maxH = this.adminValue('jump.maxHeight', 8);
          if (this.jumpY > maxH) {
            this.jumpY = maxH;
            this.jumpV = Math.min(0, this.jumpV);
          }
          if (this.jumpY <= 0) {
            this.jumpY = 0;
            this.jumpV = 0;
          }
        } else {
          this.jumpV = 0;
          this.jumpY = 0;
        }
      }
    } else {
      this.selfMoving = false;
      this.mvX = 0;
      this.mvZ = 0;
      this.swimming = false;
    }

    // Velocidad de despegue del salto configurado: normaliza la subida y la
    // caída para que la pose se lea igual con cualquier altura.
    const jumpVy0 = (4 * this.adminValue('jump.height', 1.6)) / Math.max(0.1, this.adminValue('jump.duration', 0.8));
    // Interpolación de los demás magos.
    for (const state of this.states.values()) {
      let moving = false;
      if (!state.isSelf) {
        const k = Math.min(1, dt * 12);
        const dx = state.targetX - state.x;
        const dz = state.targetZ - state.z;
        moving = Math.hypot(dx, dz) > 0.4;
        state.x += dx * k;
        state.z += dz * k;
        let diff = state.targetYaw - state.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        state.yaw += diff * Math.min(1, dt * 10);
      }
      // En primera persona el propio mago no se dibuja: la cámara está dentro
      // de su cabeza y vería el interior del sombrero y de la cara.
      if (state.isSelf) state.model.group.visible = !this.firstPerson;
      if (!state.alive && state.deadAt >= 0 && time - state.deadAt > 2.4) {
        state.model.group.visible = false;
      }
      const refGround = state.isSelf && typeof this.selfGroundY === 'number' ? this.selfGroundY : state.lastGroundY;
      const groundY = this.worldData.heightAt(state.x, state.z, refGround);
      if (this.adminFlag('physics.groundSnap', true) || state.lastGroundY === undefined) {
        state.lastGroundY = groundY;
      }
      // En el agua el mago se hunde hasta el pecho; la mezcla evita el salto
      // seco al entrar y salir en la orilla.
      const inWater = isSwimmingAt(this.worldData, state.x, state.z, refGround, SWIM_DEPTH);
      const swimTarget = inWater ? 1 : 0;
      const blendRate = Math.min(1, dt * 3.4);
      state.swimBlend += (swimTarget - state.swimBlend) * blendRate;
      if (state.isSelf) state.jumpY = this.jumpY;
      else state.jumpY += ((state.targetJumpY || 0) - state.jumpY) * Math.min(1, dt * 18);
      if (inWater) state.jumpY = 0;
      // Velocidad vertical real: propia del salto local o derivada del salto
      // interpolado de los demás, para que su pose también suba y baje bien.
      const prevJumpY = state.prevJumpY ?? state.jumpY;
      const jumpVy = state.isSelf ? this.jumpV : dt > 0 ? (state.jumpY - prevJumpY) / dt : 0;
      state.prevJumpY = state.jumpY;
      const scaleY = state.isSelf ? this.characterScaleY() : 1;
      const surface = this.worldData.waterSurface;
      const swimY = Math.max(state.lastGroundY, surface - 0.9 * scaleY) + Math.sin(time * 1.9 + state.id) * 0.08;
      const walkY = state.lastGroundY + state.jumpY;
      const y = walkY + (swimY - walkY) * state.swimBlend;
      state.model.group.position.set(state.x, y, state.z);
      state.model.group.rotation.y = state.yaw;
      const sprinting = state.isSelf && this.selfMoving && !!this.input.sprint && !inWater;
      state.model.update(
        dt,
        time + state.id * 0.7,
        state.isSelf ? this.selfMoving : moving,
        sprinting,
        state.swimBlend > 0.35,
        {
          airborne: state.jumpY > 0.02 && !inWater,
          vy: inWater ? 0 : jumpVy,
          vy0: jumpVy0,
        }
      );
    }

    // Estela, salpicadura y plano de entrada al agua.
    this.updateSwimFx(dt);

    // Cámara.
    this.updateCamera(dt);

    // Vista en primera persona: el arma respira, camina y retrocede al lanzar.
    if (this.viewmodel) {
      const vmVisible = this.firstPerson && !!selfState?.alive && this.matchActive;
      this.viewmodel.setVisible(vmVisible);
      if (vmVisible) {
        this.fpTurn *= Math.max(0, 1 - dt * 9);
        this.viewmodel.update(dt, {
          speed: Math.hypot(this.mvX, this.mvZ),
          sprinting: this.input.sprint,
          swimming: this.swimming,
          turn: this.fpTurn,
        });
        const element = selfState?.element;
        this.viewmodel.setMagic(element ? ELEMENTS[element].color : selfState?.look?.magic || '#63e6ff');
      }
    }

    // Anillo bajo el propio mago.
    if (this.selfMarker && selfState) {
      // Nadando el anillo sube a la superficie: si se quedara en el fondo
      // quedaría tapado por el agua y costaría seguirse la pista.
      const ringRef = typeof this.selfGroundY === 'number' ? this.selfGroundY : selfState.lastGroundY;
      const ringY = isSwimmingAt(this.worldData, selfState.x, selfState.z, ringRef, SWIM_DEPTH)
        ? this.worldData.waterSurface + 0.04
        : this.worldData.heightAt(selfState.x, selfState.z, ringRef) + 0.16;
      this.selfMarker.position.set(selfState.x, ringY, selfState.z);
      this.selfMarker.visible = selfState.alive && !this.firstPerson;
      this.selfMarkerMaterial.opacity = 0.38 + Math.sin(time * 3) * 0.1;
    }

    // Marcador de apuntado.
    if (this.aimMarker) {
      const activeSlot = selfSnap && Array.isArray(selfSnap.sl) ? selfSnap.sl[selfSnap.act] : null;
      const color = activeSlot ? ELEMENTS[activeSlot.e].color : 0xf3c96b;
      this.setAimColor(color);
      this.aimMarker.position.set(this.aim.x, this.worldData.heightAt(this.aim.x, this.aim.z) + 0.35, this.aim.z);
      this.aimMarker.visible = !!(selfState && selfState.alive);
      const pulse = 1 + Math.sin(time * 4) * 0.08;
      this.aimMarker.scale.setScalar(pulse);
    }

    this.world.update(dt, time, this.camera, this.renderer);
    if (this.effects && snap) {
      this.effects.syncProjectiles(snap.projs || [], dt);
      this.effects.syncZones(snap.zones || [], dt);
      this.effects.update(dt, time);
    }
    if (this.selfSnapshot) {
      this.stormCollisionMemo = Math.hypot(this.selfPred.x - snap.storm.cx, this.selfPred.z - snap.storm.cz);
    }
    this.updateDebug(dt);
    this.render();
  }

  // Vista: alterna entre la cámara elevada de siempre y la primera persona.
  // El FOV se abre un poco en primera persona para que el mundo no se sienta
  // estrecho, y se restaura al volver.
  updateSwimFx(dt) {
    this.swimCineCooldown = Math.max(0, this.swimCineCooldown - dt);
    const self = this.states.get(this.selfId);
    if (!self || !this.worldData || !this.effects) return;
    const swimming = this.swimming && self.alive;
    const surface = this.worldData.waterSurface;
    if (swimming && !this.wasSwimming) {
      // Salpicadura de entrada: gotas altas y dos anillos que se abren.
      this.effects.particles.burst(self.x, surface - 0.4, self.z, 0xcdeff7, 30, {
        speed: 9,
        up: 9,
        life: 0.9,
        size: 4.4,
        gravity: 16,
        height: 0.5,
      });
      this.effects.addRing(self.x, self.z, 0xbdeaf3, 12, 1.0, 0.6, surface + 0.05);
      this.effects.addRing(self.x, self.z, 0xffffff, 7, 0.65, 0.35, surface + 0.06);
      this.startSwimCinematic();
    }
    this.wasSwimming = swimming;
    this.swimWake = Math.max(0, this.swimWake - dt);
    if (swimming && this.selfMoving && this.swimWake <= 0) {
      this.swimWake = 0.22;
      const wx = self.x - Math.sin(self.yaw) * 2.4;
      const wz = self.z - Math.cos(self.yaw) * 2.4;
      this.effects.addRing(wx, wz, 0xbdeaf3, 6 + Math.random() * 3, 0.85, 0.45, surface + 0.05);
      this.effects.particles.burst(wx, surface - 0.2, wz, 0xdff7ff, 4, {
        speed: 3.5,
        up: 3.5,
        life: 0.5,
        size: 3,
        gravity: 12,
        height: 0.3,
      });
    }
  }

  // Plano de entrada al agua: la cámara baja al nivel del mar, rodea al mago
  // mientras la salpicadura se abre y vuelve sola a la vista de juego.
  startSwimCinematic() {
    if (this.firstPerson || this.swimCine || this.swimCineCooldown > 0) return false;
    const self = this.states.get(this.selfId);
    if (!self || !self.alive) return false;
    this.swimCine = {
      t: 0,
      dur: 3.8,
      side: Math.random() < 0.5 ? -1 : 1,
      base: self.yaw,
      from: this.camera.position.clone(),
      fromLook: this.cameraLook ? this.cameraLook.clone() : null,
    };
    this.dispatchCinematic('start');
    return true;
  }

  skipCine() {
    if (!this.swimCine) return false;
    this.swimCine = null;
    this.swimCineCooldown = 10;
    this.dispatchCinematic('end');
    return true;
  }

  dispatchCinematic(phase) {
    window.dispatchEvent(new CustomEvent('wizard:cinematic', { detail: { phase, kind: 'swim' } }));
  }

  updateSwimCine(dt) {
    const cine = this.swimCine;
    if (!cine) return false;
    const self = this.states.get(this.selfId);
    cine.t += dt;
    if (!self || !self.alive || cine.t >= cine.dur) {
      this.swimCine = null;
      this.swimCineCooldown = 18;
      this.dispatchCinematic('end');
      return false;
    }
    const p = Math.min(1, cine.t / cine.dur);
    const smooth = (v) => v * v * (3 - 2 * v);
    const surface = this.worldData.waterSurface;
    const enter = smooth(Math.min(1, p / 0.2));
    const angle = cine.base + cine.side * (0.55 + p * 0.8);
    const dist = 15.5 - 1.4 * Math.sin(p * Math.PI);
    const desired = new THREE.Vector3(
      self.x + Math.sin(angle) * dist,
      surface + 0.85 + Math.sin(p * Math.PI) * 1.15 + Math.sin(cine.t * 2.3 + 1.1) * 0.08,
      self.z + Math.cos(angle) * dist
    );
    desired.x += Math.sin(cine.t * 1.7) * 0.22;
    const look = new THREE.Vector3(self.x, surface + 0.95, self.z);
    const pos = cine.from.clone().lerp(desired, enter);
    const lookNow = cine.fromLook
      ? cine.fromLook.clone().lerp(look, smooth(Math.min(1, p / 0.18)))
      : look;
    this.camera.position.copy(pos);
    this.cameraLook = lookNow.clone();
    this.camera.lookAt(lookNow);
    this.camera.updateMatrixWorld();
    return true;
  }

  toggleFirstPerson(force) {
    const next = typeof force === 'boolean' ? force : !this.firstPerson;
    if (next === this.firstPerson) return this.firstPerson;
    this.firstPerson = next;
    if (next) this.skipCine();
    if (next && this.viewmodel) {
      const self = this.states.get(this.selfId);
      this.viewmodel.setLook(self?.look || null);
      this.fpTurn = 0;
      this.fpBob = 0;
    }
    if (next) {
      // Se entra mirando hacia donde ya miraba la cámara elevada, sin dar un
      // salto de rumbo al cambiar de vista.
      const dx = this.selfPred.x - this.camera.position.x;
      const dz = this.selfPred.z - this.camera.position.z;
      const state = this.states.get(this.selfId);
      this.fpYaw = Math.hypot(dx, dz) > 1 ? Math.atan2(dx, dz) : state?.yaw || 0;
      this.fpPitch = -0.06;
      this.fpBob = 0;
    } else {
      // Al pasar a la tercera persona la cámara se coloca detrás del mago,
      // mirando hacia donde miraba, para no perder el rumbo.
      this.camYaw = this.fpYaw + Math.PI;
      if (this.camYaw > Math.PI) this.camYaw -= Math.PI * 2;
      else if (this.camYaw < -Math.PI) this.camYaw += Math.PI * 2;
      this.camTurn = 0.45;
      document.exitPointerLock?.();
    }
    const fov = this.adminValue('camera.fov', 52) + (next ? 12 : 0);
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    return this.firstPerson;
  }

  // Giro de la vista con el ratón (movementX/Y del puntero bloqueado).
  look(dx, dy) {
    if (!this.firstPerson) return;
    const sensitivity = 0.0021 * this.adminValue('camera.lookSpeed', 1);
    this.fpYaw -= dx * sensitivity;
    this.fpPitch = Math.max(-1.25, Math.min(1.1, this.fpPitch - dy * sensitivity));
    // Se guarda el giro para inclinar el arma: sin esto la vista giraría y las
    // manos seguirían rígidas, que es lo que hace que un FPS parezca de juguete.
    this.fpTurn = Math.max(-1, Math.min(1, this.fpTurn + dx * 0.02));
  }

  updateCamera(dt, immediate = false) {
    if (!this.worldData) return;
    if (this.swimCine && this.updateSwimCine(dt)) return;
    let targetX = this.selfPred.x;
    let targetZ = this.selfPred.z;
    const selfState = this.states.get(this.selfId);
    if (this.firstPerson && selfState && selfState.alive) {
      // El ojo está a 0.645 de la altura del mago (modelo de 4.5 unidades). El
      // balanceo es corto y vertical: sugiere el paso sin marear.
      const groundY = this.worldData.heightAt(this.selfPred.x, this.selfPred.z, selfState.lastGroundY);
      const scale = this.characterScaleY();
      // Nadando el ojo se queda justo por encima de la superficie, no a dos
      // metros bajo el agua.
      const eyeBase = 2.9 * MODEL_SCALE * scale;
      const swimEye = Math.max(groundY + eyeBase, this.worldData.waterSurface + 1.0 * MODEL_SCALE * scale);
      const eye = new THREE.Vector3(this.selfPred.x, (this.swimming ? swimEye : groundY + eyeBase) + this.jumpY, this.selfPred.z);
      if (this.selfMoving && !this.frozen) {
        this.fpBob += dt * (this.swimming ? 3.4 : 9.5);
        eye.y += Math.sin(this.fpBob) * (this.swimming ? 0.08 : 0.045) * MODEL_SCALE * scale;
      } else {
        this.fpBob = 0;
      }
      const cos = Math.cos(this.fpPitch);
      const direction = new THREE.Vector3(
        Math.sin(this.fpYaw) * cos,
        Math.sin(this.fpPitch),
        Math.cos(this.fpYaw) * cos
      );
      const focus = eye.clone().addScaledVector(direction, 24);
      // La cámara va pegada a los ojos: cualquier suavizado aquí se siente
      // como retraso (el mundo se queda atrás al caminar y al girar).
      this.camera.position.copy(eye);
      this.cameraLook = focus.clone();
      this.camera.lookAt(focus);
      this.camera.updateMatrixWorld();
      // Al correr el campo de visión se abre un poco: da velocidad sin acelerar
      // al mago y es la pista que espera cualquiera que haya jugado un FPS.
      if (!immediate) {
        const baseFov = this.adminValue('camera.fov', 52) + 12;
        const sprinting = this.input.sprint && this.selfMoving && !this.swimming;
        const targetFov = baseFov + (sprinting ? 5.5 : 0);
        const nextFov = this.camera.fov + (targetFov - this.camera.fov) * Math.min(1, dt * 5);
        if (Math.abs(nextFov - this.camera.fov) > 0.01) {
          this.camera.fov = nextFov;
          this.camera.updateProjectionMatrix();
        }
      }
      return;
    }
    if (selfState && !selfState.alive) {
      const alive = [...this.states.values()].filter((s) => s.alive);
      alive.sort((a, b) => b.kills - a.kills);
      if (alive.length) this.spectateId = alive[0].id;
      const spectated = this.states.get(this.spectateId);
      if (spectated) {
        targetX = spectated.x;
        targetZ = spectated.z;
      }
    }

    const min = this.adminValue('camera.minDistance', 18);
    const max = Math.max(min + 1, this.adminValue('camera.maxDistance', 60));
    this.zoom = Math.max(min, Math.min(max, this.zoom));
    // Cámara de agua: más baja, algo más cerca y mirando a la línea de flotación.
    const swimMix = this.swimming ? 1 : 0;
    this.swimCam += (swimMix - this.swimCam) * (immediate ? 1 : Math.min(1, dt * 2.2));
    const radius = this.zoom * (1 - this.swimCam * 0.58) * 1.5;
    const swimPitch = (23 * Math.PI) / 180;
    const pitch = this.camPitch + (swimPitch - this.camPitch) * this.swimCam;
    const cos = Math.cos(pitch);
    const sin = Math.sin(pitch);
    // La órbita decide de qué lado se ve al mago; el pivote no se mueve.
    const dirX = Math.sin(this.camYaw);
    const dirZ = Math.cos(this.camYaw);
    let distance = radius;

    // La cámara retrocede si su posición cae dentro de un árbol, una roca o el
    // agua; se queda en un mínimo para no pegarse al mago.
    if (this.adminFlag('camera.collision', true)) {
      for (let i = 0; i < 7; i++) {
        const cx = targetX + dirX * distance * cos;
        const cz = targetZ + dirZ * distance * cos;
        if (this.worldData.canStand(cx, cz, 0.45) || this.worldData.isWater(cx, cz)) break;
        distance *= 0.86;
      }
      distance = Math.max(radius * 0.4, distance);
    }

    const horiz = distance * cos;
    const camX = targetX + dirX * horiz;
    const camZ = targetZ + dirZ * horiz;
    const groundY = this.worldData.heightAt(targetX, targetZ, selfState ? selfState.lastGroundY : undefined);
    const camGround = this.worldData.heightAt(camX, camZ);
    const extra = this.adminValue('camera.height', 0);
    const desired = new THREE.Vector3(
      camX,
      camGround + distance * sin + extra,
      camZ
    );
    if (this.adminFlag('camera.collision', true)) {
      // Sobre el agua el suelo de la cámara es la superficie, no el fondo.
      const floor = this.worldData.isWater(camX, camZ)
        ? this.worldData.waterSurface + 0.9 * MODEL_SCALE
        : camGround + 1.8 * MODEL_SCALE;
      desired.y = Math.max(desired.y, floor);
    }

    const jump = selfState ? selfState.jumpY : 0;
    const focusWalk = groundY + 2.4 * MODEL_SCALE * this.characterScaleY() + jump;
    const focusSwim = this.worldData.waterSurface + 0.9 * MODEL_SCALE * this.characterScaleY();
    // Encuadre fijo: se mira siempre al mago. El cursor apunta, pero ya no
    // arrastra la cámara hacia un lado cuando se mueve por la pantalla.
    const focus = new THREE.Vector3(targetX, focusWalk + (focusSwim - focusWalk) * this.swimCam, targetZ);
    if (immediate) {
      this.camera.position.copy(desired);
      this.camera.lookAt(focus);
      this.cameraLook = focus.clone();
    } else {
      // Al orbitar el encuadre responde más rápido para que el giro no se
      // sienta pastoso.
      const boost = this.camTurn > 0 ? 2.2 : 1;
      const follow = 1 - Math.exp(-dt * this.adminValue('camera.follow', 7) * boost);
      const smooth = 1 - Math.exp(-dt * this.adminValue('camera.smooth', 10) * boost);
      this.camera.position.lerp(desired, follow);
      if (!this.cameraLook) this.cameraLook = focus.clone();
      this.cameraLook.lerp(focus, smooth);
      this.camera.lookAt(this.cameraLook);
    }
    this.camera.updateMatrixWorld();
  }

  jump() {
    if (!this.matchActive || this.frozen || this.swimming || this.jumpY > 0.01) return false;
    if (!this.adminFlag('physics.enabled', true)) return false;
    const h = this.adminValue('jump.height', 1.6);
    const t = Math.max(0.1, this.adminValue('jump.duration', 0.8));
    if (h <= 0) return false;
    this.jumpV = (4 * h) / t;
    this.jumpY = 0.001;
    return true;
  }

  resetCamera() {
    this.camYaw = 0;
    this.camPitchSource = this.adminValue('camera.pitch', 54.8);
    this.camPitch = (this.camPitchSource * Math.PI) / 180;
    this.camTurn = 0;
    this.zoom = this.adminValue('camera.distance', 30);
    this.updateCamera(1, true);
  }

  setZoom(delta) {
    if (this.firstPerson) return;
    const min = this.adminValue('camera.minDistance', 18);
    const max = Math.max(min + 1, this.adminValue('camera.maxDistance', 60));
    this.zoom = Math.max(min, Math.min(max, this.zoom + delta));
    this.onAdminValueChange?.({ 'camera.distance': Math.round(this.zoom * 10) / 10 });
  }

  // --------------------------------------------------------------- debug

  clearDebugGroup() {
    if (!this.debugGroup) return;
    this.scene.remove(this.debugGroup);
    this.debugGroup.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material && object.material !== this.debugMaterial) object.material.dispose();
    });
    if (this.debugMaterial) this.debugMaterial.dispose();
    this.debugMaterial = null;
    this.debugGroup = null;
    this.debugAxes = null;
    this.debugCapsule = null;
    this.debugProps = [];
  }

  applyDebugVisuals() {
    this.clearDebugGroup();
    if (!this.matchActive || !this.states.size) return;
    const self = this.states.get(this.selfId);
    if (!self) return;
    const group = new THREE.Group();
    group.renderOrder = 40;
    this.scene.add(group);
    this.debugGroup = group;

    if (this.adminFlag('debug.skeleton', false)) {
      const helper = new THREE.SkeletonHelper(self.model.rig);
      helper.material.depthTest = false;
      helper.material.transparent = true;
      helper.material.opacity = 0.9;
      group.add(helper);
    }
    if (this.adminFlag('debug.axes', false)) {
      const axes = new THREE.AxesHelper(6);
      axes.material.depthTest = false;
      group.add(axes);
      this.debugAxes = axes;
    }
    if (this.adminFlag('debug.colliders', false)) {
      this.debugMaterial = new THREE.LineBasicMaterial({
        color: 0xff5d7a,
        transparent: true,
        opacity: 0.7,
        depthTest: false,
      });
      const geometry = new THREE.CapsuleGeometry(
        Math.max(0.1, this.collisionRadius()),
        Math.max(0.1, this.adminValue('physics.capsuleHeight', 3.2)),
        4,
        10
      );
      const material = new THREE.MeshBasicMaterial({ color: 0xf3c96b, wireframe: true, transparent: true, opacity: 0.55 });
      const capsule = new THREE.Mesh(geometry, material);
      capsule.visible = false;
      this.debugCapsule = capsule;
      group.add(capsule);
      this.debugPropTimer = 0;
    }
    group.visible = this.adminFlag('debug.skeleton', false) || this.adminFlag('debug.axes', false) || this.adminFlag('debug.colliders', false);
  }

  makeDebugRing(x, z, radius, material, color) {
    const points = [];
    const segments = 28;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const mat = material || new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.65, depthTest: false });
    const ring = new THREE.Line(geometry, mat);
    ring.position.set(x, this.worldData.heightAt(x, z) + 0.15, z);
    return ring;
  }

  updateDebug(dt) {
    if (!this.debugGroup || !this.debugGroup.visible) return;
    const self = this.states.get(this.selfId);
    if (!self) return;
    if (this.debugAxes) {
      this.debugAxes.position.copy(self.model.group.position);
      this.debugAxes.rotation.y = self.yaw;
    }
    if (this.debugCapsule) {
      const height = this.adminValue('physics.capsuleHeight', 3.2);
      this.debugCapsule.position.set(self.x, self.model.group.position.y + height / 2, self.z);
      this.debugCapsule.visible = self.alive;
    }
    if (!this.adminFlag('debug.colliders', false)) return;
    this.debugPropTimer -= dt;
    if (this.debugPropTimer > 0) return;
    this.debugPropTimer = 0.45;
    for (const ring of this.debugProps) {
      this.debugGroup.remove(ring);
      ring.geometry.dispose();
    }
    this.debugProps = [];
    if (!this.worldData) return;
    const selfRing = this.makeDebugRing(self.x, self.z, this.collisionRadius(), null, 0xf3c96b);
    this.debugGroup.add(selfRing);
    this.debugProps.push(selfRing);
    let count = 0;
    for (const prop of this.worldData.props) {
      if (!prop.r || count >= 70) continue;
      if (Math.hypot(prop.x - self.x, prop.z - self.z) > 150) continue;
      const ring = this.makeDebugRing(prop.x, prop.z, prop.r, this.debugMaterial, 0xff5d7a);
      this.debugGroup.add(ring);
      this.debugProps.push(ring);
      count++;
    }
  }

  project(x, y, z) {
    const vector = new THREE.Vector3(x, y, z);
    vector.project(this.camera);
    const visible = vector.z < 1 && vector.z > -1;
    return {
      x: (vector.x * 0.5 + 0.5) * this.renderer.domElement.clientWidth,
      y: (-vector.y * 0.5 + 0.5) * this.renderer.domElement.clientHeight,
      visible,
    };
  }

  render() {
    this.renderer.render(this.scene, this.camera);
    // El arma se pinta encima con la profundidad limpia: nunca se mete en una
    // pared ni en el terreno, y su cámara tiene su propio campo de visión.
    if (this.firstPerson && this.viewmodel && this.viewmodel.rig.visible) {
      const autoClear = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.viewmodel.render(this.renderer);
      this.renderer.autoClear = autoClear;
    }
  }

  // Retroceso del arma al lanzar: se llama al mandar el hechizo, así el gesto
  // se ve al instante en vez de esperar al servidor.
  kickCast(strength = 1) {
    if (this.viewmodel && this.firstPerson) this.viewmodel.kick(strength);
  }

  clearMatch() {
    this.matchActive = false;
    if (this.swimCine) {
      this.swimCine = null;
      this.dispatchCinematic('end');
    }
    this.swimming = false;
    this.wasSwimming = false;
    this.swimCam = 0;
    this.swimCineCooldown = 0;
    if (this.firstPerson) this.toggleFirstPerson(false);
    this.camYaw = 0;
    this.camTurn = 0;
    this.debugSignature = null;
    this.clearDebugGroup();
    this.jumpY = 0;
    this.jumpV = 0;
    this.mvX = 0;
    this.mvZ = 0;
    if (this.world) {
      this.world.detach(this.scene);
      this.world.dispose();
      this.world = null;
    }
    if (this.effects) {
      this.effects.dispose();
      this.effects = null;
    }
    for (const state of this.states.values()) {
      this.scene.remove(state.model.group);
      state.model.dispose();
    }
    this.states.clear();
    if (this.aimMarker) {
      this.scene.remove(this.aimMarker);
      this.aimMarker.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.aimMarker = null;
    }
    if (this.selfMarker) {
      this.scene.remove(this.selfMarker);
      this.selfMarker.geometry.dispose();
      this.selfMarkerMaterial.dispose();
      this.selfMarker = null;
    }
    this.worldData = null;
    this.lastSnapshot = null;
    this.selfSnapshot = null;
    this.cameraLook = null;
  }
}
