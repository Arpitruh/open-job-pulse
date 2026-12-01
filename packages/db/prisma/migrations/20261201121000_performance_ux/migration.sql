-- CreateIndex
CREATE INDEX "job_matches_userId_updatedAt_id_idx" ON "job_matches"("userId", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "job_matches_userId_createdAt_id_idx" ON "job_matches"("userId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "activity_entries_jobMatchId_type_createdAt_idx" ON "activity_entries"("jobMatchId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "activity_entries_jobMatchId_createdAt_idx" ON "activity_entries"("jobMatchId", "createdAt");
