"use client";

import { nanoid } from "nanoid";
import type { Idea, IdeaKind, IdeaMapData, Link, Suggestion } from "@/lib/types";

export const STORAGE_KEY = "idea-map:v1";
export const EDGE_BUDGET = 5;

export function emptyMap(): IdeaMapData {
  return { version: 1, ideas: [], links: [] };
}

export function loadLocal(): IdeaMapData {
  if (typeof window === "undefined") return emptyMap();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyMap();
    const parsed = JSON.parse(raw) as IdeaMapData;
    if (!Array.isArray(parsed.ideas) || !Array.isArray(parsed.links)) return emptyMap();
    return parsed;
  } catch {
    return emptyMap();
  }
}

export function saveLocal(map: IdeaMapData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* storage full or blocked; the map still works for this visit */
  }
}

export function newIdea(text: string, kind: IdeaKind = "idea", why?: string): Idea {
  return { id: nanoid(10), text: text.trim().slice(0, 120), kind, why, createdAt: Date.now() };
}

export function newLink(source: string, target: string, strength = 0.5, draft = false): Link {
  return { id: nanoid(10), source, target, strength, draft };
}

/** Turns a pasted line into idea text. A link becomes its site and page name. */
export function lineToIdea(line: string) {
  const t = line.trim().replace(/^[-*\d.)\s]+/, "").trim();
  if (!t) return "";
  try {
    const u = new URL(t);
    if (u.protocol === "http:" || u.protocol === "https:") {
      const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
      const words = decodeURIComponent(last).replace(/[-_]+/g, " ").replace(/\.\w+$/, "");
      return `${u.hostname.replace(/^www\./, "")}${words ? `: ${words}` : ""}`.slice(0, 120);
    }
  } catch {
    /* not a link */
  }
  return t.slice(0, 120);
}

export function linkEnds(l: Link) {
  // force-graph replaces ids with node objects after layout.
  const s = typeof l.source === "object" ? (l.source as unknown as { id: string }).id : l.source;
  const t = typeof l.target === "object" ? (l.target as unknown as { id: string }).id : l.target;
  return [s, t] as const;
}

export function neighbors(map: IdeaMapData, id: string) {
  const out = new Set<string>();
  for (const l of map.links) {
    const [s, t] = linkEnds(l);
    if (s === id) out.add(t);
    if (t === id) out.add(s);
  }
  return out;
}

/** Links that stay visible: each idea's strongest few, plus drafts. */
export function visibleLinkIds(map: IdeaMapData) {
  const byNode = new Map<string, Link[]>();
  for (const l of map.links) {
    const [s, t] = linkEnds(l);
    for (const n of [s, t]) {
      if (!byNode.has(n)) byNode.set(n, []);
      byNode.get(n)!.push(l);
    }
  }
  const keep = new Set<string>();
  for (const list of byNode.values()) {
    list
      .filter((l) => !l.draft)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, EDGE_BUDGET)
      .forEach((l) => keep.add(l.id));
  }
  map.links.filter((l) => l.draft).forEach((l) => keep.add(l.id));
  return keep;
}

export function addSuggestions(
  map: IdeaMapData,
  parents: string[],
  suggestions: Suggestion[],
): IdeaMapData {
  const existing = new Set(map.ideas.map((i) => i.text.toLowerCase()));
  const ideas = [...map.ideas];
  const links = [...map.links];
  for (const s of suggestions) {
    if (existing.has(s.text.toLowerCase())) continue;
    existing.add(s.text.toLowerCase());
    const d = newIdea(s.text, "draft", s.why);
    ideas.push(d);
    parents.forEach((p, i) => links.push(newLink(p, d.id, s.strengths[i] ?? 0.5, true)));
  }
  return { ...map, ideas, links };
}

export function keepDraft(map: IdeaMapData, id: string): IdeaMapData {
  return {
    ...map,
    ideas: map.ideas.map((i) => (i.id === id ? { ...i, kind: "idea" } : i)),
    links: map.links.map((l) => {
      const [s, t] = linkEnds(l);
      return s === id || t === id ? { ...l, source: s, target: t, draft: false } : l;
    }),
  };
}

export function clearDrafts(map: IdeaMapData): IdeaMapData {
  const drop = new Set(map.ideas.filter((i) => i.kind === "draft").map((i) => i.id));
  return removeIds(map, drop);
}

export function removeIds(map: IdeaMapData, drop: Set<string>): IdeaMapData {
  return {
    ...map,
    ideas: map.ideas.filter((i) => !drop.has(i.id)),
    links: map.links.filter((l) => {
      const [s, t] = linkEnds(l);
      return !drop.has(s) && !drop.has(t);
    }),
  };
}

/** A plain copy without the layout fields that force-graph adds. */
export function cleanMap(map: IdeaMapData): IdeaMapData {
  return {
    version: 1,
    title: map.title,
    ideas: map.ideas.map(({ id, text, kind, why, fx, fy, createdAt }) => ({ id, text, kind, why, fx, fy, createdAt })),
    links: map.links.map((l) => {
      const [s, t] = linkEnds(l);
      return { id: l.id, source: s, target: t, strength: l.strength, draft: l.draft };
    }),
  };
}

export const SEEDS: [string, string][] = [
  ["Coffee", "Time travel"],
  ["Gardening", "Jazz"],
  ["Bridges", "Memory"],
  ["Libraries", "Video games"],
  ["Weather", "Fashion"],
];

export async function api<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Request failed (${res.status}).`;
    throw new Error(msg);
  }
  return data as T;
}
