import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { CREDIT_PACKS, PackId } from '@/lib/billing/catalog';
import { buildCheckoutParams, resolveCheckoutOrigin } from '@/lib/billing/checkout-params';
import { allowDemoCheckout, creemProductsFor, getCardProvider, getCreemConfig, isStripeConfigured } from '@/lib/billing/config';
import { cardCurrencyFor } from '@/lib/currency';
import { resolveRequestCurrency } from '@/lib/currency-server';
import { buildCreemCheckoutBody, withCreemCheckoutLocale } from '@/lib/billing/creem';
import { getStripe } from '@/lib/billing/stripe-client';
import { cardPaymentShown } from '@/lib/billing/payment-methods';

export const dynamic = 'force-dynamic';

/**
 * Which card provider is live, so the credits page can show the price that
 * provider will actually charge (USD or EUR through Creem, MAD through Stripe).
 */
export async function GET() {
  const provider = getCardProvider();
  // Whether a euro account pays in euros (all four euro products configured)
  // or the dollar price: the card line must show what will be charged.
  const euroCard = provider === 'creem' && getCreemConfig()?.productsEUR != null;
  // Whether the credits page offers the card at all (the owner's switch in Vercel).
  const cardShown = cardPaymentShown(process.env.CARD_PAYMENT_SHOWN);
  return NextResponse.json({ provider, euroCard, cardShown });
}

// The buyer is resolved from the Supabase session, never from the request body:
// a client-supplied user id would let anyone credit an arbitrary account.
const CheckoutSchema = z.object({
  packId: z.enum(['starter', 'standard', 'pro', 'atelier_max']),
  // The QatliA interface language, so the Creem checkout opens in it too.
  // Optional: an older page without it still gets a checkout (in French).
  locale: z.enum(['fr', 'en', 'ar']).optional(),
});

export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: 'AUTH_REQUIRED', message: 'Connectez-vous pour acheter des crédits.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = CheckoutSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: 'INVALID_PACK_SELECTION' }, { status: 400 });
    }

    const pack = CREDIT_PACKS[parsed.data.packId as PackId];

    const creem = getCreemConfig();
    if (creem) {
      const origin = resolveCheckoutOrigin({
        configured: process.env.NEXT_PUBLIC_APP_URL,
        requestOrigin: req.headers.get('origin'),
        production: process.env.NODE_ENV === 'production',
      });
      if (!origin) {
        return NextResponse.json({ error: 'PAYMENT_CONFIGURATION_ERROR' }, { status: 503 });
      }

      // The account currency is read here, never taken from the request: a
      // euro account gets the euro product, everyone else the dollar one.
      const currency = await resolveRequestCurrency(req, user.id);
      const products = creemProductsFor(creem, cardCurrencyFor(currency, creem.productsEUR !== null));

      const body = buildCreemCheckoutBody({
        pack,
        productId: products[pack.id],
        userId: user.id,
        userEmail: user.email,
        origin,
        requestId: randomUUID(),
      });

      const res = await fetch(`${creem.apiBase}/v1/checkouts`, {
        method: 'POST',
        headers: { 'x-api-key': creem.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const checkout = (await res.json().catch(() => null)) as { checkout_url?: unknown } | null;
      if (!res.ok || typeof checkout?.checkout_url !== 'string') {
        console.error('Creem checkout failed with status', res.status);
        return NextResponse.json(
          { error: 'CHECKOUT_FAILED', message: 'Impossible de créer le paiement.' },
          { status: 502 }
        );
      }

      return NextResponse.json({ success: true, url: withCreemCheckoutLocale(checkout.checkout_url, parsed.data.locale) });
    }

    if (!isStripeConfigured()) {
      // Never mint a link that looks like a successful purchase in production.
      if (!allowDemoCheckout()) {
        return NextResponse.json(
          {
            error: 'PAYMENT_UNAVAILABLE',
            message: 'Le paiement est momentanément indisponible. Réessayez plus tard.',
          },
          { status: 503 }
        );
      }
      const demoOrigin = resolveCheckoutOrigin({
        configured: process.env.NEXT_PUBLIC_APP_URL,
        requestOrigin: req.headers.get('origin'),
        production: process.env.NODE_ENV === 'production',
      });
      return NextResponse.json({
        success: true,
        mode: 'demo',
        url: `${demoOrigin || 'http://localhost:3001'}/credits/success?demo=true&pack=${pack.id}`,
      });
    }

    const origin = resolveCheckoutOrigin({
      configured: process.env.NEXT_PUBLIC_APP_URL,
      requestOrigin: req.headers.get('origin'),
      production: process.env.NODE_ENV === 'production',
    });
    if (!origin) {
      return NextResponse.json({ error: 'PAYMENT_CONFIGURATION_ERROR' }, { status: 503 });
    }

    const params = buildCheckoutParams({
      pack,
      userId: user.id,
      userEmail: user.email,
      origin,
    });

    const stripe = getStripe(process.env.STRIPE_SECRET_KEY as string);
    // The pure builder produces exactly the Stripe shape; the cast only bridges
    // the SDK's deeply-literal parameter types.
    const session = await stripe.checkout.sessions.create(
      params as unknown as Parameters<typeof stripe.checkout.sessions.create>[0]
    );

    return NextResponse.json({ success: true, url: session.url });
  } catch (error: unknown) {
    console.error('Checkout error:', error);
    return NextResponse.json(
      { error: 'CHECKOUT_FAILED', message: 'Impossible de créer le paiement.' },
      { status: 500 }
    );
  }
}
