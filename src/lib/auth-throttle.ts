import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * Failed-attempt limits for password checks. Counters live in Postgres so
 * every serverless instance enforces the same limit.
 */
export const throttlePolicies = {
  /** Guessing one account's password. */
  user: { maxFailures: 5, windowMinutes: 15, lockMinutes: 15 },
  /** One client trying many accounts. */
  ip: { maxFailures: 30, windowMinutes: 15, lockMinutes: 15 },
  /** The staff registry's separate password. */
  staffAccess: { maxFailures: 5, windowMinutes: 15, lockMinutes: 15 },
} as const;

type Policy = (typeof throttlePolicies)[keyof typeof throttlePolicies];
export type ThrottleKey = { key: string; policy: Policy };

/** Seconds until the longest active lock among the keys ends, or 0 when none is locked. */
export async function lockedForSeconds(keys: ThrottleKey[]) {
  if (keys.length === 0) return 0;
  const rows = await prisma.authThrottle.findMany({
    where: { key: { in: keys.map((item) => item.key) }, lockedUntil: { gt: new Date() } },
    select: { lockedUntil: true },
  });
  const until = Math.max(0, ...rows.map((row) => row.lockedUntil!.getTime()));
  return until > 0 ? Math.ceil((until - Date.now()) / 1000) : 0;
}

/** Count one failed attempt against each key, locking a key that reaches its limit. */
export async function recordFailure(keys: ThrottleKey[]) {
  for (const { key, policy } of keys) {
    // One statement, so concurrent failures cannot lose an increment.
    await prisma.$executeRaw`
      INSERT INTO "AuthThrottle" ("key", "failures", "windowStart", "lockedUntil")
      VALUES (${key}, 1, (now() AT TIME ZONE 'UTC'), NULL)
      ON CONFLICT ("key") DO UPDATE SET
        "failures" = CASE WHEN "AuthThrottle"."windowStart" < (now() AT TIME ZONE 'UTC') - make_interval(mins => ${policy.windowMinutes}::int)
          THEN 1 ELSE "AuthThrottle"."failures" + 1 END,
        "windowStart" = CASE WHEN "AuthThrottle"."windowStart" < (now() AT TIME ZONE 'UTC') - make_interval(mins => ${policy.windowMinutes}::int)
          THEN (now() AT TIME ZONE 'UTC') ELSE "AuthThrottle"."windowStart" END,
        "lockedUntil" = CASE
          WHEN "AuthThrottle"."windowStart" >= (now() AT TIME ZONE 'UTC') - make_interval(mins => ${policy.windowMinutes}::int)
            AND "AuthThrottle"."failures" + 1 >= ${policy.maxFailures}::int
          THEN (now() AT TIME ZONE 'UTC') + make_interval(mins => ${policy.lockMinutes}::int)
          ELSE "AuthThrottle"."lockedUntil" END`;
  }
}

/** A successful check clears the account's counter and prunes stale rows. */
export async function recordSuccess(keys: ThrottleKey[]) {
  await prisma.authThrottle.deleteMany({
    where: {
      OR: [
        { key: { in: keys.map((item) => item.key) } },
        { windowStart: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }] },
      ],
    },
  });
}

/**
 * The client address. On Vercel the platform sets x-forwarded-for; elsewhere
 * it can be spoofed, so per-account limits remain the main protection.
 */
export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function lockedMessage(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Олон удаа буруу оролдсон тул түр хаагдлаа. ${minutes} минутын дараа дахин оролдоно уу.`;
}
