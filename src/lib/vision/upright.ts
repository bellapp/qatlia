/**
 * Turns a photographed sheet upright before it is read (site and bot).
 *
 * Measured 25/12/2026 with gemini-3.8-flash on 11 customers' sheets
 * photographed on their side or upside down, three reads each: upright, 8
 * wrong sizes against 18, 3 lines missed or invented against 20, and a cheaper,
 * faster read. About 8 recent photos of 45 come lying.
 *
 * A small model finds the direction. It knows upright from lying (221 answers
 * of 224) but mixes up left and right, so it is asked again on the turned
 * picture, and the photo is turned only once it was seen upright. On 56 sheets
 * in their 4 directions: 163 of the 168 lying ones end upright, none of the 56
 * upright ones is touched, about 0.5 $ for 1000 photos.
 *
 * Anything else (no time, a refusal, no clear answer, not a JPEG) gives the
 * photo back as it came: the read then goes on as before.
 */

import jpeg from 'jpeg-js';
import { isPlaceholder } from '@/lib/billing/config';

type Turns = 0 | 1 | 2 | 3;
type Pixels = { data: Uint8Array; width: number; height: number };

export interface UprightPhoto {
  dataUrl: string;
  /** Quarter turns clockwise given to the photo; 0: the very same data URL. */
  turns: Turns;
  /** Questions asked to the small model. */
  questions: number;
}

const FINDER_MODEL = 'google/gemini-3.5-flash-lite';
/** All the questions together: about 1 s each, four at most. */
const UPRIGHT_TIMEOUT_MS = 7_000;
/** The size and quality the model was measured with. */
const SMALL_SIDE = 768;
const SMALL_QUALITY = 82;
const TURNED_QUALITY = 90;
/** A bigger picture is not decoded (jpeg-js runs on the server's own thread). */
const MAX_MEGAPIXELS = 16;

export const DIRECTION_PROMPT = `La photo montre une liste de mesures, souvent écrite à la main (ex : « 60 x 40 = 2 »). La photo peut être tournée.
Trouve vers quel côté de l'IMAGE pointe le haut des chiffres : "haut" (la liste se lit normalement), "droite", "bas" (à l'envers) ou "gauche".
Regarde les chiffres de la liste, pas la forme de la feuille, ni les objets autour.
Réponds seulement en JSON : {"haut_des_chiffres": "haut"}`;

/** Quarter turns clockwise that bring that side to the top. */
const TURNS_FOR: Record<string, Turns> = { haut: 0, gauche: 1, bas: 2, droite: 3 };

function decode(dataUrl: string): Pixels | null {
  const base64 = /^data:image\/jpe?g;base64,([\s\S]+)$/.exec(dataUrl)?.[1];
  if (!base64) return null;
  try {
    const image = jpeg.decode(Buffer.from(base64, 'base64'), { useTArray: true, maxResolutionInMP: MAX_MEGAPIXELS });
    return image.width > 0 && image.height > 0 ? image : null;
  } catch {
    return null;
  }
}

const encode = ({ data, width, height }: Pixels, quality: number) =>
  `data:image/jpeg;base64,${jpeg.encode({ data, width, height }, quality).data.toString('base64')}`;

/** Each small pixel is the average of the ones it covers: a thin pen stroke must not vanish. */
function shrink(image: Pixels, side: number): Pixels {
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

function turn(image: Pixels, turns: Turns): Pixels {
  if (turns === 0) return image;
  const { width: w, height: h } = image;
  const [width, height] = turns === 2 ? [w, h] : [h, w];
  const data = new Uint8Array(image.data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [tx, ty] = turns === 1 ? [h - 1 - y, x] : turns === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
      const from = (y * w + x) * 4;
      const to = (ty * width + tx) * 4;
      data[to] = image.data[from];
      data[to + 1] = image.data[from + 1];
      data[to + 2] = image.data[from + 2];
      data[to + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Turns the model asks for on this picture; null for a failure or no clear answer. */
async function askDirection(imageUrl: string, key: string, signal: AbortSignal): Promise<Turns | null> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
        'HTTP-Referer': 'https://qatlia.vercel.app',
        'X-Title': 'QatliA Cutting Optimization',
      },
      signal,
      body: JSON.stringify({
        model: FINDER_MODEL,
        max_tokens: 1500,
        reasoning: { effort: 'low' },
        response_format: { type: 'json_object' },
        provider: { zdr: true, data_collection: 'deny' },
        messages: [
          { role: 'user', content: [{ type: 'text', text: DIRECTION_PROMPT }, { type: 'image_url', image_url: { url: imageUrl } }] },
        ],
      }),
    });
    if (!res.ok) {
      console.warn('Photo direction refused:', res.status);
      return null;
    }
    const data = await res.json();
    const side = /"haut_des_chiffres"\s*:\s*"(haut|droite|bas|gauche)"/.exec(String(data?.choices?.[0]?.message?.content ?? ''))?.[1];
    return side ? TURNS_FOR[side] : null;
  } catch {
    return null;
  }
}

/** Never throws. `timeoutMs` shortens the time given to the questions; 0 or less: the photo as it came. */
export async function uprightPhoto(dataUrl: string, options: { timeoutMs?: number } = {}): Promise<UprightPhoto> {
  const asItCame = (questions: number): UprightPhoto => ({ dataUrl, turns: 0, questions });
  const key = process.env.OPENROUTER_API_KEY;
  const timeoutMs = Math.min(UPRIGHT_TIMEOUT_MS, options.timeoutMs ?? UPRIGHT_TIMEOUT_MS);
  if (!key || isPlaceholder(key) || timeoutMs <= 0) return asItCame(0);
  const image = decode(dataUrl);
  if (!image) return asItCame(0);

  const small = shrink(image, SMALL_SIDE);
  const signal = AbortSignal.timeout(timeoutMs);
  const first = await askDirection(encode(small, SMALL_QUALITY), key, signal);
  if (first === null || first === 0) return asItCame(1);

  // The side it named, then the opposite one (it mixes up left and right), then the last.
  const left = ([first, (first + 2) % 4, 1, 2, 3] as Turns[]).filter((t, i, all) => t !== 0 && all.indexOf(t) === i);
  let questions = 1;
  for (const turns of left) {
    questions++;
    const seen = await askDirection(encode(turn(small, turns), SMALL_QUALITY), key, signal);
    if (seen === null) break;
    if (seen !== 0) continue;
    console.log('Photo turned upright:', JSON.stringify({ turns, questions }));
    return { dataUrl: encode(turn(image, turns), TURNED_QUALITY), turns, questions };
  }
  return asItCame(questions);
}
