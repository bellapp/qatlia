import Link from 'next/link';
import { requireAdminPage } from '@/lib/admin/auth';
import { getAdminDb } from '@/lib/admin/db';
import { RUN_LIMIT, getDebitages, parseDebitageRange, type DebitagePreset } from '@/lib/admin/debitages';
import { formatDateTime } from '@/lib/admin/format';
import { Badge, Notice, Section, Stat } from '../ui';
import { SortableTable } from '../SortableTable';

export const dynamic = 'force-dynamic';

const PRESET_LABELS: Record<DebitagePreset, string> = { heure: 'Dernière heure', aujourdhui: 'Aujourd’hui', hier: 'Hier' };

export default async function DebitagesPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  await requireAdminPage('/admin/debitages');
  const parsed = parseDebitageRange(searchParams, new Date());
  const fields = parsed.status === 'ok' ? parsed.range : parsed;
  const preset = parsed.status === 'ok' ? parsed.range.preset : null;
  const db = getAdminDb();
  const result = db && parsed.status === 'ok' ? await getDebitages(db, parsed.range) : null;

  return (
    <>
      <h1 className="text-xl font-black text-white">Débitages</h1>

      <div className="flex flex-wrap items-end gap-3">
        <form method="get" action="/admin/debitages" className="flex flex-wrap items-end gap-2">
          {(['du', 'au'] as const).map((name) => (
            <label key={name} className="space-y-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <span className="block">{name}</span>
              <input
                // A new range from a quick link must replace what the field shows.
                key={fields[name]}
                type="datetime-local"
                name={name}
                required
                defaultValue={fields[name]}
                className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-normal text-slate-200 outline-none focus:border-amber-500/40 [color-scheme:dark]"
              />
            </label>
          ))}
          <button type="submit" className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-black text-[11px] font-black uppercase tracking-wider">
            Afficher
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Plages rapides">
          {(Object.keys(PRESET_LABELS) as DebitagePreset[]).map((key) => (
            <Link
              key={key}
              href={`/admin/debitages?p=${key}`}
              aria-current={preset === key ? 'true' : undefined}
              className={`px-2.5 py-2 rounded-lg text-[11px] font-bold transition-colors ${
                preset === key ? 'bg-white/15 text-white' : 'bg-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              {PRESET_LABELS[key]}
            </Link>
          ))}
        </div>
      </div>
      <p className="text-[11px] text-slate-500">
        Heure du Maroc, les deux minutes comprises. Un débitage = une liste de pièces calculée ; la même liste recalculée le même jour compte une fois.
      </p>

      {parsed.status === 'invalid' ? <Notice tone="warn">Indiquez une date et une heure de début et de fin.</Notice> : null}
      {parsed.status === 'reversed' ? <Notice tone="warn">La fin est avant le début : corrigez la plage.</Notice> : null}
      {!db ? <Notice tone="error">Base non configurée : NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis.</Notice> : null}
      {result?.status === 'error' ? <Notice tone="error">Impossible de charger les débitages.</Notice> : null}

      {result?.status === 'ok' ? (
        <>
          {result.truncated ? (
            <Notice tone="warn">
              Plage trop large : seuls les {RUN_LIMIT.toLocaleString('fr-FR')} derniers calculs sont comptés. Choisissez une plage plus courte.
            </Notice>
          ) : null}
          <div className="grid grid-cols-3 gap-2.5">
            <Stat label="Débitages" value={result.debitages.length} tone="good" />
            <Stat label="Clients" value={new Set(result.debitages.map((d) => d.userId)).size} />
            <Stat label="Calculs" value={result.runs} hint="relances comprises" />
          </div>
          <Section title="Liste">
            <div className="overflow-x-auto">
              <SortableTable
                minWidth={820}
                columns={[
                  { label: 'Heure' },
                  { label: 'Client', firstDir: 'asc' },
                  { label: 'Projet', firstDir: 'asc' },
                  { label: 'Origine', firstDir: 'asc' },
                  { label: 'Pièces', align: 'end' },
                  { label: 'Panneaux', align: 'end' },
                  { label: 'Chute', align: 'end' },
                  { label: 'Calculs', align: 'end' },
                ]}
                initial={{ col: 0, dir: 'desc' }}
                rows={result.debitages.map((job) => {
                  const client = result.clients[job.userId];
                  const clientLabel = client?.name || client?.email || job.userId;
                  return {
                    key: job.projectId,
                    cells: [
                      <span key="h" className="whitespace-nowrap tabular-nums">{formatDateTime(job.lastRunAt)}</span>,
                      <div key="c">
                        <Link href={`/admin/clients/${job.userId}`} className="font-semibold text-slate-200 hover:text-amber-400">
                          {clientLabel}
                        </Link>
                        {client?.name && client.email ? <div className="text-[11px] text-slate-500 break-all">{client.email}</div> : null}
                      </div>,
                      <Link
                        key="p"
                        href={`/admin/clients/${job.userId}/projets/${job.projectId}`}
                        className="font-semibold text-slate-200 hover:text-amber-400 break-words"
                      >
                        {job.name}
                      </Link>,
                      job.whatsapp ? (
                        <Badge key="o" className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30">WhatsApp</Badge>
                      ) : (
                        'Site'
                      ),
                      job.pieceCount,
                      job.sheetsUsed ?? '—',
                      job.wastePercentage === null ? '—' : `${job.wastePercentage.toFixed(1)} %`,
                      job.runs,
                    ],
                    sort: [
                      Date.parse(job.lastRunAt),
                      clientLabel,
                      job.name,
                      job.whatsapp ? 'WhatsApp' : 'Site',
                      job.pieceCount,
                      job.sheetsUsed,
                      job.wastePercentage,
                      job.runs,
                    ],
                  };
                })}
                empty="Aucun débitage dans cette plage."
              />
            </div>
          </Section>
        </>
      ) : null}
    </>
  );
}
