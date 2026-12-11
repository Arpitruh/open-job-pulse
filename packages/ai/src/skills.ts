// Word-aware skill and keyword matching shared by resume parsing (web) and job
// matching (worker). Plain substring checks were wrong in both directions:
// "java" matched "javascript", "go" matched "good", and an excluded term such
// as "intern" rejected every listing that said "internal".

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Regex for a term that must stand on its own: not preceded or followed by a
 * letter or digit. Works for terms with symbols such as "c++", "c#", "node.js"
 * and "ci/cd", where \b would not behave.
 */
function termPattern(term: string, caseSensitive = false): RegExp {
  const body = escapeRegExp(term.trim()).replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, caseSensitive ? "u" : "iu");
}

/** True if `term` appears in `text` as a whole word or phrase (case-insensitive). */
export function containsTerm(text: string, term: string): boolean {
  if (!term.trim()) return false;
  return termPattern(term).test(text);
}

interface SkillDefinition {
  /** Canonical name stored in UserProfile.parsedSkills. */
  name: string;
  /** Extra spellings, matched case-insensitively. */
  aliases?: string[];
  /**
   * Set for names that are also ordinary English words ("Go", "Rust",
   * "Swift", "Express", "REST"): the name itself only counts when written in
   * this exact capitalisation; aliases are still case-insensitive.
   */
  exactCase?: string;
}

const SKILLS: SkillDefinition[] = [
  { name: "javascript" },
  { name: "typescript" },
  { name: "python" },
  { name: "go", exactCase: "Go", aliases: ["golang"] },
  { name: "rust", exactCase: "Rust" },
  { name: "java" },
  { name: "kotlin" },
  { name: "swift", exactCase: "Swift", aliases: ["swiftui"] },
  { name: "c++", aliases: ["cpp"] },
  { name: "c#", aliases: ["csharp"] },
  { name: "react", aliases: ["react.js", "reactjs"] },
  { name: "next.js", aliases: ["nextjs"] },
  { name: "vue", aliases: ["vue.js", "vuejs"] },
  { name: "angular" },
  { name: "svelte" },
  { name: "node.js", aliases: ["nodejs", "node js"] },
  { name: "express", exactCase: "Express", aliases: ["express.js", "expressjs"] },
  { name: "fastapi" },
  { name: "django" },
  { name: "postgresql", aliases: ["postgres"] },
  { name: "mysql" },
  { name: "mongodb", aliases: ["mongo"] },
  { name: "redis" },
  { name: "elasticsearch" },
  { name: "cassandra" },
  { name: "aws", aliases: ["amazon web services"] },
  { name: "gcp", aliases: ["google cloud"] },
  { name: "azure" },
  { name: "docker" },
  { name: "kubernetes", aliases: ["k8s"] },
  { name: "terraform" },
  { name: "ansible" },
  { name: "helm", exactCase: "Helm" },
  { name: "graphql" },
  { name: "rest", exactCase: "REST", aliases: ["restful", "rest api", "rest apis"] },
  { name: "grpc" },
  { name: "kafka" },
  { name: "rabbitmq" },
  { name: "nats", exactCase: "NATS" },
  { name: "git" },
  { name: "ci/cd", aliases: ["ci cd", "continuous integration"] },
  { name: "github actions" },
  { name: "jenkins" },
  { name: "argocd", aliases: ["argo cd"] },
  { name: "machine learning" },
  { name: "pytorch" },
  { name: "tensorflow" },
  { name: "langchain" },
  { name: "openai" },
  { name: "linux" },
  { name: "bash" },
  { name: "nginx" },
  { name: "traefik" },
];

const SKILL_PATTERNS = new Map<string, RegExp[]>(
  SKILLS.map((skill) => [
    skill.name,
    [
      skill.exactCase ? termPattern(skill.exactCase, true) : termPattern(skill.name),
      ...(skill.aliases ?? []).map((alias) => termPattern(alias)),
    ],
  ])
);

/** Canonical skill names the resume parser can recognise. */
export const KNOWN_SKILLS: readonly string[] = SKILLS.map((s) => s.name);

/**
 * True if the text mentions the skill. Known skills use their aliases and
 * case rules; anything else (skills a user typed by hand) is matched as a
 * whole word, case-insensitively.
 */
export function matchesSkill(text: string, skill: string): boolean {
  const patterns = SKILL_PATTERNS.get(skill.trim().toLowerCase());
  if (patterns) return patterns.some((pattern) => pattern.test(text));
  return containsTerm(text, skill);
}

/** Known skills mentioned in a resume or other free text, in vocabulary order. */
export function extractSkills(text: string): string[] {
  return KNOWN_SKILLS.filter((skill) => matchesSkill(text, skill));
}
