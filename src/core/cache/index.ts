/**
 * Copias locales de lo que el servidor devuelve, para leerlo sin red.
 * No es `sync`: no envía nada ni resuelve conflictos; solo guarda y devuelve lo último leído.
 */
export { createIndexedDbSnapshotStore } from './indexeddb';
export { createMemorySnapshotStore } from './memory';
export { type ReadThroughOptions, readThrough, scopedKey } from './readThrough';
export type { Snapshot, SnapshotStore, SnapshotStoreOptions } from './types';
