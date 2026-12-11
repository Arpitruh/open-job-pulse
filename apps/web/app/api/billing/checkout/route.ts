import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { stripe, STRIPE_PLANS, type PlanKey } from "@/lib/stripe";
import { db, starterTrialEnd } from "@ojp/db";
import { z } from "zod";

const Schema = z.object({
  plan: z.enum(["weekly", "monthly", "yearly"]),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (session.user.role === "ADMIN") return NextResponse.json({ error: "Admin access already includes unlimited credits and matching" }, { status: 409 });

  const isForm = (req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded") || (req.headers.get("content-type") ?? "").includes("multipart/form-data");
  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(isForm ? Object.fromEntries(await req.formData()) : await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
  }

  // Get Stripe customer ID
  let subscription = await db.subscription.findUnique({
    where: { userId: session.user.id },
    select: { stripeCustomerId: true, status: true },
  });

  if (subscription?.status === "ACTIVE") return NextResponse.json({ error: "An active plan already exists. Use Manage subscription." }, { status: 409 });
  if (!subscription) {
    const user = await db.user.findUnique({ where: { id: session.user.id }, select: { email: true, createdAt: true } });
    if (!user) return NextResponse.json({ error: "Account not found" }, { status: 404 });
    const customer = await stripe.customers.create({ email: user.email, metadata: { userId: session.user.id } }, { idempotencyKey: "ojp-customer-" + session.user.id });
    const trialEnd = starterTrialEnd(user.createdAt);
    subscription = await db.subscription.upsert({ where: { userId: session.user.id }, update: {}, create: { userId: session.user.id, stripeCustomerId: customer.id, status: trialEnd > new Date() ? "TRIALING" : "INCOMPLETE", trialEnd }, select: { stripeCustomerId: true, status: true } });
  }

  const priceId = STRIPE_PLANS[body.plan as PlanKey];

  const checkoutSession = await stripe.checkout.sessions.create({
    customer: subscription.stripeCustomerId,
    mode: "subscription",
    payment_method_types: ["card"],
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${process.env.NEXTAUTH_URL}/settings/billing?success=true`,
    cancel_url: `${process.env.NEXTAUTH_URL}/settings/billing?cancelled=true`,
    metadata: { userId: session.user.id, plan: body.plan },
    subscription_data: {
      metadata: { userId: session.user.id },
    },
    allow_promotion_codes: true,
  });

  if (isForm && checkoutSession.url) return NextResponse.redirect(checkoutSession.url, 303);
  return NextResponse.json({ url: checkoutSession.url });
}