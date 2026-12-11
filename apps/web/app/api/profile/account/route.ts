import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { verify } from "argon2";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { stripe } from "@/lib/stripe";
import { db } from "@ojp/db";

// GDPR account deletion. The user confirms by typing their email, and
// password accounts must also re-enter their password. A live Stripe
// subscription is cancelled first so billing cannot continue after the
// account is gone; if that fails, nothing is deleted.
//
// Kept on purpose: BlockedIdentity hashes (abuse prevention) and admin audit
// entries. Approved job sources the user proposed stay in the shared pool,
// with the proposer reference removed.
const Schema = z.object({
  confirmEmail: z.string().trim().min(1),
  password: z.string().max(128).optional(),
});

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const userId = session.user.id;

  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      passwordHash: true,
      subscription: { select: { stripeSubscriptionId: true, status: true } },
    },
  });
  if (!user) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (body.confirmEmail.toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json({ error: "Type your account email exactly to confirm" }, { status: 400 });
  }
  if (user.passwordHash) {
    const valid = !!body.password && (await verify(user.passwordHash, body.password).catch(() => false));
    if (!valid) {
      return NextResponse.json({ error: "Incorrect password" }, { status: 403 });
    }
  }

  // Stop billing before anything is deleted.
  const sub = user.subscription;
  if (sub?.stripeSubscriptionId && ["ACTIVE", "TRIALING", "PAST_DUE", "INCOMPLETE"].includes(sub.status)) {
    try {
      await stripe.subscriptions.cancel(sub.stripeSubscriptionId);
    } catch (error) {
      console.error(`[Account] Could not cancel subscription for ${userId}:`, error);
      return NextResponse.json(
        { error: "We could not cancel your subscription, so your account was not deleted. Please try again or contact support." },
        { status: 502 }
      );
    }
  }

  await db.$transaction(async (tx) => {
    // Workspaces only this user belongs to go too — unless they hold approved
    // sources, which feed every user's matches and must keep running.
    const memberships = await tx.workspaceMember.findMany({
      where: { userId },
      select: {
        workspaceId: true,
        workspace: {
          select: {
            _count: { select: { members: true } },
            scrapers: { where: { approvalStatus: "APPROVED" }, select: { id: true } },
          },
        },
      },
    });
    const removable = memberships
      .filter((m) => m.workspace._count.members === 1 && m.workspace.scrapers.length === 0)
      .map((m) => m.workspaceId);
    if (removable.length) await tx.workspace.deleteMany({ where: { id: { in: removable } } });

    await tx.scraperConfig.updateMany({ where: { requestedById: userId }, data: { requestedById: null } });
    // Cascades to the profile, subscription record, matches, AI history,
    // credit ledger, notification log and remaining memberships.
    await tx.user.delete({ where: { id: userId } });
  });

  return NextResponse.json({ success: true });
}
