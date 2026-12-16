/**
 * Colecciones que viven primero en el equipo, para datos que son de la persona: se escribe local siempre,
 * funciona sin red y, si hay un remoto (servidor, archivo, nube), los cambios viajan por él.
 * No sabe de hábitos ni de síntomas: la app dice qué guarda, cómo valida y adónde envía.
 */
export { createCollection } from './collection';
export { createIndexedDbSyncStore, type RecordCodec } from './indexeddb';
export { createMemorySyncStore } from './memory';
export {
  applySync,
  compareIncoming,
  type Incoming,
  nextUpdatedAt,
  planMerge,
  recordStatus,
} from './merge';
export {
  syncOnTriggers,
  type TriggerEnvironment,
  type TriggerOptions,
} from './triggers';
export type {
  Collection,
  CollectionOptions,
  CollectionState,
  LocalRecord,
  MergeResult,
  RecordStatus,
  Remote,
  SyncCursor,
  SyncFailure,
  SyncRecord,
  SyncRequest,
  SyncResponse,
  SyncStatus,
  SyncStore,
} from './types';
