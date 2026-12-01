import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import LinkedInProvider from "next-auth/providers/linkedin";
import { db } from "@ojp/db";
import { verify } from "argon2";
import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { getToken } from "next-auth/jwt";
import { clientSubject, consumeLimit, sessionIsCurrent } from "./api-security";

function emailHashOf(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    newUser: "/onboarding/verify-phone",
  },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials.password) return null;

        const email = credentials.email.trim().toLowerCase();
        if (email.length > 254 || credentials.password.length > 128) return null;
        try {
          const [ip, account] = await Promise.all([
            consumeLimit("login-ip", clientSubject(await headers()), 30, 900),
            consumeLimit("login-account", email, 10, 900),
          ]);
          if (!ip.allowed || !account.allowed) return null;
        } catch { return null; }

        const user = await db.user.findUnique({
          where: { email },
          include: { subscription: true },
        });
        if (!user?.passwordHash) return null;

        const valid = await verify(user.passwordHash, credentials.password);
        if (!valid) return null;

        // Banned accounts must not sign in with a password either
        // (previously only the LinkedIn flow checked BlockedIdentity).
        const blocked = await db.blockedIdentity.findUnique({
          where: { emailHash: emailHashOf(user.email) },
          select: { id: true },
        });
        if (blocked) return null;

        return {
          id: user.id,
          email: user.email,
          sessionVersion: user.sessionVersion,
          role: user.role,
          identityLockedAt: user.identityLockedAt?.toISOString() ?? null,
        };
      },
    }),
   LinkedInProvider({
  clientId: process.env.LINKEDIN_CLIENT_ID!,
  clientSecret: process.env.LINKEDIN_CLIENT_SECRET!,
  issuer: "https://www.linkedin.com/oauth",
  jwks_endpoint: "https://www.linkedin.com/oauth/openid/jwks",
  authorization: {
    params: { scope: "openid profile email" },
  },
  async profile(profile) {
    return {
      id: profile.sub,
      name: profile.name,
      email: profile.email,
      linkedinId: profile.sub,
      linkedinProfileUrl: profile.profile ?? null,
      role: "USER",               // ← add this
      identityLockedAt: null,     // ← add this
    };
  },
}),
  ],
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider !== "linkedin") return true;

      const linkedinId = account.providerAccountId;
      const email = user.email?.trim().toLowerCase();
      if (!linkedinId || !email) return false;

      const emailHash = crypto.createHash("sha256").update(email).digest("hex");
      const [blockedLinkedIn, blockedEmail] = await Promise.all([
        db.blockedIdentity.findUnique({ where: { linkedinId } }),
        db.blockedIdentity.findUnique({ where: { emailHash } }),
      ]);
      if (blockedLinkedIn || blockedEmail) return "/register?error=blocked";

      // Link only after an explicit action by an already authenticated user.
      const intent = (await cookies()).get("ojp_link_linkedin")?.value;
      let linkingUserId: string | null = null;
      if (intent && process.env.NEXTAUTH_SECRET) {
        const [encoded, signature] = intent.split(".");
        if (encoded && signature) {
          const expected = crypto.createHmac("sha256", process.env.NEXTAUTH_SECRET)
            .update(encoded).digest("hex");
          if (signature.length === expected.length &&
              crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
            try {
              const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
                userId: string; expires: number;
              };
              if (payload.userId && payload.expires > Date.now()) {
                const request = new Request(process.env.NEXTAUTH_URL + "/api/auth/session", {
                  headers: await headers(),
                });
                const activeToken = await getToken({
                  req: request as Parameters<typeof getToken>[0]["req"],
                  secret: process.env.NEXTAUTH_SECRET,
                });
                if (activeToken?.id === payload.userId) {
                  const owner = await db.user.findUnique({ where: { id: payload.userId }, select: { sessionVersion: true, email: true } });
                  if (owner && sessionIsCurrent(activeToken.sessionVersion, owner.sessionVersion) &&
                      !(await db.blockedIdentity.findUnique({ where: { emailHash: emailHashOf(owner.email) } }))) linkingUserId = payload.userId;
                }
              }
            } catch {
              // Invalid intent is never accepted as account-linking authorization.
            }
          }
        }
      }

      if (linkingUserId) {
        const linkedElsewhere = await db.user.findUnique({ where: { linkedinId } });
        if (linkedElsewhere && linkedElsewhere.id !== linkingUserId) {
          return "/onboarding/connect-linkedin?error=already-linked";
        }
        const owner = await db.user.findUnique({ where: { id: linkingUserId } });
        if (!owner) return false;
        if (owner.linkedinId && owner.linkedinId !== linkedinId) {
          return "/onboarding/connect-linkedin?error=already-linked";
        }
        const appUser = await db.user.update({
          where: { id: owner.id },
          data: {
            linkedinId,
            linkedinName: user.name ?? null,
            linkedinProfileUrl:
              (user as { linkedinProfileUrl?: string | null }).linkedinProfileUrl ?? null,
            identityLockedAt: owner.phoneVerified
              ? (owner.identityLockedAt ?? new Date())
              : owner.identityLockedAt,
          },
        });
        user.id = appUser.id;
        (user as typeof user & { role: string; identityLockedAt: string | null }).role = appUser.role;
        (user as typeof user & { identityLockedAt: string | null }).identityLockedAt =
          appUser.identityLockedAt?.toISOString() ?? null;
        return true;
      }

      // A signed, short-lived intent distinguishes login from registration.
      const modeCookie = (await cookies()).get("ojp_linkedin_mode")?.value;
      let mode: "login" | "signup" | null = null;
      if (modeCookie && process.env.NEXTAUTH_SECRET) {
        const [encoded, signature] = modeCookie.split(".");
        if (encoded && signature) {
          const expected = crypto.createHmac("sha256", process.env.NEXTAUTH_SECRET)
            .update(encoded).digest("hex");
          if (signature.length === expected.length &&
              crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
            try {
              const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
                mode?: string; expires?: number;
              };
              if (payload.expires && payload.expires > Date.now() &&
                  (payload.mode === "login" || payload.mode === "signup")) {
                mode = payload.mode;
              }
            } catch {
              // Reject malformed intent.
            }
          }
        }
      }
      if (!mode) return "/login?error=LinkedInIntentExpired";

      let appUser = await db.user.findUnique({ where: { linkedinId } });
      if (appUser) {
        if (mode === "signup") return "/login?error=AccountExists";
        // Never allow a previously linked identity to silently switch email accounts.
        if (appUser.email.toLowerCase() !== email) return false;
      } else {
        if (mode === "login") return "/login?error=LinkedInNotRegistered";
        // Existing password accounts must use an authenticated, explicit linking flow.
        const emailOwner = await db.user.findUnique({ where: { email } });
        if (emailOwner) return "/login?error=AccountNotLinked";

        // LinkedIn-first signup: persist a real application user and profile.
        // Unique constraints on email and linkedinId protect concurrent signups.
        appUser = await db.user.create({
          data: {
            email,
            linkedinId,
            linkedinName: user.name ?? null,
            linkedinProfileUrl: (user as { linkedinProfileUrl?: string | null }).linkedinProfileUrl ?? null,
            profile: {
              create: { fullName: user.name?.trim() || email.split("@")[0] || email },
            },
          },
        });
      }

      // NextAuth's provider ID is not the application's Prisma user ID.
      user.id = appUser.id;
      (user as typeof user & { role: string; identityLockedAt: string | null }).role = appUser.role;
      (user as typeof user & { identityLockedAt: string | null }).identityLockedAt =
        appUser.identityLockedAt?.toISOString() ?? null;
      return true;
    },

    async jwt({ token, user }) {
      if (user) {
        token.id = user.id ?? "";
        token.role = (user as { role?: string }).role ?? "USER";
        token.identityLockedAt =
          (user as { identityLockedAt?: string | null }).identityLockedAt ?? null;
      }
      // Phone verification happens after sign-in. Read its updated status
      // rather than keeping a stale onboarding state in the JWT.
      if (token.id) {
        const current = await db.user.findUnique({
          where: { id: token.id as string },
          select: { email: true, role: true, identityLockedAt: true, linkedinId: true, sessionVersion: true },
        });
        if (!current) { token.id = ""; token.role = "USER"; return token; }
        if (user) {
          const signedInVersion = (user as { sessionVersion?: number }).sessionVersion;
          if (signedInVersion !== undefined && !sessionIsCurrent(signedInVersion, current.sessionVersion)) {
            token.id = ""; token.role = "USER"; return token;
          }
          token.sessionVersion = current.sessionVersion;
        }
        else if (!sessionIsCurrent(token.sessionVersion, current.sessionVersion)) {
          token.id = ""; token.role = "USER"; return token;
        }
        // End existing sessions of banned users on their next request.
        const blocked = await db.blockedIdentity.findUnique({
          where: { emailHash: emailHashOf(current.email) },
          select: { id: true },
        });
        if (blocked) { token.id = ""; token.role = "USER"; return token; }
        token.role = current.role;
        token.identityLockedAt = current.identityLockedAt?.toISOString() ?? null;
        token.linkedinId = current.linkedinId;
      }
      return token;
    },

    async session({ session, token }) {
      session.user.id = token.id as string;
      session.user.role = token.role as string;
      session.user.identityLockedAt = token.identityLockedAt as string | null;
      (session.user as typeof session.user & { linkedinId?: string | null }).linkedinId =
        (token.linkedinId as string | null) ?? null;
      return session;
    },
  },
};