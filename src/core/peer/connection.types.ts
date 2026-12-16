import type { PeerChannel } from './channel';

/** Lo que se intercambia para abrir la conexión. Piece 4 lo convierte en texto. */
export type PeerDescription = { type: 'offer' | 'answer'; sdp: string };

/** Un canal listo para la sesión, más cómo cerrarlo. */
export type PeerLink = PeerChannel & { close(): void };

/** Lo que usamos de un `RTCDataChannel`. El real lo cumple; en las pruebas va uno falso. */
export type RtcChannelLike = {
  readonly readyState: string;
  send(text: string): void;
  close(): void;
  addEventListener(
    type: 'open' | 'message' | 'close',
    listener: (event: { data?: unknown }) => void,
  ): void;
};

/** Lo que usamos de un `RTCPeerConnection`. */
export type RtcPeerLike = {
  readonly iceGatheringState: string;
  readonly connectionState: string;
  readonly localDescription: { type: string; sdp: string } | null;
  createDataChannel(label: string): RtcChannelLike;
  createOffer(): Promise<{ type?: string; sdp?: string }>;
  createAnswer(): Promise<{ type?: string; sdp?: string }>;
  setLocalDescription(description?: {
    type?: string;
    sdp?: string;
  }): Promise<void>;
  setRemoteDescription(description: PeerDescription): Promise<void>;
  addEventListener(
    type: 'icegatheringstatechange' | 'connectionstatechange' | 'datachannel',
    listener: (event: { channel?: RtcChannelLike }) => void,
  ): void;
  close(): void;
};

/** Un servidor STUN o TURN; TURN suele pedir usuario y clave. */
export type IceServer = {
  urls: string;
  username?: string;
  credential?: string;
};

export type RtcConfig = { iceServers: IceServer[] };

export type PeerConnectionOptions = {
  /** Crea el `RTCPeerConnection`. Por omisión, el del navegador; en pruebas, uno falso. */
  factory?: (config: RtcConfig) => RtcPeerLike;
  /** Servidores STUN (`stun:host:puerto`). Ninguno por omisión: solo funciona en la misma red. */
  stun?: string[];
  /** Servidores STUN y TURN con sus credenciales; se suman a `stun`. */
  iceServers?: IceServer[];
  /** Cuánto esperar a que terminen de reunirse las direcciones; luego se sigue con las que haya. 6 s. */
  gatherTimeoutMs?: number;
  /** Cuánto esperar a que el canal abra tras tener las dos descripciones. 30 s. */
  connectTimeoutMs?: number;
  signal?: AbortSignal;
};

export type PeerConnectionErrorCode =
  | 'bad-description'
  | 'timeout'
  | 'failed'
  | 'cancelled';

export class PeerConnectionError extends Error {
  readonly code: PeerConnectionErrorCode;
  constructor(code: PeerConnectionErrorCode, message: string) {
    super(message);
    this.name = 'PeerConnectionError';
    this.code = code;
  }
}

/** Quien ofrece: manda `offer`, recibe la respuesta del otro y `connect` espera a que abra el canal. */
export type Offerer = {
  offer: PeerDescription;
  connect(answer: PeerDescription): Promise<PeerLink>;
  close(): void;
};

/** Quien responde: manda `answer` y `link` se resuelve cuando abre el canal. */
export type Answerer = {
  answer: PeerDescription;
  link: Promise<PeerLink>;
  close(): void;
};
