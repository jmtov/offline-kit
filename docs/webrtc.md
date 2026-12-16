# Sync directo entre dispositivos (WebRTC con QR)

**Estado (15 dic 2026): diseño, sin código.** Decidido en [sync.md](sync.md#sin-servidor-decisión-del-15-dic-2026): que nadie tenga que crear una cuenta ni depender de un servidor. Este documento es el punto de partida para retomarlo.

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
1. **Protocolo puro** (`src/core/sync/peer/`): mensajes (`hello`, `digest`, `records`, `done`), `diffAgainst(digest, mine)`, validación de lo recibido (**entrada no confiable**: cada registro por `validate`, tamaño máximo, versión del protocolo). Se prueba con dos colecciones y un canal falso en memoria.
2. **Sesión** (`createPeerSync`): corre el protocolo sobre un canal (`send`/`onMessage`/`close`), con tiempos de espera y cancelación. Mismo canal falso.
3. **Conexión** (`RTCPeerConnection`): crear oferta, aceptar oferta y devolver respuesta, aceptar respuesta; esperar a que terminen de reunirse las direcciones (sin «trickle», porque no hay canal para mandarlas después); fijar la huella. Con una fábrica inyectable. **Bun no tiene WebRTC**: esto solo se prueba en navegadores.
4. **Emparejar** (QR): codificar la oferta y la respuesta en algo que quepa en un QR (SDP recortado + compresión con `CompressionStream` + base64url) y mostrarlo/leerlo.
5. **UI en salud**: Ajustes → «Sincronizar con otro dispositivo», con los dos papeles (quien ofrece y quien responde), el estado de la conexión y el resultado («Recibiste 3, enviaste 5»).

## Decisiones abiertas
- **El QR.** Hay que dibujarlo (una librería de QR o código propio) y leerlo. **Safari no tiene `BarcodeDetector`**, así que leer un QR dentro de la app necesita un decodificador en JS (p. ej. `jsQR`) y permiso de cámara. Alternativa que evita el lector en un lado: la oferta va en un **enlace** (`https://…/#/emparejar/<oferta>`); el otro dispositivo lo abre con la cámara del sistema o lo recibe por AirDrop/Mensajes, y la respuesta vuelve como texto o QR. Hay que decidir el flujo mínimo: ¿un solo QR más un código corto? ¿copiar y pegar?
- **Tamaño.** Una oferta sin «trickle» con las direcciones locales pesa ~1–2 KB comprimida. Un QR de esa densidad se lee mal en una pantalla pequeña; ver si se recorta (solo direcciones IPv4 locales, sin codecs de audio y video) o si va en varios cuadros.
- **Red local en iOS.** Safari oculta las IP locales detrás de nombres `.local` (mDNS). Probar con dispositivos reales si conecta en la misma WiFi y si pide el permiso de «Red local».
- **STUN.** ¿Se activa uno público (reveló la IP a un tercero, sin datos) para redes distintas, y se deja alojar uno propio en casita? Por omisión, apagado.
- **Emparejado recordado.** ¿Se guarda la huella para reconectar sin QR? Sin servidor de señalización, igual hace falta intercambiar la oferta cada vez: guardar solo ahorraría la verificación.
- **Qué se sincroniza.** Hoy una colección (`entries`); el protocolo manda el nombre de cada una.

## Riesgos
- **Reloj:** gana el `updatedAt` más reciente; un dispositivo con la hora mal puede pisar lo bueno. Es el riesgo de siempre del último-gana y aquí no hay servidor que lo acote.
- **Datos viejos que reaparecen:** una lápida solo viaja si el resumen la incluye (ya incluye las lápidas).
- **Basura:** un dispositivo con un bug puede propagar registros malos. Lo mitigan `validate` en cada recibo y el respaldo en archivo.
- Lo que se vea en dispositivos reales (iPhone, Mac, redes) se declara «sin probar» hasta que Enrique lo vea.
