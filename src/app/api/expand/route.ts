import { draftBranches } from "@/lib/server/writer";
import { rankWithJev } from "@/lib/server/rank";
import { cacheGet, cacheSet, errorResponse, guard, GuardError, normalizeIdea, pairKey, readJson } from "@/lib/server/guard";
import type { Suggestion } from "@/lib/types";

export const maxDuration = 60;

type Body = { idea?: string; context?: string[]; steer?: string };

export async function POST(req: Request) {
  try {
    const body = await readJson<Body>(req);
    const idea = normalizeIdea(body.idea ?? "");
    const steer = body.steer ? normalizeIdea(body.steer) : undefined;
    const context = (body.context ?? []).map(normalizeIdea).filter(Boolean).slice(0, 12);
    if (!idea) throw new GuardError("Pick one idea to expand.", 400);

    const key = pairKey("expand", [idea, ...context.slice(0, 4)], steer);
    const cached = await cacheGet<Suggestion[]>(key);
    if (cached) return Response.json({ suggestions: cached, cached: true });

    await guard(req);
    const drafts = await draftBranches(idea, context, 8, steer);
    const suggestions = await rankWithJev([idea], drafts, 5, steer);
    await cacheSet(key, suggestions, 60 * 60 * 24 * 7);
    return Response.json({ suggestions, cached: false });
  } catch (err) {
    return errorResponse(err);
  }
}
