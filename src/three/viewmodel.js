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

function hand(material, scale = 1) {
  const group = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.062 * scale, 0), material);
  palm.scale.set(1.0, 1.25, 0.72);
  group.add(palm);
  // Nudillos: cuatro bultos cortos que cierran el puño alrededor del asta.
  for (let i = 0; i < 4; i++) {
    const knuckle = new THREE.Mesh(new THREE.IcosahedronGeometry(0.026 * scale, 0), material);
    knuckle.position.set((-0.038 + i * 0.026) * scale, 0.062 * scale, 0.012 * scale);
    group.add(knuckle);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.019 * scale, 0.048 * scale, 3, 6), material);
  thumb.position.set(0.05 * scale, 0.024 * scale, 0.03 * scale);
  thumb.rotation.set(0.5, 0.2, -1.1);
  group.add(thumb);
  return group;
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
    // --------------------------------------------------------------- brazo
    const elbowR = new THREE.Vector3(0.5, -0.62, -0.22);
    const wristR = new THREE.Vector3(0.295, -0.245, -0.6);
    this.armR = new THREE.Group();
    this.armR.add(limb(elbowR, wristR, 0.088, this.sleeve, 9));
    // Puño de la manga, algo más oscuro y abierto: costura de tela.
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.086, 0.07, 9, 1, true), this.sleeveDark);
    cuff.position.lerpVectors(wristR, elbowR, 0.12);
    cuff.quaternion.setFromUnitVectors(UP, new THREE.Vector3().subVectors(wristR, elbowR).normalize());
    this.armR.add(cuff);
    const grip = hand(this.skin, 1);
    grip.position.copy(wristR);
    grip.rotation.set(-0.15, 0.25, 0.2);
    this.armR.add(grip);

    // Mano izquierda abierta, sosteniendo el gesto del hechizo.
    const wristL = new THREE.Vector3(-0.26, -0.27, -0.52);
    this.armL = new THREE.Group();
    this.armL.add(limb(new THREE.Vector3(-0.52, -0.62, -0.16), wristL, 0.082, this.sleeve, 9));
    const openHand = hand(this.skin, 1.05);
    openHand.position.copy(wristL);
    openHand.rotation.set(-0.3, -0.2, -0.4);
    this.armL.add(openHand);

    // Chispa entre los dedos de la mano izquierda.
    this.emberMat = new THREE.SpriteMaterial({
      map: makeGlow(),
      color: '#63e6ff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ember = new THREE.Sprite(this.emberMat);
    this.emberBaseY = wristL.y + 0.06;
    this.ember.position.set(wristL.x + 0.02, this.emberBaseY, wristL.z - 0.02);
    this.ember.scale.setScalar(0.13);
    this.armL.add(this.ember);

    // -------------------------------------------------------------- báculo
    // El asta pasa exactamente por el puño: casi vertical, inclinada a la
    // derecha, con la gema arriba y sin cruzar el centro de la mira.
    const gripPoint = wristR.clone();
    const axis = new THREE.Vector3(-0.12, 0.92, -0.3).normalize();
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

    this.rig.add(this.armR, this.armL, this.staff);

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

    this.rig.position.set(sway * 0.8, bob + idle - swim * 0.07, -punch * 0.05);
    this.rig.rotation.set(-punch * 0.2 - swim * 0.12, sway * 0.5, this.lean + sway * 1.4);

    // El báculo acompaña al cuerpo; en el golpe se echa atrás y luego vuelve.
    this.staff.rotation.set(-punch * 0.42, punch * 0.12, -punch * 0.1);
    this.staff.position.z = punch * 0.07;
    this.gem.rotation.y += dt * (0.7 + punch * 6);
    this.gemMat.emissiveIntensity = 0.46 + Math.sin(t * 3.1) * 0.08 + punch * 1.1;
    this.halo.scale.setScalar(0.2 + punch * 0.1 + Math.sin(t * 3.1) * 0.008);
    this.haloMat.opacity = 0.34 + punch * 0.26;

    this.armL.rotation.z = Math.sin(t * 1.15 + 0.6) * 0.02 - punch * 0.12;
    this.ember.position.y = this.emberBaseY + Math.sin(t * 2.2) * 0.012 + punch * 0.03;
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
