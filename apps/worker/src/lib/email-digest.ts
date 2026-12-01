import type { Prisma, PrismaClient } from "@ojp/db";
import { safePublicUrl } from "@ojp/queue/src/source-policy";
import { isRecommended, storedFit } from "@ojp/queue/src/job-fit";
import type { SendEmailDigestJob } from "@ojp/queue/src/jobs";
import { activePublicListing } from "@ojp/queue/src/alerts";
import { transaction } from "./job-alerts";
import { sendTemplatedNotification } from "../notifications/client";

type Database = PrismaClient | Prisma.TransactionClient;
type Payload = { recipient: string; templateId: string; payloadData: Record<string, string | number> };
type Sender = typeof sendTemplatedNotification;
export function digestFloor(type: SendEmailDigestJob["digestType"], now: Date) {
  // Allow a delayed worker to recover recent instant notifications; accepted
  // matches are reserved durably, never selected by a second digest.
  return new Date(now.getTime() - (type === "weekly" ? 7 : 1) * 86400000);
}
function clean(value: string) { return value.replace(/[\r\n]+/g, " ").slice(0, 160); }

export async function prepareEmailBatch(db: Database, data: SendEmailDigestJob, now = new Date()) {
  return transaction(db, async tx => {
    // Serialize reservation creation per account across overlapping queue jobs.
    const lock = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${data.userId} FOR UPDATE`;
    if (!lock.length) return null;
    const user = await tx.user.findUnique({ where: { id: data.userId }, select: { email: true, profile: { select: { emailDigest: true } } } });
    if (!user || user.profile?.emailDigest !== data.digestType) return null;
    const pending = await tx.emailDigestBatch.findFirst({ where: { userId: data.userId, status: "pending" }, orderBy: { createdAt: "asc" } });
    if (pending) {
      if (pending.digestType === data.digestType && pending.createdAt >= digestFloor("weekly", now)) return pending;
      // An ambiguous attempt must not be reassigned and sent again under a new key.
      await tx.emailDigestBatch.updateMany({ where: { id: pending.id, status: "pending" }, data: { status: "cancelled" } });
    }
    const matches = await tx.jobMatch.findMany({
      where: { userId: data.userId, emailDigestBatchId: null, status: "DISCOVERED", createdAt: { gte: digestFloor(data.digestType, now), lte: now },
        jobListing: activePublicListing(now), activityLog: { some: { type: "status_change", payload: { path: ["autoMatched"], equals: true } } } },
      orderBy: [{ similarityScore: "desc" }, { id: "asc" }], take: 100,
      include: { jobListing: { select: { jobTitle: true, companyName: true, applyUrl: true } } },
    });
    const selected = matches.flatMap(m => {
      const fit = storedFit(m.similarityScore,m.scoreBreakdown);
      if (!fit || !isRecommended(fit)) return [];
      try { return [{ match: m, url: safePublicUrl(m.jobListing.applyUrl).href }]; } catch { return []; }
    }).slice(0,10);
    if (!selected.length) return null;
    const payload: Payload = {
      recipient: user.email,
      templateId: process.env.NOTIFICATION_SERVICE_JOB_DIGEST_TEMPLATE ?? "openjobpulse-job-digest",
      payloadData: {
        name: clean(user.email.split("@")[0] ?? "there"),
        matchCount: selected.length, digestType: data.digestType,
        jobs: selected.map(({match:m,url},i) => `${i+1}. ${clean(m.jobListing.jobTitle)} at ${clean(m.jobListing.companyName)} (${Math.round(m.similarityScore*100)}% estimated fit) — ${url}`).join("\n"),
        dashboardUrl: `${(process.env.APP_URL ?? process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "")}/kanban`,
      },
    };
    const batch = await tx.emailDigestBatch.create({ data: { userId: data.userId, digestType: data.digestType, payload } });
    const reserved = await tx.jobMatch.updateMany({ where: { userId: data.userId, id: { in: selected.map(x => x.match.id) }, emailDigestBatchId: null }, data: { emailDigestBatchId: batch.id } });
    if (reserved.count !== selected.length) throw new Error("Digest reservation changed; retry");
    return batch;
  });
}

export async function deliverEmailDigest(db: Database, data: SendEmailDigestJob, send: Sender = sendTemplatedNotification, now = new Date()) {
  const batch = await prepareEmailBatch(db, data, now);
  if (!batch) return "empty";
  // Latest preferences, account email, listing visibility and tracker status
  // are checked immediately before a provider request, including retries.
  const payload = batch.payload as unknown as Payload;
  const current = await db.emailDigestBatch.findFirst({ where: { id: batch.id, status: "pending",
    user: { email: payload.recipient, profile: { is: { emailDigest: data.digestType } } },
    matches: { some: { userId: data.userId }, every: { userId: data.userId, status: "DISCOVERED", jobListing: activePublicListing(now) } },
  }, select: { id: true, _count: { select: { matches: true } } } });
  if (!current || current._count.matches !== payload.payloadData.matchCount) {
    await db.emailDigestBatch.updateMany({ where: { id: batch.id, status: "pending" }, data: { status: "cancelled" } });
    return "cancelled";
  }
  // Stable bounded idempotency key and immutable payload survive failure,
  // process restart and concurrent jobs; provider acceptance is not delivery.
  const key = `openjobpulse:digest:${batch.id}`;
  const accepted = await send({ ...payload, idempotencyKey: key });
  await transaction(db, async tx => {
    const changed = await tx.emailDigestBatch.updateMany({ where: { id: batch.id, status: "pending" },
      data: { status: "accepted", acceptedAt: now, providerNotificationId: accepted.notificationId } });
    if (changed.count) await tx.notificationLog.create({ data: {
      dedupeKey: key, userId: data.userId, channel: "email", destination: payload.recipient,
      payloadSnapshot: { matchCount: payload.payloadData.matchCount, digestType: data.digestType,
        provider: "notification-service", notificationId: accepted.notificationId, acceptedStatus: accepted.status },
      delivered: false,
    } });
  });
  return "accepted";
}
