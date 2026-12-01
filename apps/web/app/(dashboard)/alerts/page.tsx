import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Bell, MapPin } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { inboxWhere } from "@/lib/alerts";
import { salaryLabel } from "@ojp/queue/src/job-metadata";
import { safePublicUrl } from "@ojp/queue/src/source-policy";
import { ReadAlertButton } from "@/components/alerts/ReadAlertButton";
import { SaveJobButton } from "@/components/discovery/DiscoveryActions";

const PAGE = 25;
export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const params = await searchParams;
  const onlyUnread = params.view === "unread";
  const n = Number(params.page), page = Number.isSafeInteger(n) ? Math.max(1, Math.min(500,n)) : 1;
  const scope = inboxWhere(userId), where = { ...scope, ...(onlyUnread ? { readAt: null } : {}) };
  const now = new Date();
  const [unread, total, rows] = await Promise.all([
    db.jobAlert.count({ where: { ...scope, readAt: null } }),
    db.jobAlert.count({ where }),
    db.jobAlert.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page-1)*PAGE, take: PAGE,
      include: { jobListing: { select: { id: true, jobTitle: true, companyName: true, locationRaw: true, workMode: true, applyUrl: true,
        baseSalaryMin: true, baseSalaryMax: true, currency: true, lastSeenAt: true, deadlineAt: true,
        matches: { where: { userId }, select: { id: true }, take: 1 } } } } }),
  ]);
  const lastPage = Math.max(1, Math.min(500, Math.ceil(total/PAGE)));
  const href = (p: number) => `/alerts?${onlyUnread ? "view=unread&" : ""}page=${p}`;
  if (page > lastPage) redirect(href(lastPage));
  return <main className="max-w-4xl mx-auto space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs uppercase tracking-widest font-semibold text-blue-600">Opportunity alerts</p><h1 className="text-2xl font-bold text-gray-900 mt-1">Job alerts</h1><p className="text-sm text-gray-500 mt-1">{unread} unread · New profile recommendations and saved-search results.</p></div><Link href="/settings/notifications" className="text-sm text-blue-700 bg-blue-50 px-4 py-2 rounded-lg">Notification settings →</Link></header>
    <div className="flex flex-wrap items-center gap-2"><Link href="/alerts" className={`px-3 py-2 rounded-lg border text-sm ${!onlyUnread ? "bg-blue-600 text-white" : "bg-white"}`}>All</Link><Link href="/alerts?view=unread" className={`px-3 py-2 rounded-lg border text-sm ${onlyUnread ? "bg-blue-600 text-white" : "bg-white"}`}>Unread ({unread})</Link>{unread>0 && <ReadAlertButton />}</div>
    {!rows.length ? <section className="rounded-xl border border-dashed bg-white p-10 text-center space-y-3"><Bell className="mx-auto text-gray-300" size={32} /><h2 className="font-semibold">{onlyUnread ? "You’re all caught up" : "No alerts yet"}</h2><p className="text-sm text-gray-500">Enable alerts in notification settings or under saved searches. Only new active jobs after opt-in will appear here.</p><Link href="/discover" className="text-sm text-blue-700 font-medium">Explore jobs →</Link></section> : rows.map(alert => {
      const job=alert.jobListing;
      let url: string | null=null; try { url=safePublicUrl(job.applyUrl).href; } catch {}
      const available=now.getTime()-job.lastSeenAt.getTime()<=30*86400000 && (!job.deadlineAt || job.deadlineAt>now);
      return <article className={`bg-white border rounded-xl p-4 space-y-3 ${alert.readAt ? "border-gray-200" : "border-blue-300"}`} key={alert.id}>
        <div className="flex flex-wrap justify-between gap-2"><span className="text-xs font-semibold text-blue-700">{alert.reason==="profile" ? "Recommended for your profile" : `Saved search: ${alert.searchName}`}{!alert.readAt && " · New"}</span><time className="text-xs text-gray-500">{formatDistanceToNow(alert.createdAt,{addSuffix:true})}</time></div>
        <h2 className="font-bold text-gray-900">{job.jobTitle}</h2><p className="text-sm text-gray-600">{job.companyName}</p><p className="flex items-center gap-1 text-xs text-gray-500"><MapPin size={14}/>{job.locationRaw} · {job.workMode==="UNKNOWN" ? "Work mode unspecified" : job.workMode.toLowerCase().replaceAll("_"," ")} · {salaryLabel(job.baseSalaryMin,job.baseSalaryMax,job.currency)}</p>
        {!available && <p className="text-xs text-amber-700">Listing may be stale or expired — verify availability.</p>}
        <div className="flex flex-wrap gap-2 items-center">{url && <a href={url} target="_blank" rel="noopener noreferrer" className="px-3 py-2 rounded-lg bg-blue-600 text-xs font-medium text-white">View job ↗</a>}<SaveJobButton id={job.id} matchId={job.matches[0]?.id}/>{!alert.readAt && <ReadAlertButton id={alert.id}/>}</div>
      </article>
    })}
    <nav className="flex items-center justify-between text-sm text-gray-600"><span>Page {page} of {lastPage}</span><div className="flex gap-3">{page>1 && <Link href={href(page-1)} className="text-blue-700">Previous</Link>}{page<lastPage && <Link href={href(page+1)} className="text-blue-700">Next</Link>}</div></nav>
  </main>;
}
