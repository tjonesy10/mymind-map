import { tagStrengths } from "@/lib/server/jev";
import { errorResponse, guard, readJson } from "@/lib/server/guard";

export const maxDuration = 300;

type Body = { items?: { id: string; text: string; tags: string[] }[] };

/** Scores up to 60 saved items against their own tags with Jev. */
export async function POST(req: Request) {
  try {
    const body = await readJson<Body>(req);
    const items = (body.items ?? []).slice(0, 60).map((i) => ({
      id: String(i.id),
      text: String(i.text ?? "").slice(0, 4000),
      tags: (i.tags ?? []).map(String).slice(0, 12),
    }));
    if (items.length === 0) return Response.json({ results: [] });
    await guard(req);
    const results = [];
    // Small batches keep the number of parallel Jev calls modest.
    for (let i = 0; i < items.length; i += 10) {
      const batch = items.slice(i, i + 10);
      const scored = await Promise.all(
        batch.map(async (it) => ({
          id: it.id,
          strengths: await tagStrengths(it.text, it.tags).catch(() => it.tags.map(() => 0.5)),
        })),
      );
      results.push(...scored);
    }
    return Response.json({ results });
  } catch (err) {
    return errorResponse(err);
  }
}
