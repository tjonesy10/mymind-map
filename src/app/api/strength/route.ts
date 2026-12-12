import { linkStrength } from "@/lib/server/jev";
import { cacheGet, cacheSet, errorResponse, guard, normalizeIdea, pairKey, readJson } from "@/lib/server/guard";

export const maxDuration = 60;

type Body = { pairs?: { a: string; b: string }[] };

export async function POST(req: Request) {
  try {
    const body = await readJson<Body>(req);
    const pairs = (body.pairs ?? [])
      .map((p) => ({ a: normalizeIdea(p.a ?? ""), b: normalizeIdea(p.b ?? "") }))
      .filter((p) => p.a && p.b)
      .slice(0, 40);
    let guarded = false;
    const strengths = await Promise.all(
      pairs.map(async (p) => {
        const key = pairKey("link", [p.a, p.b]);
        const hit = await cacheGet<number>(key);
        if (hit !== null) return hit;
        if (!guarded) {
          guarded = true;
          await guard(req);
        }
        try {
          const s = await linkStrength(p.a, p.b);
          await cacheSet(key, s, 60 * 60 * 24 * 30);
          return s;
        } catch (e) {
          console.warn("Jev link failed:", e instanceof Error ? e.message : e);
          return null;
        }
      }),
    );
    return Response.json({ strengths });
  } catch (err) {
    return errorResponse(err);
  }
}
