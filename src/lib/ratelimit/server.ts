import "server-only";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export const RATE_LIMIT_MESSAGE = "요청이 너무 많습니다. 잠시 후 시도해주세요.";

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL?.trim();
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
const WINDOW_MS = 5_000;
const MAX_REQUESTS_PER_WINDOW = 2;

const fallbackMemoryBuckets = new Map<string, number[]>();

function checkMemoryFallbackLimit(key: string, nowMs = Date.now()): boolean {
  if (fallbackMemoryBuckets.size > 4_096) {
    const cutoff = nowMs - WINDOW_MS;
    for (const [k, stamps] of fallbackMemoryBuckets.entries()) {
      if ((stamps[stamps.length - 1] ?? 0) <= cutoff) {
        fallbackMemoryBuckets.delete(k);
      }
    }
  }
  const cutoff = nowMs - WINDOW_MS;
  const recent = (fallbackMemoryBuckets.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    fallbackMemoryBuckets.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  fallbackMemoryBuckets.set(key, recent);
  return true;
}

function buildRedis(): Redis | null {
  if (!REDIS_URL || !REDIS_TOKEN) return null;
  return new Redis({ url: REDIS_URL, token: REDIS_TOKEN });
}

function buildRatelimit(prefix: string): Ratelimit | null {
  const redis = buildRedis();
  if (!redis) return null;
  return new Ratelimit({
    redis,
    prefix,
    limiter: Ratelimit.slidingWindow(MAX_REQUESTS_PER_WINDOW, "5 s"),
    analytics: true,
  });
}

const bidLimiter = buildRatelimit("ratelimit:auction-bids");
const cartLimiter = buildRatelimit("ratelimit:cart");

export function getClientIp(request: Request): string | null {
  // Prefer edge-verified headers over client-spoofable x-forwarded-for
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",", 1)[0]?.trim();
  if (vercelIp) return vercelIp;
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  return forwarded || null;
}

function identifier(userId: string | null | undefined, request: Request): string {
  const ip = getClientIp(request) ?? "unknown";
  return userId ? `user:${userId}:ip:${ip}` : `ip:${ip}`;
}

export type RateLimitResult =
  | { ok: true }
  | { ok: false; response: Response };

function limitedResponse(): Response {
  return Response.json(
    { error: "rate_limited", message: RATE_LIMIT_MESSAGE, code: "rate_limited" },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Retry-After": "5",
      },
    },
  );
}

export async function enforceBidRateLimit(
  request: Request,
  userId?: string | null,
): Promise<RateLimitResult> {
  const key = identifier(userId, request);
  if (!bidLimiter) {
    return checkMemoryFallbackLimit(`bid:${key}`) ? { ok: true } : { ok: false, response: limitedResponse() };
  }
  try {
    const result = await bidLimiter.limit(key);
    if (!result.success) return { ok: false, response: limitedResponse() };
    return { ok: true };
  } catch {
    return checkMemoryFallbackLimit(`bid:${key}`) ? { ok: true } : { ok: false, response: limitedResponse() };
  }
}

export async function enforceCartRateLimit(
  request: Request,
  userId?: string | null,
): Promise<RateLimitResult> {
  const key = identifier(userId, request);
  if (!cartLimiter) {
    return checkMemoryFallbackLimit(`cart:${key}`) ? { ok: true } : { ok: false, response: limitedResponse() };
  }
  try {
    const result = await cartLimiter.limit(key);
    if (!result.success) return { ok: false, response: limitedResponse() };
    return { ok: true };
  } catch {
    return checkMemoryFallbackLimit(`cart:${key}`) ? { ok: true } : { ok: false, response: limitedResponse() };
  }
}
