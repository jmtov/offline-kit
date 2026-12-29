# `secure`: datos compartidos entre equipos sin cuentas

`@enrique/offline-kit/secure`. Sin revisión de seguridad independiente.

| Pieza | Qué hace |
|---|---|
| `createSigner` | par ECDSA P-256; la privada de un dispositivo no se puede extraer |
| `createEvent`, `verifyLog` | cambios inmutables y firmados; el id sale del contenido |
| `deriveKey`, `encryptText` | AES-GCM con claves derivadas (HKDF) de un secreto compartido |
| `createSealedStore` | envuelve un `SyncStore` y cifra antes de guardar |
| `createKeyStore` | claves en IndexedDB |
| `sealWithPassword` | para archivos que salen del equipo (PBKDF2, 600 000 vueltas) |

- Un **espacio** se identifica por la huella de su clave raíz. **Solo la raíz** da altas y bajas de dispositivos, y una baja es definitiva. La app guarda la privada de la raíz sellada (`sealWithPassword`), no suelta.
- El autor de un cambio sale de `verifyLog(...).authors` (el usuario del dispositivo que firmó), no de lo que diga su contenido.
- La app valida la forma de cada `payload`: `verifyLog` solo garantiza quién lo firmó.
- Lo que llega de fuera se pasa por `verifyLog` **antes** de incorporarlo: `merge` reemplaza por `updatedAt`.
- Sin PIN, el secreto queda en el mismo equipo que los datos: el cifrado local protege muy poco.
- La hora la pone quien firma: tras quitar un dispositivo hay que cambiar el secreto del espacio.
