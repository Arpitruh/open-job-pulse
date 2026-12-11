import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import PulseDepthArt from "@/components/ui/PulseDepthArt";
import { formatDistanceToNow } from "date-fns";
import { Building2, ChevronLeft, ChevronRight, ExternalLink, MapPin, Search } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { db, canAccessScraperPortal } from "@ojp/db";
import { loadScraperAccess } from "@/lib/scraper-access";
import { EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, INDIA_REGIONS, REGION_IDS, salaryLabel } from "@ojp/ai";
import {
  CURRENCIES,
  MATCH_STATUSES,
  MAX_PAGE,
  PAGE_SIZE,
  SOURCES,
  filterQuery,
  isStale,
  loadDiscoveryResults,
  readFilters,
} from "@/lib/discovery";
import type { ScoreBreakdown } from "@/hooks/useKanban";
import { DiscoverySidebar, SaveJobButton, WatchCompanyButton } from "@/components/discovery/DiscoveryControls";

const field =
  "block w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-400";
const label = "block text-xs font-medium text-gray-600 space-y-1";
const pill = "inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700";

const STATUS_LABELS: Record<(typeof MATCH_STATUSES)[number], string> = {
  DISCOVERED: "Discovered",
  APPLIED: "Applied",
  INTERVIEWING: "Interviewing",
  OFFER_RECEIVED: "Offer received",
  REJECTED: "Rejected",
  ARCHIVED: "Archived",
};

const display = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const options = (list: readonly string[]) =>
  list.filter((v) => v !== "UNKNOWN").map((v) => (
    <option value={v} key={v}>
      {display(v)}
    </option>
  ));

/** Only render links to http(s) URLs. */
function safeLink(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;

  const raw = await searchParams;
  const filters = readFilters(raw);
  const requested = Number(raw.page);
  const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(MAX_PAGE, requested)) : 1;

  const [access, searches, watches] = await Promise.all([
    loadScraperAccess(userId),
    db.savedSearch.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.companyWatch.findMany({ where: { userId }, orderBy: { companyName: "asc" }, take: 50 }),
  ]);
  const watchedKeys = watches.map((w) => w.companyKey);
  const { jobs, count } = await loadDiscoveryResults(db, userId, filters, page, watchedKeys, access);

  const lastPage = Math.max(1, Math.min(MAX_PAGE, Math.ceil(count / PAGE_SIZE)));
  if (page > lastPage) redirect("/discover" + filterQuery(filters, lastPage));
  const href = (p = 1) => "/discover" + filterQuery(filters, p);
  const bestMatch = filters.sort === "match";

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <header className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Discover jobs</h1>
          <p className="text-sm text-gray-500 mt-1">
            Search job sources included in your plan, save roles to your board and follow companies.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/discover?sort=match" className="text-sm font-medium text-blue-700 bg-blue-50 rounded-lg px-4 py-2 hover:bg-blue-100">
            Best matches for you →
          </Link>
          <Link href="/settings/scrapers" className="text-sm font-medium text-gray-700 bg-gray-100 rounded-lg px-4 py-2 hover:bg-gray-200">
            Job sources
          </Link>
        </div>
      </header>
      {access !== "admin" && access !== "paid" && <div className="pulse-glass rounded-xl border p-4 flex flex-wrap justify-between gap-2 items-center"><p className="text-sm text-gray-700">{access === "trial" ? "Trial access includes Greenhouse, RSS and Lever." : "Free access includes Greenhouse and RSS."} Unlock every provider with a paid plan.</p><Link href="/settings/billing" className="text-sm font-semibold text-blue-600">Upgrade →</Link></div>}

      <form key={filterQuery(filters)} action="/discover" method="GET" className="bg-white border border-gray-200 rounded-xl p-4 space-y-4">
        <div className="grid md:grid-cols-[2fr_1fr_auto] gap-3 items-end">
          <label className={label}>
            Keywords
            <input className={field} name="q" defaultValue={filters.q} maxLength={120} placeholder="Title, skills, company…" />
          </label>
          <label className={label}>
            Location
            <input className={field} name="location" defaultValue={filters.location} maxLength={100} placeholder="City, region…" />
          </label>
          <button className="inline-flex items-center justify-center gap-2 bg-blue-600 text-white rounded-lg px-5 py-2 text-sm font-semibold hover:bg-blue-700">
            <Search size={16} /> Search jobs
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <label className={label}>
            Job title
            <input className={field} name="title" defaultValue={filters.title} maxLength={100} placeholder="e.g. Frontend engineer" />
          </label>
          <label className={label}>
            On my board
            <select className={field} name="tracker" defaultValue={filters.tracker}>
              <option value="">All jobs</option>
              <option value="untracked">Not on my board</option>
              <option value="tracked">On my board</option>
              {MATCH_STATUSES.map((s) => (
                <option key={s} value={s} disabled={!canAccessScraperPortal(access, s)}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            India region
            <select className={field} name="region" defaultValue={filters.region}>
              <option value="">Any region</option>
              {REGION_IDS.map((r) => (
                <option key={r} value={r}>
                  {INDIA_REGIONS[r].label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Company
            <input className={field} name="company" defaultValue={filters.company} maxLength={100} placeholder="Exact company name" />
          </label>
          <label className={label}>
            Employment
            <select className={field} name="type" defaultValue={filters.type}>
              <option value="">All types</option>
              {options(EMPLOYMENT_TYPES)}
            </select>
          </label>
          <label className={label}>
            Experience (estimated)
            <select className={field} name="experience" defaultValue={filters.experience}>
              <option value="">Any level</option>
              {options(EXPERIENCE_LEVELS)}
            </select>
          </label>
          <label className={label}>
            Work mode
            <select className={field} name="mode" defaultValue={filters.mode}>
              <option value="">Any mode</option>
              {options(["REMOTE", "HYBRID", "ON_SITE"])}
            </select>
          </label>
          <label className={label}>
            Source
            <select className={field} name="source" defaultValue={filters.source}>
              <option value="">All sources</option>
              {SOURCES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            Salary currency
            <select className={field} name="currency" defaultValue={filters.currency}>
              <option value="">Any</option>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            Target salary (₹ LPA)
            <input className={field} type="number" name="minLpa" min="0" max="1000" step="0.1" defaultValue={filters.minLpa || ""} placeholder="e.g. 12" />
          </label>
          <label className={label}>
            Posted / discovered
            <select className={field} name="age" defaultValue={filters.age}>
              <option value="">Any time</option>
              <option value="1">Past 24 hours</option>
              <option value="7">Past 7 days</option>
              <option value="30">Past 30 days</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-4 items-center text-sm text-gray-600">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="india" value="1" defaultChecked={!!filters.india} /> India locations
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="watch" value="1" defaultChecked={!!filters.watch} /> Watched companies
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="stale" value="1" defaultChecked={!!filters.stale} /> Include jobs not seen in 30 days
          </label>
          <label className="flex items-center gap-2 ml-auto">
            Sort
            <select className="border border-gray-200 rounded-lg px-2 py-1 bg-white" name="sort" defaultValue={filters.sort}>
              <option value="newest">Newest discovered</option>
              <option value="recent">Recently seen</option>
              <option value="salary">Salary (selected currency)</option>
              <option value="match">Best match for me</option>
            </select>
          </label>
          <Link href="/discover" className="text-blue-600 text-xs font-medium hover:underline">
            Reset
          </Link>
        </div>
        <p className="text-xs text-gray-400">
          India filters use explicit location names, not remote eligibility. LPA uses disclosed annual INR salaries;
          salary sorting uses INR when no currency is selected.
        </p>
      </form>

      <div className="grid lg:grid-cols-[1fr_300px] gap-5 items-start">
        <section className="min-w-0 space-y-3">
          {bestMatch && (
            <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              Jobs the matcher picked for you, best fit first. Scores come from your profile, skills and resume.
              <Link href="/settings/profile" className="ml-2 font-medium underline">
                Edit profile
              </Link>
            </p>
          )}
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-800">
              {count.toLocaleString()} {count === 1 ? "job" : "jobs"}
            </h2>
            <span className="text-xs text-gray-500">
              Page {page} of {lastPage}
            </span>
          </div>

          {jobs.length === 0 ? (
            <div className="bg-white p-10 rounded-xl border border-dashed border-gray-200 text-center space-y-3">
              <PulseDepthArt variant="search"/>
              <h3 className="font-semibold text-gray-800">{bestMatch ? "No matches yet" : "No jobs found"}</h3>
              <p className="text-sm text-gray-500">
                {bestMatch
                  ? "Add target titles, skills or a resume to your profile, or widen the filters."
                  : "Try fewer filters, or propose a job source for more listings."}
              </p>
              <div className="flex items-center justify-center gap-4 text-sm">
                <Link className="text-blue-600 font-medium" href="/discover">
                  Clear filters
                </Link>
                <Link className="text-blue-600 font-medium" href="/settings/scrapers">
                  Job sources
                </Link>
              </div>
            </div>
          ) : (
            jobs.map((job) => {
              const match = job.matches[0];
              const breakdown = (match?.scoreBreakdown ?? null) as ScoreBreakdown | null;
              const url = safeLink(job.applyUrl);
              const desc = job.descriptionRaw.trim();
              return (
                <article key={job.id} className="rounded-xl bg-white border border-gray-200 p-4 sm:p-5 space-y-3 hover:border-blue-200">
                  <div className="flex justify-between gap-3 items-start">
                    <div className="flex gap-3 items-start min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                        <Building2 size={19} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-gray-500 break-words">{job.companyName}</p>
                        <h3 className="text-base font-bold text-gray-900 break-words">{job.jobTitle}</h3>
                        <p className="flex gap-1 items-center mt-1 text-xs text-gray-500">
                          <MapPin size={13} className="shrink-0" />
                          {job.locationRaw}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full px-2 py-1 bg-blue-50 text-blue-700 text-xs font-medium">{job.sourcePortal}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className={pill}>{display(job.workMode)}</span>
                    {job.employmentType !== "UNKNOWN" && <span className={pill}>{display(job.employmentType)}</span>}
                    {job.experienceLevel !== "UNKNOWN" && <span className={pill}>{display(job.experienceLevel)} · estimated</span>}
                    <span className={pill}>{salaryLabel(job.baseSalaryMin, job.baseSalaryMax, job.currency)}</span>
                    {isStale(job.lastSeenAt) && (
                      <span className="text-xs bg-amber-50 text-amber-700 rounded-full px-2 py-1">Not seen recently · check it&apos;s open</span>
                    )}
                    {match && <span className={pill}>{STATUS_LABELS[match.status]}</span>}
                    {match && (match.similarityScore > 0 || !breakdown?.savedManually) && (
                      <span className="text-xs bg-green-50 text-green-700 rounded-full px-2 py-1 font-medium">
                        {Math.round(match.similarityScore * 100)}% match
                      </span>
                    )}
                    {match && breakdown?.savedManually && match.similarityScore === 0 && (
                      <span className="text-xs bg-blue-50 text-blue-700 rounded-full px-2 py-1 font-medium">Saved by you</span>
                    )}
                  </div>
                  {breakdown?.matched && breakdown.matched.length > 0 && (
                    <p className="text-xs text-gray-500">
                      Matched on: <span className="text-gray-700">{breakdown.matched.slice(0, 8).join(", ")}</span>
                    </p>
                  )}
                  {desc && (
                    <details className="text-sm text-gray-600">
                      <summary className="cursor-pointer text-xs text-gray-500 hover:text-blue-600">Job description</summary>
                      <p className="whitespace-pre-wrap break-words mt-2">{desc.slice(0, 20000)}</p>
                    </details>
                  )}
                  <div className="flex flex-wrap gap-2 items-center border-t border-gray-100 pt-3">
                    <span className="text-xs text-gray-400 mr-auto">
                      {job.postedAt ? "Posted" : "Discovered"} {formatDistanceToNow(job.postedAt ?? job.discoveredAt, { addSuffix: true })}
                    </span>
                    <WatchCompanyButton company={job.companyName} watched={watchedKeys.includes(job.companyKey)} />
                    <SaveJobButton listingId={job.id} onBoard={!!match} />
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 rounded-lg px-3 py-2 text-xs text-white font-semibold"
                      >
                        View job <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </article>
              );
            })
          )}

          <nav aria-label="Pagination" className="flex justify-between items-center text-sm">
            {page > 1 ? (
              <Link className="text-blue-600 flex items-center gap-1" href={href(page - 1)}>
                <ChevronLeft size={16} /> Previous
              </Link>
            ) : (
              <span />
            )}
            {page < lastPage && (
              <Link className="text-blue-600 flex items-center gap-1" href={href(page + 1)}>
                Next <ChevronRight size={16} />
              </Link>
            )}
          </nav>
        </section>

        <DiscoverySidebar
          filters={filters}
          searches={searches.map((s) => ({ id: s.id, name: s.name, url: "/discover" + filterQuery(readFilters(s.filters)) }))}
          watches={watches.map((w) => ({
            id: w.id,
            companyName: w.companyName,
            url: "/discover" + filterQuery(readFilters({ company: w.companyName })),
          }))}
          watchUrl={"/discover" + filterQuery({ ...filters, watch: "1" })}
        />
      </div>
    </div>
  );
}
