/**
 * Cola de escrituras para trabajar sin red: guarda operaciones, las envía en orden cuando se puede
 * y deja a la vista las que el servidor rechazó o con las que hubo conflicto.
 * No sabe de tareas ni de comentarios: la app dice qué envía y cómo interpreta los errores.
 */
export { createIndexedDbOutboxStore } from './indexeddb';
export { createMemoryOutboxStore } from './memory';
export { createOutbox } from './outbox';
export type {
  EnqueueInput,
  Outbox,
  OutboxEntry,
  OutboxOptions,
  OutboxStatus,
  OutboxStore,
  Verdict,
} from './types';
