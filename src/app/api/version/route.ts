import { NextResponse } from 'next/server';
import { APP_VERSION } from '@/lib/app-update';

export const dynamic = 'force-dynamic';

/** The version in production, for the pages left open (src/lib/app-update.ts). */
export async function GET() {
  return NextResponse.json({ version: APP_VERSION }, { headers: { 'Cache-Control': 'no-store' } });
}
