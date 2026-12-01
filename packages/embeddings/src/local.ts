import path from "node:path";
import { EmbeddingModel, FlagEmbedding } from "fastembed";

let pending: Promise<FlagEmbedding> | null = null;
let retryAfter = 0;

export async function loadLocalEmbedder() {
  if (!pending) {
    if (Date.now() < retryAfter) throw new Error("Embedding model temporarily unavailable");
    pending = FlagEmbedding.init({
      model: EmbeddingModel.AllMiniLML6V2,
      cacheDir: process.env.MODEL_CACHE_DIR || path.join(process.cwd(), ".model_cache"),
    }).catch(error => {
      retryAfter = Date.now() + 60_000;
      pending = null;
      throw error;
    });
  }
  return pending;
}

export async function embedLocal(text: string): Promise<number[]> {
  const model = await loadLocalEmbedder();
  for await (const batch of model.embed([text], 1)) {
    if (batch[0]) return Array.from(batch[0]);
  }
  throw new Error("Embedding model returned no vector");
}
