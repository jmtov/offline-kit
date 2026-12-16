# Sync directo entre dispositivos (WebRTC con QR)

**Estado (16 dic 2026): hecho, con emparejado recordado y varios dispositivos.** En `offline-kit`: protocolo, sesión, conexión, emparejado, conexión viva y reconexión por buzón. La UI y el buzón, en salud. Probado a mano en iPhone y Mac: el sync, la conexión viva y la reconexión; **sin probar a mano:** tres dispositivos. Decidido en [sync.md](../referencia/sync.md#sin-servidor-decisión-del-15-dic-2026): que nadie tenga que crear una cuenta ni depender de un servidor.

Qué es cada pieza y cómo se conectan: [entre-dispositivos.md](../casos/entre-dispositivos.md).

## Qué se quiere
Que el celular y la compu de una persona se pongan al día entre sí, **sin servidor, sin cuenta y sin nube**. Los dos dispositivos tienen que estar abiertos a la vez (Safari no corre en segundo plano). Es un «Sincronizar con otro dispositivo» que se hace de vez en cuando; el archivo (exportar/importar) sigue siendo el respaldo y la opción asíncrona.

## Cómo funciona WebRTC aquí
- Se abre un canal de datos directo (`RTCDataChannel`), cifrado por DTLS.
- Para abrirlo, los dos dispositivos intercambian una **oferta** y una **respuesta** (SDP con las direcciones y la huella del certificado). Sin servidor, ese intercambio es el QR (o un enlace o un código).
- **La huella del certificado viaja en el QR**: el otro dispositivo solo es válido si presenta esa huella. Quien no vio el QR no se puede colar. Es la autenticación; no hace falta contraseña.
- Misma red WiFi: suele conectar con las direcciones locales. Redes distintas: hace falta un STUN (servidor público, sin estado, que solo ve la IP) y, a veces, un TURN (un relay: ya sería un servidor). Se empieza solo con la misma red.

## Qué se intercambia: resumen y diferencias (sin cursor)
Con la colección actual no hace falta tocar nada: se usa `all()` y `merge()`.
1. Cada lado manda un **resumen**: `{ id: updatedAt }` de todos sus registros, lápidas incluidas (unos 50 bytes por registro: 2 000 registros son ~100 KB).
2. Cada lado calcula qué tiene el otro más viejo o no tiene y **manda esos registros completos**.
3. Cada lado hace `merge(registros)`: gana el más reciente, y lo incorporado queda pendiente (viaja también a un remoto, si lo hay).
4. Cada lado avisa «listo» con cuántos recibió.

Por qué un resumen y no un cursor: un cursor por dispositivo (última fecha enviada) pierde registros cuando uno llega de un tercer dispositivo con `updatedAt` viejo. El resumen es idempotente (repetirlo no hace daño) y con pocos miles de registros es barato.

## Piezas (de dentro hacia afuera, cada una con sus pruebas)
1. **Protocolo puro — hecho** (`src/core/sync/peer/`, exportado desde `@enrique/offline-kit/sync`): `digestOf`, `diffAgainst`, `encodeMessage`/`parseMessage`, `helloOf`/`checkHello`. El resumen viaja como pares `[id, updatedAt]` y se lee a un `Map` (un id `__proto__` no toca nada). Un registro inválido se tira y se cuenta; un mensaje mal formado se rechaza entero. Mensajes (`hello`, `digest`, `records`, `done`), `diffAgainst(digest, mine)`, validación de lo recibido (**entrada no confiable**: cada registro por `validate`, tamaño máximo, versión del protocolo). Se prueba con dos colecciones y un canal falso en memoria.
2. **Sesión — hecha** (`runPeerSync`, mismo paquete): los dos lados corren lo mismo sobre un `PeerChannel` (`send`/`onMessage`/`onClose`); no hay cliente y servidor. Resumen y registros van en trozos (`chunkChars`, 60 000 por omisión) con `last` para marcar el final. Tiempo de espera por inactividad (15 s), cancelación con `AbortSignal`, nunca lanza: devuelve `{ ok, received, invalid, sent, theirReceived }` o un error (`timeout`, `closed`, `cancelled`, `other-app`, `failed`…). No cierra el canal. **Contrato del canal:** lo que llega antes del primer `onMessage` se guarda y se entrega al registrarlo (el otro lado puede arrancar antes). Probada con un canal falso en memoria (`channel.testing.ts`). Límite conocido: si un lado falla, el otro no recibe aviso y espera su `timeout`.
3. **Conexión — hecha** (`createOfferer`/`createAnswerer`, `connection.ts`): crea la oferta o la respuesta con las direcciones ya reunidas (sin «trickle»; si no terminan en 6 s sigue con las que haya) y devuelve un `PeerLink` (`PeerChannel` + `close`). Fábrica de `RTCPeerConnection` inyectable (en pruebas, `rtc.testing.ts`). **Autenticación:** toda descripción recibida debe traer exactamente una huella `sha-256` (`sdpFingerprint`); el navegador exige que el otro lado presente ese certificado. Quien ofrece corre el tiempo (30 s) desde que acepta la respuesta; quien responde espera sin prisa (hay una persona de por medio) y arma el tiempo cuando la conexión pasa a `connecting`. Cierra la conexión en cualquier error. **Solo probada con un RTC falso:** lo real se vio a mano con el prototipo.
4. **Emparejado — hecho** (`encodePairing`/`decodePairing`, `createAnswerRelay`): el texto es `v1.<o|a>.<z|r>.<base64url>` (~650 caracteres, cabe en un QR). Se lee dentro de un enlace o un mensaje. Descompresión con tope (bomba de compresión), versión, huella. `pairingKind` dice si es oferta o respuesta sin descifrar. El relevo (`BroadcastChannel`) pasa un texto opaco entre pestañas del mismo navegador. **Solo `Pegar`/`Copiar` sirve en la PWA** (ver «Lo que mostró la PWA»).
5. **Conexión viva — hecha** (`startPeerLive`, `live.ts`): una ronda completa y después cada lado manda solo sus cambios como mensajes `records`. La app llama a `push()` tras cada cambio local; lo recibido no rebota (`known.ts` anota lo que el otro tiene). Un mensaje fuera de lugar o el cierre del canal terminan la conexión (`onEnd`).
6. **UI en salud — hecha**: Ajustes → «Dispositivos conectados»: agregar (asistente con los dos papeles), una fila por dispositivo con su estado, detalle y olvidar. Las conexiones son de la app, no de la hoja.

## Flujo de emparejado (decidido el 15 dic 2026)
**Simétrico:** cualquiera de los dos dispositivos (iPhone o Mac) puede ofrecer; el papel es de la sesión, no del dispositivo. Los dos tienen «Ofrecer» y «Responder».

**El enlace es el canal base; el QR es un extra.**
1. A: «Sincronizar» → la oferta ya está generada (se genera al abrir la pantalla, no al pulsar) → hoja de compartir del sistema (AirDrop, Mensajes, Portapapeles universal) o QR del enlace: `https://…/#/emparejar/<oferta>`.
2. B: abre el enlace (o escanea el QR con la cámara del sistema) → la app arranca como respondedor y genera la respuesta sin botón.
3. B: «Enviar respuesta» → hoja de compartir hacia A.
4. A: abre el enlace de respuesta → conecta y sincroniza solo.

Mínimo posible sin servidor: dos envíos, ida y vuelta (~4 toques).

- **Paso 4:** el enlace abre una pestaña nueva y la conexión de A vive en la original. La pestaña nueva le pasa la respuesta por `BroadcastChannel` y se cierra. Si A es la PWA instalada y el enlace abre Safari, son contextos distintos y no se comunican: respaldo «Pegar respuesta». **Sin probar en dispositivos reales.**
- **Sin lector de QR en la app:** Safari no tiene `BarcodeDetector`, y un decodificador JS (`jsQR`) costaría peso y permiso de cámara. La Mac no necesita escanear: recibe el enlace. Un QR en imagen (AirDrop, captura) lo lee Live Text del sistema, sin probar en la Mac. Si no alcanza, después: área para soltar la imagen con `jsQR` cargado con `import()`.

## Prototipo en dispositivos reales (15–16 dic 2026)
Página desechable en `salud.casita.test` (ya borrada), iPhone y Mac en la misma WiFi, sin STUN, sin «trickle»:
- **Conecta en los dos sentidos** (Mac ofrece / iPhone ofrece). Estado `connected`, canal `open`, mensajes de ida y vuelta.
- **Un solo candidato por lado:** `host udp <uuid>.local` (mDNS). Los dos navegadores lo resuelven; no hubo que activar STUN. No se vio permiso de «Red local» (no se anotó si apareció).
- **Tamaño:** el enlace de oferta o respuesta mide ~650 caracteres (JSON 648, comprimido+base64url ~603). Cabe en un QR cómodo (~1000–1500). Comprimir ahorra poco; ayuda frente al base64 sin comprimir (~864).
- **Abrir el enlace de oferta responde solo** (paso 2 del flujo), sin tocar nada.
- **Hoja de compartir** del iPhone funciona (`navigator.share`).
- **Sin probar:** el paso 4 automático por `BroadcastChannel` (en las pruebas se pegó a mano), la PWA instalada frente a Safari, el permiso de «Red local», redes distintas (STUN).
- **Lección de UI:** una pantalla con los dos papeles y botones como «Aceptar respuesta pegada» confundió a quien la usó. Con un asistente (un papel por pantalla, un paso a la vez, «Copiar»/«Compartir» y «Conectar» solo donde corresponde) conectó a la primera. La UI real sigue ese esquema; pegar es el respaldo, no el camino.

## Lo que mostró la PWA (16 dic 2026)
- **Segundo plano:** no se midió si iOS corta sin avisar; el latido lo cubre.
- **Pegar** (`navigator.clipboard.readText`) funciona en el iPhone. Es la acción principal.
- **Compartir** (`navigator.share`) abre Safari: no sirve para llegar a la PWA. Se quita del flujo.
- Un enlace nunca abre la PWA instalada; solo sirve entre pestañas de Safari.

## Emparejado recordado (v0.7.0)
Los dispositivos no pueden reconectar solos: pueden guardar quién es el otro, pero la dirección `.local`, el puerto y las credenciales cambian en cada apertura, y el navegador no escucha en un puerto fijo ni busca en la red. Alguien tiene que llevar los datos nuevos.

- La primera vez se empareja con códigos. Por el canal abierto cada lado manda una mitad al azar y los dos guardan el mismo secreto (`agreeSecret`) y un papel fijo: quién ofrece.
- Después, `reconnectPeer` deja la oferta y la respuesta en un **buzón** (`Mailbox`: `put`/`get`, lo pone la app), cifradas con AES-GCM bajo una casilla derivada del secreto (`seal.ts`). Cada respuesta lleva el id de su oferta.
- Sin login: no hay código que adivinar, el buzón no puede leer ni fabricar nada y los registros no pasan por él. El certificado no se guarda: la huella viaja dentro de la oferta cifrada.
- Requiere los dos abiertos a la vez y el buzón alcanzable; si no, quedan los códigos.
- **Latido** (`startPeerLive`, 5 s): un canal muerto no siempre avisa; sin nada del otro en tres latidos se da por caído y se vuelve a buscar.
- El saludo lleva un nombre opcional (`device` → `theirDevice`), no confiable: solo para mostrarlo.

En salud: buzón en `apps/server/src/mailbox/` (en memoria, 90 s, sin sesión, máximo 500 casillas). Límite conocido: alguien en la red puede llenarlo y bloquear reconexiones.

**Varios dispositivos:** un emparejado por par. Cada cambio, propio o recibido, se manda a los conectados, así que pasa a través de un tercero (también en otro momento, porque lo guarda). Dos que no estén emparejados entre sí no se ven sin él.

Descartado: buzón con código de 6 dígitos sin emparejado previo (ganancia moderada frente a copiar y pegar, y obligaba a verificar un número en los dos).

## Decisiones abiertas
- **Tamaño.** Una oferta sin «trickle» con las direcciones locales pesa ~1–2 KB comprimida. Un QR de esa densidad se lee mal en una pantalla pequeña; ver si se recorta (solo direcciones IPv4 locales, sin codecs de audio y video). El enlace no tiene ese problema; el QR sí.
- **STUN.** ¿Se activa uno público (reveló la IP a un tercero, sin datos) para redes distintas, y se deja alojar uno propio en casita? Por omisión, apagado.
- **Mensajes grandes.** Un `RTCDataChannel` limita el tamaño de un mensaje (~256 KB en Safari). Resuelto en la sesión con trozos; falta confirmar el límite real en dispositivos.

## Riesgos
- **Reloj:** gana el `updatedAt` más reciente; un dispositivo con la hora mal puede pisar lo bueno. Es el riesgo de siempre del último-gana y aquí no hay servidor que lo acote.
- **Datos viejos que reaparecen:** una lápida solo viaja si el resumen la incluye (ya incluye las lápidas).
- **Basura:** un dispositivo con un bug puede propagar registros malos. Lo mitigan `validate` en cada recibo y el respaldo en archivo.
- Lo que se vea en dispositivos reales (iPhone, Mac, redes) se declara «sin probar» hasta que Enrique lo vea.
