import { db } from "@ojp/db";

// Batch cosine similarities. Matching used to run one query per
// (profile, listing) pair inside a loop over every user; these return all the
// similarities a job needs in a single round trip. Each profile is compared
// in the vector column of the engine that embedded it, so 384-dim and
// 1536-dim vectors are never mixed. A profile missing from the result has no
// comparable vector, and the caller falls back to keyword matching for it.

type Row = { id: string; similarity: number | null };

function toMap(rows: Row[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    const value = Number(row.similarity);
    if (row.similarity != null && Number.isFinite(value)) map.set(row.id, value);
  }
  return map;
}

/** Similarity of one listing to every profile that has a vector, keyed by userId. */
export async function similaritiesForListing(listingId: string): Promise<Map<string, number>> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT p."userId" AS id, 1 - (p."profileVector384" <=> j."listingVector384") AS similarity
    FROM user_profiles p, job_listings j
    WHERE j.id = ${listingId}
      AND p."embeddingEngine" = 'LOCAL_MINILM'
      AND p."profileVector384" IS NOT NULL AND j."listingVector384" IS NOT NULL
    UNION ALL
    SELECT p."userId" AS id, 1 - (p."profileVector1536" <=> j."listingVector1536") AS similarity
    FROM user_profiles p, job_listings j
    WHERE j.id = ${listingId}
      AND p."embeddingEngine" = 'OPENAI_SMALL'
      AND p."profileVector1536" IS NOT NULL AND j."listingVector1536" IS NOT NULL`;
  return toMap(rows);
}

/** Similarity of one profile to each of the given listings, keyed by listing id. */
export async function similaritiesForProfile(userId: string, listingIds: string[]): Promise<Map<string, number>> {
  if (!listingIds.length) return new Map();
  const rows = await db.$queryRaw<Row[]>`
    SELECT j.id AS id,
      CASE p."embeddingEngine"
        WHEN 'LOCAL_MINILM' THEN 1 - (p."profileVector384" <=> j."listingVector384")
        ELSE 1 - (p."profileVector1536" <=> j."listingVector1536")
      END AS similarity
    FROM user_profiles p, job_listings j
    WHERE p."userId" = ${userId} AND j.id = ANY(${listingIds})`;
  return toMap(rows);
}
