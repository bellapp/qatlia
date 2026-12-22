/**
 * The model, asked whether a message gives the prospect's panel size, only when
 * the rule (panel-size.ts) finds none in a message that may give one (owner's
 * call, 13/12/2026: the rule first, the model for what it misses). Its answer
 * goes through the same panel sizes; out of time, refused (402/403 when the
 * OpenRouter credit is spent) or unreadable, there is no panel and the bot goes
 * on as before.
 */

import type { ReadSheet } from '@/lib/vision/read-cut-list';
import type { WhatsAppConfig } from '@/lib/whatsapp/config';
import { panelInRange, type AskPanel } from '@/lib/whatsapp/panel-size';

export const PANEL_MODEL_TIMEOUT_MS = 4000;

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const SITE_URL = 'https://qatlia.ma';
const MAX_TEXT_CHARS = 500;

const SYSTEM_PROMPT = [
  'Tu lis un message WhatsApp envoyé par un menuisier marocain (darija, arabe, français ou darija en lettres latines).',
  "Dis si ce message donne la taille d'un panneau entier (la grande plaque de bois, mélaminé ou MDF qu'on découpe), par exemple 280 x 210 ou 244 x 122, ou d'un demi-panneau, par exemple 280 x 105.",
  "Une pièce à découper, un meuble, un prix, une quantité ou une question ne sont pas un panneau.",
  'Réponds uniquement en JSON : {"panel":{"long":<cm>,"short":<cm>}} si le message donne la taille du panneau, en centimètres, sinon {"panel":null}.',
].join('\n');

type Outcome = 'found' | 'none' | 'rejected' | 'error';

function parse(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    const first = content.indexOf('{');
    const last = content.lastIndexOf('}');
    if (first === -1 || last <= first) return null;
    try {
      return JSON.parse(content.slice(first, last + 1));
    } catch {
      return null;
    }
  }
}

function sheetFrom(answer: unknown): { outcome: Outcome; sheet: ReadSheet | null } {
  if (!answer || typeof answer !== 'object' || !('panel' in answer)) return { outcome: 'error', sheet: null };
  const panel = (answer as { panel: unknown }).panel;
  if (panel === null) return { outcome: 'none', sheet: null };
  const { long, short } = (panel ?? {}) as { long?: unknown; short?: unknown };
  if (typeof long !== 'number' || typeof short !== 'number') return { outcome: 'error', sheet: null };
  const sheet = panelInRange(long, short);
  return { outcome: sheet ? 'found' : 'rejected', sheet };
}

/** The bot's model as an AskPanel; undefined without an OpenRouter key (the rule alone then). */
export function panelAsker(config: Pick<WhatsAppConfig, 'openrouterKey' | 'model'>): AskPanel | undefined {
  const apiKey = config.openrouterKey;
  if (!apiKey) return undefined;
  return (text) => askPanelSize({ text, apiKey, model: config.model });
}

/** The panel size the model reads in a message; null when none, out of a panel's sizes, or on any failure. */
export async function askPanelSize(input: {
  text: string;
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<ReadSheet | null> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let outcome: Outcome = 'error';
  let sheet: ReadSheet | null = null;
  try {
    const response = await fetchImpl(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${input.apiKey}`,
        'HTTP-Referer': SITE_URL,
        'X-Title': 'QatliA WhatsApp',
      },
      body: JSON.stringify({
        model: input.model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: input.text.slice(0, MAX_TEXT_CHARS) },
        ],
        response_format: { type: 'json_object' },
        reasoning: { effort: 'low', exclude: true },
        max_tokens: 200,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(input.timeoutMs ?? PANEL_MODEL_TIMEOUT_MS),
    });
    if (response.ok) {
      const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content ?? '';
      ({ outcome, sheet } = sheetFrom(parse(content)));
    }
  } catch {
    outcome = 'error';
    sheet = null;
  }
  // Never the prospect's text in the logs: only what the model found.
  console.log(`[whatsapp] panel: model ${outcome}`);
  return sheet;
}
