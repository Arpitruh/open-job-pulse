import { db } from "@ojp/db";
import { embedLocal, formatVectorForPrisma } from "@ojp/embeddings";

async function vector(text: string) {
  const result = await embedLocal(text.slice(0, 8000));
  if (result.length !== 384 || result.some(n => !Number.isFinite(n))) {
    throw new Error("Invalid MiniLM embedding");
  }
  return formatVectorForPrisma(result);
}

export async function ensureListingVector(listing: { id: string; jobTitle: string; descriptionRaw: string; locationRaw: string }) {
  try {
    const [row] = await db.$queryRaw<Array<{ ready: boolean }>>`
      SELECT "listingVector384" IS NOT NULL AS ready FROM job_listings WHERE id = ${listing.id}
    `;
    if (!row || row.ready) return;
    const value = await vector([listing.jobTitle, listing.locationRaw, listing.descriptionRaw].join("\n"));
    await db.$executeRaw`UPDATE job_listings SET "listingVector384" = ${value}::vector WHERE id = ${listing.id} AND "listingVector384" IS NULL`;
  } catch (error) {
    console.warn("[Embeddings] Listing vector unavailable; using keyword matching", listing.id, error instanceof Error ? error.message : "");
  }
}

export async function ensureProfileVector(profile: {
  userId: string; updatedAt: Date; headline: string | null; rawResumeText: string | null;
  targetTitles: string[]; parsedSkills: string[]; embeddingEngine: string;
}) {
  if (profile.embeddingEngine !== "LOCAL_MINILM") return;
  const content = [profile.headline, profile.targetTitles.join(", "), profile.parsedSkills.join(", "), profile.rawResumeText].filter(Boolean).join("\n");
  if (!content.trim()) return;
  try {
    const [row] = await db.$queryRaw<Array<{ ready: boolean }>>`
      SELECT "profileVector384" IS NOT NULL AS ready FROM user_profiles WHERE "userId" = ${profile.userId}
    `;
    if (!row || row.ready) return;
    const value = await vector(content);
    await db.$executeRaw`UPDATE user_profiles SET "profileVector384" = ${value}::vector WHERE "userId" = ${profile.userId} AND "updatedAt" = ${profile.updatedAt} AND "profileVector384" IS NULL`;
  } catch (error) {
    console.warn("[Embeddings] Profile vector unavailable; using keyword matching", profile.userId, error instanceof Error ? error.message : "");
  }
}
