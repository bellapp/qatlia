import Link from 'next/link';
import { requireAdminPage } from '@/lib/admin/auth';
import { getAdminDb } from '@/lib/admin/db';
import {
  dailyTotals,
  formatShare,
  getIndicators,
  jobsPerCutter,
  share,
  sourceLabel,
} from '@/lib/admin/indicators';
import { MigrationBanner, Notice, Section, Stat } from '../ui';
import { SortableTable } from '../SortableTable';

export const dynamic = 'force-dynamic';

const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** "lun. 08/12" from a Casablanca day "2026-12-08": read as a calendar date, never shifted by a time zone. */
function dayLabel(yyyyMmDd: string, withWeekday = true): string {
  const [year, month, day] = yyyyMmDd.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const date = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  return withWeekday && weekday ? `${weekday} ${date}` : date;
}

const monthLabel = (yyyyMm: string) => {
  const [year, month] = yyyyMm.split('-');
  const index = Number(month) - 1;
  return MONTHS[index] ? `${MONTHS[index]} ${year}` : yyyyMm;
};

/** A count and its share in grey: « 5 · 25 % ». */
function CountShare({ count, of }: { count: number; of: number }) {
  return (
    <>
      {count} <span className="text-slate-500">· {formatShare(share(count, of))}</span>
    </>
  );
}

/** A figure, or a grey « — » for zero and for a figure the database does not give yet (before 028). */
const dash = (n: number | null) => (n !== null && n > 0 ? n : <span className="text-slate-600">—</span>);

/** Images read on the site, then the WhatsApp bot's in grey: « 6 + 1 WA ». */
function Images({ site, whatsapp }: { site: number | null; whatsapp: number | null }) {
  return (
    <>
      {dash(site)}
      {whatsapp !== null && whatsapp > 0 ? <span className="text-slate-500"> + {whatsapp} WA</span> : null}
    </>
  );
}

/** A client's credits of the day, in grey under the day's cutting jobs: « 15 cr. ». Nothing when none. */
function DayCredits({ credits }: { credits: number | null }) {
  if (credits === null || !(credits > 0)) return null;
  return <div className="text-[11px] text-slate-500">{credits} cr.</div>;
}

export default async function AdminIndicatorsPage() {
  await requireAdminPage('/admin/indicateurs');
  const db = getAdminDb();
  if (!db) {
    return <Notice tone="error">Base non configurée : NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis.</Notice>;
  }
  const result = await getIndicators(db);
  if (result.status === 'migration_missing') return <MigrationBanner migration="027" />;
  if (result.status === 'error') return <Notice tone="error">Impossible de calculer les indicateurs.</Notice>;

  const { daily, week, users, activation, cohorts, sources } = result.indicators;
  const totals = dailyTotals(daily);
  const today = daily[daily.length - 1];

  return (
    <>
      <h1 className="text-xl font-black text-white">Indicateurs</h1>

      <Section title="Activation" aside="comptes créés depuis 30 jours">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <Stat label="Inscrits 30 j" value={activation.signups} />
          <Stat
            label="Photo lue en 24 h"
            value={formatShare(share(activation.read24h, activation.signups))}
            hint={`${activation.read24h} compte${activation.read24h > 1 ? 's' : ''} · ${activation.readEver} depuis l’inscription`}
          />
          <Stat
            label="Plan calculé en 24 h"
            value={formatShare(share(activation.plan24h, activation.signups))}
            hint={`${activation.plan24h} compte${activation.plan24h > 1 ? 's' : ''} · ${activation.planEver} depuis l’inscription`}
            tone="good"
          />
          <Stat
            label="Ont payé"
            value={formatShare(share(activation.paid, activation.signups))}
            hint={`${activation.paid} compte${activation.paid > 1 ? 's' : ''}`}
          />
        </div>
      </Section>

      <Section
        title="Par jour"
        aside="14 derniers jours · une analyse = jusqu’à 4 images d’une même liste · un débitage = une liste de pièces calculée, relances comptées une fois"
      >
        <div className="overflow-x-auto">
          <SortableTable
            minWidth={720}
            columns={[
              { label: 'Jour' },
              { label: 'Inscrits', align: 'end' },
              { label: 'Analyses photo', align: 'end' },
              { label: 'Images lues', align: 'end' },
              { label: 'Crédits consommés', align: 'end' },
              { label: 'Débitages', align: 'end' },
              { label: 'Clients', align: 'end' },
              { label: 'Débitages / client', align: 'end' },
            ]}
            initial={{ col: 0, dir: 'desc' }}
            rows={daily.map((row) => {
              const perCutter = jobsPerCutter(row);
              return {
                key: row.day,
                highlight: row === today,
                cells: [
                  <span key="day">
                    {dayLabel(row.day)}
                    {row === today ? <span className="text-slate-500"> · aujourd’hui</span> : null}
                  </span>,
                  dash(row.signups),
                  dash(row.reads),
                  <Images key="images" site={row.images} whatsapp={row.waImages} />,
                  dash(row.credits),
                  dash(row.jobs),
                  dash(row.cutters),
                  perCutter === null ? dash(null) : perCutter.toLocaleString('fr-FR', { maximumFractionDigits: 1 }),
                ],
                sort: [
                  row.day,
                  row.signups,
                  row.reads,
                  row.images === null && row.waImages === null ? null : (row.images ?? 0) + (row.waImages ?? 0),
                  row.credits,
                  row.jobs,
                  row.cutters,
                  perCutter,
                ],
              };
            })}
            footer={[
              'Total 14 j',
              totals.signups,
              totals.reads,
              <Images key="images" site={totals.images} whatsapp={totals.waImages} />,
              dash(totals.credits),
              totals.jobs,
              null,
              null,
            ]}
            empty="Aucun jour."
          />
        </div>
      </Section>

      <Section
        title="Débitages par client et par jour"
        aside="7 derniers jours · les 25 clients qui débitent le plus · en gris, les crédits consommés ce jour-là"
      >
        <div className="overflow-x-auto">
          <SortableTable
            minWidth={560}
            columns={[
              { label: 'Client', firstDir: 'asc' },
              ...week.map((day) => ({ label: dayLabel(day), align: 'end' as const })),
              { label: 'Total', align: 'end' },
              { label: 'Par jour', align: 'end' },
              { label: 'Crédits 7 j', align: 'end' },
            ]}
            initial={{ col: week.length + 1, dir: 'desc' }}
            rows={users.map((user) => ({
              key: user.userId,
              cells: [
                <div key="client">
                  <Link href={`/admin/clients/${user.userId}`} className="font-semibold text-slate-200 hover:text-amber-400">
                    {user.name || user.email || user.userId}
                  </Link>
                  {user.name && user.email ? <div className="text-[11px] text-slate-500 break-all">{user.email}</div> : null}
                </div>,
                ...user.days.map((jobs, index) => (
                  <div key={week[index]}>
                    {dash(jobs)}
                    <DayCredits credits={user.creditDays?.[index] ?? null} />
                  </div>
                )),
                <strong key="total" className="text-slate-200">{user.total}</strong>,
                (user.total / week.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 }),
                <strong key="credits" className="text-slate-200">{dash(user.credits)}</strong>,
              ],
              sort: [user.name || user.email || user.userId, ...user.days, user.total, user.total, user.credits],
            }))}
            empty="Aucun débitage sur les 7 derniers jours."
          />
        </div>
      </Section>

      <Section title="Conversion par mois d’inscription" aside="un mois « en cours » a encore des comptes de moins de 30 jours">
        <div className="overflow-x-auto">
          <SortableTable
            minWidth={480}
            columns={[
              { label: 'Mois d’inscription' },
              { label: 'Inscrits', align: 'end' },
              { label: 'Plan en 7 j', align: 'end' },
              { label: 'Payé en 30 j', align: 'end' },
            ]}
            initial={{ col: 0, dir: 'desc' }}
            rows={cohorts.map((cohort) => ({
              key: cohort.month,
              cells: [
                <span key="month">
                  {monthLabel(cohort.month)}
                  {cohort.complete ? null : <span className="text-amber-400/80"> · en cours</span>}
                </span>,
                cohort.signups,
                <CountShare key="plan" count={cohort.plan7d} of={cohort.signups} />,
                <CountShare key="paid" count={cohort.paid30d} of={cohort.signups} />,
              ],
              sort: [cohort.month, cohort.signups, cohort.plan7d, cohort.paid30d],
            }))}
            empty="Aucun mois."
          />
        </div>
      </Section>

      <Section title="Par provenance" aside="la provenance est celle du lien suivi avant l’inscription">
        <div className="overflow-x-auto">
          {/* No column marked at first: the database already orders the sources. */}
          <SortableTable
            minWidth={560}
            columns={[
              { label: 'Provenance', firstDir: 'asc' },
              { label: 'Inscrits 30 j', align: 'end' },
              { label: 'Avec un plan', align: 'end' },
              { label: 'Ont payé', align: 'end' },
              { label: 'Inscrits total', align: 'end' },
              { label: 'Payants total', align: 'end' },
            ]}
            rows={sources.map((source) => ({
              key: source.source,
              cells: [
                <span key="source" className="font-semibold text-slate-200">{sourceLabel(source.source)}</span>,
                source.signupsD30,
                <CountShare key="plan" count={source.planD30} of={source.signupsD30} />,
                <CountShare key="paid" count={source.paidD30} of={source.signupsD30} />,
                source.signupsTotal,
                <CountShare key="paidTotal" count={source.paidTotal} of={source.signupsTotal} />,
              ],
              sort: [sourceLabel(source.source), source.signupsD30, source.planD30, source.paidD30, source.signupsTotal, source.paidTotal],
            }))}
            empty="Aucun compte."
          />
        </div>
      </Section>
    </>
  );
}
