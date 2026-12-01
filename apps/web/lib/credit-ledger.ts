import type { Prisma, CreditTransactionType } from "@ojp/db";

/** Serialize grants on the profile row; the unique payment key survives retries. */
export async function grantCredits(tx: Prisma.TransactionClient, grant: {
  userId: string; amount: number; type: CreditTransactionType; description: string;
  idempotencyKey?: string; metadata?: Prisma.InputJsonValue; legacyPaymentId?: string;
}) {
  if (!Number.isSafeInteger(grant.amount) || grant.amount < 1 || grant.amount > 1_000_000) throw new Error("Invalid credit amount");
  const profile = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM user_profiles WHERE "userId" = ${grant.userId} FOR UPDATE`;
  if (!profile.length) throw new Error("Credit profile unavailable");
  if (grant.idempotencyKey) {
    const existing = await tx.creditTransaction.findUnique({ where: { idempotencyKey: grant.idempotencyKey } });
    if (existing) {
      if (existing.userId !== grant.userId || existing.amount !== grant.amount || existing.type !== grant.type) throw new Error("Credit grant mismatch");
      return { balance: existing.balance, applied: false };
    }
  }
  if (grant.legacyPaymentId) {
    const existing = await tx.creditTransaction.findFirst({ where: { userId: grant.userId, type: "TOPUP_PURCHASE", metadata: { path: ["stripePaymentId"], equals: grant.legacyPaymentId } } });
    if (existing) return { balance: existing.balance, applied: false };
  }
  const updated = await tx.userProfile.update({ where: { userId: grant.userId },
    data: { creditBalance: { increment: grant.amount }, creditsLifetime: { increment: grant.amount } }, select: { creditBalance: true } });
  await tx.creditTransaction.create({ data: { userId: grant.userId, type: grant.type, amount: grant.amount,
    balance: updated.creditBalance, description: grant.description, metadata: grant.metadata, idempotencyKey: grant.idempotencyKey } });
  return { balance: updated.creditBalance, applied: true };
}
