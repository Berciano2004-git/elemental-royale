// Movimiento con deslizamiento contra terrain y props. Idéntico en cliente y servidor.

export function normalizeInput(mx, mz) {
  const len = Math.hypot(mx, mz);
  if (len < 0.001) return { mx: 0, mz: 0 };
  if (len > 1) return { mx: mx / len, mz: mz / len };
  return { mx, mz };
}

// Un punto es pisable si se puede andar, vadear la orilla o nadar. El nado
// comparte el mismo deslizamiento, así que bordear una isla a braza no cambia
// el tacto del control.
// Altura máxima que el mago sube de un paso sin saltar. Con ella se suben los
// escalones de las estructuras, pero no se trepa un muro de golpe.
export const MAX_STEP_HEIGHT = 1.35;

// ¿Hay que nadar en (x,z)? Solo con agua profunda y sin un piso a la altura del
// cuerpo: sobre un puente o una terraza se camina aunque debajo corra el río.
export function isSwimmingAt(world, x, z, refY, swimDepth) {
  if (world.depthAt(x, z) <= swimDepth) return false;
  if (world.floorAt) {
    const ref = typeof refY === 'number' && Number.isFinite(refY) ? refY : world.heightAt(x, z, -1e9);
    if (world.floorAt(x, z, ref) !== null) return false;
  }
  return true;
}

export function canTraverse(world, x, z, radius, fromX, fromZ, fromY) {
  let baseY = typeof fromY === 'number' ? fromY : null;
  if (fromX !== undefined && world.floorAt) {
    if (baseY === null) baseY = world.heightAt(fromX, fromZ, -1e9);
    const targetFloor = world.floorAt(x, z, baseY);
    const fromFloor = world.floorAt(fromX, fromZ, baseY);
    if (targetFloor !== null || fromFloor !== null) {
      const climb = world.heightAt(x, z, baseY) - baseY;
      if (climb > MAX_STEP_HEIGHT) return false;
    }
  }
  if (world.bridgeRailBlocked && world.bridgeRailBlocked(x, z, baseY === null ? undefined : baseY)) return false;
  if (world.canStand(x, z, radius, fromY)) return true;
  if (world.canSwim && world.canSwim(x, z, radius)) return true;
  if (world.canWade && world.canWade(x, z, radius)) return true;
  return false;
}

export function moveWithCollision(world, x, z, dx, dz, radius, fromY) {
  const nx = x + dx;
  const nz = z + dz;
  if (dx === 0 && dz === 0) return { x, z };
  const ok = (tx, tz) => canTraverse(world, tx, tz, radius, x, z, fromY);
  if (ok(nx, nz)) return { x: nx, z: nz };
  if (dx !== 0 && ok(x + dx, z)) return { x: x + dx, z };
  if (dz !== 0 && ok(x, z + dz)) return { x, z: z + dz };
  // Paso corto en la misma dirección: en un hueco entre dos props el paso
  // completo no cabe, pero medio paso sí y el mago deja de quedarse clavado.
  if (ok(x + dx * 0.5, z + dz * 0.5)) return { x: x + dx * 0.5, z: z + dz * 0.5 };
  // Deslizar por el obstáculo: si el paso recto y los dos ejes fallan, se
  // prueban giros cortos hacia los lados. Sin esto el mago se quedaba clavado
  // contra troncos, rocas y esquinas y había que rodear a mano.
  const len = Math.hypot(dx, dz);
  if (len > 0.0001) {
    const ux = dx / len;
    const uz = dz / len;
    for (const angle of [0.45, -0.45, 0.9, -0.9]) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = (ux * cos - uz * sin) * len;
      const rz = (ux * sin + uz * cos) * len;
      if (ok(x + rx, z + rz)) return { x: x + rx, z: z + rz };
    }
    // Giros más cerrados y con medio paso: rodean un tronco o una esquina sin
    // quedarse empujando de frente.
    for (const angle of [0.25, -0.25, 0.65, -0.65, 1.15, -1.15]) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = (ux * cos - uz * sin) * len * 0.55;
      const rz = (ux * sin + uz * cos) * len * 0.55;
      if (ok(x + rx, z + rz)) return { x: x + rx, z: z + rz };
    }
    // Pared larga (costa, risco, ladera): casi en paralelo y con paso corto, el
    // mago resbala a lo largo en vez de quedarse parado empujando de frente.
    for (const angle of [1.35, -1.35]) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const slide = len * 0.6;
      const rx = (ux * cos - uz * sin) * slide;
      const rz = (ux * sin + uz * cos) * slide;
      if (ok(x + rx, z + rz)) return { x: x + rx, z: z + rz };
    }
  }
  return { x, z };
}

// Gradiente del terreno (altura por unidad horizontal) en un punto. Sirve para
// que las cuestas cuesten: subir frena y bajar suelta un poco.
export function terrainSlope(world, x, z, step = 3) {
  if (!world || typeof world.heightAt !== 'function') return { dx: 0, dz: 0 };
  const dx = (world.heightAt(x + step, z) - world.heightAt(x - step, z)) / (2 * step);
  const dz = (world.heightAt(x, z + step) - world.heightAt(x, z - step)) / (2 * step);
  return { dx, dz };
}

// Factor de velocidad por pendiente: cuesta arriba se pierde hasta un 40 %,
// cuesta abajo se gana algo, pero nunca se convierte en una piedra que rueda.
export function slopeFactor(world, x, z, wishX, wishZ) {
  const grade = terrainSlope(world, x, z);
  const uphill = wishX * grade.dx + wishZ * grade.dz;
  return Math.max(0.68, Math.min(1.12, 1 - uphill * 0.55));
}

// Paso de movimiento compartido por cliente y servidor. Antes cada lado
// perseguía la velocidad objetivo con una exponencial, que no es una fuerza:
// ahora la velocidad cambia a un ritmo limitado (inercia de verdad), frena por
// fricción, acusa la pendiente, arrastra en el agua y gasta el mismo impulso en
// ambos lados. Por eso la predicción local no tira del mago.
export function stepMotion(world, body, wishX, wishZ, speed, tuning, dt) {
  const moving = Math.hypot(wishX, wishZ) > 0.001;
  const airborne = !!tuning.airborne;
  const swimming = !!tuning.swimming;
  // En el aire no hay pendiente ni fricción de suelo: manda el control aéreo.
  const slope = airborne ? 1 : slopeFactor(world, body.x, body.z, moving ? wishX : 0, moving ? wishZ : 0);
  const target = Math.max(0, speed) * slope;
  const control = airborne ? Math.max(0, tuning.airControl) : 1;
  const water = swimming ? 0.55 : 1;
  const rate = Math.max(0, (moving ? tuning.accel : tuning.decel) * control * water);

  const desiredX = moving ? wishX * target : 0;
  const desiredZ = moving ? wishZ * target : 0;
  const dvx = desiredX - body.mvX;
  const dvz = desiredZ - body.mvZ;
  const distance = Math.hypot(dvx, dvz);
  if (distance > 0.0001) {
    const step = Math.min(1, (rate * dt) / distance);
    body.mvX += dvx * step;
    body.mvZ += dvz * step;
  }

  // Altura del suelo actual: viaja con el cuerpo para que cliente y servidor
  // elijan el mismo piso al subir escalones o entrar bajo un tejado.
  const groundBefore =
    typeof body.groundY === 'number' ? body.groundY : world.heightAt(body.x, body.z, -1e9);
  // Si el cuerpo cambió de sitio (reaparición), la altura vieja no vale.
  const startGround = Math.abs(world.heightAt(body.x, body.z, groundBefore) - groundBefore) > 6 ? world.heightAt(body.x, body.z, -1e9) : groundBefore;
  const res = moveWithCollision(world, body.x, body.z, body.mvX * dt, body.mvZ * dt, tuning.radius ?? 2, startGround);
  const moved = Math.hypot(res.x - body.x, res.z - body.z);
  body.x = res.x;
  body.z = res.z;
  body.groundY = world.heightAt(body.x, body.z, startGround);
  const leftover = Math.hypot(body.mvX, body.mvZ);
  const expected = leftover * dt;
  if (expected > 0.05 && moved < expected * 0.4) {
    // Si apenas se avanza respecto a lo que pedía la velocidad, hay un choque:
    // se pierde la mayor parte del impulso en vez de quedarse arrastrándose
    // contra el obstáculo con el velocímetro alto.
    body.mvX *= 0.3;
    body.mvZ *= 0.3;
  } else if (!moving && leftover < 0.4) {
    body.mvX = 0;
    body.mvZ = 0;
  }
  return { moved, moving: moved > 0.02 };
}

export function clampAimToRange(x, z, ax, az, range) {
  let dx = ax - x;
  let dz = az - z;
  const dist = Math.hypot(dx, dz) || 1;
  if (dist > range) {
    dx = (dx / dist) * range;
    dz = (dz / dist) * range;
  }
  return { x: x + dx, z: z + dz, dx: dx / (Math.hypot(dx, dz) || 1), dz: dz / (Math.hypot(dx, dz) || 1) };
}
