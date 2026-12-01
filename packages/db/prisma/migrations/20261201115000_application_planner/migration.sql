-- CreateEnum
CREATE TYPE "ApplicationEventKind" AS ENUM ('DEADLINE', 'INTERVIEW', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "ApplicationEventStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "application_events" (
    "id" TEXT NOT NULL,
    "jobMatchId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "kind" "ApplicationEventKind" NOT NULL,
    "title" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "reminderMinutes" INTEGER,
    "reminderAt" TIMESTAMP(3),
    "status" "ApplicationEventStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_events_jobMatchId_status_dueAt_idx" ON "application_events"("jobMatchId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "application_events_status_reminderAt_idx" ON "application_events"("status", "reminderAt");

-- CreateIndex
CREATE UNIQUE INDEX "application_events_jobMatchId_requestId_key" ON "application_events"("jobMatchId", "requestId");

-- AddForeignKey
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_jobMatchId_fkey" FOREIGN KEY ("jobMatchId") REFERENCES "job_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

