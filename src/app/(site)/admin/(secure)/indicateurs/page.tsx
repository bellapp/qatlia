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
import { EmptyRow, MigrationBanner, Notice, Section, Stat, td, th } from '../ui';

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

const num = `${td} text-end tabular-nums`;
const numHead = `${th} text-end`;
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
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className={th}>Jour</th>
                <th className={numHead}>Inscrits</th>
                <th className={numHead}>Analyses photo</th>
                <th className={numHead}>Images lues</th>
                <th className={numHead}>Crédits consommés</th>
                <th className={numHead}>Débitages</th>
                <th className={numHead}>Clients</th>
                <th className={numHead}>Débitages / client</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {[...daily].reverse().map((row) => {
                const perCutter = jobsPerCutter(row);
                return (
                  <tr key={row.day} className={row === today ? 'bg-white/[0.03]' : undefined}>
                    <td className={td}>
                      {dayLabel(row.day)}
                      {row === today ? <span className="text-slate-500"> · aujourd’hui</span> : null}
                    </td>
                    <td className={num}>{dash(row.signups)}</td>
                    <td className={num}>{dash(row.reads)}</td>
                    <td className={num}>
                      <Images site={row.images} whatsapp={row.waImages} />
                    </td>
                    <td className={num}>{dash(row.credits)}</td>
                    <td className={num}>{dash(row.jobs)}</td>
                    <td className={num}>{dash(row.cutters)}</td>
                    <td className={num}>
                      {perCutter === null ? <span className="text-slate-600">—</span> : perCutter.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-white/10">
                <td className={`${td} font-bold text-slate-200`}>Total 14 j</td>
                <td className={`${num} font-bold text-slate-200`}>{totals.signups}</td>
                <td className={`${num} font-bold text-slate-200`}>{totals.reads}</td>
                <td className={`${num} font-bold text-slate-200`}>
                  <Images site={totals.images} whatsapp={totals.waImages} />
                </td>
                <td className={`${num} font-bold text-slate-200`}>{dash(totals.credits)}</td>
                <td className={`${num} font-bold text-slate-200`}>{totals.jobs}</td>
                <td className={num} />
                <td className={num} />
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      <Section
        title="Débitages par client et par jour"
        aside="7 derniers jours · les 25 clients qui débitent le plus · en gris, les crédits consommés ce jour-là"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr>
                <th className={th}>Client</th>
                {week.map((day) => (
                  <th key={day} className={numHead}>
                    {dayLabel(day)}
                  </th>
                ))}
                <th className={numHead}>Total</th>
                <th className={numHead}>Par jour</th>
                <th className={numHead}>Crédits 7 j</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {users.length === 0 ? (
                <EmptyRow colSpan={week.length + 4}>Aucun débitage sur les 7 derniers jours.</EmptyRow>
              ) : (
                users.map((user) => (
                  <tr key={user.userId}>
                    <td className={td}>
                      <Link href={`/admin/clients/${user.userId}`} className="font-semibold text-slate-200 hover:text-amber-400">
                        {user.name || user.email || user.userId}
                      </Link>
                      {user.name && user.email ? <div className="text-[11px] text-slate-500 break-all">{user.email}</div> : null}
                    </td>
                    {user.days.map((jobs, index) => (
                      <td key={week[index]} className={num}>
                        {dash(jobs)}
                        <DayCredits credits={user.creditDays?.[index] ?? null} />
                      </td>
                    ))}
                    <td className={`${num} font-bold text-slate-200`}>{user.total}</td>
                    <td className={num}>{(user.total / week.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</td>
                    <td className={`${num} font-bold text-slate-200`}>{dash(user.credits)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Conversion par mois d’inscription" aside="un mois « en cours » a encore des comptes de moins de 30 jours">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <thead>
              <tr>
                <th className={th}>Mois d’inscription</th>
                <th className={numHead}>Inscrits</th>
                <th className={numHead}>Plan en 7 j</th>
                <th className={numHead}>Payé en 30 j</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {[...cohorts].reverse().map((cohort) => (
                <tr key={cohort.month}>
                  <td className={td}>
                    {monthLabel(cohort.month)}
                    {cohort.complete ? null : <span className="text-amber-400/80"> · en cours</span>}
                  </td>
                  <td className={num}>{cohort.signups}</td>
                  <td className={num}>
                    {cohort.plan7d} <span className="text-slate-500">· {formatShare(share(cohort.plan7d, cohort.signups))}</span>
                  </td>
                  <td className={num}>
                    {cohort.paid30d} <span className="text-slate-500">· {formatShare(share(cohort.paid30d, cohort.signups))}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Par provenance" aside="la provenance est celle du lien suivi avant l’inscription">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr>
                <th className={th}>Provenance</th>
                <th className={numHead}>Inscrits 30 j</th>
                <th className={numHead}>Avec un plan</th>
                <th className={numHead}>Ont payé</th>
                <th className={numHead}>Inscrits total</th>
                <th className={numHead}>Payants total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {sources.length === 0 ? (
                <EmptyRow colSpan={6}>Aucun compte.</EmptyRow>
              ) : (
                sources.map((source) => (
                  <tr key={source.source}>
                    <td className={`${td} font-semibold text-slate-200`}>{sourceLabel(source.source)}</td>
                    <td className={num}>{source.signupsD30}</td>
                    <td className={num}>
                      {source.planD30} <span className="text-slate-500">· {formatShare(share(source.planD30, source.signupsD30))}</span>
                    </td>
                    <td className={num}>
                      {source.paidD30} <span className="text-slate-500">· {formatShare(share(source.paidD30, source.signupsD30))}</span>
                    </td>
                    <td className={num}>{source.signupsTotal}</td>
                    <td className={num}>
                      {source.paidTotal} <span className="text-slate-500">· {formatShare(share(source.paidTotal, source.signupsTotal))}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
