/**
 * Colecciones que viven primero en el equipo, para datos que son de la persona: se escribe local siempre,
 * funciona sin red y, si hay un remoto (servidor, archivo, nube), los cambios viajan por él.
 * No sabe de hábitos ni de síntomas: la app dice qué guarda, cómo valida y adónde envía.
 */
export {
  applyBackup,
  type BackupFile,
  buildBackup,
  type ImportError,
  type ImportErrorCode,
  type ImportPreview,
  type ImportSpec,
  type InvalidRecord,
  type ParsedBackup,
  type ParseResult,
  parseBackup,
  previewBackup,
  serializeBackup,
} from './backup';
export { createBackupLog, daysSince } from './backupLog';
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
export { type SaveEnvironment, type SaveResult, saveFile } from './saveFile';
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
