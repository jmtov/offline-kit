import type {
  RtcChannelLike,
  RtcConfig,
  RtcPeerLike,
} from './connection.types';

type Listener = (event: { data?: unknown; channel?: RtcChannelLike }) => void;

class Events {
  private readonly listeners = new Map<string, Listener[]>();
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, event: { data?: unknown; channel?: RtcChannelLike } = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

export class FakeChannel extends Events implements RtcChannelLike {
  readyState = 'connecting';
  peer?: FakeChannel;
  send(text: string) {
    const other = this.peer;
    queueMicrotask(() => other?.emit('message', { data: text }));
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.emit('close');
    const other = this.peer;
    queueMicrotask(() => other?.close());
  }
  open() {
    this.readyState = 'open';
    this.emit('open');
  }
}

export type FakeBehavior = {
  /** Las direcciones nunca terminan de reunirse. */
  stuckGathering?: boolean;
  /** Al tener las dos descripciones, la conexión falla. */
  failToConnect?: boolean;
  /** Al tener las dos descripciones, no pasa nada (se agota el tiempo). */
  neverConnect?: boolean;
  /** `setRemoteDescription` rechaza. */
  rejectRemote?: boolean;
  /** Huella que declara el SDP. */
  fingerprint?: string;
};

export class FakePeer extends Events implements RtcPeerLike {
  iceGatheringState = 'new';
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  closed = false;
  config: RtcConfig;
  private remoteId: string | null = null;
  private channel?: FakeChannel;

  constructor(
    readonly id: string,
    readonly world: FakeRtc,
    config: RtcConfig,
    private readonly behavior: FakeBehavior,
  ) {
    super();
    this.config = config;
  }

  createDataChannel() {
    this.channel = new FakeChannel();
    return this.channel;
  }
  async createOffer() {
    return { type: 'offer', sdp: this.sdp() };
  }
  async createAnswer() {
    return { type: 'answer', sdp: this.sdp() };
  }
  private sdp() {
    const fingerprint = this.behavior.fingerprint ?? 'AA:BB:CC:DD';
    return `v=0\r\na=fingerprint:sha-256 ${fingerprint}\r\na=x-fake:${this.id}\r\n`;
  }
  async setLocalDescription(description?: { type?: string; sdp?: string }) {
    this.localDescription = {
      type: description?.type ?? 'offer',
      sdp: description?.sdp ?? this.sdp(),
    };
    if (!this.behavior.stuckGathering) {
      this.iceGatheringState = 'complete';
      queueMicrotask(() => this.emit('icegatheringstatechange'));
    }
    this.tryConnect();
  }
  async setRemoteDescription(description: { sdp: string }) {
    if (this.behavior.rejectRemote) throw new Error('sdp inválido');
    const match = /a=x-fake:(\S+)/.exec(description.sdp);
    this.remoteId = match?.[1] ?? null;
    this.tryConnect();
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.connectionState = 'closed';
    this.emit('connectionstatechange');
    this.channel?.close();
  }
  fail() {
    this.connectionState = 'failed';
    this.emit('connectionstatechange');
  }

  /** Cuando los dos lados tienen las dos descripciones, «conectan». */
  tryConnect() {
    if (!this.localDescription || !this.remoteId) return;
    const other = this.world.peers.get(this.remoteId);
    if (!other?.localDescription || !other.remoteId) return;
    for (const peer of [this, other]) {
      if (peer.connectionState === 'new') {
        peer.connectionState = 'connecting';
        queueMicrotask(() => peer.emit('connectionstatechange'));
      }
    }
    if (this.behavior.neverConnect || other.behavior.neverConnect) return;
    if (this.behavior.failToConnect || other.behavior.failToConnect) {
      queueMicrotask(() => {
        this.fail();
        other.fail();
      });
      return;
    }
    // quien creó el canal es quien ofreció; el otro lo recibe
    const [offerer, answerer] = this.channel ? [this, other] : [other, this];
    if (!offerer.channel || answerer.channel || offerer.channel.peer) return;
    const remote = new FakeChannel();
    answerer.channel = remote;
    offerer.channel.peer = remote;
    remote.peer = offerer.channel;
    queueMicrotask(() => {
      answerer.emit('datachannel', { channel: remote });
      for (const peer of [offerer, answerer]) {
        peer.connectionState = 'connected';
        peer.emit('connectionstatechange');
      }
      offerer.channel?.open();
      remote.open();
    });
  }
}

/** Un «mundo» de conexiones falsas que se encuentran por el id que va en el SDP. */
export class FakeRtc {
  readonly peers = new Map<string, FakePeer>();
  private next = 0;

  factory(behavior: FakeBehavior = {}) {
    return (config: RtcConfig): FakePeer => {
      const peer = new FakePeer(`p${this.next++}`, this, config, behavior);
      this.peers.set(peer.id, peer);
      return peer;
    };
  }
}
