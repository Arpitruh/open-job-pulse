import { getPageSession } from "@/lib/server-session";
import { db } from "@ojp/db";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Search, MapPin, ExternalLink, Building2, Briefcase, ChevronLeft, ChevronRight } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, STALE_DAYS } from "@ojp/queue/src/job-metadata";
import { safePublicUrl } from "@ojp/queue/src/source-policy";
import { readFilters, filterQuery, salaryLabel, PAGE_SIZE } from "@/lib/discovery-filters";
import { loadDiscoveryResults } from "@/lib/recommendations";
import { FitEvidence } from "@/components/discovery/FitEvidence";
import { MATCH_STATUSES, STATUS_LABELS } from "@/lib/tracker";
import { DiscoveryControls, SaveJobButton, WatchCompanyButton } from "@/components/discovery/DiscoveryActions";

const field = "block w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-400";
const label = "block text-xs font-medium text-gray-600 space-y-1";
const pill = "inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700";
const display = (str: string) => str.toLowerCase().replaceAll("_", " ").replace(/^./, s => s.toUpperCase());
function publicLink(value: string) { try { return safePublicUrl(value).href; } catch { return null; } }
function selectOptions(list: readonly string[]) { return list.map(v => <option value={v} key={v}>{display(v)}</option>); }

import { INDIA_REGIONS, REGION_IDS } from "@ojp/queue/src/location-regions";

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getPageSession();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const raw = await searchParams;
  const filters = readFilters(raw);
  const requested = Number(raw.page);
  const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(500, requested)) : 1;
  const searchesPromise = db.savedSearch.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 });
  const watchesPromise = db.companyWatch.findMany({ where: { userId }, orderBy: { companyName: "asc" }, take: 50 }).then(w => w);
  // Prisma promises are lazy; start watches and results independently when not filtering by watch.
  const resultsPromise = filters.watch ? watchesPromise.then(w => loadDiscoveryResults(db,userId,filters,page,w.map(x=>x.companyKey))) : loadDiscoveryResults(db,userId,filters,page,[]);
  const [searches, watches, results] = await Promise.all([
    searchesPromise, watchesPromise, resultsPromise,
  ]);
  const watched = watches.map(w => w.companyKey);
  const { jobs, count } = results;
  const recommended = filters.sort === "fit";
  const lastPage = Math.max(1, Math.min(500, Math.ceil(count / PAGE_SIZE)));
  if (page > lastPage) redirect("/discover" + filterQuery(filters, lastPage));
  const href = (p = 1) => "/discover" + filterQuery(filters, p);
  return <div className="max-w-7xl mx-auto space-y-5">
    <header className="flex flex-wrap justify-between items-start gap-3">
      <div><div className="text-xs font-semibold tracking-widest uppercase text-blue-600 mb-1">Opportunity explorer</div><h1 className="text-2xl font-bold text-gray-900">Discover jobs</h1><p className="text-sm text-gray-500 mt-1">Search across connected sources, save opportunities and follow companies.</p></div>
      <Link href="/discover?sort=fit&tracker=untracked" className="text-sm font-medium text-blue-700 bg-blue-50 rounded-lg px-4 py-2 hover:bg-blue-100">Recommended for you →</Link>
      <Link href="/settings/scrapers" className="text-sm font-medium text-blue-700 bg-blue-50 rounded-lg px-4 py-2 hover:bg-blue-100">Manage sources →</Link>
    </header>
    {recommended && <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-blue-900">Recommended for you</h2><Link href="/settings/profile" className="text-sm font-medium text-blue-700 hover:underline">Edit matching preferences →</Link></div>
      <p className="text-sm text-blue-800">{results.hasProfile ? `Ranked ${results.considered.toLocaleString()} of ${results.total.toLocaleString()} filtered listings using your saved titles, skills and preferences${results.vectorCount > 0 ? ", plus available semantic vectors" : ""}. Only eligible jobs with a sufficient signal are shown.` : "Add target roles or skills to your profile to unlock personalized recommendations. Browse all jobs at any time."}</p>
      {results.truncated && <p className="text-xs text-blue-800">Ranking is bounded to the 400 newest filtered listings. Narrow the location, source or keywords for a more targeted list.</p>}
      <p className="text-xs text-blue-700">Fit estimates describe evidence in the listing, not verified eligibility or a hiring probability. No AI credits are used.</p>
    </section>}
    <form key={filterQuery(filters)} action="/discover" method="GET" className="bg-white border border-gray-200 rounded-xl p-4 space-y-4">
      <div className="grid md:grid-cols-[2fr_1fr_auto] gap-3 items-end">
        <label className={label}>Keywords<input className={field} name="q" defaultValue={filters.q} maxLength={120} placeholder="Title, skills, company…" /></label>
        <label className={label}>Location<input className={field} name="location" defaultValue={filters.location} maxLength={100} placeholder="City, region…" /></label>
        <button className="inline-flex items-center justify-center gap-2 bg-blue-600 text-white rounded-lg px-5 py-2 text-sm font-semibold hover:bg-blue-700"><Search size={16} /> Search jobs</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
        <label className={label}>Job title<input className={field} name="title" defaultValue={filters.title} maxLength={100} placeholder="e.g. Frontend engineer" /></label>
        <label className={label}>Tracker<select className={field} name="tracker" defaultValue={filters.tracker}><option value="">All jobs</option><option value="untracked">Not in tracker</option><option value="tracked">In tracker</option>{MATCH_STATUSES.map(status => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}</select></label>
        <label className={label}>India region<select className={field} name="region" defaultValue={filters.region}><option value="">Any region</option>{REGION_IDS.map(region => <option key={region} value={region}>{INDIA_REGIONS[region].label}</option>)}</select></label>
        <label className={label}>Company<input className={field} name="company" defaultValue={filters.company} maxLength={100} placeholder="Exact company name" /></label>
        <label className={label}>Employment<select className={field} name="type" defaultValue={filters.type}><option value="">All types</option>{selectOptions(EMPLOYMENT_TYPES)}</select></label>
        <label className={label}>Experience (estimated)<select className={field} name="experience" defaultValue={filters.experience}><option value="">Any level</option>{selectOptions(EXPERIENCE_LEVELS)}</select></label>
        <label className={label}>Work mode<select className={field} name="mode" defaultValue={filters.mode}><option value="">Any mode</option>{selectOptions(["REMOTE","HYBRID","ON_SITE"])}<option value="UNKNOWN">Not specified</option></select></label>
        <label className={label}>Source<select className={field} name="source" defaultValue={filters.source}><option value="">All sources</option>{["Greenhouse","Lever","Workday","Ashby","RSS","Manual"].map(v => <option key={v}>{v}</option>)}</select></label>
        <label className={label}>Salary currency<select className={field} name="currency" defaultValue={filters.currency}><option value="">Any</option>{["INR","USD","EUR","GBP"].map(v => <option key={v}>{v}</option>)}</select></label>
        <label className={label}>Target salary (₹ LPA)<input className={field} type="number" name="minLpa" min="0" max="1000" step="0.1" defaultValue={filters.minLpa || ""} placeholder="e.g. 12" /></label>
        <label className={label}>Posted / discovered<select className={field} name="age" defaultValue={filters.age}><option value="">Any time</option><option value="1">Past 24 hours</option><option value="7">Past 7 days</option><option value="30">Past 30 days</option></select></label>
      </div>
      <div className="flex flex-wrap gap-4 items-center text-sm text-gray-600">
        <label className="flex items-center gap-2"><input type="checkbox" name="india" value="1" defaultChecked={!!filters.india} /> India locations</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="watch" value="1" defaultChecked={!!filters.watch} /> Watched companies</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="stale" value="1" defaultChecked={!!filters.stale} /> Include stale / expired</label>
        <label className="flex items-center gap-2 ml-auto">Sort <select className="border border-gray-200 rounded-lg px-2 py-1 bg-white" name="sort" defaultValue={filters.sort}><option value="fit">Recommended for you</option><option value="newest">Newest discovered</option><option value="recent">Recently seen</option><option value="salary">Salary (selected currency)</option></select></label>
        <Link href="/discover" className="text-blue-600 text-xs font-medium hover:underline">Reset</Link>
      </div>
      <p className="text-xs text-gray-400">India uses explicit location terms, not remote eligibility. LPA uses disclosed annual INR salaries; salary sorting defaults to INR if no currency is selected.</p>
    </form>
    <div className="grid lg:grid-cols-[1fr_300px] gap-5 items-start">
      <section className="min-w-0 space-y-3">
        <nav aria-label="Tracker quick filters" className="flex flex-wrap gap-2">
          <Link href={"/discover" + filterQuery({...filters, sort: recommended ? "newest" : "fit", tracker: recommended ? filters.tracker : "untracked"})} aria-current={recommended ? "page" : undefined} className={`rounded-lg border px-3 py-2 text-xs font-medium ${recommended ? "bg-blue-600 border-blue-600 text-white" : "bg-white border-blue-200 text-blue-700"}`}>{recommended ? "Exit recommendations" : "Recommended for you"}</Link>
          {([["", "All jobs"], ["untracked", "New to me"], ["tracked", "In tracker"]] as const).map(([value, name]) => <Link key={value} aria-current={filters.tracker === value ? "page" : undefined} href={"/discover" + filterQuery({...filters, tracker: value})} className={`rounded-lg border px-3 py-2 text-xs font-medium ${filters.tracker === value ? "bg-blue-50 border-blue-200 text-blue-700" : "bg-white border-gray-200 text-gray-600 hover:border-blue-200"}`}>{name}</Link>)}
        </nav>
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-gray-800">{count.toLocaleString()} {count === 1 ? "opportunity" : "opportunities"}{recommended ? " recommended" : ""}</h2><span className="text-xs text-gray-500">Page {page} of {lastPage}</span></div>
        {jobs.length === 0 ? <div className="bg-white p-10 rounded-xl border border-dashed border-gray-200 text-center space-y-3"><Briefcase size={32} className="mx-auto text-gray-300" /><h3 className="font-semibold text-gray-800">{recommended ? "No strong profile signals in these results" : "No jobs found"}</h3><p className="text-sm text-gray-500">{recommended ? "Try broader target titles, update skills or browse all jobs. Missing evidence does not prove that a role is unsuitable." : "Try fewer filters, configure a source, or import a job link to your personal tracker."}</p><div className="flex items-center justify-center gap-4 text-sm"><Link className="text-blue-600 font-medium" href="/discover">Clear filters</Link><Link className="text-blue-600 font-medium" href="/settings/scrapers">Configure sources</Link></div></div> : jobs.map(job => {
          const match = job.matches[0];
          const stale = !job.ownerUserId && job.lastSeenAt.getTime() < Date.now() - STALE_DAYS * 86400000;
          const expired = job.deadlineAt && job.deadlineAt.getTime() <= Date.now();
          const url = publicLink(job.applyUrl);
          const desc = job.descriptionRaw.trim();
          return <article key={job.id} className="rounded-xl bg-white border border-gray-200 p-4 sm:p-5 space-y-3 hover:border-blue-200 [content-visibility:auto] [contain-intrinsic-size:auto_220px]">
            <div className="flex justify-between gap-3 items-start"><div className="flex gap-3 items-start min-w-0"><div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0"><Building2 size={19} /></div><div className="min-w-0"><p className="text-xs font-semibold text-gray-500 break-words">{job.companyName}</p><h3 className="text-base font-bold text-gray-900 break-words">{job.jobTitle}</h3><p className="flex gap-1 items-center mt-1 text-xs text-gray-500"><MapPin size={13} className="shrink-0" />{job.locationRaw}</p></div></div><span className="shrink-0 rounded-full px-2 py-1 bg-blue-50 text-blue-700 text-xs font-medium">{job.sourcePortal}{job.ownerUserId ? " · Private" : ""}</span></div>
            <div className="flex flex-wrap gap-2"><span className={pill}>{job.workMode === "UNKNOWN" ? "Work mode unspecified" : display(job.workMode)}</span><span className={pill}>{display(job.employmentType)}</span><span className={pill}>{job.experienceLevel === "UNKNOWN" ? "Experience unspecified" : display(job.experienceLevel) + " · estimated"}</span><span className={pill}>{salaryLabel(job.baseSalaryMin, job.baseSalaryMax, job.currency)}</span>{stale && <span className="text-xs bg-amber-50 text-amber-700 rounded-full px-2 py-1">Stale · verify availability</span>}{expired && <span className="text-xs bg-red-50 text-red-700 rounded-full px-2 py-1">Deadline passed</span>}{match && <span className={pill}>{STATUS_LABELS[match.status]}</span>}</div>
            {job.fit && <FitEvidence fit={job.fit} />}
            {desc && <details className="text-sm text-gray-600"><summary className="cursor-pointer text-xs text-gray-500 hover:text-blue-600">Job description</summary><p className="whitespace-pre-wrap break-words mt-2">{job.descriptionRaw.slice(0,20000)}</p></details>}
            <div className="flex flex-wrap gap-2 items-center border-t border-gray-100 pt-3"><span className="text-xs text-gray-400 mr-auto">{job.postedAt ? "Posted" : "Discovered"} {formatDistanceToNow(job.postedAt ?? job.discoveredAt, { addSuffix: true })}</span><WatchCompanyButton company={job.companyName} watched={watched.includes(job.companyKey)} /><SaveJobButton id={job.id} matchId={match?.id} />{url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 rounded-lg px-3 py-2 text-xs text-white font-semibold">View job <ExternalLink size={12} /></a>}</div>
          </article>;
        })}
        <nav aria-label="Job results pagination" className="flex justify-between items-center text-sm">{page > 1 ? <Link className="text-blue-600 flex items-center gap-1" href={href(page - 1)}><ChevronLeft size={16} /> Previous</Link> : <span />}{page < 500 && page * PAGE_SIZE < count && <Link className="text-blue-600 flex items-center gap-1" href={href(page + 1)}>Next <ChevronRight size={16} /></Link>}</nav>
      </section>
      <DiscoveryControls filters={filters} searches={searches.map(s => ({ id: s.id, name: s.name, alertEnabled: !!s.alertSince, lastChecked: s.alertLastCheckedAt?.toISOString() ?? null, url: "/discover" + filterQuery(readFilters(s.filters)) }))} watches={watches.map(w => ({ id: w.id, companyName: w.companyName, url: "/discover" + filterQuery(readFilters({ company: w.companyName })) }))} watchUrl={"/discover" + filterQuery({ ...filters, watch: "1" })} />
    </div>
  </div>;
}
