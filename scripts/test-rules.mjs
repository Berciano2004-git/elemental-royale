// Prueba de reglas de sala: bots de relleno, vida inicial y ritmo de tormenta.
// Comprueba que las aplica el servidor y que solo el anfitrión las cambia.
//   PORT=8081 node server/index.js
//   URL=ws://localhost:8081/ws npm run test:rules

import WebSocket from 'ws';

const URL = process.env.URL || 'ws://localhost:8081/ws';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) {
    console.error('✗', message);
    throw new Error(message);
  }
  console.log('✓', message);
}

async function until(check, ms, label) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await wait(50);
  }
  throw new Error(`tiempo agotado esperando: ${label}`);
}

function makeClient(label) {
  const state = { label, ws: null, id: 0, lobby: null, start: null, snap: null, error: null };

  state.connect = (join) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(URL);
      state.ws = ws;
      let settled = false;
      ws.on('open', () => ws.send(JSON.stringify({ t: 'join', ...join })));
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.t === 'welcome') {
          state.id = msg.id;
          if (!settled) {
            settled = true;
            resolve(state);
          }
        } else if (msg.t === 'lobby') state.lobby = msg;
        else if (msg.t === 'start') state.start = msg;
        else if (msg.t === 'snap') state.snap = msg;
        else if (msg.t === 'error') {
          state.error = msg.msg;
          if (!settled) {
            settled = true;
            reject(new Error(msg.msg));
          }
        }
      });
      ws.on('error', (error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      });
    });

  state.send = (type, data = {}) => {
    try {
      state.ws.send(JSON.stringify({ t: type, ...data }));
    } catch {
      /* cerrado */
    }
  };
  state.close = () => {
    try {
      state.ws.close();
    } catch {
      /* ya estaba cerrado */
    }
  };
  return state;
}

async function main() {
  // --- 1. Duelo de dos amigos sin bots ------------------------------------
  // Códigos distintos en cada ejecución: un servidor de pruebas reutilizado
  // puede conservar una sala anterior en plena partida.
  const suffix = Date.now().toString(36).slice(-4).toUpperCase();
  const roomDuelo = `D${suffix}`;
  const roomBots = `B${suffix}`;
  const anfitrion = makeClient('anfitrion');
  await anfitrion.connect({
    name: 'Anfitrión',
    room: roomDuelo,
    rules: { bots: 0, hp: 150, storm: 'tranquila' },
  });

  const invitado = makeClient('invitado');
  await invitado.connect({
    name: 'Invitado',
    // Intenta imponer otras reglas: el servidor debe mantener las de la sala.
    room: roomDuelo,
    rules: { bots: 9, hp: 50, storm: 'rapida' },
  });

  await until(() => anfitrion.lobby?.players.length === 2, 3000, 'los dos magos en la sala');
  assert(anfitrion.lobby.hostId === anfitrion.id, 'el primero en entrar es el anfitrión');
  assert(anfitrion.lobby.rules.bots === 0, 'la sala conserva 0 bots del creador');
  assert(anfitrion.lobby.rules.hp === 150, 'la sala conserva la vida de 150 del creador');
  assert(anfitrion.lobby.rules.storm === 'tranquila', 'la sala conserva el ritmo tranquilo del creador');
  assert(anfitrion.lobby.bots === 0, 'el lobby anuncia 0 bots de relleno con dos humanos');
  assert(invitado.lobby.rules.hp === 150, 'el invitado ve las reglas de la sala, no las suyas');

  // El invitado no manda: sus cambios se ignoran.
  invitado.send('rules', { rules: { bots: 9, hp: 50, storm: 'rapida' } });
  await wait(300);
  assert(anfitrion.lobby.rules.bots === 0 && anfitrion.lobby.rules.hp === 150, 'solo el anfitrión cambia las reglas');

  // El anfitrión ajusta antes de empezar; el servidor lo difunde.
  anfitrion.send('rules', { rules: { bots: 0, hp: 150, storm: 'tranquila' } });
  await wait(300);
  assert(invitado.lobby.rules.storm === 'tranquila', 'las reglas del anfitrión llegan a todos');

  // Un valor fuera de rango se recorta en el servidor (99 → 14).
  anfitrion.send('rules', { rules: { bots: 99, hp: 120, storm: 'inventada' } });
  await until(() => anfitrion.lobby?.rules?.bots === 14, 2000, 'el servidor recorta los bots a 14');
  assert(anfitrion.lobby.rules.bots === 14, 'el número de bots se recorta a 14');
  assert(anfitrion.lobby.rules.hp === 150, 'una vida no permitida no se aplica (sigue 150)');
  assert(anfitrion.lobby.rules.storm === 'tranquila', 'un ritmo desconocido no se aplica (sigue tranquila)');
  anfitrion.send('rules', { rules: { bots: 0, hp: 150, storm: 'tranquila' } });
  await until(() => anfitrion.lobby?.rules?.bots === 0, 2000, 'el anfitrión vuelve a 0 bots');

  anfitrion.send('start');
  await until(() => anfitrion.start && invitado.start, 4000, 'la partida arranca');
  assert(anfitrion.start.players.length === 2, 'el duelo tiene exactamente dos magos');
  assert(anfitrion.start.players.every((p) => !p.bot), 'ningún bot ocupa plazas');
  assert(anfitrion.start.players.every((p) => p.mh === 150), 'todos empiezan con 150 de vida');

  await until(() => anfitrion.snap && invitado.snap, 3000, 'llegaron instantáneas');
  const self = anfitrion.snap.players.find((p) => p.i === anfitrion.start.you);
  assert(self?.mh === 150, 'la instantánea publica la vida máxima de la sala');
  assert(anfitrion.snap.storm.dps === 2.1, `la tormenta tranquila pega 2.1/s (${anfitrion.snap.storm.dps})`);
  assert(anfitrion.snap.storm.timer > 80, `el primer aviso dura más de 80 s (${anfitrion.snap.storm.timer})`);
  assert(anfitrion.snap.alive === 2, 'solo hay dos magos vivos');

  anfitrion.close();
  invitado.close();
  await wait(200);

  // --- 2. Una sala con bots de relleno limitado ---------------------------
  const solo = makeClient('solo');
  await solo.connect({ name: 'Solo', room: roomBots, rules: { bots: 3, hp: 75, storm: 'rapida' } });
  await until(() => solo.lobby?.bots === 3, 3000, 'el lobby anuncia 3 bots');
  solo.send('start');
  await until(() => solo.start, 4000, 'la partida con bots arranca');
  assert(solo.start.players.length === 4, 'un humano y 3 bots: cuatro magos en total');
  assert(solo.start.players.filter((p) => p.bot).length === 3, 'entran exactamente los bots pedidos');
  assert(solo.start.players.every((p) => p.mh === 75), 'la vida de 75 se aplica también a los bots');
  solo.close();

  console.log('\n✅ Reglas de sala comprobadas');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('✗ prueba fallida:', error.message);
    process.exit(1);
  });
