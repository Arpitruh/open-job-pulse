ALTER TABLE "user_profiles"
  ADD COLUMN "minimumSalaryCurrency" TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN "preferredLocations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
