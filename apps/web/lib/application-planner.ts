import type { Prisma } from "@ojp/db";
import { z } from "zod";
import { trackerWhere } from "./tracker";
import { EVENT_KINDS } from "./application-planner-shared";
export { EVENT_KINDS, EVENT_LABELS, timelineLabel, type EventKind } from "./application-planner-shared";
export const REMINDER_MINUTES = [0, 15, 60, 1440, 2880, 10080] as const;
const id = z.string().min(1).max(100);
const fields = {
  kind: z.enum(EVENT_KINDS),
  title: z.string().trim().min(1).max(120),
  dueAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(15).max(480),
  reminderMinutes: z.number().int().refine(n => (REMINDER_MINUTES as readonly number[]).includes(n)).nullable(),
  notes: z.string().trim().max(2000),
};
export const plannerAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), matchId: id, requestId: z.uuid(), ...fields }),
  z.object({ action: z.literal("reschedule"), id, revision: z.iso.datetime(), ...fields }),
  z.object({ action: z.literal("complete"), id, revision: z.iso.datetime() }),
  z.object({ action: z.literal("cancel"), id, revision: z.iso.datetime() }),
]);
export type PlannerAction = z.infer<typeof plannerAction>;
export type EventFields = Pick<Extract<PlannerAction,{action:"create"}>, keyof typeof fields>;
export function eventData(input: EventFields, now = new Date()) {
  const dueAt = new Date(input.dueAt);
  if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() < now.getTime()-365*86400000 || dueAt.getTime() > now.getTime()+3*365*86400000) throw new Error("Invalid event date");
  return {
    kind: input.kind, title: input.title, dueAt, durationMinutes: input.durationMinutes,
    reminderMinutes: input.reminderMinutes,
    reminderAt: input.reminderMinutes === null ? null : new Date(dueAt.getTime()-input.reminderMinutes*60000),
    notes: input.notes || null,
  };
}
export function eventWhere(userId: string): Prisma.ApplicationEventWhereInput { return { jobMatch: trackerWhere(userId) }; }
export function reminderWhere(userId: string, now: Date): Prisma.ApplicationEventWhereInput {
  return { ...eventWhere(userId), status: "PENDING", OR: [{ dueAt: { lte: now } }, { reminderAt: { lte: now } }] };
}
export function sourceDeadlineWhere(userId: string, now: Date): Prisma.JobMatchWhereInput {
  return { ...trackerWhere(userId), status: "DISCOVERED", jobListing: {
    isFlagged: false, deadlineAt: { gt: now, lte: new Date(now.getTime()+7*86400000) },
    OR: [{ ownerUserId: userId }, { ownerUserId: null, lastSeenAt: { gte: new Date(now.getTime()-30*86400000) } }],
  } };
}
export function reminderState(event: { status: string; dueAt: Date|string; reminderAt: Date|string|null }, now = new Date()) {
  if (event.status === "COMPLETED") return "Completed";
  if (event.status === "CANCELLED") return "Cancelled";
  if (new Date(event.dueAt) <= now) return "Overdue";
  if (event.reminderAt && new Date(event.reminderAt) <= now) return "Reminder due";
  return "Upcoming";
}
export async function mutatePlanner(tx: Prisma.TransactionClient, userId: string, input: PlannerAction, now = new Date()) {
  if (input.action === "create") {
    const match = await tx.jobMatch.findFirst({ where: { ...trackerWhere(userId), id: input.matchId }, select: { id: true } });
    if (!match) return { status: "missing" as const };
    const data = eventData(input,now);
    const inserted = await tx.applicationEvent.createManyAndReturn({ data: [{ ...data, jobMatchId: match.id, requestId: input.requestId }], skipDuplicates: true });
    if (!inserted.length) {
      const event = await tx.applicationEvent.findUniqueOrThrow({ where: { jobMatchId_requestId: { jobMatchId: match.id,requestId:input.requestId } } });
      return { status: "ok" as const,event,changed:false };
    }
    const event = inserted[0]!;
    await tx.activityEntry.create({ data: { jobMatchId: match.id, type: "planner_created", payload: { eventId:event.id,kind:event.kind,title:event.title,dueAt:event.dueAt.toISOString() } } });
    return { status: "ok" as const,event,changed:true };
  }
  const current = await tx.applicationEvent.findFirst({ where:{...eventWhere(userId), id:input.id} });
  if (!current) return { status: "missing" as const };
  if (current.status !== "PENDING" || current.updatedAt.toISOString() !== input.revision) return { status: "conflict" as const };
  const data = input.action === "reschedule" ? eventData(input,now) : input.action === "complete" ?
    { status:"COMPLETED" as const,completedAt:now } : { status:"CANCELLED" as const,cancelledAt:now };
  const changed = await tx.applicationEvent.updateMany({ where:{...eventWhere(userId),id:current.id,status:"PENDING",updatedAt:current.updatedAt},data });
  if (!changed.count) return { status:"conflict" as const };
  const event = await tx.applicationEvent.findUniqueOrThrow({where:{id:current.id}});
  const type = input.action === "reschedule" ? "planner_rescheduled" : input.action === "complete" ? "planner_completed" : "planner_cancelled";
  await tx.activityEntry.create({data:{jobMatchId:current.jobMatchId,type,payload:{eventId:event.id,kind:event.kind,title:event.title,
    dueAt:event.dueAt.toISOString(),previousDueAt:current.dueAt.toISOString()}}});
  return { status:"ok" as const,event,changed:true };
}
