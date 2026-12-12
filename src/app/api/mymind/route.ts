import { errorResponse, GuardError, readJson } from "@/lib/server/guard";

export const maxDuration = 60;

/**
 * Pass-through for mymind, used only when the browser can't call mymind
 * directly. The browser signs a short-lived token with the person's key, so
 * the key's secret never reaches this server. Nothing is stored or logged.
 */
type Body = { token?: string; limit?: number };

export async function POST(req: Request) {
  try {
    const { token, limit } = await readJson<Body>(req);
    if (!token || token.split(".").length !== 3) throw new GuardError("Missing mymind token.", 400);
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    const res = await fetch(`https://api.mymind.com/objects?limit=${n}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "User-Agent": "idea-map/0.1",
      },
      cache: "no-store",
    });
    const text = await res.text();
    return new Response(text, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
