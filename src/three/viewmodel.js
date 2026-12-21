// Vista en primera persona: los brazos y el báculo del propio mago.
//
// Se dibuja en una escena aparte con su propia cámara y se pinta después del
// mundo con el buffer de profundidad limpio. Así las manos nunca atraviesan
// paredes, el terreno ni el agua, que es lo que delata a un arma casera, y el
// campo de visión del arma puede ser distinto al del mundo.

import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const SKIN = '#f2c7a0';
const CLOTH = '#2b2440';

// Dedo articulado: cadena de falanges que se dobla hacia la palma (+Z local).
function finger(material, { x = 0, y = 0, z = 0, spread = 0, tiltX = 0, bends, lengths, radius, scale = 1 }) {
  const root = new THREE.Group();
  root.position.set(x * scale, y * scale, z * scale);
  root.rotation.set(tiltX, 0, spread);
  let node = root;
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i] * scale;
    const r = radius * scale * (1 - i * 0.08);
    const joint = new THREE.Group();
    joint.rotation.x = bends[i];
    node.add(joint);
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.002, len - r * 0.8), 2, 6), material);
    seg.position.y = len * 0.5;
    joint.add(seg);
    node = new THREE.Group();
    node.position.y = len;
    joint.add(node);
  }
  return root;
}

// Proporciones de los cuatro dedos, del índice al meñique (pulgar en -X).
const FINGERS = [
  { x: -0.031, lengths: [0.032, 0.023, 0.017], radius: 0.0118, spread: 0.11 },
  { x: -0.010, lengths: [0.035, 0.025, 0.018], radius: 0.0122, spread: 0.03 },
  { x: 0.011, lengths: [0.032, 0.023, 0.017], radius: 0.0116, spread: -0.04 },
  { x: 0.032, lengths: [0.026, 0.019, 0.014], radius: 0.0104, spread: -0.12 },
];

// Mano low-poly: palma, cuatro dedos y pulgar. `grip` cierra el puño alrededor
// del báculo (el asta va en local (0, 0.033, 0.032)); `mirror` la voltea para
// la mano izquierda.
function makeHand(material, { grip = false, mirror = false, scale = 1 } = {}) {
  const group = new THREE.Group();
  const side = mirror ? -1 : 1;

  const palm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.052 * scale, 1), material);
  palm.scale.set(0.86, 1.0, 0.52);
  group.add(palm);

  for (let i = 0; i < FINGERS.length; i++) {
    const def = FINGERS[i];
    // En el puño cada dedo cierra un poco distinto: no es una fila de tubos.
    const bends = grip ? [0.8 + i * 0.04, 0.97 - i * 0.02, 0.8 - i * 0.03] : [0.34, 0.56, 0.4];
    group.add(
      finger(material, {
        x: def.x * side,
        y: 0.040,
        z: 0.004,
        spread: (grip ? def.spread * 0.2 : def.spread * 1.3) * side,
        bends,
        lengths: def.lengths,
        radius: def.radius,
        scale,
      })
    );
  }

  // Pulgar: en el puño cruza por delante del asta; abierto sale hacia fuera.
  group.add(
    finger(material, {
      x: -0.040 * side,
      y: grip ? 0.004 : 0.004,
      z: 0.014,
      spread: (grip ? -0.25 : 0.7) * side,
      tiltX: grip ? 0.2 : 0.15,
      bends: grip ? [0.85, 0.8, 0.45] : [0.3, 0.36, 0.22],
      lengths: [0.032, 0.027, 0.019],
      radius: 0.0132,
      scale,
    })
  );
  return group;
}

// Base ortonormal de la mano: X cruza los nudillos y Z es la palma.
function handBasis(xAxis, palmHint) {
  const x = xAxis.clone().normalize();
  const z = palmHint.clone().addScaledVector(x, -palmHint.dot(x)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// Manga entre el codo y la muñeca, con puño de tela en el borde.
function sleeve(from, to, radius, cloth, trim) {
  const group = new THREE.Group();
  group.add(limb(from, to, radius, cloth, 9));
  const dir = new THREE.Vector3().subVectors(to, from).normalize();
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.95, radius * 1.08, 0.05, 9, 1, true), trim);
  cuff.position.copy(to);
  cuff.quaternion.setFromUnitVectors(UP, dir);
  group.add(cuff);
  return group;
}

// Manga o asta entre dos puntos: cilindro orientado y trasladado al tramo.
function limb(from, to, radius, material, radial = 8) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = Math.max(0.001, dir.length());
  const geo = new THREE.CylinderGeometry(radius * 0.88, radius, len, radial, 1);
  geo.translate(0, len / 2, 0);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(from);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  return mesh;
}

export class Viewmodel {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.01, 8);
    this.time = 0;
    this.cast = 0;
    this.lean = 0;
    this.hidden = false;

    // Luz propia: el mundo tiene sol y hemisferio, pero el arma se pinta en otra
    // escena y necesita su iluminación para no salir plana.
    this.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x4a5240, 1.35));
    const sun = new THREE.DirectionalLight(0xfff2d2, 1.55);
    sun.position.set(-1.4, 2.4, 1.6);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 0.5);
    rim.position.set(1.6, -0.6, -1.2);
    this.scene.add(rim);

    this.sleeve = new THREE.MeshLambertMaterial({ color: '#3a3a8f' });
    this.sleeveDark = new THREE.MeshLambertMaterial({ color: CLOTH });
    this.skin = new THREE.MeshLambertMaterial({ color: SKIN });
    this.staffMat = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.82, metalness: 0.05 });
    this.trimMat = new THREE.MeshStandardMaterial({ color: '#b08b4f', roughness: 0.38, metalness: 0.5 });
    this.gemMat = new THREE.MeshStandardMaterial({
      color: '#63e6ff',
      emissive: new THREE.Color('#63e6ff'),
      emissiveIntensity: 0.5,
      roughness: 0.22,
      metalness: 0.15,
    });

    this.rig = new THREE.Group();
    this.scene.add(this.rig);
    this.build();
  }

  build() {
    const scale = 1.15;

    // ------------------------------------------------------- brazo derecho
    // El asta pasa por el hueco del puño: la mano se coloca respecto al punto
    // de agarre. Eje X baja por el asta (pulgar arriba) y Z es la palma.
    const elbowR = new THREE.Vector3(0.5, -0.62, -0.22);
    const gripPoint = new THREE.Vector3(0.295, -0.245, -0.6);
    const staffAxis = new THREE.Vector3(-0.12, 0.92, -0.3).normalize();

    const qR = handBasis(staffAxis.clone().negate(), new THREE.Vector3(-0.86, 0.05, 0.5));
    const grip = makeHand(this.skin, { grip: true, scale });
    grip.position.copy(gripPoint).sub(new THREE.Vector3(0, 0.033, 0.032).multiplyScalar(scale).applyQuaternion(qR));
    grip.quaternion.copy(qR);
    // La manga acaba detrás de la palma: el puño de tela no se come la mano.
    const wristR = grip.position.clone().add(new THREE.Vector3(0, -0.064 * scale, 0).applyQuaternion(qR));

    this.armR = new THREE.Group();
    this.armR.add(sleeve(elbowR, wristR, 0.066, this.sleeve, this.sleeveDark));
    this.armR.add(grip);

    // ------------------------------------------------------ brazo izquierdo
    // Mano abierta en cuenco, palma hacia arriba y a la cámara: la chispa
    // flota encima.
    const leftScale = 1.0;
    const wristL = new THREE.Vector3(-0.245, -0.235, -0.41);
    const upL = new THREE.Vector3(0.1, 0.86, 0.45).normalize();
    const fwdL = new THREE.Vector3(-0.62, 0, -0.78);
    fwdL.addScaledVector(upL, -fwdL.dot(upL)).normalize();
    const xL = new THREE.Vector3().crossVectors(fwdL, upL).normalize();
    const qL = handBasis(xL, upL);
    const openHand = makeHand(this.skin, { mirror: true, scale: leftScale });
    openHand.position.copy(wristL);
    openHand.quaternion.copy(qL);

    this.armL = new THREE.Group();
    this.armL.add(sleeve(new THREE.Vector3(-0.52, -0.62, -0.16), wristL, 0.062, this.sleeve, this.sleeveDark));
    this.armL.add(openHand);

    // Chispa sobre la palma abierta.
    this.emberMat = new THREE.SpriteMaterial({
      map: makeGlow(),
      color: '#63e6ff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ember = new THREE.Sprite(this.emberMat);
    this.emberBase = new THREE.Vector3(0, 0.018, 0.1).multiplyScalar(leftScale).applyQuaternion(qL).add(wristL);
    this.emberBaseY = this.emberBase.y;
    this.ember.position.copy(this.emberBase);
    this.ember.scale.setScalar(0.13);
    this.armL.add(this.ember);

    // -------------------------------------------------------------- báculo
    // El asta pasa exactamente por el puño: casi vertical, inclinada a la
    // derecha, con la gema arriba y sin cruzar el centro de la mira.
    const axis = staffAxis;
    const tip = gripPoint.clone().addScaledVector(axis, 0.62);
    const butt = gripPoint.clone().addScaledVector(axis, -0.42);
    this.staff = new THREE.Group();
    this.staff.add(limb(butt, tip, 0.019, this.staffMat, 7));
    // Abrazaderas y contera de latón.
    const bandA = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.024, 8), this.trimMat);
    bandA.position.copy(butt).lerp(tip, 0.2);
    bandA.quaternion.copy(this.staff.children[0].quaternion);
    this.staff.add(bandA);
    const bandB = bandA.clone();
    bandB.position.copy(butt).lerp(tip, 0.78);
    this.staff.add(bandB);

    // Gema en la punta con su halo: el punto de color del arma.
    const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 0), this.gemMat);
    gem.scale.set(0.8, 1.5, 0.8);
    gem.position.copy(tip);
    gem.rotation.set(0.3, 0.6, 0.1);
    this.staff.add(gem);
    this.gem = gem;

    this.haloMat = new THREE.SpriteMaterial({
      map: makeGlow(),
      color: '#63e6ff',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.halo = new THREE.Sprite(this.haloMat);
    this.halo.position.copy(tip);
    this.halo.scale.setScalar(0.2);
    this.staff.add(this.halo);

    // El brazo derecho y el báculo giran juntos alrededor del punto de agarre:
    // si el asta se inclinara suelta, el puño se quedaría atrás al lanzar.
    this.gripPoint = gripPoint.clone();
    this.armR.position.copy(gripPoint).negate();
    this.staff.position.copy(gripPoint).negate();
    this.weapon = new THREE.Group();
    this.weapon.position.copy(gripPoint);
    this.weapon.add(this.armR, this.staff);

    this.rig.add(this.weapon, this.armL);

    // Base neutra: todo el balanceo se aplica desde aquí.
    this.rig.position.set(0, 0, 0);
  }

  // Colores del mago elegido. Se llama al empezar la partida y al cambiar la
  // vista, porque el aspecto puede venir por el mensaje de inicio.
  setLook(look) {
    if (!look) return;
    const robe = look.robe || '#3a3a8f';
    this.sleeve.color.set(robe);
    this.sleeveDark.color.set(robe);
    this.sleeveDark.color.offsetHSL(0, 0, -0.16);
    this.skin.color.set(look.skin || SKIN);
    this.staffMat.color.set(look.staffColor || '#8a5a2b');
    this.setMagic(look.magic || '#63e6ff');
  }

  setMagic(color) {
    if (!color) return;
    this.gemMat.color.set(color);
    this.gemMat.emissive.set(color);
    this.haloMat.color.set(color);
    this.emberMat.color.set(color);
  }

  // Retroceso del lanzamiento. Lo dispara el cliente al mandar el hechizo, así
  // el gesto se ve al instante y no cuando vuelve el servidor.
  kick(strength = 1) {
    this.cast = Math.min(1.6, this.cast + strength);
  }

  update(dt, info = {}) {
    const t = (this.time += dt);
    const speed = Math.max(0, info.speed || 0);
    const walk = Math.min(1, speed / 62);
    const sprint = info.sprinting ? 1 : 0;
    const swim = info.swimming ? 1 : 0;

    this.cast = Math.max(0, this.cast - dt * 3.4);
    // Curva del golpe: sube rápido y vuelve; sin dientes de sierra.
    const punch = this.cast > 0 ? Math.sin(Math.min(1, this.cast / 1.2) * Math.PI) : 0;

    const stepRate = sprint ? 12.5 : 8.6;
    const bob = Math.sin(t * stepRate) * (0.004 + walk * 0.013) * (0.4 + walk);
    const sway = Math.sin(t * stepRate * 0.5) * (0.003 + walk * 0.007);
    const idle = Math.sin(t * 1.6) * 0.004;

    // Inclinación por giro: el mundo gira y el cuerpo acompaña un poco.
    const leanTarget = THREE.MathUtils.clamp(info.turn || 0, -1, 1) * 0.06;
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 8);

    // Nadando solo se hunde un poco y flota: con el desplazamiento antiguo
    // (0,07 hacia abajo y 0,12 rad de inclinación) las manos y el asta salían
    // por debajo del borde de la pantalla.
    const float = Math.sin(t * 2.6) * 0.008;
    const tilt = Math.sin(t * 1.3) * 0.018;
    this.rig.position.set(sway * 0.8, bob + idle + swim * (float - 0.02), -punch * 0.05);
    this.rig.rotation.set(-punch * 0.2 - swim * 0.05, sway * 0.5, this.lean + sway * 1.4 + swim * tilt);

    // El báculo y la mano que lo sujeta acompañan al cuerpo; en el golpe se
    // echan atrás juntos y luego vuelven.
    this.weapon.rotation.set(-punch * 0.42, punch * 0.12, -punch * 0.1);
    this.weapon.position.z = this.gripPoint.z + punch * 0.07;
    this.gem.rotation.y += dt * (0.7 + punch * 6);
    this.gemMat.emissiveIntensity = 0.46 + Math.sin(t * 3.1) * 0.08 + punch * 1.1;
    this.halo.scale.setScalar(0.2 + punch * 0.1 + Math.sin(t * 3.1) * 0.008);
    this.haloMat.opacity = 0.34 + punch * 0.26;

    this.armL.rotation.z = Math.sin(t * 1.15 + 0.6) * 0.02 - punch * 0.12;
    this.ember.position.y = this.emberBaseY + Math.sin(t * 2.2) * 0.012 + punch * 0.04;
    this.ember.scale.setScalar(0.12 + Math.sin(t * 2.2) * 0.01 + punch * 0.04);
  }

  setVisible(visible) {
    this.rig.visible = visible;
  }

  render(renderer) {
    const size = renderer.getSize(new THREE.Vector2());
    const aspect = size.x / Math.max(1, size.y);
    if (Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    // En ventanas estrechas el campo horizontal es menor: el arma se encoge y
    // se pega al borde para no tapar el centro de la pantalla ni salirse.
    const fit = THREE.MathUtils.clamp(aspect / 1.55, 0.52, 1);
    this.rig.scale.setScalar(fit);
    this.rig.position.y -= (1 - fit) * 0.1;
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.scene.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
    });
    for (const material of [this.sleeve, this.sleeveDark, this.skin, this.staffMat, this.trimMat, this.gemMat, this.haloMat, this.emberMat]) {
      material.dispose?.();
    }
    this.haloMat.map?.dispose();
    this.emberMat.map?.dispose();
  }
}

// Resplandor suave para la gema y la chispa: un radial con núcleo y caída.
function makeGlow() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
