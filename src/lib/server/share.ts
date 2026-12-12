import "server-only";
import { get } from "@vercel/blob";
import type { IdeaMapData } from "@/lib/types";

export async function loadSharedMap(id: string): Promise<IdeaMapData | null> {
  if (!/^[a-z0-9]{6,20}$/.test(id) || !(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)) return null;
  try {
    const res = await get(`maps/${id}.json`, { access: "private" });
    if (!res) return null;
    const text = await new Response(res.stream).text();
    return JSON.parse(text) as IdeaMapData;
  } catch {
    return null;
  }
}
