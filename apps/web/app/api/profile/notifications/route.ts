import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { publicHttpsUrlError } from "@ojp/ai";
import { z } from "zod";

const Schema = z.object({
  telegramChatId: z.string().nullable(),
  emailDigest: z.enum(["instant", "daily", "weekly", "none"]),
  // Omitted = leave unchanged; null or "" = remove the webhook.
  webhookUrl: z.string().trim().max(2000).nullable().optional(),
  regenerateWebhookSecret: z.boolean().optional(),
});

function newWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("base64url")}`;
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const current = await db.userProfile.findUnique({
    where: { userId: session.user.id },
    select: { webhookSecret: true },
  });
  if (!current) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  const webhook: { webhookUrl?: string | null; webhookSecret?: string | null } = {};
  if (body.webhookUrl !== undefined) {
    if (!body.webhookUrl) {
      webhook.webhookUrl = null;
      webhook.webhookSecret = null;
    } else {
      const urlError = publicHttpsUrlError(body.webhookUrl);
      if (urlError) return NextResponse.json({ error: `Webhook: ${urlError}` }, { status: 400 });
      webhook.webhookUrl = body.webhookUrl;
      // Every webhook gets a signing secret; keep the existing one unless asked.
      if (!current.webhookSecret || body.regenerateWebhookSecret) webhook.webhookSecret = newWebhookSecret();
    }
  }

  const updated = await db.userProfile.update({
    where: { userId: session.user.id },
    data: {
      telegramChatId: body.telegramChatId,
      emailDigest: body.emailDigest,
      ...webhook,
    },
    select: { webhookUrl: true, webhookSecret: true },
  });

  return NextResponse.json({ success: true, webhookUrl: updated.webhookUrl, webhookSecret: updated.webhookSecret });
}
