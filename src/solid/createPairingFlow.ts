/** «Agregar dispositivo», sin pantalla: uno muestra un código y el otro lo lee. */
import { createSignal, onCleanup } from 'solid-js';
import type { IceServer } from '../core/peer/connection.types';
import {
  type MeetingCode,
  newMeetingSecret,
  readMeetingCode,
  writeMeetingCode,
} from '../core/peer/meetingCode';
import {
  type Mailbox,
  type Reconnection,
  reconnectPeer,
} from '../core/peer/rendezvous';
import type { PeerRole } from '../core/peer/secret';
import type { PeerResult } from '../core/peer/types';
import type { PeerStore } from './createPeerStore';

export type PairingStep =
  | 'choose'
  /** Quien empezó: muestra el código y espera. */
  | 'show'
  /** Quien lo recibe: cámara o pegar. */
  | 'scan'
  | 'connecting'
  /** Quien empezó: el otro llegó; falta que acepte. */
  | 'confirm'
  | 'syncing'
  | 'done'
  | 'error';

export type PairingFlowOptions = {
  store: Pick<PeerStore, 'adopt'>;
  /** Lo que distingue los códigos de esta app (letras y números). */
  prefix: string;
  /** El nombre que ve la persona. */
  appName: string;
  /** El buzón de un código; sin dirección, el de la app. */
  mailbox(url?: string): Mailbox;
  /** El buzón propio de este dispositivo: viaja en el código. */
  ownMailbox?: () => string | undefined;
  connection?: () => { iceServers?: IceServer[] };
  /** Cuánto vale un código en pantalla. 2 min. */
  ttlMs?: number;
  /** Para las pruebas. */
  reconnect?: typeof reconnectPeer;
};

type Success = Extract<PeerResult, { ok: true }>;

const CODE_TTL_MS = 2 * 60_000;
const COPIED_MS = 2_000;

/** Se crea dentro de un dueño reactivo: al soltarlo se corta lo que no se haya adoptado. */
export function createPairingFlow(options: PairingFlowOptions) {
  const reconnect = options.reconnect ?? reconnectPeer;
  const ttlMs = options.ttlMs ?? CODE_TTL_MS;
  let search: AbortController | undefined;
  /** La conexión que aún no es del almacén: se corta al soltar el flujo. */
  let pending: Reconnection | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let role: PeerRole = 'offerer';

  const [step, setStep] = createSignal<PairingStep>('choose');
  const [code, setCode] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [problem, setProblem] = createSignal('');
  const [result, setResult] = createSignal<Success>();
  const [copied, setCopied] = createSignal(false);

  function discard() {
    clearTimeout(expiry);
    search?.abort();
    search = undefined;
    pending?.link.close();
    pending?.close();
    pending = undefined;
  }
  onCleanup(discard);

  const fail = (message: string) => {
    discard();
    setProblem(message);
    setStep('error');
  };

  /** Busca al otro por el buzón con el secreto del código, hasta que venza. */
  async function meet({ secret, mailbox }: MeetingCode) {
    const current = new AbortController();
    search = current;
    expiry = setTimeout(
      () =>
        fail(
          role === 'offerer'
            ? 'El código venció.'
            : 'No apareció el otro dispositivo. Pídele un código nuevo.',
        ),
      ttlMs,
    );
    const found = await reconnect({
      secret,
      role,
      mailbox: options.mailbox(mailbox),
      signal: current.signal,
      connection: options.connection?.(),
      onProgress: (progress) =>
        setNotice(
          progress === 'unreachable'
            ? 'No se llega al punto de encuentro. Revisa la conexión a internet.'
            : '',
        ),
    });
    if (!found || search !== current) return found?.close();
    // ya conectó: cancelar la búsqueda cortaría la conexión
    search = undefined;
    clearTimeout(expiry);
    pending = found;
    setNotice('');
    found.link.onClose(() => {
      if (pending === found) fail('El otro dispositivo se desconectó.');
    });
    if (role === 'offerer') setStep('confirm');
    else await sync();
  }

  /** Desde aquí la conexión es del almacén: soltar el flujo ya no la corta. */
  async function sync() {
    const found = pending;
    if (!found) return;
    pending = undefined;
    setStep('syncing');
    try {
      const outcome = await options.store.adopt(
        found.link,
        found.close,
        role,
        // quien lee el código espera a que en el otro acepten
        ttlMs,
      );
      if (!outcome?.ok) throw new Error(outcome?.error.message);
      setResult(outcome);
      setStep('done');
    } catch (error) {
      fail(
        error instanceof Error && error.message
          ? error.message
          : 'No se pudo sincronizar.',
      );
    }
  }

  function show() {
    discard();
    role = 'offerer';
    const next = {
      secret: newMeetingSecret(),
      mailbox: options.ownMailbox?.(),
    };
    setCode(writeMeetingCode(options.prefix, next));
    setNotice('');
    setStep('show');
    void meet(next);
  }

  /** Lo que leyó la cámara o se pegó. */
  function receive(text: string) {
    const next = readMeetingCode(options.prefix, text);
    if (!next) {
      setNotice(`Ese no es un código de ${options.appName}.`);
      return;
    }
    role = 'answerer';
    setNotice('');
    setStep('connecting');
    void meet(next);
  }

  /** Necesita un toque; iOS pregunta si se permite pegar. */
  async function paste() {
    try {
      receive(await navigator.clipboard.readText());
    } catch {
      setNotice('No se pudo leer el portapapeles.');
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(code());
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      setNotice('No se pudo copiar.');
    }
  }

  function restart() {
    discard();
    setResult(undefined);
    setNotice('');
    setProblem('');
    setStep('choose');
  }

  return {
    step,
    code,
    notice,
    problem,
    result,
    copied,
    show,
    scan: () => {
      setStep('scan');
    },
    receive,
    paste,
    copy,
    accept: sync,
    restart,
  };
}
