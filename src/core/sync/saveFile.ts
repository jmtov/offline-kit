/** Lo mínimo del navegador que usa `saveFile`; las pruebas pasan uno falso. */
export type SaveEnvironment = {
  navigator: {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title?: string }) => Promise<void>;
  };
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  /** Crea el enlace `<a download>` y lo pulsa. */
  click: (url: string, filename: string) => void;
};

export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

function browserEnvironment(): SaveEnvironment {
  return {
    navigator,
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    click(url, filename) {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
    },
  };
}

/**
 * Entrega un archivo a la persona: con la hoja de compartir si el navegador la tiene (en iOS permite
 * «Guardar en Archivos» o AirDrop; una descarga desde una PWA instalada es poco fiable) y, si no,
 * como descarga. Llamar desde un gesto (un toque): Safari no deja compartir de otro modo.
 */
export async function saveFile(
  filename: string,
  text: string,
  type = 'application/json',
  environment: SaveEnvironment = browserEnvironment(),
): Promise<SaveResult> {
  const file = new File([text], filename, { type });
  const { navigator: nav } = environment;
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename });
      return 'shared';
    } catch (error) {
      // cerrar la hoja sin elegir no es un fallo
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled';
      }
      // otro fallo: se intenta la descarga
    }
  }
  const url = environment.createObjectURL(file);
  try {
    environment.click(url, filename);
  } finally {
    environment.revokeObjectURL(url);
  }
  return 'downloaded';
}
