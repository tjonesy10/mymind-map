import { surprisePotential } from "@/lib/server/jev";
import { cacheGet, cacheSet, errorResponse, guard, GuardError, normalizeIdea, pairKey, readJson } from "@/lib/server/guard";

export const maxDuration = 60;

type Body = { ideas?: { id: string; text: string }[] };
type Scored = { a: string; b: string; surprise: number; related: number; bridgeable: number };

const MAX_PAIRS = 8;

export async function POST(req: Request) {
  try {
    const body = await readJson<Body>(req);
    const ideas = (body.ideas ?? [])
      .map((i) => ({ id: String(i.id), text: normalizeIdea(i.text ?? "") }))
      .filter((i) => i.text)
      .slice(0, 200);
    if (ideas.length < 2) throw new GuardError("Add at least two ideas to shuffle.", 400);

    // Sample random distinct pairs.
    const pairs: [number, number][] = [];
    const used = new Set<string>();
    const total = (ideas.length * (ideas.length - 1)) / 2;
    while (pairs.length < Math.min(MAX_PAIRS, total)) {
      const i = Math.floor(Math.random() * ideas.length);
      const j = Math.floor(Math.random() * ideas.length);
      if (i === j) continue;
      const k = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (used.has(k)) continue;
      used.add(k);
      pairs.push([i, j]);
    }

    let guarded = false;
    const scored = await Promise.all(
      pairs.map(async ([i, j]) => {
        const a = ideas[i];
        const b = ideas[j];
        const key = pairKey("surprise", [a.text, b.text]);
        let s = await cacheGet<Omit<Scored, "a" | "b">>(key);
        if (!s) {
          if (!guarded) {
            guarded = true;
            await guard(req);
          }
          try {
            s = await surprisePotential(a.text, b.text);
            await cacheSet(key, s, 60 * 60 * 24 * 30);
          } catch (e) {
            console.warn("Jev surprise failed:", e instanceof Error ? e.message : e);
            s = null;
          }
        }
        return s ? { a: a.id, b: b.id, ...s } : null;
      }),
    );

    const valid = scored.filter((s): s is Scored => s !== null);
    if (valid.length === 0) {
      // Jev unavailable: fall back to a plain random pair.
      const [i, j] = pairs[0];
      return Response.json({ a: ideas[i].id, b: ideas[j].id, judged: false });
    }
    valid.sort((x, y) => y.surprise - x.surprise);
    const best = valid[0];
    return Response.json({ ...best, judged: true });
  } catch (err) {
    return errorResponse(err);
  }
}
