import path from "path";
import type { FeatureExtractionPipeline } from "@huggingface/transformers";

// Local sentence embeddings with all-MiniLM-L6-v2 (384 dims), run on CPU via
// ONNX Runtime. No API key needed; the model (~23 MB quantized) is downloaded
// from Hugging Face on first use and cached in MODEL_CACHE_DIR.
const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
export const LOCAL_EMBEDDING_DIMS = 384;

let loading: Promise<FeatureExtractionPipeline> | null = null;

export async function loadLocalEmbedder(): Promise<FeatureExtractionPipeline> {
  // Share one load between concurrent callers instead of loading the model twice.
  if (!loading) {
    loading = (async () => {
      const { pipeline } = await import("@huggingface/transformers");
      const extractor = await pipeline("feature-extraction", MODEL_ID, {
        dtype: "q8",
        cache_dir: process.env.MODEL_CACHE_DIR ?? path.join(process.cwd(), ".model_cache"),
      });
      console.log("[Embeddings] Local MiniLM model loaded");
      return extractor;
    })().catch((err) => {
      loading = null; // allow a retry on the next call
      console.error("[Embeddings] Failed to load local model:", err?.message ?? err);
      throw err;
    });
  }
  return loading;
}

export async function embedLocal(text: string): Promise<number[]> {
  const extractor = await loadLocalEmbedder();
  const output = await extractor(text, { pooling: "mean", normalize: true });
  const vector = Array.from(output.data as Float32Array);
  if (vector.length !== LOCAL_EMBEDDING_DIMS) {
    throw new Error(`Expected ${LOCAL_EMBEDDING_DIMS} dims from ${MODEL_ID}, got ${vector.length}`);
  }
  return vector;
}
