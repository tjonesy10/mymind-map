import "server-only";
import { experimental_decide as decide } from "ai";

/**
 * Every Jev call lives in this one module, so a change to the experimental
 * decide API touches one file.
 */
export const JEV_MODEL = process.env.JEV_MODEL ?? "typesafe-ai/jev";

const LINK_LEVELS = [
  "Unrelated: no meaningful connection",
  "Faint: a stretch, only a loose association",
  "Related: share a theme, use, or context",
  "Close: clearly connected; one often brings the other to mind",
  "Deeply connected: one directly builds on, causes, or contains the other",
];

function norm(score: number, levels: number) {
  return Math.max(0, Math.min(1, score / (levels - 1)));
}

/** Scores how strongly two ideas link, from 0 to 1. */
export async function linkStrength(a: string, b: string) {
  const r = await decide({
    model: JEV_MODEL,
    state: { ideaA: a, ideaB: b },
    questions: {
      link: {
        type: "score",
        instructions: "How strongly are idea A and idea B connected?",
        criteria: LINK_LEVELS,
      },
    },
  });
  return norm(r.answers.link.score, LINK_LEVELS.length);
}

/** Scores many pairs in parallel. Returns null for a pair that failed. */
export async function linkStrengths(pairs: { a: string; b: string }[]) {
  return Promise.all(
    pairs.map((p) => linkStrength(p.a, p.b).catch(() => null)),
  );
}

/**
 * Rates one candidate bridge idea against its parents.
 * Returns fit (links the parents), novelty (not obvious), and the link
 * strength from the candidate to each parent.
 */
export async function rateCandidate(parents: string[], candidate: string, steer?: string) {
  const r = await decide({
    model: JEV_MODEL,
    state: { parentIdeas: parents, candidateIdea: candidate, goal: steer || "spark creativity" },
    questions: {
      fit: {
        type: "score",
        instructions:
          parents.length > 1
            ? "How well does the candidate idea connect all of the parent ideas?"
            : "How well does the candidate idea grow out of the parent idea?",
        criteria: [
          "Does not connect",
          "Connects weakly or only to one",
          "Connects clearly",
          "Connects in a way that makes the link obvious once you see it",
        ],
      },
      novelty: {
        type: "score",
        instructions: "How fresh and surprising is the candidate idea, given the parents and the goal?",
        criteria: [
          "Obvious or generic",
          "Somewhat expected",
          "Interesting",
          "Surprising and memorable",
        ],
      },
      onGoal: {
        type: "boolean",
        instructions: "Does the candidate idea suit the goal?",
      },
    },
  });
  const fit = norm(r.answers.fit.score, 4);
  const novelty = norm(r.answers.novelty.score, 4);
  const onGoal = r.answers.onGoal.probability;
  return { fit, novelty, score: 0.5 * fit + 0.35 * novelty + 0.15 * onGoal };
}

/**
 * Scores a pair for Shuffle: far apart, but bridgeable.
 * High result means the ideas are distant and a creative link still exists.
 */
export async function surprisePotential(a: string, b: string) {
  const r = await decide({
    model: JEV_MODEL,
    state: { ideaA: a, ideaB: b },
    questions: {
      related: {
        type: "score",
        instructions: "How closely related are idea A and idea B?",
        criteria: LINK_LEVELS,
      },
      bridgeable: {
        type: "boolean",
        instructions:
          "Could a creative person find a meaningful, non-trivial link between idea A and idea B?",
      },
    },
  });
  const related = norm(r.answers.related.score, LINK_LEVELS.length);
  const bridgeable = r.answers.bridgeable.probability;
  return { related, bridgeable, surprise: bridgeable * (1 - related) };
}

/** Scores how strongly a saved item is about each of its tags, from 0 to 1. */
export async function tagStrengths(item: string, tags: string[]) {
  if (tags.length === 0) return [];
  const questions = Object.fromEntries(
    tags.map((t, i) => [
      `t${i}`,
      {
        type: "score" as const,
        instructions: `How much is this saved item about "${t}"?`,
        criteria: ["Not about this", "Mentions it", "Partly about it", "Mainly about it"],
      },
    ]),
  );
  const r = await decide({ model: JEV_MODEL, state: { savedItem: item }, questions });
  return tags.map((_, i) => {
    const a = r.answers[`t${i}`] as { score: number } | undefined;
    return a ? norm(a.score, 4) : 0.5;
  });
}
