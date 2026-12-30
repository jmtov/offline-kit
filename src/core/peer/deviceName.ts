/** Cómo se presenta un dispositivo ante el otro. */

type DeviceHints = {
  userAgent: string;
  /** El iPad se anuncia como Mac; se distingue porque se toca. */
  maxTouchPoints: number;
  /** Abierta como app instalada, sin barra del navegador. */
  standalone: boolean;
};

const BROWSERS: [RegExp, string][] = [
  [/EdgiOS|Edg\//, 'Edge'],
  [/CriOS|Chrome\//, 'Chrome'],
  [/FxiOS|Firefox\//, 'Firefox'],
  [/Safari\//, 'Safari'],
];

function systemOf({ userAgent, maxTouchPoints }: DeviceHints) {
  if (userAgent.includes('iPhone')) return 'iPhone';
  if (userAgent.includes('iPad')) return 'iPad';
  if (userAgent.includes('Android')) return 'Android';
  if (userAgent.includes('Macintosh')) {
    return maxTouchPoints > 1 ? 'iPad' : 'Mac';
  }
  if (userAgent.includes('Windows')) return 'Windows';
  if (userAgent.includes('Linux')) return 'Linux';
  return 'otro equipo';
}

/** «Safari en Mac», «App en iPhone». */
export function describeThisDevice(hints: DeviceHints): string {
  const system = systemOf(hints);
  if (hints.standalone) return `App en ${system}`;
  const found = BROWSERS.find(([pattern]) => pattern.test(hints.userAgent));
  const browser = found ? found[1] : 'Navegador';
  return `${browser} en ${system}`;
}

export const thisDeviceName = () =>
  describeThisDevice({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: matchMedia('(display-mode: standalone)').matches,
  });

const DEVICE_ID = /^(.*)#([0-9a-f]{8})$/;

/** El nombre y el identificador viajan juntos en el saludo. */
export const encodeDevice = (name: string, id: string) => `${name}#${id}`;

export function decodeDevice(text: string): {
  device: string;
  peerId?: string;
} {
  const match = DEVICE_ID.exec(text);
  if (!match) return { device: text };
  const [, device = '', peerId] = match;
  return { device, peerId };
}
