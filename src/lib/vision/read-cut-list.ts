/**
 * Reads a photographed cut list with the vision model: the request, the JSON
 * extraction and the piece normalisation the site's scan (/api/vision) has
 * always used, shared with the WhatsApp bot. Billing, auth and the demo mode
 * stay with each caller.
 *
 * `readPanel` (the bot only) appends one instruction asking for the stock
 * panel size when the sheet states one. `easternDigits` (the site's scan,
 * implied by `readPanel`) appends the bot's three reading rules: a photo may be
 * turned, a sheet may be written in ٠-٩, a 5 may be one quick stroke. Without either the prompt is the
 * one the site sent before (pinned by tests/fixtures/vision-request.json).
 *
 * `classifyPhoto` (the bot only) is asked only after a read found no pieces:
 * was the photo a drawing of the furniture, or the furniture itself?
 */

import { isCreditRefusal, reportCreditRefusal } from '@/lib/alerts/owner-alert';
import { isPlaceholder } from '@/lib/billing/config';
import { edgesFromCounts } from '@/lib/pieces/edge-marks';
import type { EdgeBandingConfig } from '@/lib/cutting/binpacking';
import { photoBoxes, type PhotoBox } from '@/lib/vision/line-boxes';

export interface ReadPiece {
  name: string;
  height: number;
  width: number;
  quantity: number;
  edges?: EdgeBandingConfig;
  /** The sheet's handle column was blank on this line: the piece takes no handle (a J panel's profile). */
  noHandle?: true;
  /** Where the line is on the photo (`lineBoxes` only). */
  photoBox?: PhotoBox;
}

export interface ReadSheet {
  height: number;
  width: number;
}

/** What the bot's photo showed instead of a list (classifyPhoto). */
export type NotAListKind = 'drawing' | 'furniture' | 'other';

/**
 * Why a read went as it did, for the owner's debugging (the bot only, with
 * `diagnose`): never the image, the key or the sheet's content beyond the
 * number of lines read.
 */
export interface ReadDiag {
  /** timeout: out of time; http: the provider refused; empty: no answer; bad_json: not JSON (often cut, finish_reason length); no_pieces: JSON without pieces. */
  category?: 'timeout' | 'http' | 'empty' | 'bad_json' | 'no_pieces';
  model: string;
  /** Time of the model call, in ms. */
  ms: number;
  httpStatus?: number;
  finishReason?: string | null;
  tokens?: { prompt?: number; completion?: number; reasoning?: number };
  /** Lines (pieces) in the answer's JSON, when it had any. */
  lines?: number;
}

export type ReadResult =
  | { status: 'ok'; pieces: ReadPiece[]; sheet: ReadSheet | null; diag?: ReadDiag }
  | { status: 'unreadable'; diag?: ReadDiag }
  | { status: 'unavailable' }
  /** `creditRefused`: OpenRouter refused for lack of credit (owner-alert.ts); reading again cannot help. */
  | { status: 'error'; rateLimited: boolean; httpStatus: number; creditRefused?: true; diag?: ReadDiag };

/**
 * The provider's refusal: rate limited as the site has always told it, and,
 * for a key out of credit, marked and reported to the owner.
 */
async function refusal(status: number, errText: string, what: string): Promise<Extract<ReadResult, { status: 'error' }>> {
  const result = { status: 'error' as const, rateLimited: errText.includes('rate limit') || errText.includes('429'), httpStatus: status };
  if (!isCreditRefusal(status, errText)) return result;
  await reportCreditRefusal(what);
  return { ...result, creditRefused: true };
}

export const SYSTEM_PROMPT = `Tu es un expert en lecture de fiches de débit pour menuisiers et artisans.
Tu dois analyser attentivement l'image et extraire les dimensions EXACTES de chaque ligne sous la convention : HAUTEUR (Y) × LARGEUR (X) = QUANTITÉ en CENTIMÈTRES (cm).

Règles impératives :
1. Extrais les cotes en centimètres (cm). Si l'image contient des millimètres (ex: 2300 x 1200 ou 418.00 x 380.00), convertis en centimètres (ex: 230 x 120, 41.8 x 38).
2. La quantité est le nombre à droite (ex: "418 x 380   7" -> height: 41.8, width: 38, quantity: 7), parfois entouré d'un cercle (ex: "①" -> 1) ou écrit après une flèche (ex: "45 x 37 -> 4" -> quantity: 4). Si la fiche a une colonne de quantité (العدد, Qté, Nb), la quantité est TOUJOURS le nombre de cette colonne : un trait dans une colonne de chants, ou un trait au bout de la ligne après la quantité, n'est jamais une quantité, même s'il ressemble à un "1". Une ligne qui ne donne qu'un matériau ou une épaisseur (ex: "chêne 18mm", "5mm") n'est jamais une pièce.
3. "name" : le libellé écrit sur la ligne (ex: "Côté G"), recopié tel quel. Si la ligne n'en a pas, mets "" : n'invente jamais de nom.
4. Chants (bandes de chant) : ils se notent de trois façons, et SEULEMENT de ces trois façons :
   a) dans une colonne dédiée aux chants (en-tête حواف, تسفيط, Chants ou équivalent) ;
   b) sur une fiche sans colonne de chants, par des traits écrits au BOUT de la ligne, à droite de la quantité (ex: "262 x 70  ①  ||" : quantité 1 et 2 chants le long de la hauteur) ;
   c) sur une fiche sans colonne de chants ni traits au bout des lignes, par des traits tracés SOUS une cote (la cote est soulignée) : chaque trait sous un nombre est un chant le long de CE côté-là. Un trait sous la première cote = 1 chant le long de la hauteur, deux traits sous elle (soulignée deux fois) = 2 ; de même sous la deuxième cote pour la largeur. Ex: "45 x 37" avec un trait sous 45 et rien sous 37 : edgesHeight 1, edgesWidth 0 ; avec deux traits sous 37 seulement : edgesHeight 0, edgesWidth 2 ; avec deux traits sous chaque cote : edgesHeight 2, edgesWidth 2 ; aucune cote soulignée : 0 et 0.
   Une fiche suit UNE de ces façons : si elle a une colonne de chants, seule cette colonne compte ; sinon, si des lignes ont des traits au bout, seuls ces traits comptent ; c'est seulement sans l'une ni l'autre que les traits sous les cotes sont des chants.
   Pour chaque ligne, compte les chants ainsi marqués :
   - "edgesHeight" = nombre de chants le long de la HAUTEUR (côtés de la première cote) : "|" = 1, "||" = 2, ou le nombre de traits sous la première cote (façon c) ;
   - "edgesWidth" = nombre de chants le long de la LARGEUR (côtés de la deuxième cote) : "—" = 1, "=" = 2, ou le nombre de traits sous la deuxième cote (façon c) ;
   - un rectangle "□" = 4 chants : edgesHeight 2 et edgesWidth 2 ; "⊐" ou "[" = 3 chants : edgesHeight 1 et edgesWidth 2 ;
   - ligne sans marque (case vide, rien après la quantité, aucune cote soulignée), ou marque illisible : edgesHeight 0 et edgesWidth 0. Les lignes du quadrillage ne sont jamais des chants. N'invente jamais de chant.
   - SEULES les marques des façons a), b) ou c) comptent. Un signe « = » écrit SUR la ligne des cotes, entre les dimensions et la quantité (ex: "88 x 32 = 4"), est un signe égal qui sépare la quantité : ce n'est JAMAIS un chant ; ne le confonds pas avec deux traits tracés SOUS un nombre (façon c). De même, un « x », « × », « - », « / » ou une flèche entre les cotes et la quantité n'est jamais un chant.
5. Retourne STRICTEMENT un objet JSON :
{
  "pieces": [
    { "name": "", "height": 230, "width": 120, "quantity": 2, "edgesHeight": 0, "edgesWidth": 0 },
    { "name": "", "height": 118, "width": 48, "quantity": 1, "edgesHeight": 1, "edgesWidth": 0 },
    { "name": "Côté G", "height": 41.8, "width": 38, "quantity": 7, "edgesHeight": 2, "edgesWidth": 0 },
    { "name": "", "height": 53.1, "width": 48, "quantity": 4, "edgesHeight": 0, "edgesWidth": 1 },
    { "name": "", "height": 51.3, "width": 48, "quantity": 2, "edgesHeight": 2, "edgesWidth": 2 }
  ]
}
6. Poignée : si la fiche a une colonne de poignée (en-tête اليد, يد, Poignée ou P), ajoute à CHAQUE ligne un champ "handle" : true si la case de cette colonne porte une marque (tiret, trait, croix, coche), false si elle est vide. La marque de la colonne de poignée n'est JAMAIS un chant et n'est jamais une quantité : les chants se lisent seulement selon la règle 4. Si la fiche n'a pas de colonne de poignée, n'ajoute PAS de champ "handle".`;

const USER_PROMPT = `Extrais la liste des pièces de cette image sous format JSON {"pieces": [...]}.`;

/**
 * Appended for the bot (before the panel) and the site's scan: a sheet photographed turned (N,
 * 28/11/2026: a handwritten sheet turned by 90° ran out of time).
 */
export const ORIENTATION_INSTRUCTION = `

Orientation : la photo peut être tournée (90°, 180° ou 270°) ou prise de travers. Lis la fiche dans le sens de son écriture, ligne par ligne, sans t'en soucier davantage.`;

/**
 * Appended for the bot and the site's scan: a sheet in Eastern Arabic digits (the first prospect
 * from abroad, +966, 11/12/2026: « ٦٣٫٥ x ٢٨٫٥ », its count column on the left).
 */
export const EASTERN_DIGITS_INSTRUCTION = `

Chiffres arabes orientaux : une fiche peut être écrite en ٠١٢٣٤٥٦٧٨٩ (souvent hors du Maroc : Golfe, Égypte…). Lis-les comme 0123456789 (٦ = 6, ٧ = 7, ٨ = 8, ٩ = 9 ; le ٢ et le ٣ manuscrits se ressemblent : compte leurs crochets). « ٫ » ou une virgule entre deux chiffres est une virgule décimale (٦٣٫٥ = 63.5). Une telle fiche s'écrit de droite à gauche : sa colonne de quantité est souvent à GAUCHE des cotes. Dans le JSON, écris toujours les nombres en chiffres 0-9.`;

/**
 * Appended for the bot and the site's scan: a customer's « 63,5 » whose 5 is one slanted stroke, read
 * 63.1 or 63.2 by every model tried. Measured 22/12/2026 with gemini-3.8-flash on 19 sheets, three
 * times each: his sheet right 3 times of 3 (never without the rule), 59,1 and 47,1 of other sheets kept.
 */
export const QUICK_FIVE_INSTRUCTION = `

Cinq écrit vite : après la virgule, un 5 fait d'un seul geste peut n'être qu'un petit trait penché, sans barre ni ventre (ex : « 63,/ » = 63.5). Compare ce trait aux vrais 1 de la même fiche : s'il leur ressemble, c'est un 1 ; sinon c'est un 5.`;

/** Appended for the bot: the panel size written on the sheet, never counted as a piece. */
const PANEL_INSTRUCTION = `

Format du panneau : si la fiche indique le format du panneau à découper (ex : "panneau 280x207", "plaque 244 x 122", "لوحة 280×207"), ajoute au même objet JSON un champ "sheet": { "height": 280, "width": 207 } en centimètres (convertis les millimètres), et ne compte JAMAIS cette ligne comme une pièce. Si la fiche n'indique aucun format de panneau, n'ajoute pas de champ "sheet".`;

/**
 * Appended for the site's scan: where each line is on the photo, so the atelier shows the writing next
 * to the measures. Measured 24/12/2026 with gemini-3.8-flash on 19 customers' sheets, three times each:
 * a usable frame for all 441 lines, 6 wrong sizes against 8 and 31 wrong edges against 27 (within what
 * two runs of the same prompt differ by), $5.40 per 1000 photos against $4.11.
 */
export const LINE_BOX_INSTRUCTION = `

Position : ajoute à la fin de chaque pièce "box_2d": [ymin, xmin, ymax, xmax], le cadre de sa ligne écrite sur la photo (cotes, quantité et traits compris), normalisé de 0 à 1000.`;

type RawPiece = {
  name?: string;
  height?: number | string;
  width?: number | string;
  quantity?: number | string;
  edgesHeight?: unknown;
  edgesWidth?: unknown;
  /** The handle column's mark: true when marked, false when blank. Absent without such a column. */
  handle?: unknown;
  box_2d?: unknown;
};

function extractJson(text: string): { pieces?: RawPiece[]; sheet?: unknown } | null {
  let cleaned = text.trim();
  // Strip Markdown code fences
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  // Try direct parse
  try {
    return JSON.parse(cleaned);
  } catch {}

  // Find first { and last }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    const substr = cleaned.substring(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(substr);
    } catch {}
  }

  // Find [ ... ] if array returned
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
    const substr = cleaned.substring(firstBracket, lastBracket + 1);
    try {
      const arr = JSON.parse(substr);
      return { pieces: arr };
    } catch {}
  }

  // Truncated generation (finish_reason "length"): close the dangling JSON so
  // complete rows already written are salvageable instead of discarding the
  // whole analysis. The tail is cut back to the last complete piece object.
  if (cleaned.includes('"pieces"')) {
    const start = cleaned.indexOf('{');
    if (start !== -1) {
      const tail = cleaned.slice(start);
      // Keep only fully-written piece objects: from the opening piece brace to
      // the last complete `}` that closes one (followed by optional comma/space).
      const piecesStart = tail.indexOf('[', tail.indexOf('"pieces"'));
      if (piecesStart !== -1) {
        const inner = tail.slice(piecesStart + 1);
        let lastComplete = -1;
        let depth = 0;
        for (let i = 0; i < inner.length; i++) {
          const ch = inner[i];
          if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) lastComplete = i;
          }
        }
        if (lastComplete > 0) {
          const salvage = tail.slice(0, piecesStart + 1) + inner.slice(0, lastComplete + 1) + ']}';
          try {
            const parsed = JSON.parse(salvage);
            if (parsed && Array.isArray(parsed.pieces) && parsed.pieces.length > 0) {
              return parsed;
            }
          } catch {}
        }
      }
    }
  }

  return null;
}

/** A positive size in cm on both sides, or null. */
function readSheet(value: unknown): ReadSheet | null {
  if (!value || typeof value !== 'object') return null;
  const { height, width } = value as { height?: unknown; width?: unknown };
  const h = typeof height === 'number' ? height : typeof height === 'string' ? Number(height) : NaN;
  const w = typeof width === 'number' ? width : typeof width === 'string' ? Number(width) : NaN;
  return Number.isFinite(h) && Number.isFinite(w) && h > 0 && w > 0 ? { height: h, width: w } : null;
}

function normalizePiece(p: RawPiece): ReadPiece {
  // Edge marks read from the chants column; absent when the line has none,
  // so a piece without edges keeps exactly the shape it had before.
  const edges = edgesFromCounts(p.edgesHeight, p.edgesWidth);
  return {
    // An unnamed line comes back with an empty name: the atelier numbers it in
    // the artisan's own language. A generic "Pièce 3" invented by the model counts as unnamed.
    name: p.name && !/^pi[eè]ce\s*\d+$/i.test(String(p.name).trim()) ? String(p.name).trim() : '',
    height: Math.abs(parseFloat(String(p.height || 10))),
    width: Math.abs(parseFloat(String(p.width || 10))),
    quantity: Math.max(1, parseInt(String(p.quantity || 1), 10) || 1),
    ...(edges ? { edges } : {}),
    // Only a literal false (a blank case in the handle column) counts: a
    // string, 0 or null from the model never takes a handle off a piece.
    ...(p.handle === false ? { noHandle: true as const } : {}),
  };
}

/**
 * A handle column where no line is marked is a column read wrongly (or a
 * sheet whose column is not about this panel): taking the handle off every
 * piece would be a guess. When every piece has `noHandle` it is removed from
 * all; any other list is returned as it is.
 */
export function applyHandleColumnGuard(pieces: ReadPiece[]): ReadPiece[] {
  if (pieces.length === 0 || !pieces.every((piece) => piece.noHandle)) return pieces;
  return pieces.map(({ noHandle: _noHandle, ...rest }) => {
    void _noHandle;
    return rest;
  });
}

/** The model provider from the environment (OpenRouter first), or null without a real key. */
function provider(): { endpoint: string; model: string; headers: Record<string, string> } | null {
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const apiKey = openrouterKey || openaiKey;
  const isUsingOpenRouter = !isPlaceholder(openrouterKey);
  if (isPlaceholder(apiKey)) return null;
  return {
    endpoint: isUsingOpenRouter ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions',
    model: isUsingOpenRouter ? process.env.OPENROUTER_MODEL || 'google/gemini-3.7-flash' : 'gpt-4o-mini',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...(isUsingOpenRouter
        ? {
            'HTTP-Referer': 'https://qatlia.vercel.app',
            'X-Title': 'QatliA Cutting Optimization',
          }
        : {}),
    },
  };
}

/**
 * The sheet for the model: a photo as an image, a PDF (the bot only) as a file.
 *
 * `finest` (OpenRouter only, `original` is its own value) gives the model twice the image tokens, to
 * see the small strokes of the edges. Measured 23/12/2026 with gemini-3.8-flash on 19 customers'
 * sheets, three times each: 22 wrong edges against 46, 8 wrong sizes in both, +1100 tokens a photo
 * (scripts/compare-vision-models.js). Asking the model to describe the strokes first did not help.
 */
function sheetPart(dataUrl: string, finest: boolean) {
  return dataUrl.startsWith('data:application/pdf')
    ? { type: 'file', file: { filename: 'fiche.pdf', file_data: dataUrl } }
    : { type: 'image_url', image_url: { url: dataUrl, ...(finest ? { detail: 'original' } : {}) } };
}

/** What an answer says of itself: finish reason, tokens (reasoning included), lines read. */
function answerDiag(
  data: { choices?: Array<{ finish_reason?: unknown }>; usage?: Record<string, unknown> } | null | undefined,
  parsed: { pieces?: unknown } | null,
): Omit<ReadDiag, 'model' | 'ms'> {
  const usage = (data?.usage ?? {}) as {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    completion_tokens_details?: { reasoning_tokens?: unknown };
  };
  const num = (value: unknown) => (typeof value === 'number' ? value : undefined);
  const tokens = {
    prompt: num(usage.prompt_tokens),
    completion: num(usage.completion_tokens),
    reasoning: num(usage.completion_tokens_details?.reasoning_tokens),
  };
  const finish = data?.choices?.[0]?.finish_reason;
  return {
    finishReason: typeof finish === 'string' ? finish.slice(0, 40) : null,
    ...(tokens.prompt !== undefined || tokens.completion !== undefined ? { tokens } : {}),
    ...(parsed && Array.isArray(parsed.pieces) ? { lines: parsed.pieces.length } : {}),
  };
}

/**
 * `timeoutMs` (the bot only) puts a deadline on the model call; running out
 * of time is then an 'error' result. The site passes none, so its request and
 * its failures stay exactly as they were.
 *
 * `reasoningEffort` (the bot and the site's scan, OpenRouter only) bounds the model's hidden
 * reasoning, which counts against max_tokens: سعيد's read again (09/12/2026)
 * spent 7679 of its 8000 tokens reasoning and gave nothing, and 26 of 118
 * first reads in 3 days ran out of their 40 s. Measured 10/12/2026 on 7
 * prospects' photos with gemini-3.8-flash: « low », the same pieces in 3 to
 * 7 s, against 20 s and more without. Measured 22/12/2026 on 19 customers'
 * sheets, twice each: « low » 268 right lines of 294, « medium » 249, for
 * less than half the price (scripts/compare-vision-models.js).
 *
 * `lineBoxes` (the site's scan only) also asks where each line is on the photo.
 */
export async function readCutList(
  imageDataUrl: string,
  options: {
    readPanel?: boolean;
    easternDigits?: boolean;
    timeoutMs?: number;
    diagnose?: boolean;
    reasoningEffort?: 'low' | 'medium' | 'high';
    lineBoxes?: boolean;
  } = {},
): Promise<ReadResult> {
  const chosen = provider();
  if (!chosen) return { status: 'unavailable' };
  const { endpoint, model } = chosen;
  // A Gulf ad (12/12/2026) sends visitors to /ar: their sheets are often in ٠-٩,
  // the count column on the left. The site's scan gets the bot's reading rules.
  const readingRules = options.readPanel || options.easternDigits
    ? ORIENTATION_INSTRUCTION + EASTERN_DIGITS_INSTRUCTION + QUICK_FIVE_INSTRUCTION
    : '';
  const systemPrompt = SYSTEM_PROMPT + readingRules + (options.readPanel ? PANEL_INSTRUCTION : '')
    + (options.lineBoxes ? LINE_BOX_INSTRUCTION : '');

  const request: RequestInit = {
    method: 'POST',
    headers: chosen.headers,
    body: JSON.stringify({
      model,
      // Large cut lists (30+ rows) need room: each row is ~50 output tokens,
      // and vision models may spend hidden reasoning tokens first. 8000
      // covers a full A4 cut list without the truncation that used to yield
      // an unusable unterminated JSON (reported as "no readable measures").
      max_tokens: 8000,
      ...(options.reasoningEffort && endpoint.includes('openrouter') ? { reasoning: { effort: options.reasoningEffort } } : {}),
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: USER_PROMPT },
            sheetPart(imageDataUrl, endpoint.includes('openrouter')),
          ],
        },
      ],
    }),
  };
  if (options.timeoutMs) request.signal = AbortSignal.timeout(options.timeoutMs);

  const startedAt = Date.now();
  // The diagnosis rides on the result only when the bot asks for it: the site's results stay as they were.
  const withDiag = <T extends ReadResult>(result: T, diag: Omit<ReadDiag, 'model' | 'ms'>): T =>
    options.diagnose ? { ...result, diag: { model, ms: Date.now() - startedAt, ...diag } } : result;

  const outOfTime = (error: unknown): ReadResult => {
    const name = error instanceof Error ? error.name : '';
    if (options.timeoutMs && (name === 'TimeoutError' || name === 'AbortError')) {
      return withDiag({ status: 'error', rateLimited: false, httpStatus: 0 }, { category: 'timeout' });
    }
    throw error;
  };

  let res: Response;
  try {
    res = await fetch(endpoint, request);
  } catch (error) {
    return outOfTime(error);
  }

  if (!res.ok) {
    const errText = await res.text();
    console.error('Vision API error:', errText);
    return withDiag(await refusal(res.status, errText, 'lecture des fiches'), { category: 'http', httpStatus: res.status });
  }

  // The headers can come long before the body: the deadline may fall here too.
  let data;
  try {
    data = await res.json();
  } catch (error) {
    return outOfTime(error);
  }
  const rawContent = data.choices?.[0]?.message?.content || '';
  const parsed = extractJson(rawContent);
  if (!parsed || !Array.isArray(parsed.pieces) || parsed.pieces.length === 0) {
    // Owner, 28/11/2026: a failed scan left no trace to explain it. The
    // answer's start, never the image nor the key.
    console.warn('Vision read gave no pieces:', JSON.stringify({
      model,
      finishReason: data.choices?.[0]?.finish_reason ?? null,
      usage: data.usage ?? null,
      content: String(rawContent).slice(0, 300),
    }));
    const category = !String(rawContent).trim() ? 'empty' : !parsed ? 'bad_json' : 'no_pieces';
    return withDiag({ status: 'unreadable' }, { category, ...answerDiag(data, parsed) });
  }

  const boxes = options.lineBoxes ? photoBoxes(parsed.pieces.map((p) => p.box_2d)) : [];
  const pieces = parsed.pieces.map((p, i) => {
    const photoBox = boxes[i];
    return { ...normalizePiece(p), ...(photoBox ? { photoBox } : {}) };
  });

  return withDiag(
    {
      status: 'ok',
      pieces: applyHandleColumnGuard(pieces),
      sheet: options.readPanel ? readSheet(parsed.sheet) : null,
    },
    answerDiag(data, parsed),
  );
}

/**
 * The bot only: measurements a prospect types in WhatsApp instead of a photo
 * (22/11/2026: « 180x160/140x120/260x60 », a carpenter giving his doors one
 * message at a time). Same model and same JSON as a photo read, text only.
 */
export const TYPED_SYSTEM_PROMPT = `Tu lis un message WhatsApp où un menuisier marocain tape les mesures des pièces à couper, en darija, en arabe ou en français, parfois en plusieurs messages.
Extrais chaque pièce sous la convention : HAUTEUR × LARGEUR = QUANTITÉ, en CENTIMÈTRES (cm).

Règles impératives :
1. Une pièce a deux cotes. Une cote seule, une épaisseur (سمك, épaisseur, 18 mm) ou un prix ne sont jamais des pièces.
2. Les cotes sont en centimètres. Si elles sont visiblement en millimètres (ex : 2300 x 1200, 450 x 1950), convertis en centimètres (230 x 120, 45 x 195). Des mètres (2.80) se convertissent aussi (280).
3. La quantité : "x2" ou "× 2" après les deux cotes, "= 2", "2 حبات", "زوج" (2), "4 بيبان", "2 pièces"… Sans quantité, mets 1.
4. "name" : le nom donné à la pièce s'il y en a un (ex : "باب", "جنب", "Côté G"), sinon "". N'invente jamais de nom.
5. Le format du panneau (ex : "panneau 280x207", "لوحة 244*122", "بلاكة 2.80 × 2.07", "البانو 2800/2100") n'est JAMAIS une pièce : mets-le dans le champ "sheet": {"height": 280, "width": 207}, en cm. Une seule paire de cotes de la taille d'un panneau entier (244 x 122, 280 x 207, 300 x 122 ou plus), sans autre pièce ni quantité, est le format du panneau. Une paire suivie d'un troisième nombre (la quantité : "250/160/50", "250x160x3", "250*160*2") est toujours une pièce, jamais le panneau : "250/160/50" donne { "name": "", "height": 250, "width": 160, "quantity": 50 }.
6. Les dimensions d'un meuble entier (ماريو, دولاب, placard, armoire, cuisine : "ماريوا 200 الطول العرض 100") ne sont pas des pièces à couper : ignore-les.
7. N'invente jamais une pièce ni une cote. Si le message ne donne aucune pièce complète, retourne {"pieces": []}.
8. Retourne STRICTEMENT un objet JSON, sans "sheet" si aucun format de panneau n'est donné :
{
  "pieces": [
    { "name": "باب", "height": 195, "width": 45, "quantity": 4 },
    { "name": "", "height": 180, "width": 160, "quantity": 1 }
  ],
  "sheet": { "height": 280, "width": 207 }
}`;

export async function readTypedCutList(text: string, options: { timeoutMs?: number } = {}): Promise<ReadResult> {
  const chosen = provider();
  if (!chosen) return { status: 'unavailable' };
  const request: RequestInit = {
    method: 'POST',
    headers: chosen.headers,
    body: JSON.stringify({
      model: chosen.model,
      max_tokens: 4000,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: TYPED_SYSTEM_PROMPT },
        { role: 'user', content: `Message du menuisier :\n${text}` },
      ],
    }),
  };
  if (options.timeoutMs) request.signal = AbortSignal.timeout(options.timeoutMs);

  // The bot falls back to its assistant on any failure: never a throw.
  let res: Response;
  try {
    res = await fetch(chosen.endpoint, request);
  } catch {
    return { status: 'error', rateLimited: false, httpStatus: 0 };
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return refusal(res.status, errText, 'mesures tapées');
  }
  const data = await res.json().catch(() => null);
  const parsed = extractJson(data?.choices?.[0]?.message?.content || '');
  if (!parsed || !Array.isArray(parsed.pieces) || parsed.pieces.length === 0) return { status: 'unreadable' };
  return { status: 'ok', pieces: parsed.pieces.map(normalizePiece), sheet: readSheet(parsed.sheet) };
}

/**
 * Asked only after a bot photo read found no pieces (23/11/2026: a hand drawing
 * of a kitchen, a fitted kitchen, a cupboard were all told « take the photo
 * again »). A separate call, so the reads that work are left exactly as they
 * were. "other" since daoulasimo4 (06/12/2026: a medical analysis, told « take
 * it again »). Null for a list, an unknown answer or any failure: never a throw.
 */
export const CLASSIFY_PROMPT = `Un menuisier a envoyé cette image au lieu de la liste des pièces à couper. Dis ce qu'elle montre.
- "drawing" : un dessin, un croquis ou un plan de meuble, de cuisine ou de placard (même avec des cotes : longueur totale, largeurs des caissons).
- "furniture" : la photo d'un meuble, d'une cuisine, d'un placard ou d'une pièce de la maison.
- "list" : une liste ou un tableau de pièces avec leurs mesures, même mal photographié.
- "other" : autre chose, sans rapport avec des pièces à couper (une analyse médicale, une facture, un papier administratif, une capture d'écran, une personne, un paysage).
Pour "drawing" seulement, ajoute "carcasses" : chaque caisson dessiné avec ses cotes EXTÉRIEURES : "height" (hauteur), "width" (largeur), "depth" (profondeur), "dividers" (nombre de séparations verticales à l'intérieur), "shelves" (nombre d'étagères, tout le caisson), "doors" (nombre de portes). Ajoute "unit" : "cm" ou "mm", l'unité des cotes écrites. Un caisson dont la profondeur n'est pas écrite n'est pas mis. Un meuble d'angle, des tiroirs, ou autre chose que des caissons avec étagères, portes et séparations : "carcasses": [].
Pour les autres réponses, "carcasses": [].
Retourne STRICTEMENT un objet JSON : {"kind": "drawing", "unit": "cm", "carcasses": [{"height": 200, "width": 240, "depth": 60, "dividers": 2, "shelves": 3, "doors": 6}]}`;

/** One carcass read on a drawing, outside sizes in cm (src/lib/whatsapp/drawing-pieces.ts). */
export interface DrawnCarcass {
  height: number;
  width: number;
  depth: number;
  dividers: number;
  shelves: number;
  doors: number;
}

const positive = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
const count = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0);

const MM_ABOVE = 300;

/** The carcasses of the classify answer, in cm; a carcass without its three sizes is left out. */
export function parseCarcasses(raw: unknown): DrawnCarcass[] {
  if (!raw || typeof raw !== 'object') return [];
  const { unit, carcasses } = raw as { unit?: unknown; carcasses?: unknown };
  if (!Array.isArray(carcasses)) return [];
  const out: DrawnCarcass[] = [];
  for (const item of carcasses) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const height = positive(c.height);
    const width = positive(c.width);
    const depth = positive(c.depth);
    if (height === null || width === null || depth === null) continue;
    // No piece of furniture is 3 m high or wide: bigger numbers without their unit are millimetres.
    const mm = unit === 'mm' || (unit !== 'cm' && Math.max(height, width, depth) > MM_ABOVE);
    const cm = (n: number) => Math.round(n * (mm ? 0.1 : 1) * 10) / 10;
    out.push({ height: cm(height), width: cm(width), depth: cm(depth), dividers: count(c.dividers), shelves: count(c.shelves), doors: count(c.doors) });
  }
  return out;
}

export async function classifyPhoto(imageDataUrl: string, options: { timeoutMs: number }): Promise<NotAListKind | null> {
  return (await classifyImage(imageDataUrl, options))?.kind ?? null;
}

/** What the image shows and, for a drawing, its carcasses. Null for a list, an unknown answer or any failure. */
export async function classifyImage(
  imageDataUrl: string,
  options: { timeoutMs: number },
): Promise<{ kind: NotAListKind; carcasses: DrawnCarcass[] } | null> {
  const chosen = provider();
  if (!chosen) return null;
  try {
    const res = await fetch(chosen.endpoint, {
      method: 'POST',
      headers: chosen.headers,
      signal: AbortSignal.timeout(options.timeoutMs),
      body: JSON.stringify({
        model: chosen.model,
        max_tokens: 800,
        // The hidden reasoning counts against the tokens (see readCutList): a cut answer loses the kind.
        ...(chosen.endpoint.includes('openrouter') ? { reasoning: { effort: 'low' } } : {}),
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: CLASSIFY_PROMPT },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content: string = data?.choices?.[0]?.message?.content || '';
    const parsed = extractJson(content) as { kind?: unknown } | null;
    // Cut short: the kind still says which text to send, without carcasses.
    const kind = parsed?.kind ?? /"kind"\s*:\s*"(drawing|furniture|other)"/.exec(content)?.[1];
    if (kind !== 'drawing' && kind !== 'furniture' && kind !== 'other') return null;
    return { kind, carcasses: kind === 'drawing' ? parseCarcasses(parsed) : [] };
  } catch {
    return null;
  }
}
