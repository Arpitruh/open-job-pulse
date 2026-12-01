export const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "FREELANCE", "INTERNSHIP", "TEMPORARY", "UNKNOWN"] as const;
export const EXPERIENCE_LEVELS = ["ENTRY", "MID", "SENIOR", "LEAD", "UNKNOWN"] as const;
export type EmploymentType = typeof EMPLOYMENT_TYPES[number];
export type ExperienceLevel = typeof EXPERIENCE_LEVELS[number];

export function companyKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function inferEmploymentType(title: string, hint?: string | null): EmploymentType {
  const parse = (s: string): EmploymentType => {
    const t = s.toLowerCase().replace(/[_-]+/g, " ");
    if (/\b(freelance|freelancer|self employed|project based)\b/.test(t)) return "FREELANCE";
    if (/\b(contract|contractor|fixed term|consulting contract)\b/.test(t)) return "CONTRACT";
    if (/\b(part\s*time)\b/.test(t)) return "PART_TIME";
    if (/\b(intern|internship|apprentice|apprenticeship)\b/.test(t)) return "INTERNSHIP";
    if (/\b(temporary|seasonal)\b/.test(t)) return "TEMPORARY";
    if (/\b(full\s*time|permanent)\b/.test(t)) return "FULL_TIME";
    return "UNKNOWN";
  };
  const structured = parse(hint ?? "");
  return structured !== "UNKNOWN" ? structured : parse(title);
}

export function inferExperienceLevel(title: string): ExperienceLevel {
  const t = title.toLowerCase();
  if (/\b(lead|principal|staff|head|director|architect|manager|vp|vice president)\b/.test(t)) return "LEAD";
  if (/\b(senior|sr\.?|iii|iv)\b/.test(t)) return "SENIOR";
  if (/\b(junior|jr\.?|entry[- ]level|graduate|fresher|intern|trainee|associate)\b|\bi\s*$/.test(t)) return "ENTRY";
  if (/\b(mid[- ]level|intermediate|ii)\b/.test(t)) return "MID";
  return "UNKNOWN";
}

// Explicit geographic terms, not an assumption that every remote job accepts India-based candidates.
export const INDIA_LOCATION_TERMS = [
  "India", "Bengaluru", "Bangalore", "Hyderabad", "Mumbai", "Pune", "Chennai",
  "Delhi", "Noida", "Gurugram", "Gurgaon", "Kolkata", "Ahmedabad", "Kochi",
  "Chandigarh", "Jaipur", "Bhubaneswar", "Indore", "Lucknow", "Visakhapatnam",
] as const;
export const STALE_DAYS = 30;

export function salaryLabel(min: number | null, max: number | null, currency: string | null) {
  if (min == null && max == null) return "Salary not disclosed";
  if (!currency) return "Salary currency unspecified";
  const fmt = (value: number) => currency === "INR" ? `₹${(value / 100000).toLocaleString("en-IN", { maximumFractionDigits: 2 })}L`
    : `${currency} ${value.toLocaleString("en-US")}`;
  if (min != null && max != null) return `${fmt(min)} – ${fmt(max)} / yr`;
  return min != null ? `From ${fmt(min)} / yr` : `Up to ${fmt(max!)} / yr`;
}
