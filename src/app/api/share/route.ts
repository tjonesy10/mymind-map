import { put } from "@vercel/blob";
import { customAlphabet } from "nanoid";
import { errorResponse, GuardError, readJson } from "@/lib/server/guard";
import type { IdeaMapData } from "@/lib/types";

const id = customAlphabet("abcdefghijkmnpqrstuvwxyz23456789", 10);

/** Saves a read-only snapshot of a map in Vercel Blob and returns its id. */
export async function POST(req: Request) {
  try {
    if (!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)) {
      throw new GuardError("Share links need a Vercel Blob store connected to this project.", 503);
    }
    const map = await readJson<IdeaMapData>(req);
    const ideas = (map.ideas ?? [])
      .filter((i) => i.kind !== "draft")
      .slice(0, 400)
      .map((i) => ({
        id: String(i.id),
        text: String(i.text).slice(0, 120),
        kind: i.kind === "tag" ? "tag" : "idea",
        why: i.why ? String(i.why).slice(0, 200) : undefined,
        createdAt: Number(i.createdAt) || Date.now(),
      }));
    if (ideas.length === 0) throw new GuardError("Add an idea before you share.", 400);
    const keep = new Set(ideas.map((i) => i.id));
    const links = (map.links ?? [])
      .filter((l) => !l.draft && keep.has(l.source) && keep.has(l.target))
      .slice(0, 1200)
      .map((l) => ({ id: String(l.id), source: l.source, target: l.target, strength: Number(l.strength) || 0.5 }));
    const snapshot: IdeaMapData = {
      version: 1,
      title: map.title ? String(map.title).slice(0, 80) : undefined,
      ideas: ideas as IdeaMapData["ideas"],
      links,
    };
    const shareId = id();
    await put(`maps/${shareId}.json`, JSON.stringify(snapshot), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
    });
    return Response.json({ id: shareId });
  } catch (err) {
    return errorResponse(err);
  }
}
