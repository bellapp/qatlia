import type { Catalog } from './fr';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]> };

/**
 * Morocco's Arabic (owner, 2026-12-14): what /ar says differently from the
 * standard Arabic of `ar.ts`, which /ar-sa and the whole app speak. Only the
 * storefront is rewritten here (home, sign-up, prices); a key left out falls
 * back to the standard string.
 *
 * Darija wording rules: كاطليا, رصيد (never كريدي), ورقة العبار (never فيشة),
 * « صوّرها بالتيليفون », never what an action costs in credits.
 */
export const arMa: DeepPartial<Catalog> = {
  hero: {
    titleHighlight: 'والديبيتاج في ثوانٍ.',
  },
  video: {
    posterSub: 'من ورقة القياسات إلى مخطط القطع · بالدارجة',
  },
  faq2: {
    q7: 'أي برنامج لتحسين تقطيع ألواح الخشب في المغرب؟',
    a7: 'كاطليا برنامج على الإنترنت لتحسين التقطيع، للنجّارين ولمحلات الألواح التي تقطع لزبنائها في المغرب: لوح ⁦278 × 208⁩ سم افتراضياً، الأثمنة بالدرهم، والواجهة بالعربية والفرنسية. يحسب مخطط القطع لألواح الميلامين وMDF والخشب المعاكس، مع سمك المنشار واتجاه العروق والحواف.',
  },
  footer: {
    tagline: 'تحسين القطع للنجارين · المغرب',
  },
  auth: {
    whatsapp: 'دخل بواتساب',
  },
};
