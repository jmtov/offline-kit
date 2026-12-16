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
export type { PeerChannel } from './peer/channel';
export {
  createAnswerer,
  createOfferer,
  wrapChannel,
} from './peer/connection';
export {
  type Answerer,
  type Offerer,
  PeerConnectionError,
  type PeerConnectionErrorCode,
  type PeerConnectionOptions,
  type PeerDescription,
  type PeerLink,
  type RtcChannelLike,
  type RtcPeerLike,
} from './peer/connection.types';
export { PEER_PROTOCOL_VERSION } from './peer/constants';
export { diffAgainst, digestOf } from './peer/digest';
export { checkDescription, sdpFingerprint } from './peer/fingerprint';
export {
  type PeerLive,
  type PeerLiveOptions,
  startPeerLive,
} from './peer/live';
export {
  checkHello,
  encodeMessage,
  helloOf,
  parseMessage,
} from './peer/message';
export {
  decodePairing,
  encodePairing,
  type PairingErrorCode,
  type PairingResult,
  pairingKind,
} from './peer/pairing';
export {
  type AnswerRelay,
  createAnswerRelay,
  type RelayChannelLike,
} from './peer/relay';
export {
  type Mailbox,
  type MailboxSlot,
  type Reconnection,
  type ReconnectOptions,
  type ReconnectProgress,
  reconnectPeer,
} from './peer/rendezvous';
export { agreeSecret, type PeerRole } from './peer/secret';
export { runPeerSync } from './peer/session';
export type {
  Digest,
  ParsedMessage,
  PeerCollection,
  PeerError,
  PeerErrorCode,
  PeerMessage,
  PeerParseResult,
  PeerResult,
  PeerSessionOptions,
  PeerSpec,
} from './peer/types';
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
