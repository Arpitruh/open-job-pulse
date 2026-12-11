import { db, Prisma, type CreditTransactionType } from "@ojp/db";

export const CREDIT_COSTS = {
  COVER_LETTER_GENERATE: 10,
  COVER_LETTER_REGENERATE: 5,
  RESUME_OPTIMIZE: 15,
  RESUME_RERUN: 8,
  SKILLS_GAP: 20,
  SKILLS_GAP_REFRESH: 10,
} as const;

export type CreditFeature = keyof typeof CREDIT_COSTS;

type Tx = Prisma.TransactionClient;

// Every balance change below is a single atomic UPDATE on the profile row, so
// concurrent requests can no longer read the same balance and overwrite each
// other (double spending, or lost grants and refunds). The ledger row records
// the balance returned by that same UPDATE.

/**
 * Deduct the cost of a feature if, and only if, the balance covers it.
 * The balance check and the deduction happen in one conditional UPDATE.
 */
export async function checkAndDeductCredits(
  userId: string,
  feature: CreditFeature,
  description: string
): Promise<{ success: true; balance: number; charged: number; error?: never } | { success: false; balance: number; error: string }> {
  const cost = CREDIT_COSTS[feature];

  return db.$transaction(async (tx) => {
    // Trust the persisted role, never a client-provided flag.
    const account = await tx.user.findUnique({ where: { id: userId }, select: { role: true, profile: { select: { creditBalance: true } } } });
    if (account?.role === "ADMIN" && account.profile) {
      return { success: true, balance: account.profile.creditBalance, charged: 0 };
    }
    const { count } = await tx.userProfile.updateMany({
      where: { userId, creditBalance: { gte: cost } },
      data: { creditBalance: { decrement: cost } },
    });

    if (count === 0) {
      const profile = await tx.userProfile.findUnique({
        where: { userId },
        select: { creditBalance: true },
      });
      if (!profile) {
        return { success: false, balance: 0, error: "Profile not found" };
      }
      return {
        success: false,
        balance: profile.creditBalance,
        error: `Insufficient credits. Need ${cost}, have ${profile.creditBalance}`,
      };
    }

    // The row stays locked by this transaction, so this reads our own update.
    const { creditBalance } = await tx.userProfile.findUniqueOrThrow({
      where: { userId },
      select: { creditBalance: true },
    });

    await tx.creditTransaction.create({
      data: {
        userId,
        type: "FEATURE_DEDUCT",
        amount: -cost,
        balance: creditBalance,
        description,
        metadata: { feature, cost },
      },
    });

    return { success: true, balance: creditBalance, charged: cost };
  });
}

export interface CreditGrant {
  userId: string;
  amount: number;
  type: Exclude<CreditTransactionType, "FEATURE_DEDUCT">;
  description: string;
  metadata?: Prisma.InputJsonValue;
  /** Count towards creditsLifetime (true for purchases and grants, false for refunds). */
  countLifetime?: boolean;
}

/**
 * Add credits inside an existing transaction. Returns the new balance, or
 * null when the user has no profile.
 */
export async function grantCreditsInTx(tx: Tx, grant: CreditGrant): Promise<number | null> {
  const { count } = await tx.userProfile.updateMany({
    where: { userId: grant.userId },
    data: {
      creditBalance: { increment: grant.amount },
      ...(grant.countLifetime ? { creditsLifetime: { increment: grant.amount } } : {}),
    },
  });
  if (count === 0) return null;

  const { creditBalance } = await tx.userProfile.findUniqueOrThrow({
    where: { userId: grant.userId },
    select: { creditBalance: true },
  });

  await tx.creditTransaction.create({
    data: {
      userId: grant.userId,
      type: grant.type,
      amount: grant.amount,
      balance: creditBalance,
      description: grant.description,
      ...(grant.metadata !== undefined ? { metadata: grant.metadata } : {}),
    },
  });

  return creditBalance;
}

/** Add credits atomically. Returns the new balance, or null when the user has no profile. */
export async function grantCredits(grant: CreditGrant): Promise<number | null> {
  return db.$transaction((tx) => grantCreditsInTx(tx, grant));
}

export async function refundCredits(
  userId: string,
  amount: number,
  description: string
): Promise<void> {
  if (amount <= 0) return;
  await grantCredits({ userId, amount, type: "REFUND", description, countLifetime: false });
}
