/**
 * Whether a JPEG dataURL carries an EXIF orientation other than upright: the
 * browser then shows it turned, while its stored pixels are not.
 */
export function isTurnedByTag(dataUrl: string): boolean {
  try {
    const start = dataUrl.indexOf(',') + 1;
    // The tag sits in the first segments, each 64 KB at most.
    const head = atob(dataUrl.slice(start, start + 4 * 44_000));
    const byte = (at: number) => head.charCodeAt(at);
    let at = 2;
    // Within the bytes held: past them every read is NaN and `at` would never move on.
    while (at + 4 <= head.length && byte(at) === 0xff && byte(at + 1) !== 0xda) {
      if (byte(at + 1) === 0xe1 && head.startsWith('Exif\0\0', at + 4)) {
        const tiff = at + 10;
        const little = head.startsWith('II', tiff);
        const u16 = (i: number) => (little ? byte(i) + byte(i + 1) * 256 : byte(i) * 256 + byte(i + 1));
        const u32 = (i: number) => (little ? u16(i) + u16(i + 2) * 65536 : u16(i) * 65536 + u16(i + 2));
        const directory = tiff + u32(tiff + 4);
        for (let i = 0; i < u16(directory); i++) {
          const entry = directory + 2 + i * 12;
          if (u16(entry) === 0x0112) return u16(entry + 8) > 1;
        }
        return false;
      }
      at += 2 + byte(at + 2) * 256 + byte(at + 3);
    }
  } catch {
    // Not readable as a JPEG: leave the picture as it is.
  }
  return false;
}

/**
 * Downscales an image dataURL to fit within `maxSide` pixels and re-encodes
 * as JPEG at the given quality. Used to persist a lightweight thumbnail of
 * the scanned cut-list photo with the project (the original full-res image
 * never leaves the device except for the analysis call itself).
 */
export async function downscaleDataUrl(
  dataUrl: string,
  maxSide = 900,
  quality = 0.72
): Promise<string | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    // Already a small jpeg. One the browser turns by its tag is drawn again, so
    // that everyone who reads its pixels sees it the same way up.
    if (scale >= 1 && dataUrl.startsWith('data:image/jpeg') && !isTurnedByTag(dataUrl)) return dataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}
