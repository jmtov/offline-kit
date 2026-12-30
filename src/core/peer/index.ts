/**
 * Sync directo entre dispositivos de una persona, sin servidor de datos: emparejado, canal WebRTC,
 * protocolo, conexión viva y reconexión por un buzón.
 */
export type { PeerChannel } from './channel';
export {
  createAnswerer,
  createOfferer,
  wrapChannel,
} from './connection';
export {
  type Answerer,
  type IceServer,
  type Offerer,
  PeerConnectionError,
  type PeerConnectionErrorCode,
  type PeerConnectionOptions,
  type PeerDescription,
  type PeerLink,
  type RtcChannelLike,
  type RtcPeerLike,
} from './connection.types';
export { PEER_PROTOCOL_VERSION } from './constants';
export {
  decodeDevice,
  describeThisDevice,
  encodeDevice,
  thisDeviceName,
} from './deviceName';
export { diffAgainst, digestOf } from './digest';
export { checkDescription, sdpFingerprint } from './fingerprint';
export {
  type KeepPeerOptions,
  type KeptPeer,
  type KeptStatus,
  keepPeer,
} from './keep';
export {
  type PeerLive,
  type PeerLiveOptions,
  startPeerLive,
} from './live';
export { createHttpMailbox } from './mailbox';
export {
  type MeetingCode,
  newMeetingSecret,
  readMeetingCode,
  writeMeetingCode,
} from './meetingCode';
export {
  checkHello,
  encodeMessage,
  helloOf,
  parseMessage,
} from './message';
export {
  decodePairing,
  encodePairing,
  type PairingErrorCode,
  type PairingResult,
  pairingKind,
} from './pairing';
export {
  createPairingStorage,
  installationId,
  type Pairing,
  type PairingStorage,
  parsePairings,
  type StorageKeys,
} from './pairings';
export {
  type AnswerRelay,
  createAnswerRelay,
  type RelayChannelLike,
} from './relay';
export {
  type Mailbox,
  type MailboxEvent,
  type MailboxSlot,
  type MailboxWatch,
  type Reconnection,
  type ReconnectOptions,
  type ReconnectProgress,
  reconnectPeer,
} from './rendezvous';
export {
  agreePairing,
  agreeSecret,
  mailboxAddress,
  type PairingAgreement,
  type PeerRole,
} from './secret';
export { runPeerSync } from './session';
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
} from './types';
