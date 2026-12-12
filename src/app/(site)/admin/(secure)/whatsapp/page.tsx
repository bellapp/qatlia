import { requireAdminPage } from '@/lib/admin/auth';
import { getAdminDb } from '@/lib/admin/db';
import { formatDateTime } from '@/lib/admin/format';
import {
  DESIGN_WINDOW_DAYS,
  FAILED_READS_LIMIT,
  getDesignPhotoStats,
  listFailedPhotoReads,
  type FailedPhotoRead,
} from '@/lib/admin/whatsapp-reads';
import { Badge, Notice } from '../ui';

export const dynamic = 'force-dynamic';

/** What each category means, in the owner's words. */
const CATEGORY_LABELS: Record<string, string> = {
  timeout: 'Délai dépassé',
  http: 'Refus du fournisseur',
  empty: 'Réponse vide',
  bad_json: 'Réponse illisible (souvent coupée)',
  no_pieces: 'Aucune pièce trouvée',
};

const seconds = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)} s`);

function category(row: FailedPhotoRead): string {
  if (row.notAList === 'drawing') return 'Dessin du meuble';
  if (row.notAList === 'furniture') return 'Photo du meuble';
  if (row.notAList === 'other') return 'Autre image (pas une liste)';
  if (row.notAList === 'dimensions') return 'Dimensions du meuble tapées (liste proposée)';
  if (row.media) return `Téléchargement : ${row.media.reason ?? '?'}${row.media.status !== undefined ? ` (${row.media.status})` : ''}`;
  if (row.category) return CATEGORY_LABELS[row.category] ?? row.category;
  return 'Non détaillé';
}

function tokens(row: FailedPhotoRead): string {
  if (!row.tokens) return '—';
  const parts = [
    row.tokens.prompt !== undefined ? `entrée ${row.tokens.prompt}` : null,
    row.tokens.completion !== undefined ? `sortie ${row.tokens.completion}` : null,
    row.tokens.reasoning !== undefined ? `raisonnement ${row.tokens.reasoning}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

export default async function WhatsAppReadsPage() {
  await requireAdminPage('/admin/whatsapp');
  const db = getAdminDb();
  const [result, design] = db ? await Promise.all([listFailedPhotoReads(db), getDesignPhotoStats(db)]) : [null, null];

  return (
    <>
      <h1 className="text-xl font-black text-white">Lectures WhatsApp ratées</h1>

      <section className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-1.5">
        <h2 className="text-sm font-black text-white">Dessins et photos de meuble ({DESIGN_WINDOW_DAYS} derniers jours)</h2>
        {!design || design.status === 'error' ? (
          <Notice tone="error">Impossible de compter les dessins.</Notice>
        ) : (
          <p className="text-sm text-slate-300">
            Dessins : <strong className="text-white">{design.stats.drawings}</strong> · Photos de meuble :{' '}
            <strong className="text-white">{design.stats.furniture}</strong> · Ont ensuite eu un plan :{' '}
            <strong className="text-white">{design.stats.laterPlan}</strong> sur{' '}
            <strong className="text-white">{design.stats.numbers}</strong> numéros
          </p>
        )}
        <p className="text-[11px] text-slate-400">
          Seules les photos lues par le bot sont comptées : après la lecture gratuite d’un numéro, ses photos ne sont plus
          lues.
        </p>
      </section>

      <p className="text-xs text-slate-400">
        Les {FAILED_READS_LIMIT} dernières photos de fiche que le bot n’a pas lues, avec la raison. L’identifiant du média
        permet de retrouver la photo dans YCloud.
      </p>

      {!result || result.status === 'error' ? (
        <Notice tone="error">Impossible de charger les lectures ratées.</Notice>
      ) : result.rows.length === 0 ? (
        <Notice tone="info">Aucune lecture ratée.</Notice>
      ) : (
        <ul className="space-y-2.5">
          {result.rows.map((row) => (
            <li key={row.id} className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span dir="ltr" className="font-mono font-black text-sm text-amber-400">
                    {row.whatsapp ?? '—'}
                  </span>
                  <Badge className="bg-rose-500/15 text-rose-300 border-rose-500/30">{category(row)}</Badge>
                  {row.attempt === 'again' ? (
                    <Badge className="bg-white/5 text-slate-300 border-white/10">Relance</Badge>
                  ) : null}
                </div>
                <span className="text-[11px] text-slate-400">{formatDateTime(row.createdAt)}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1 text-[11px] text-slate-400">
                <span>
                  Raison : <strong dir="ltr" className="text-slate-200">{row.reason ?? '—'}</strong>
                </span>
                <span>
                  Durée totale : <strong className="text-slate-200">{seconds(row.ms)}</strong> · modèle :{' '}
                  <strong className="text-slate-200">{seconds(row.readMs)}</strong>
                </span>
                <span>
                  Modèle : <strong dir="ltr" className="text-slate-200">{row.model ?? '—'}</strong>
                </span>
                <span>
                  Fin : <strong dir="ltr" className="text-slate-200">{row.finishReason ?? '—'}</strong>
                  {row.httpStatus !== null ? (
                    <>
                      {' '}
                      · HTTP <strong className="text-slate-200">{row.httpStatus}</strong>
                    </>
                  ) : null}
                </span>
                <span>
                  Tokens : <strong className="text-slate-200">{tokens(row)}</strong>
                </span>
                <span>
                  Lignes lues : <strong className="text-slate-200">{row.lines ?? '—'}</strong>
                </span>
                <span className="sm:col-span-2 md:col-span-3">
                  Média WhatsApp : <strong dir="ltr" className="font-mono text-slate-200 break-all">{row.mediaId ?? '—'}</strong>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
