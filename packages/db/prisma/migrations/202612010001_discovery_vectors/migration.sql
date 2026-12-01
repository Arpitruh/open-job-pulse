-- Vector columns already exist in the deployed schema; install indexes idempotently.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE INDEX IF NOT EXISTS job_listings_vector384_hnsw ON job_listings USING hnsw ("listingVector384" vector_cosine_ops) WHERE "listingVector384" IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_profiles_vector384_hnsw ON user_profiles USING hnsw ("profileVector384" vector_cosine_ops) WHERE "profileVector384" IS NOT NULL;
CREATE INDEX IF NOT EXISTS job_listings_vector1536_hnsw ON job_listings USING hnsw ("listingVector1536" vector_cosine_ops) WHERE "listingVector1536" IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_profiles_vector1536_hnsw ON user_profiles USING hnsw ("profileVector1536" vector_cosine_ops) WHERE "profileVector1536" IS NOT NULL;
