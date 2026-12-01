import type { JobFit } from "@ojp/queue/src/job-fit";

function Tags({ terms, className }: { terms: string[]; className: string }) {
  return <div className="flex flex-wrap gap-1.5">{terms.slice(0,12).map((term, i) => <span key={`${term}-${i}`} className={`rounded-full px-2 py-1 text-xs ${className}`}>{term}</span>)}{terms.length > 12 && <span className="text-xs text-gray-500">+{terms.length - 12} more</span>}</div>;
}
export function FitEvidence({ fit }: { fit: JobFit }) {
  const b = fit.breakdown;
  if (b.unscored && !b.blocked) return null;
  return <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
    <div className="flex flex-wrap items-center gap-2 justify-between">
      <span className={`text-sm font-semibold ${b.blocked ? "text-amber-700" : "text-blue-800"}`}>{b.blocked ? "Excluded by your preferences" : `${Math.round((fit.score ?? 0) * 100)}% estimated fit`}</span>
      <span className="text-xs text-gray-500">{b.method === "hybrid" ? "Profile + semantic evidence" : "Profile evidence"}</span>
    </div>
    {!b.blocked && <div aria-hidden="true" className="h-1.5 rounded-full bg-slate-200 mt-2"><div className="h-full rounded-full bg-blue-500" style={{width: `${Math.round((fit.score ?? 0)*100)}%`}} /></div>}
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-blue-700">Why this fit?</summary>
      <div className="space-y-2 mt-3">
        {b.matchedTitles.length > 0 && <div><p className="text-xs font-medium text-gray-600 mb-1">Target title matches</p><Tags terms={b.matchedTitles} className="bg-blue-100 text-blue-800" /></div>}
        {b.matchedSkills.length > 0 && <div><p className="text-xs font-medium text-gray-600 mb-1">Profile skills mentioned</p><Tags terms={b.matchedSkills} className="bg-emerald-100 text-emerald-800" /></div>}
        {b.profileSkillsNotMentioned.length > 0 && <div><p className="text-xs font-medium text-gray-600 mb-1">Your skills not mentioned (not missing requirements)</p><Tags terms={b.profileSkillsNotMentioned} className="bg-gray-200 text-gray-600" /></div>}
        {b.preferences.length > 0 && <Tags terms={b.preferences} className="bg-blue-100 text-blue-800" />}
        {b.penalised.length > 0 && <Tags terms={b.penalised} className="bg-amber-100 text-amber-800" />}
        {b.unknown.length > 0 && <Tags terms={b.unknown} className="bg-gray-200 text-gray-700" />}
        {b.semanticSimilarity !== null && <p className="text-xs text-gray-500">Stored semantic similarity: {Math.round(b.semanticSimilarity * 100)}% (not a hiring probability).</p>}
        <p className="text-xs text-gray-500">Verify actual requirements, compensation and eligibility on the original listing.</p>
      </div>
    </details>
  </div>;
}
