import "server-only";
import { rateCandidate, linkStrength } from "@/lib/server/jev";
import { normalizeIdea } from "@/lib/server/guard";
import type { Suggestion } from "@/lib/types";

/** Has Jev rate each draft, then keeps the best. Falls back to model order. */
export async function rankWithJev(
  parents: string[],
  drafts: { text: string; why: string }[],
  keep: number,
  steer?: string,
): Promise<Suggestion[]> {
  const seen = new Set(parents.map((p) => p.toLowerCase()));
  const unique = drafts.filter((d) => {
    const k = d.text.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const rated = await Promise.all(
    unique.map(async (d) => {
      try {
        const r = await rateCandidate(parents, d.text, steer);
        return { ...d, score: r.score as number | null };
      } catch (e) {
        console.warn("Jev rating failed:", e instanceof Error ? e.message : e);
        return { ...d, score: null };
      }
    }),
  );

  const anyScored = rated.some((r) => r.score !== null);
  const top = anyScored
    ? [...rated].sort((x, y) => (y.score ?? -1) - (x.score ?? -1)).slice(0, keep)
    : rated.slice(0, keep);

  return Promise.all(
    top.map(async (t) => ({
      text: normalizeIdea(t.text),
      why: t.why.trim(),
      score: t.score,
      strengths: await Promise.all(
        parents.map((p) => linkStrength(p, t.text).catch(() => 0.5)),
      ),
    })),
  );
}
