import { draftBridges } from "@/lib/server/writer";
import { rankWithJev } from "@/lib/server/rank";
import { cacheGet, cacheSet, errorResponse, guard, GuardError, normalizeIdea, pairKey, readJson } from "@/lib/server/guard";
import type { Suggestion } from "@/lib/types";

export const maxDuration = 60;

type Body = { a?: string; b?: string; steer?: string };

export async function POST(req: Request) {
  try {
    const body = await readJson<Body>(req);
    const a = normalizeIdea(body.a ?? "");
    const b = normalizeIdea(body.b ?? "");
    const steer = body.steer ? normalizeIdea(body.steer) : undefined;
    if (!a || !b) throw new GuardError("Pick two ideas to collide.", 400);

    const key = pairKey("collide", [a, b], steer);
    const cached = await cacheGet<Suggestion[]>(key);
    if (cached) return Response.json({ suggestions: cached, cached: true });

    await guard(req);
    const drafts = await draftBridges(a, b, 8, steer);
    const suggestions = await rankWithJev([a, b], drafts, 3, steer);
    await cacheSet(key, suggestions, 60 * 60 * 24 * 7);
    return Response.json({ suggestions, cached: false });
  } catch (err) {
    return errorResponse(err);
  }
}

