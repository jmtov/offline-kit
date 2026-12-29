/**
 * El lado servidor del buzón, sin proveedor: cómo se lee la ruta y qué hace una casilla. La app lo
 * monta en su propio servidor (presets en `docs/referencia/buzon.md`).
 */
export {
  MAILBOX_MAX_SOCKETS,
  MAILBOX_MAX_TEXT,
  MAILBOX_TTL_MS,
  type MailboxEvent,
  type MailboxSlot,
  parseMailboxPath,
} from './protocol';
export {
  createMailboxRoom,
  type MailboxHost,
  type MailboxSocket,
  type MailboxStorage,
} from './room';
