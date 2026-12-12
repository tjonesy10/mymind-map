import "server-only";
import { checkBotId } from "botid/server";
import { getCache, ipAddress } from "@vercel/functions";

/** In-memory fallback for local development, where Runtime Cache is absent. */
const memory = new Map<string, { value: unknown; expires: number }>();

function cache() {
  try {
    return getCache({ namespace: "idea-map" });
  } catch {
    return null;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const c = cache();
  if (c) {
    try {
      return ((await c.get(key)) as T | null) ?? null;
    } catch {
      /* fall through to memory */
    }
  }
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  return null;
}

export async function cacheSet(key: string, value: unknown, ttl: number) {
  memory.set(key, { value, expires: Date.now() + ttl * 1000 });
  const c = cache();
  if (c) {
    try {
      await c.set(key, value, { ttl, name: key.slice(0, 60) });
    } catch {
      /* memory copy is enough */
    }
  }
}

export function normalizeIdea(s: string) {
  return s.trim().replace(/\s+/g, " ").slice(0, 120);
}

export function pairKey(kind: string, parts: string[], steer?: string) {
  const sorted = parts.map((p) => normalizeIdea(p).toLowerCase()).sort();
  return `${kind}:v1:${sorted.join("|")}:${(steer ?? "").trim().toLowerCase()}`;
}

const LIMIT_PER_MINUTE = Number(process.env.AI_REQUESTS_PER_MINUTE ?? 30);

export class GuardError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/**
 * Runs before every AI route: the off switch, BotID, and a per-visitor rate
 * limit. The limit uses Runtime Cache, so it is approximate across regions.
 */
export async function guard(req: Request) {
  if (process.env.AI_FEATURES === "off") {
    throw new GuardError("AI features are switched off right now.", 503);
  }

  // BOT_CHECK=off skips BotID. Use it only where Vercel Authentication
  // already keeps the deployment private, such as previews.
  const verdict = process.env.BOT_CHECK === "off" ? { isBot: false } : await checkBotId();
  if (verdict.isBot) {
    throw new GuardError("This request looked automated, so it was blocked.", 403);
  }

  const ip = ipAddress(req) ?? "local";
  const bucket = Math.floor(Date.now() / 60_000);
  const key = `rl:${ip}:${bucket}`;
  const count = ((await cacheGet<number>(key)) ?? 0) + 1;
  await cacheSet(key, count, 90);
  if (count > LIMIT_PER_MINUTE) {
    throw new GuardError("Too many AI requests in one minute. Wait a moment and try again.", 429);
  }
}

/** Turns AI Gateway and guard errors into a short message for the person. */
export function errorResponse(err: unknown) {
  if (err instanceof GuardError) {
    return Response.json({ error: err.message }, { status: err.status });
  }
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  console.error("AI route failed:", text);
  let message = "The AI request failed. Try again in a moment.";
  let status = 502;
  if (/customer_verification_required|payment method|credit card|verification/i.test(text)) {
    message =
      "AI Gateway needs a credit card on the Vercel account before its free credits unlock.";
    status = 402;
  } else if (/insufficient_funds|quota_for_entity_exceeded|budget/i.test(text)) {
    message = "The AI spending limit for today is used up.";
    status = 402;
  } else if (/rate.?limit|429/i.test(text)) {
    message = "The AI service is busy. Try again in a moment.";
    status = 429;
  }
  return Response.json({ error: message }, { status });
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new GuardError("The request body wasn't valid JSON.", 400);
  }
}
