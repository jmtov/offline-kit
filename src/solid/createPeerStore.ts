/** Todos los emparejados de una app, a la vez. */
import { createEffect, createSignal, onCleanup } from 'solid-js';
import type { PeerLink } from '../core/peer/connection.types';
import { encodeDevice } from '../core/peer/deviceName';
import type { Pairing, PairingStorage } from '../core/peer/pairings';
import {
  agreePairing,
  type PairingAgreement,
  type PeerRole,
} from '../core/peer/secret';
import {
  createPeerDevice,
  type PeerDevice,
  type PeerDeviceOptions,
} from './createPeerDevice';

export type { PeerDevice };

export type PeerStoreOptions = Pick<
  PeerDeviceOptions,
  | 'app'
  | 'collections'
  | 'mailbox'
  | 'reconnect'
  | 'connection'
  | 'retryMs'
  | 'closeDelayMs'
> & {
  /**
   * Lee algo reactivo que cambie con cada cambio local (p. ej. `list()` de cada colección): tras
   * cada uno se manda a los conectados.
   */
  track(): void;
  storage: PairingStorage;
  /** El buzón propio de este dispositivo, para ofrecerlo al emparejar. */
  ownMailbox?: () => string | undefined;
  /** Cómo se presenta este dispositivo, y qué identifica a esta instalación. */
  self?: { name: string; id: string };
};

/**
 * Los dispositivos emparejados, a nivel de app. Cada cambio se manda a los que estén conectados,
 * incluido lo que llegó de otro: así pasa a través de este. Se crea dentro de un dueño reactivo.
 */
export function createPeerStore(options: PeerStoreOptions) {
  const { storage, self } = options;
  const [devices, setDevices] = createSignal<PeerDevice[]>([]);

  const save = () => storage.save(devices().map((device) => device.info()));

  function forget(id: string) {
    const device = devices().find((item) => item.id === id);
    if (!device) return;
    setDevices((list) => list.filter((item) => item !== device));
    device.stop();
    save();
  }

  /** El mismo aparato emparejado otra vez: se queda el emparejado nuevo. */
  function changed(device: PeerDevice) {
    const { peerId, pairedAt = 0 } = device.info();
    const older = devices().filter(
      (item) =>
        item !== device &&
        peerId !== undefined &&
        item.info().peerId === peerId &&
        (item.info().pairedAt ?? 0) <= pairedAt,
    );
    for (const item of older) forget(item.id);
    save();
  }

  const create = (pairing: Pairing) =>
    createPeerDevice(pairing, {
      app: options.app,
      collections: options.collections,
      mailbox: options.mailbox,
      reconnect: options.reconnect,
      connection: options.connection,
      retryMs: options.retryMs,
      closeDelayMs: options.closeDelayMs,
      self: self && encodeDevice(self.name, self.id),
      onChange: changed,
    });

  setDevices(storage.load().map(create));
  for (const device of devices()) void device.seek();

  createEffect(() => {
    options.track();
    for (const device of devices()) device.push();
  });

  /** Al cerrar o recargar la página: que los conectados no esperen a que falten los latidos. */
  function leave() {
    for (const device of devices()) device.leave();
  }

  /** El navegador recuperó la página tal cual (volver atrás, reabrir): se vuelve a buscar. */
  function comeBack(event: Event) {
    if (!(event as PageTransitionEvent).persisted) return;
    for (const device of devices()) void device.seek();
  }

  // donde no hay página (pruebas, un nodo sin pantalla) no llegan y no pasa nada
  globalThis.addEventListener?.('pagehide', leave);
  globalThis.addEventListener?.('pageshow', comeBack);

  onCleanup(() => {
    globalThis.removeEventListener?.('pagehide', leave);
    globalThis.removeEventListener?.('pageshow', comeBack);
    for (const device of devices()) device.stop();
  });

  return {
    devices,
    forget,
    /** Vuelve a buscar a los que no están conectados, con la configuración de ahora. */
    reconnect() {
      for (const device of devices()) {
        if (!['syncing', 'connected'].includes(device.status())) {
          void device.seek();
        }
      }
    },
    /** Un canal recién abierto con un código: lo empareja (para reconectar solos) y sincroniza. */
    async adopt(
      link: PeerLink,
      close: () => void,
      role: PeerRole,
      timeoutMs?: number,
    ) {
      let agreed: PairingAgreement;
      try {
        agreed = await agreePairing(link, {
          role,
          mailbox: options.ownMailbox?.(),
          timeoutMs,
        });
      } catch (error) {
        link.close();
        close();
        throw error;
      }
      const device = create({ ...agreed, role, pairedAt: Date.now() });
      setDevices((list) => [...list, device]);
      save();
      return device.run(link, close);
    },
  };
}

export type PeerStore = ReturnType<typeof createPeerStore>;
