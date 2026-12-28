/**
 * A JPEG photo as pixels, on the server, in plain JavaScript: decoded, made
 * smaller, encoded again. Shared by the reader that turns a sheet upright
 * (upright.ts) and the photo kept with a bot project (whatsapp/kept-photo.ts).
 */

import jpeg from 'jpeg-js';

export type Pixels = { data: Uint8Array; width: number; height: number };

/** A bigger picture is not decoded (jpeg-js runs on the server's own thread). */
const MAX_MEGAPIXELS = 16;

/** The pixels of a JPEG data URL; null for another type, a broken file or one too big. */
export function decodeJpeg(dataUrl: string): Pixels | null {
  const base64 = /^data:image\/jpe?g;base64,([\s\S]+)$/.exec(dataUrl)?.[1];
  if (!base64) return null;
  try {
    const image = jpeg.decode(Buffer.from(base64, 'base64'), { useTArray: true, maxResolutionInMP: MAX_MEGAPIXELS });
    return image.width > 0 && image.height > 0 ? image : null;
  } catch {
    return null;
  }
}

export const encodeJpeg = ({ data, width, height }: Pixels, quality: number): string =>
  `data:image/jpeg;base64,${jpeg.encode({ data, width, height }, quality).data.toString('base64')}`;

/** Each small pixel is the average of the ones it covers: a thin pen stroke must not vanish. */
export function shrinkPixels(image: Pixels, side: number): Pixels {
  const scale = side / Math.max(image.width, image.height);
  if (scale >= 1) return image;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * image.height) / height);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * image.width) / width);
      const right = Math.max(left + 1, Math.floor(((x + 1) * image.width) / width));
      let r = 0, g = 0, b = 0;
      for (let sy = top; sy < bottom; sy++) {
        for (let sx = left; sx < right; sx++) {
          const from = (sy * image.width + sx) * 4;
          r += image.data[from];
          g += image.data[from + 1];
          b += image.data[from + 2];
        }
      }
      const count = (bottom - top) * (right - left);
      const to = (y * width + x) * 4;
      data[to] = Math.round(r / count);
      data[to + 1] = Math.round(g / count);
      data[to + 2] = Math.round(b / count);
      data[to + 3] = 255;
    }
  }
  return { data, width, height };
}
