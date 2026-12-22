# ✦ Elemental Royale

Battle royale 3D de magia elemental para navegador. Quince pequeños magos caen en la isla del
Mapa de Aventura (8 × 8 km, el mapa principal del juego), recogen cristales de poder en lugar
de armas, combinan elementos y luchan por ser el último mago en pie mientras una tormenta
arcana cierra el círculo.

- Motor: **Three.js** (WebGL) con estética low-poly; el mago es un modelo con esqueleto y
  animaciones y el resto del arte se genera por código.
- Servidor autoritativo en **Node.js + WebSocket**: movimiento, hechizos, daño, botín,
  tormenta y bots se simulan en el servidor a 30 Hz y se envían instantáneas a 20 Hz.
- Multijugador en línea real (misma red o servidor propio) y bots que completan la partida.
- Interfaz íntegramente en español, sin dependencias de arte externas.

📘 **Documentación técnica:** [ARQUITECTURA.md](ARQUITECTURA.md) explica el servidor, el
protocolo, la predicción, la generación del mundo, el render y cómo ampliar cada sistema.

---

## ▶ Cómo jugar

Requisitos: **Node.js 20 o superior** y un navegador moderno con WebGL.

```bash
npm install
npm run dev
```

Abre **http://localhost:8080**. La consola mostrará también una URL de **red LAN**
(`http://192.168.x.x:8080`): compártela con otras personas en la misma red y aparecerán en tu
sala. Cuando la primera persona entra, la cuenta atrás de 15 segundos empieza; cualquiera de la
sala puede pulsar **«Jugar ya»** para empezar sin esperarla. Los magos IA rellenan los huecos
hasta 10.

Para jugar solo con tu grupo, escribe un **código de sala** en el menú (hasta 6 letras y
números) o abre un enlace con `?sala=CODIGO`: cada código abre una sala aparte y solo comparte
partida quien use el mismo. El código se recuerda en el navegador y el lobby tiene un botón para
copiar el enlace.

Si se cae la conexión a mitad de partida, el servidor mantiene al mago en pie **40 segundos** y
el juego reintenta solo: al volver la red sigues con tu vida, tus poderes y tu sitio. Si el
plazo se agota, el mago cae y el resto lo ve en el registro de la partida.

Para servir la versión compilada:

```bash
npm run build
npm start          # http://localhost:8080
```

> En Windows, si `npm start` no abre el puerto, comprueba que no haya otra instancia usando el
> 8080 o define otro puerto: `PORT=8090 npm run dev`.
> El proyecto no incluye HTTPS ni autenticación de cuentas: el TLS lo pone el host donde se publica.

### 🌍 Servidor público

El repositorio está listo para publicarse en un host de contenedores con TLS y WebSocket:
`Dockerfile`, `.dockerignore`, `fly.toml` y la sonda `/healthz`. Los pasos, las variables de
entorno y las comprobaciones están en **[DESPLIEGUE.md](DESPLIEGUE.md)**.

- **Jugar en línea:** pendiente de publicar. En cuanto exista la instancia, la URL se anota aquí
  y el botón **«Copiar enlace»** del lobby reparte ese mismo enlace con el código de sala.

---

## 🎮 Controles

| Entrada | Acción |
| --- | --- |
| **W A S D** / flechas | Mover al mago respecto a la vista (arriba es hacia donde miras) |
| **Ratón** | Mirar alrededor en primera persona; apuntar en tercera persona |
| **Q / E** | Girar la cámara en tercera persona |
| **R / F** | Subir o bajar la cámara en tercera persona |
| **Botón central (arrastrar)** | Orbitar la cámara en tercera persona |
| **Clic izquierdo** | Hechizo principal del poder activo |
| **Clic derecho** | Hechizo secundario del poder activo |
| **1 / 2** | Cambiar de elemento equipado |
| **3** | Fusión elemental (con dos elementos distintos) |
| **4 / 5** | Tercer y cuarto hechizo del elemento activo |
| **Espacio** | Saltar (también salta la cinemática de nado) |
| **Shift** | Correr, consume aguante |
| **V** | Cambiar de vista: primera persona (principal) / tercera persona (secundaria) |
| **M** | Abrir o cerrar el mapa de la isla con los nombres de los lugares |
| **Ñ** | Consola del Archimago (reconfigurable) |
| **Rueda** | Acercar / alejar la cámara en tercera persona |
| **Tab** | Pausa y grimorio de poderes |
| **Esc** | Pausa y ajustes |

La partida empieza en **primera persona**: el puntero se captura y se mira con el ratón, el mago
no se dibuja y **W** avanza siempre hacia donde miras. La **tercera persona** es la vista
secundaria: con **V** se pasa a ella y la cámara se coloca detrás del mago. Mantiene el pivote
fijo en el mago: el cursor solo decide hacia dónde apuntas, no arrastra el encuadre. Con
**Q/E** (o arrastrando el **botón central**) giras alrededor para ver la isla, **R/F** cambian
la altura y la rueda acerca o aleja.

La recogida es automática: basta con caminar sobre un cristal. Si ya llevas dos poderes, el
nuevo sustituye al activo y el anterior cae al suelo para que puedas recuperarlo.

Al entrar en un lago o en el mar el mago empieza a nadar solo: va más lento y no puede correr ni
saltar. La primera entrada dispara una breve cinemática de agua que puedes saltar con **Espacio**.

---

## 🔥 Poderes y combinaciones

Cada poder encontrado es uno de los ocho elementos, con una **rareza** que multiplica su daño
(común, poco común, raro, épico y legendario; más rareza = más potencia, pero ninguna es
invencible). Cada elemento aporta dos hechizos y un pasivo al llevarlo equipado.

| Elemento | Pasivo | Hechizos (clic izq. · clic der. · 4 · 5) |
| --- | --- | --- |
| 🔥 Fuego | +12 % de daño elemental | Bola de fuego · Lluvia de meteoritos · Muro de llamas · Explosión ígnea |
| 💧 Agua | Regeneras 1 de vida por segundo | Chorro a presión · Ola de marea · Prisión de agua · Géiser |
| 🌀 Aire | +10 % de velocidad | Tornado · Ráfaga de viento · Salto aéreo · Corte de viento |
| 🪨 Tierra | +30 de escudo al recoger el poder | Rocas proyectiles · Muro de piedra · Pinchos terrestres · Golem de piedra |
| ⚡ Rayo | Tus hechizos se recargan un 8 % más rápido | Descarga eléctrica · Cadena de rayos · Teletransporte eléctrico · Campo electrificado |
| ❄️ Hielo | Los cristales de vida te curan 6 más | Lanzas de hielo · Congelación · Suelo resbaladizo · Prisión de hielo |
| 🌿 Naturaleza | Recuperas 5 de vida al recoger un cristal | Raíces atrapantes · Enredaderas · Árbol protector · Esporas venenosas |
| 🌑 Oscuridad | Ganas 15 de escudo al recoger oscuridad | Paso sombrío · Zona de oscuridad · Proyectiles sombríos · Clon de sombras |

**Fusiones (tecla 3)** al llevar dos elementos distintos: 28 recetas, una por pareja.

| Fusión | Nombre | Efecto |
| --- | --- | --- |
| Fuego + Agua | **Vapor** | Nube enorme que frena y escalda |
| Fuego + Aire | **Tormenta ígnea** | Tornado de llamas que avanza |
| Fuego + Tierra | **Magma** | Grietas volcánicas que escupen lava |
| Fuego + Rayo | **Plasma** | Esfera que estalla en descargas |
| Fuego + Hielo | **Choque térmico** | Estallido que aparta y desestabiliza |
| Fuego + Naturaleza | **Incendio forestal** | Fuego que se extiende por el terreno |
| Fuego + Oscuridad | **Llama abismal** | Fuego negro que persigue al objetivo |
| Agua + Aire | **Tormenta helada** | Lluvia gélida que ralentiza |
| Agua + Tierra | **Pantano** | Barro que atrapa los pies |
| Agua + Rayo | **Sobrecarga** | Agua electrificada con arcos |
| Agua + Hielo | **Maremoto glaciar** | Ola congelante que avanza |
| Agua + Naturaleza | **Crecimiento salvaje** | Vegetación gigante que retiene |
| Agua + Oscuridad | **Abismo** | Vórtice oscuro que atrae |
| Aire + Tierra | **Tormenta de arena** | Polvo que daña y ciega |
| Aire + Rayo | **Huracán eléctrico** | Tornado con descargas |
| Aire + Hielo | **Ventisca** | Nieve que ralentiza y congela |
| Aire + Naturaleza | **Polen salvaje** | Esporas que frenan |
| Aire + Oscuridad | **Vendaval espectral** | Desplazamiento sombrío con estallido |
| Tierra + Rayo | **Terremoto eléctrico** | Grietas con descargas en cadena |
| Tierra + Hielo | **Cristalización** | Grandes cristales que encierran |
| Tierra + Naturaleza | **Guardián ancestral** | Coloso de piedra y raíces que combate |
| Tierra + Oscuridad | **Prisión abismal** | Jaula de piedra oscura |
| Rayo + Hielo | **Tormenta polar** | Cristales electrificados |
| Rayo + Naturaleza | **Sobrecarga vital** | Raíces conductoras |
| Rayo + Oscuridad | **Relámpago sombrío** | Salto eléctrico entre sombras |
| Hielo + Naturaleza | **Jardín glacial** | Vegetación congelada que atrapa |
| Hielo + Oscuridad | **Escarcha espectral** | Niebla oscura que congela |
| Naturaleza + Oscuridad | **Bosque maldito** | Raíces sombrías que persiguen |

La **energía mágica** (barra azul) limita el ritmo de lanzamiento; el **aguante** (barra verde)
limita correr. Todos los hechizos tienen recarga visible en el HUD.

El daño está ajustado al **72 %** y ningún impacto individual supera **30 puntos**: ninguna
habilidad aislada puede eliminar a un mago con la vida llena, ni siquiera una fusión o una
rareza legendaria. Los combates duran varios intercambios y el control y la posición importan.

La **lluvia de meteoritos** avisa con anillos y una columna de luz en el suelo: el primer
meteorito tarda **1,8 s** y los demás caen escalonados, así que siempre hay tiempo de salir del
círculo antes del impacto.

---

## 🗺️ El mundo

El mapa principal es el **Mapa de Aventura** (`assets/maps/aventura/`): una isla fija de
8 × 8 km con costa, cordilleras, volcán, desierto, pantano, río y los 34 lugares, 6 puentes
y la vegetación del documento original. La tormenta, el botín y los puntos de aparición se
reparten por esa isla en cada partida. El mago mide unos 2,2 u: un árbol mediano (8–9 u)
viene a medir cuatro magos, y las escaleras, terrazas y puentes de las estructuras se pueden
subir a pie. Los ríos tienen calado para nadar. Los cristales de poder siguen el bioma
(naturaleza en bosques, tierra en desierto, agua en ríos y orillas, hielo en la nieve y rayo
en la montaña) y cada lugar tiene su poder fijo: oscuridad en la Grieta, viento en el Templo,
fuego en la Arena, tierra en las Ruinas… La tormenta se ve como un muro morado desde lejos.

El servidor arranca con `aventura` por defecto. Con `MAPA=proc npm run dev` se juega la isla
procedural de siempre, que cada partida genera distinta a partir de una semilla:

- **Bosque verde** con robles, pinos, arbustos y mucha cobertura.
- **Costas y mar** con olas animadas, playas y palmeras; se puede vadear la orilla y nadar
  entre islas.
- **Montañas** rocosas infranqueables, nieve en las cumbres y laderas de piedra.
- **Desierto** con dunas, cactus y ruinas.
- **Lugares especiales**: Arena Antigua, Torre Arcana, Aldea Olvidada, Ruinas del Sol,
  Volcán Dormido y Santuario Verde. Los poderes que aparecen a su alrededor son de mayor
  rareza (raro, épico o legendario).
- **Cristales de poder** con el símbolo del elemento grabado dentro (llama, gota, espiral,
  montaña, rayo, copo, hoja, luna y cruz de vida), así se reconoce el poder desde lejos. El **minimapa** marca los
  cristales cercanos con el color de su elemento (y un tamaño mayor si son épicos o
  legendarios) para decidir si merece la pena desviarse.
- **Tormenta arcana** en seis fases: daño creciente, círculo actual en morado y siguiente
  círculo marcado en el minimapa. El HUD indica los metros que faltan hasta el borde seguro.
  El **minimapa** rotula los lugares del mapa y con **M** se abre el mapa grande de la isla.

### Mapas importados

El juego puede jugar sobre cualquier mapa horneado. El horneado convierte el mapa en
archivos pequeños que comparten servidor y cliente, así que nadie carga el modelo original ni
el servidor necesita el motor 3D:

```bash
npm run mapa:hornear                      # mapa de prueba sintético de 8 × 8 km
npm run mapa:hornear -- --fuente=alturas.png --tamano=8000 --salida=assets/maps/mi-mapa
MAPA=test-8km npm run dev                 # arranca el juego con ese mapa
MAPA=proc npm run dev                     # vuelve al mapa procedural de siempre
```

La isla `assets/maps/aventura/` sale directamente del documento «Mapa de Aventura»: se
extrajeron ejecutando el código de ese documento en un navegador. Sus alturas y colores por
celda están en `terreno.bin` y `colores.bin` (RGB lineal por celda), y el terreno y el
minimapa los usan tal cual. Las estructuras están en `estructuras.bin` y `estructuras.json`:

- **34 lugares**: los 14 edificados del documento (aldea, Ciudad Estelar, Yggdrasil, Arena
  Antigua, Templo, volcán, ruinas, etc.) y los 20 puntos de interés de `genPOIs()`.
- **6 puentes** y **215.488 instancias** de árboles, arbustos, rocas y cactus, repartidas en
  225 bloques de 500 m; las texturas de hojas están en `tex/`.
- **Colisiones**: `circulos.bin` guarda los 24.800 círculos de colisión de los lugares, que
  usan el cliente y el servidor.
- **Pisos transitables**: `pisos.bin` y `pisos.json` guardan, en parches de 2 m, las caras
  hacia arriba de las estructuras (escalones, terrazas, suelos y puentes). Cliente y
  servidor los comparten para subir escaleras y caminar sobre los edificios; se rehacen con
  `npm run mapa:pisos`.
- **Sólido de colisión**: `solido.bin` y `solido.json` guardan, por celda de 1 m, los tramos
  verticales que ocupan muros, suelos, tejados, escalones y columnas, más una lista de
  árboles y rocas como columnas cilíndricas. El mago no atraviesa nada, pero sí sube
  escalones y terrazas de hasta 1,35 u; se rehace con `npm run mapa:solido`.
- `meta.json` incluye las 48 apariciones, la tormenta y el minimapa (`minimapa.png`).

Esa carpeta no la genera el horneado normal: son archivos ya hechos. El juego dibuja los
lugares con sus materiales (piedra, follaje, cristales y ventanas), oculta la vegetación a
más de 950 m de la cámara y simplifica las mallas grandes para que quepa en 13 MB. No se
portan el agua, el cielo, la hierba, las llamas animadas ni los efectos del documento
original: el juego pone su propio agua, cielo y tormenta.

Cada mapa deja en `assets/maps/<id>/` la rejilla de alturas y biomas (`terreno.bin`), si
  trae color exacto (`colores.bin`), las estructuras (`estructuras.bin` y `.json`, opcional), las
colisiones (`circulos.bin`, opcional), los pisos (`pisos.bin` y `.json`, opcional), las
apariciones (`meta.json`) y el minimapa
(`minimapa.png`). La tormenta, los puntos de aparición y la densidad de botín se escalan
solos con el tamaño del mapa, y el minimapa del HUD se dibuja a esa misma escala.

---

## 🧙 Personalización

En el **Taller arcano** puedes cambiar en tiempo real:

- Dos estilos de personaje: **Mago** y **Hechicera**. La Hechicera añade una silueta
  propia, una melena larga que cae hasta los hombros y una cara con mandíbula afinada,
  cejas suavizadas, labios y rubor, reutilizando el mismo esqueleto y las mismas
  animaciones; es puramente
  cosmética y no cambia estadísticas. Los aspectos guardados sin estilo se cargan como Mago.
- Doce sombreros: archimago, caminante, casco de cuero, capucha de cuero con vuelta de pelo,
  capucha de paño, diadema rúnica, corona, casco vikingo, aro de laurel, sombrero de copa,
  casco de cuero con orejeras y capucha de piel.
  Comparten fieltro, cuero curtido, cinta, hebilla y pespuntes; cambia la silueta, no el estilo,
  y todos envuelven el cráneo hasta la frente.
- Nueve bastones (madera, cristal, fuego, hielo, raíces, oscuro, espiral, media luna y sol).
  Comparten contera de latón, asta de madera veteada, puño envuelto en cuero y un engarce de
  joyería; encima, una gema saturada con su halo. Cambia la pieza que la sostiene (engarce de
  latón, brasero con llamas de perfil de gota, ramillete de esquirlas, nido de raíces, anillo
  de hierro, asta tallada en espiral, media luna de latón o disco solar), no la gramática.
- Doce colores de túnica, diez de sombrero y ocho de bastón, además de detalles mágicos,
  cabello y piel. La túnica tiñe la ropa del modelo, el pelo tiñe el cabello completo
  (flequillo, patillas y nuca) y la piel tiñe cara, cuello, orejas y manos. Las tres zonas
  usan un atlas neutro para que el color elegido se note de verdad.
- Nombre del mago y botón de apariencia aleatoria.

La apariencia y el nombre se guardan en `localStorage` y se aplican en las siguientes partidas.
Es puramente cosmética: no cambia estadísticas.

---

## 🛠️ Consola del Archimago (panel de administrador)

Pulsa **Ñ** durante el juego (o en los menús) para abrir el panel. La tecla se puede cambiar
con el botón de la cabecera; la elección se guarda en `localStorage`. Mientras escribes en un
campo de texto, la Ñ se escribe con normalidad y no abre ni cierra el panel. El panel se arrastra
desde la cabecera, se redimensiona desde la esquina inferior derecha y se minimiza con **–**.

| Pestaña | Qué controla de verdad |
| --- | --- |
| **Personaje** | Velocidad, carrera, aceleración/frenado, giro, lateral/atrás, control aéreo, salto (`altura`, `duración`, `gravedad` derivada, caída y techo), escala global y por ejes, cabeza, torso, brazos, piernas, bastón y gorro. |
| **Animaciones** | Velocidad global y por clip (idle/walk/run/cast), transiciones, balanceo de brazos, torso, cabeza, túnica (a través de caderas/columna) y accesorios; reproductor con selección de clip, pausa, reinicio, fotograma a fotograma y línea de tiempo. |
| **Magia** | Potencia, recarga, alcance, duración, tamaño y velocidad de proyectil, coste y regeneración de maná y densidad de partículas. Son valores autoritativos del servidor. |
| **Cámara** | Distancia, altura, inclinación, FOV, sensibilidad del encuadre, seguimiento, suavidad, límites y evitación de suelo/props. |
| **Físicas** | Gravedad derivada, fuerza de salto, masa (resistencia al empuje), fricción, radio y altura de cápsula, anclaje al suelo, físicas activas y visualización de colisiones. |
| **Apariencia** | Túnica, gorro, bastón, detalles (cinturón/botas comparten material), piel, pelo y magia; material del GLB, emisión, brillo mágico, visibilidad de gorro/bastón/sombra y variantes de paleta. |
| **Debug** | Esqueleto, ejes de huesos, orientación, cápsula y colisionadores de props, velocidad, coordenadas, estado de animación, FPS, llamadas de dibujo y triángulos; congelar movimiento, desactivar físicas/suelo, teletransportar y restablecer posición. |
| **Presets** | Normal, Lento y pesado, Rápido y ágil, Mago flotante y Modo pruebas; perfiles propios, guardar/cargar, exportar/importar JSON y restablecer todo. |

Cada fila tiene su botón **↺** para volver al valor original; el pie tiene **Guardar**,
**Cargar**, **Exportar**, **Importar** y **Restablecer todo**. Los valores se validan contra
los mínimos y máximos del esquema: al importar un JSON se recortan los números fuera de rango
y se descartan colores o selectores inválidos, avisando de cuántos se ignoraron.

**Servidor autoritativo.** En desarrollo (`npm run dev`) el servidor acepta `adminTune` y
`adminTeleport` para el mago que los envía, de modo que velocidad, salto, radio de colisión,
daño, recargas, maná y teletransporte no producen tirones. En producción esos mensajes se
ignoran salvo que se arranque con `ADMIN_TOOLS=1`; el panel muestra **«Solo cliente»** y avisa
de que el servidor puede corregir la predicción. La herramienta no modifica archivos del
proyecto ni el GLB: todo vive en memoria y, si se guarda, en `localStorage`.

**Límites reales del proyecto:** el rig no tiene huesos de tela independientes (la intensidad
de túnica actúa sobre caderas/columna/brazos); no existe carga de hechizos ni casteo mantenido;
la altura de cápsula solo se usa para la visualización porque el juego resuelve colisiones en
2D; la apariencia del panel se aplica al mago local (el servidor sigue usando el aspecto
guardado en el taller); y el salto no esquiva proyectiles, que se resuelven en el plano XZ.

---

## 🦴 Modelo, esqueleto y animaciones

El mago que se ve en el juego es `public/models/mago.glb`: una malla de ~41 000 triángulos
con 27 huesos, pesos de piel calculados y ocho animaciones. Se genera con dos herramientas
desde el modelo original:

```bash
# 1. Suelda, reduce la malla y recomprime las texturas (necesita assets-source/model.glb)
npm run rig:optimize
# 2. Crea esqueleto, pesos, regiones teñibles y clips → public/models/mago.glb
npm run rig
```

`assets-source/mago-optimizado.glb` es la copia de trabajo que consume el segundo paso; se
puede ejecutar solo `npm run rig` para regenerar el modelo final.

**Esqueleto** (`tools/rig-wizard.mjs`): `Root → Hips → Spine → Chest → Neck → Head`, brazos
(`Shoulder → UpperArm → Forearm → Hand → Fingers`) y piernas (`UpperLeg → LowerLeg → Foot →
Toe`). Los pesos se calculan con una caída gaussiana respecto al segmento de cada hueso, con
un separador lateral en las piernas para que una pierna no arrastre a la otra al dar zancadas.
El hueso `Fingers` de cada mano recibe los vértices que pasan de la muñeca y cierra el puño
alrededor del bastón; sin él las manos quedaban siempre abiertas.

**Animaciones**: `idle` (respiración, reparto de peso y la mano libre relajada junto a la cadera, con la palma hacia el muslo), `walk`
(marcha de 1,4 s con el bastón estable y la mano libre tejiendo), `run` (carrera inclinada con
vuelo), `start`/`stop` (entrada y frenada que empalman con el contacto del ciclo), `cast`
(el torso se enrosca, el bastón sube como foco y la palma empuja dando un paso), `hit` y
`death`. Se escriben como poses por hueso, se interpolan con Hermite y se hornean a 60 fps,
sin capturas externas. Todos los armónicos del `idle` cierran en una vuelta entera para que
el bucle no tenga saltos en la costura.

Encima del mixer se suman gestos calculados en tiempo real: al andar el mago se yergue, la
cadera baja en cada apoyo y los hombros contradicen el giro de la cadera; al saltar recoge las
piernas en la subida, las abre en la caída y se flexiona al aterrizar según la velocidad del
golpe. La fase del paso sale del propio clip, así que el sonido de la pisada suena justo
cuando el pie toca el suelo y se acelera al correr.

El horneado mide la planta de las botas en cada fotograma y ajusta `Root` en vertical para
que el pie de apoyo quede sobre el suelo: evita hundimientos y deja que la altura de la
cadera la dicte la pierna que carga. En `death` el ajuste se hace sobre todo el cuerpo.
`npm run rig:audit` comprueba alineación del GLB, pesos, contacto de pies, coherencia de
ciclos y desplazamiento implícito de cada clip.

**Teñido**: la malla se divide en cuatro primitivas —`Tunica`, `Piel`, `Pelo` y `Detalle`—
para que el taller pueda recolorear la ropa, la piel y el pelo sin tocar el pantalón ni las
botas. La tela se separa por el color pintado en el atlas (crema para la túnica, marrón para
el pantalón y las botas), no por altura: el corte anterior partía el pantalón por la cadera
y teñía su mitad superior. Las manos se detectan por componente (la palma queda dominada por
el antebrazo) y se asignan a `Piel`, no a la túnica. El puño de la manga se remata y ciñe en
la muñeca, porque el vuelo sobrante tapaba la palma al doblar la muñeca y la mano parecía
teñida de túnica. En la cabeza el reparto piel/pelo lo decide el color
pintado en el atlas —melocotón para piel, castaño y brillos fríos para pelo— votado en las
esquinas de cada triángulo, con una caja de protección para ojos, nariz y boca. Así el
flequillo y las patillas cambian con el pelo y el cuello se queda en piel. `Tunica`, `Piel`
y `Pelo` comparten una copia neutra del atlas: conserva el detalle y comprime el sombreado
horneado para que el color elegido mande; `Detalle` mantiene el atlas original. En el
cliente cada mago clona materiales y geometría de esqueleto con `SkeletonUtils.clone`.

**En el juego** (`src/three/wizard.js`): el gorro se cuelga del hueso `Head` y el bastón del
hueso `Hand_L`. La empuñadura se calcula una sola vez respecto a la pose de reposo, de modo
que el bastón se mueve con la muñeca (agarre real) con un dejarse mecer mínimo. Un
`AnimationMixer` hace fundidos entre clips según el estado (parado, andando, corriendo,
lanzando, recibiendo daño o muerto) y el paso de `walk` a `run` conserva la fase para que el
pie que apoya no salte de sitio.

Los **gorros** se generan con la misma familia de materiales: fieltro teñible con trama y
desgaste procedurales, cuero curtido con grano, cinta oscura, forro de tela, latón
envejecido, pelo y pespuntes. El borde apoya en la frente y la copa sube 0,35 para cubrir
la coronilla. Cada pieza se modela por revolución o por anillos y se retoca con pliegues
(`addFolds`) y hundimientos (`dentGeometry`); un sombreado horneado en los vértices oscurece
el interior de las alas y los dobladillos. Las piezas se fusionan por material
(`mergeGeometries`), así que un sombrero con ala, copa, cinta, hebilla y costuras sigue
siendo un puñado de mallas.

---

## 🧠 Arquitectura

El recorrido completo —procesos, protocolo, tick, predicción, mundo compartido, render, modelo y
pruebas— está en **[ARQUITECTURA.md](ARQUITECTURA.md)**. Aquí va el resumen y el mapa de archivos.

```
index.html               estructura de menús y HUD
src/style.css            estilos
src/main.js              unión de red, entrada, partida y bucle de render
src/ui.js                pantallas, personalización, sala, colección y ajustes
src/hud.js               barras, poderes, minimapa, avisos y nombres flotantes
src/net.js               cliente WebSocket
src/audio.js             música y efectos procedurales (WebAudio)
src/preview.js           escaparate 3D del mago en los menús
src/admin/config.js      esquema, límites, perfiles y validación del panel
src/admin/panel.js       interfaz, pestañas, presets e import/export
src/admin/admin.css      estética del panel y overlay de depuración
src/three/wizard.js      mago animado (GLB) y cosméticos colgados de los huesos
src/three/world.js       terreno, agua, vegetación, estructuras, botín y tormenta
src/three/effects.js     partículas, proyectiles y zonas de hechizo
src/three/gameview.js    cámara, predicción, instancias y render de partida
server/index.js          HTTP + Vite (desarrollo) o dist/ (producción) + WebSocket
server/game.js           sala, partida autoritativa, hechizos, tormenta y protocolo
server/bots.js           IA de los magos controlados por el servidor
server/history.js        historial de partidas en un disco Archil (persistente)
scripts/archil-history.mjs  CLI para consultar ese historial (`npm run history`)
shared/constants.js      elementos, combinaciones, rarezas y cosméticos
shared/worldgen.js       generación determinista del mapa (cliente y servidor)
shared/movement.js       colisión y movimiento compartidos
tools/optimize-wizard.mjs  reduce y recomprime el modelo original
tools/rig-wizard.mjs       esqueleto, pesos, regiones y animaciones del mago
tools/audit-wizard.mjs     diagnóstico del GLB (pesos, suelo, ciclos y velocidad)
assets-source/             modelo intermedio del mago (fuera de dist/)
```

La generación del mundo y las colisiones viven en `shared/`, por lo que cliente y servidor
calculan exactamente el mismo terreno. El cliente predice su propio movimiento y se reconcilia
con las instantáneas del servidor; el servidor valida distancias, recargas, maná, daño y
recogidas. Los bots se identifican como IA en la lista de jugadores.

El movimiento es físico y compartido (`shared/movement.js` → `stepMotion`): el mago acelera y
frena con inercia (64 u/s de tope, 150 u/s² al arrancar y 130 al frenar), pierde velocidad
cuesta arriba y la gana cuesta abajo, arrastra en el agua y salta con gravedad real. Servidor y
cliente ejecutan la misma función, así que la predicción coincide con la posición autoritativa.

### Reglas de sala

El creador de la sala (el primer mago que entra) decide tres cosas antes de empezar y el
servidor las aplica a todos:

- **Magos IA (0–14):** cuántos bots rellenan las plazas libres. Con `0` no entra ninguno, así
  que dos amigos pueden jugar un duelo limpio; con `14` (por defecto) la partida se completa
  sola hasta quince magos.
- **Vida inicial (50, 75, 100, 150 o 200):** la vida máxima de cada mago, bots incluidos.
- **Tormenta (tranquila, normal o rápida):** multiplica los tiempos de espera y cierre de la
  tormenta y ajusta su daño. El ritmo base ya es pausado: la primera fase tarda un minuto en
  cerrarse.

Las reglas se proponen al entrar, las adopta la sala al crearse y solo el anfitrión puede
cambiarlas mientras se está en el lobby (`rules`). Al empezar una partida quedan congeladas, y
el servidor valida cada valor: fuera de rango o desconocido se ignora, no se aplica.

La **sala pública** se reparte sola: MAIN acoge a quince magos y, cuando se llena, quien llega
después entra en MAIN2, MAIN3… sin escribir ningún código. Un enlace compartido sirve para
mucha gente a la vez; los grupos que quieran jugar juntos usan un código propio.

### Protocolo (resumen)

- Cliente → servidor: `join` (con `room`, `token` de sesión y `rules`), `look`, `rules`, `start`,
  `input`, `select`, `jump`, `cast`, `combo`, `adminTune` y `adminTeleport` (los dos últimos solo
  si el servidor habilita la consola).
- Servidor → cliente: `welcome` (incluye `admin`), `lobby`, `start`, `snap`, `end`, `error`,
  `admin` (confirmación de tuning) y `adminTeleport` (resultado del salto).
- Las instantáneas incluyen jugadores, proyectiles, zonas persistentes, tormenta, vida máxima
  (`mh`), altura de salto (`j`) y eventos visuales. El servidor no envía apariencias en cada
  tick: solo al empezar la partida.

---

## ✅ Pruebas

Con un servidor de pruebas en el puerto 8081:

```bash
PORT=8081 node server/index.js --prod
npm run test:match     # conexión, inicio, movimiento, botín, hechizo y combinación
npm run test:end       # partida completa hasta el ganador y reinicio de sala (varios minutos)
```

Salas y reconexión se prueban con un plazo de gracia corto para no esperar los 40 s reales:

```bash
PORT=8081 RECONNECT_GRACE=3 node server/index.js
URL=ws://localhost:8081/ws npm run test:rooms
```

El blindaje del servidor (conexiones por IP, ritmo de mensajes y tope de salas) se prueba con
topes diminutos, para poder alcanzarlos:

```bash
PORT=8083 MAX_CONNECTIONS_PER_IP=3 MAX_ROOMS=2 MAX_MESSAGES_PER_SECOND=10 \
  MAX_MESSAGE_BURST=12 MAX_MESSAGE_STRIKES=80 node server/index.js --prod
URL=ws://localhost:8083/ws MAX_CONNECTIONS_PER_IP=3 MAX_ROOMS=2 \
  MAX_MESSAGES_PER_SECOND=10 MAX_MESSAGE_BURST=12 MAX_MESSAGE_STRIKES=80 npm run test:limits
```

Y una URL ya publicada se verifica entera con un comando:

```bash
npm run verify:public -- https://tu-app.fly.dev
```

El grimario completo se prueba en desarrollo, porque usa el teletransporte de la consola:

```bash
PORT=8081 node server/index.js
npm run test:spells    # recoge un cristal de cada elemento y lanza sus 32 hechizos
```

`test:match` comprueba el movimiento autoritativo, la recogida de poderes, el gasto de maná,
la recarga, la creación de proyectiles y que una combinación genere su zona. `test:end` observa
una partida con bots hasta el final y verifica que la sala vuelve a estar disponible.
La reacción de la IA ante las zonas se puede comprobar sin servidor con `npm run test:bots`.

El modelo se regenera con `npm run rig`; `npm run rig:audit` imprime el diagnóstico del
esqueleto, los pesos y los clips. También se puede inspeccionar en
`http://localhost:8080/tools/rig-test.html` (poses de los clips y esqueleto; pulsa **S** para
ver u ocultar los huesos y añade `?tint` a la URL para colorear las regiones).

La compilación de producción se valida con `npm run build`.

---

## 🏆 Historial persistente (Archil)

Cada partida terminada se guarda en un **disco Archil** mediante la SDK de
TypeScript (`disk`), así que el historial sobrevive a los reinicios del servidor y a
cambiar de máquina. La integración vive en `server/history.js` y el servidor solo la
usa si hay clave configurada: sin ella el juego arranca y se juega exactamente igual.

Requisito: **Node.js 22.19 o superior** para la SDK (el resto del juego funciona con 20).

```bash
cp .env.example .env          # y pega tu clave en ARCHIL_API_KEY
npm run history               # últimas partidas guardadas en el disco
npm run history -- --json     # volcado completo en JSON
```

Variables (todas se leen de `.env` o del entorno): `ARCHIL_API_KEY` (obligatoria para
el historial), `ARCHIL_REGION` (`aws-us-east-1` por defecto) y `ARCHIL_DISK` (nombre
del disco, `elemental-royale` por defecto; se crea la primera vez).

`server/history.js` resuelve el disco por nombre con `listDisks` y lo crea si no
existe, y guarda hasta 100 partidas en `historial/partidas.json` dentro del disco con
`putObject`/`getObject`. Cada entrada registra semilla, magos, humanos, duración,
ganador, bajas y el podio. Al terminar una partida el servidor llama a
`recordMatchSafely`, que nunca interrumpe el final aunque Archil no responda.

---

## 🔧 Ajustes y rendimiento

- Menú **Ajustes**: volumen, silencio y calidad gráfica. La calidad ajusta la resolución de
  render y la densidad de la malla del terreno; el terreno nuevo se genera al empezar la
  siguiente partida.
- Los objetos del mundo usan `InstancedMesh`; las partículas viven en un único `Points` con
  pool reutilizado y límite de 760.
- El servidor limita el tamaño de los mensajes, valida entradas y aplica la regla de
  «sin entrada durante 0,7 s → el mago se detiene» para evitar clientes congelados que sigan
  corriendo.

## 📄 Recursos

El mago (malla y texturas) parte del modelo aportado por el proyecto y vive en
`public/models/mago.glb`; su modelo intermedio está en `assets-source/`. El resto del arte
—terreno, vegetación, agua, cielo, partículas, música y efectos— se genera por código con
Three.js, Canvas y WebAudio.
