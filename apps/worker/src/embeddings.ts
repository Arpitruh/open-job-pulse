import { db } from "@ojp/db";
import { embedLocal, embedOpenAI, formatVectorForPrisma } from "@ojp/embeddings";

// One embedding engine per deployment (EMBEDDING_ENGINE). Listings and
// profiles must be embedded by the same engine to be comparable, so both go
// through these helpers. "openai" needs OPENAI_API_KEY; without it we log
// once and fall back to keyword matching instead of mixing vector sizes.

type EngineEnum = "LOCAL_MINILM" | "OPENAI_SMALL";

export const EMBEDDING_ENGINE: EngineEnum =
  process.env.EMBEDDING_ENGINE === "openai" ? "OPENAI_SMALL" : "LOCAL_MINILM";

const LISTING_TEXT_LIMIT = 4_000;
const PROFILE_TEXT_LIMIT = 4_000;

let warnedMissingKey = false;

async function embedText(text: string): Promise<number[] | null> {
  if (EMBEDDING_ENGINE === "OPENAI_SMALL") {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      if (!warnedMissingKey) {
        console.warn("[Embeddings] EMBEDDING_ENGINE=openai but OPENAI_API_KEY is not set; using keyword matching");
        warnedMissingKey = true;
      }
      return null;
    }
    const vector = await embedOpenAI(text, key);
    return vector.length === 1536 ? vector : null;
  }
  return embedLocal(text);
}

export function listingEmbeddingText(listing: {
  jobTitle: string;
  companyName: string;
  locationRaw: string;
  descriptionRaw: string;
}): string {
  return `${listing.jobTitle} at ${listing.companyName}. ${listing.locationRaw}.\n${listing.descriptionRaw}`
    .slice(0, LISTING_TEXT_LIMIT);
}

export function profileEmbeddingText(profile: {
  headline: string | null;
  targetTitles: string[];
  parsedSkills: string[];
  rawResumeText: string | null;
}): string | null {
  const parts = [
    profile.targetTitles.length ? `Target roles: ${profile.targetTitles.join(", ")}` : "",
    profile.headline ?? "",
    profile.parsedSkills.length ? `Skills: ${profile.parsedSkills.join(", ")}` : "",
    profile.rawResumeText ?? "",
  ].map((part) => part.trim()).filter(Boolean);
  // A name-only profile has nothing meaningful to embed.
  return parts.length ? parts.join("\n").slice(0, PROFILE_TEXT_LIMIT) : null;
}

/**
 * Make sure a listing has a vector for the deployment engine. Returns true if
 * a vector exists afterwards. Embedding failures are logged, not thrown:
 * matching then falls back to keywords for this listing.
 */
export async function ensureListingVector(listingId: string): Promise<boolean> {
  const rows = EMBEDDING_ENGINE === "LOCAL_MINILM"
    ? await db.$queryRaw<Array<{ has: boolean }>>`
        SELECT "listingVector384" IS NOT NULL AS has FROM job_listings WHERE id = ${listingId}`
    : await db.$queryRaw<Array<{ has: boolean }>>`
        SELECT "listingVector1536" IS NOT NULL AS has FROM job_listings WHERE id = ${listingId}`;
  if (!rows[0]) return false;
  if (rows[0].has) return true;

  const listing = await db.jobListing.findUnique({
    where: { id: listingId },
    select: { jobTitle: true, companyName: true, locationRaw: true, descriptionRaw: true },
  });
  if (!listing) return false;

  try {
    const vector = await embedText(listingEmbeddingText(listing));
    if (!vector) return false;
    const literal = formatVectorForPrisma(vector);
    if (EMBEDDING_ENGINE === "LOCAL_MINILM") {
      await db.$executeRaw`UPDATE job_listings SET "listingVector384" = ${literal}::vector WHERE id = ${listingId}`;
    } else {
      await db.$executeRaw`UPDATE job_listings SET "listingVector1536" = ${literal}::vector WHERE id = ${listingId}`;
    }
    return true;
  } catch (error) {
    console.error(`[Embeddings] Could not embed listing ${listingId}:`, error);
    return false;
  }
}

/**
 * Embed a user's profile with the deployment engine and record which engine
 * produced it. Clears the vector when the profile has no text, so stale
 * vectors never outlive the resume they came from. Returns true if a vector
 * is stored afterwards.
 */
export async function refreshProfileVector(userId: string): Promise<boolean> {
  const profile = await db.userProfile.findUnique({
    where: { userId },
    select: { headline: true, targetTitles: true, parsedSkills: true, rawResumeText: true },
  });
  if (!profile) return false;

  const text = profileEmbeddingText(profile);
  let vector: number[] | null = null;
  if (text) {
    try {
      vector = await embedText(text);
    } catch (error) {
      console.error(`[Embeddings] Could not embed profile ${userId}:`, error);
    }
  }

  const literal = vector ? formatVectorForPrisma(vector) : null;
  if (EMBEDDING_ENGINE === "LOCAL_MINILM") {
    await db.$executeRaw`
      UPDATE user_profiles
      SET "profileVector384" = ${literal}::vector, "embeddingEngine" = 'LOCAL_MINILM'::"EmbeddingEngine"
      WHERE "userId" = ${userId}`;
  } else {
    await db.$executeRaw`
      UPDATE user_profiles
      SET "profileVector1536" = ${literal}::vector, "embeddingEngine" = 'OPENAI_SMALL'::"EmbeddingEngine"
      WHERE "userId" = ${userId}`;
  }
  return vector !== null;
}
