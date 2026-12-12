export type IdeaKind = "idea" | "draft" | "item" | "tag";

export type Idea = {
  id: string;
  text: string;
  kind: IdeaKind;
  /** Why a draft idea links its parents, written by the AI. */
  why?: string;
  /** Pinned position after a drag. */
  fx?: number;
  fy?: number;
  createdAt: number;
};

export type Link = {
  id: string;
  source: string;
  target: string;
  /** 0 to 1. Drawn as line thickness. Scored by Jev when possible. */
  strength: number;
  draft?: boolean;
};

export type IdeaMapData = {
  version: 1;
  title?: string;
  ideas: Idea[];
  links: Link[];
};

export type Suggestion = {
  text: string;
  why: string;
  /** 0 to 1 combined rank from Jev, or null when Jev was not available. */
  score: number | null;
  /** Strength of the link from each parent, keyed by parent text. */
  strengths: number[];
};

export function strengthWord(s: number) {
  if (s >= 0.75) return "strong";
  if (s >= 0.45) return "solid";
  if (s >= 0.2) return "loose";
  return "faint";
}
