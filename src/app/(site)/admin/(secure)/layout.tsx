import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { getAdminUser } from '@/lib/admin/auth';
import { AdminNav } from './AdminNav';

/**
 * Shell of the account-protected back office.
 *
 * The guard lives in each page (requireAdminPage with its own path), so a
 * visitor comes back to the page they asked for after logging in. The layout
 * only decides whether to draw the shell: for anyone but an admin it renders
 * the page alone, which redirects or answers 404 before reading any data.
 */
export const dynamic = 'force-dynamic';

export default async function SecureAdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getAdminUser();
  if (!admin) return <>{children}</>;

  return (
    // The back office is French whatever the site's language: left to right
    // even when the visitor reads the site in Arabic (owner report, 2026-12-08:
    // columns reversed, « % 49,6 », hints jumbled). Arabic names and pieces
    // inside still lay out right to left within their own text.
    <div dir="ltr" lang="fr" className="min-h-screen bg-[#0B1220] text-slate-200 font-sans antialiased px-4 py-5 md:px-8 md:py-8">
      <div className="max-w-6xl mx-auto space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-300 transition-colors">
              <ArrowLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" />
              Site
            </Link>
            <span className="flex items-center gap-1.5 text-base font-black text-white">
              <ShieldCheck className="w-4 h-4 text-amber-400" aria-hidden="true" />
              QatliA — Back office
            </span>
          </div>
          <span className="text-[11px] text-slate-500 truncate max-w-full">{admin.email}</span>
        </header>
        <AdminNav />
        <main className="space-y-5">{children}</main>
      </div>
    </div>
  );
}
