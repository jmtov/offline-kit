# Llevar mis datos a otro dispositivo

Qué es cada pieza, para qué sirve y cómo se conectan. El diseño y la historia de la parte WebRTC: [webrtc.md](../historia/webrtc.md). El sync con un servidor (`Remote`): [sync.md](../referencia/sync.md). Cuándo usar `sync`, `cache` u `outbox`: [qué usar](../../README.md).

**La app guarda los datos, decide qué es válido y coordina.** Las demás piezas se pueden cambiar.

## Tres formas
| Forma | Cuándo | Cómo |
|---|---|---|
| Archivo | De vez en cuando, o como respaldo | [Datos en mi dispositivo](datos-en-mi-dispositivo.md#respaldo-en-archivo) |
| Servidor | Ya tienes un backend con cuentas | `Remote` en [sync](../referencia/sync.md) |
| Directo | Sin cuentas, entre tus dispositivos | Esta guía |

## Las piezas

| Pieza | Para qué sirve | Qué ve | Guarda registros | Estado (16 dic 2026) |
|---|---|---|---|---|
| **Dispositivo** | Guarda su copia y sincroniza. Funciona solo, sin nada más | Todo | Sí | Hecho |
| **Código de emparejado** | Presenta a dos dispositivos la primera vez; lo lleva una persona | La descripción de la conexión | No | Hecho |
| **Canal directo** (WebRTC) | Pasa los registros de un dispositivo a otro, cifrados | Solo los dos extremos | No | Hecho |
| **Buzón** (señalización) | Deja que dos emparejados se reencuentren sin códigos | Texto cifrado, IP, horas | No (90 s, datos de conexión) | Hecho; dirección configurable |
| **STUN** | Le dice a cada uno con qué dirección lo ven desde fuera | La IP | No | Configurable; sin probar con un servidor real |
| **TURN** | Reenvía en vivo cuando la red no deja pasar directo | Tráfico cifrado, IP, volumen | No | Configurable; sin probar con un servidor real |
| **Nodo** (dispositivo sin pantalla) | Sincroniza aunque los demás no coincidan abiertos; copia extra | Todo, es un dispositivo | Sí | Probado con un prototipo en la Mac; falta el módulo |
| **Servidor de sync** (`Remote`) | La alternativa clásica: cursor contra un servidor con cuentas | Todo | Sí | Hecho (en salud, «casita») |

«Relay» se usa para dos cosas: **TURN** reenvía en el momento y exige a los dos abiertos; un **nodo** guarda y permite coincidir en horas distintas.

## Cómo se conectan

### 1. Un solo dispositivo
Guarda en local (IndexedDB). No habla con nadie.

### 2. Emparejar (una vez)
```mermaid
sequenceDiagram
  participant A as Dispositivo A
  participant P as Persona
  participant B as Dispositivo B
  A->>P: código de oferta
  P->>B: pega
  B->>P: código de respuesta
  P->>A: pega
  A-->>B: canal directo abierto
  Note over A,B: acuerdan un secreto y un papel (quién ofrece) y los guardan
  A-->>B: resumen {id: updatedAt} y lo que le falta a cada uno
```
No hace falta buzón.

### 3. Abrir las apps (ya emparejados)
La dirección de cada dispositivo cambia en cada apertura y el navegador no puede buscar en la red: hace falta el buzón, aunque estén en la misma casa.

```mermaid
sequenceDiagram
  participant A as A (ofrece)
  participant M as Buzón
  participant B as B (responde)
  A->>M: PUT oferta (cifrada)
  B->>M: GET oferta
  B->>M: PUT respuesta (cifrada)
  A->>M: GET respuesta
  A-->>B: canal directo
  Note over A,B: una ronda completa y después cada cambio pasa solo
```
Mientras no conecta, se mira el buzón cada 3 s y la oferta se rehace cada 60 s. Conectados, un latido cada 5 s: sin señales en tres, se da por caído y se vuelve a buscar.

### 4. No hay enlace directo

| Causa | Pieza | ¿Se empareja? |
|---|---|---|
| Los dos abiertos, la red no los deja verse | TURN (con STUN) | No, se configura |
| El otro está cerrado | Nodo | Sí, como cualquier dispositivo |

### 5. Con un nodo
```mermaid
flowchart LR
  A[Dispositivo A] <--> N[Nodo, siempre abierto]
  N <--> B[Dispositivo B]
  A <-. si coinciden abiertos .-> B
```
Cada uno empareja con el nodo (paso 2) y después lo encuentra por el buzón (paso 3). Lo que llega de uno pasa a los demás, también más tarde, porque queda guardado. Dos dispositivos que no estén emparejados entre sí solo se ven a través de un tercero.

## Qué pone el kit y qué pone la app
Todo lo del kit se importa de `@enrique/offline-kit/peer`.

| El kit | La app |
|---|---|
| Protocolo, sesión y conexión viva | Qué colecciones se sincronizan y `validate` |
| Emparejado, secreto y cifrado del buzón; el código corto (`writeMeetingCode`) y el nombre del dispositivo | El prefijo del código |
| La lista de emparejados (`createPeerStore`, de `solid/peer`; al cerrar la página se despide y al recuperarla vuelve a buscar) y cómo se guarda (`createPairingStorage`) | Las claves de guardado |
| Reconexión (`reconnectPeer`), cliente del buzón (`createHttpMailbox`) y quien mantiene viva la conexión (`keepPeer`; `onSync` y `run` entregan lo que dio cada ronda) | La dirección del buzón, o uno propio (`Mailbox`: `put`/`get`) |
| Los pasos de emparejar (`createPairingFlow`, de `solid/pairing`) | El nombre que ve la persona |
| Implementación de WebRTC inyectable (`factory`) | La pantalla |

## Direcciones propias

En salud: Ajustes → Conexiones avanzadas. **Reconexión automática** es el buzón, **Detección de red** STUN y **Retransmisión** TURN.

Cualquiera puede usar su buzón, su STUN o su TURN. El nodo no se configura: se empareja.

| Pieza | Cómo lo pasa la app al kit | ¿Llega al otro? |
|---|---|---|
| Buzón | `createHttpMailbox(url)`; al emparejar, `agreePairing(canal, { role, mailbox })` | Sí: los dos quedan con el mismo (manda el de quien ofrece) |
| STUN y TURN | `iceServers: [{ urls, username?, credential? }]` en las opciones de conexión | No: cada uno el suyo |

- La app guarda el `mailbox` acordado **con cada emparejado**: cambiar el ajuste no mueve los ya emparejados.
- **HTTPS y CORS:** la app es una web; un buzón ajeno necesita certificado válido y permitir el origen de la app.
- **Confianza:** un buzón ajeno no puede leer ni suplantar; como mucho, deja de funcionar. TURN solo ve tráfico cifrado.

## Buzón propio
Presets y protocolo: [buzón](../referencia/buzon.md).

## Límites conocidos
- Los dos extremos de un canal deben estar abiertos a la vez; Safari no sincroniza en segundo plano.
- Gana el `updatedAt` más reciente: un reloj mal puesto puede pisar cambios buenos.
- Alguien con acceso al buzón puede llenarlo y bloquear reconexiones.
- El nodo desde Docker o desde otra red está sin probar.
