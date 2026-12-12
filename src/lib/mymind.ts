/**
 * mymind import, run in the browser. The access key's secret stays on this
 * device: each request is signed here with a fresh, five-minute token.
 * API docs: https://access.mymind.com/api/authentication
 */

export type MymindKey = { kid: string; secret: string };

export type MymindItem = {
  id: string;
  title: string;
  text: string;
  tags: { name: string; manual: boolean }[];
};

const MANUAL_FLAG = 8;
const AI_FLAG = 2;

function b64url(bytes: Uint8Array) {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlJson(obj: unknown) {
  return b64url(new TextEncoder().encode(JSON.stringify(obj)));
}

function decodeSecret(secret: string, mode: "base64" | "raw"): Uint8Array {
  if (mode === "raw") return new TextEncoder().encode(secret);
  const clean = secret.trim().replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(clean + "=".repeat((4 - (clean.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function signToken(
  key: MymindKey,
  method: string,
  path: string,
  mode: "base64" | "raw" = "base64",
) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlJson({ alg: "HS256", typ: "JWT", kid: key.kid.trim() });
  const payload = b64urlJson({ path, method: method.toUpperCase(), iat: now, exp: now + 300 });
  const raw = decodeSecret(key.secret, mode);
  const buf = new ArrayBuffer(raw.byteLength);
  new Uint8Array(buf).set(raw);
  const cryptoKey = await crypto.subtle.importKey("raw", buf, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`;
}

type RawObject = {
  id: string;
  title?: string;
  summary?: string;
  content?: { body?: string } | string;
  notes?: { content?: { body?: string } | string }[];
  tags?: { name: string; flags?: number | string }[];
};

function bodyOf(c: { body?: string } | string | undefined) {
  if (!c) return "";
  return typeof c === "string" ? c : (c.body ?? "");
}

function hasFlag(flags: number | string | undefined, flag: number) {
  const n = typeof flags === "string" ? Number(flags) : flags;
  return typeof n === "number" && !Number.isNaN(n) && (n & flag) === flag;
}

function toItems(raw: RawObject[]): MymindItem[] {
  return raw.map((o) => {
    const notes = (o.notes ?? []).map((n) => bodyOf(n.content)).join("\n");
    const text = [o.title, o.summary, notes, bodyOf(o.content)].filter(Boolean).join("\n").slice(0, 2000);
    return {
      id: o.id,
      title: (o.title || o.summary || "Untitled save").slice(0, 80),
      text,
      tags: (o.tags ?? []).map((t) => ({
        name: t.name,
        // Treat a tag without the AI flag as manual, and the manual flag as manual.
        manual: hasFlag(t.flags, MANUAL_FLAG) || !hasFlag(t.flags, AI_FLAG),
      })),
    };
  });
}

async function attempt(key: MymindKey, limit: number, mode: "base64" | "raw") {
  const path = "/objects";
  // First try mymind directly from the browser.
  try {
    const token = await signToken(key, "GET", path, mode);
    const res = await fetch(`https://api.mymind.com${path}?limit=${limit}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    return res;
  } catch {
    // Most likely blocked by the browser (CORS). Use the pass-through route.
    const token = await signToken(key, "GET", path, mode);
    return fetch("/api/mymind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, limit }),
    });
  }
}

/** Fetches up to `limit` saves. Tries both ways of reading the secret. */
export async function fetchMymind(key: MymindKey, limit: number): Promise<MymindItem[]> {
  let res = await attempt(key, limit, "base64");
  if (res.status === 401 || res.status === 403) res = await attempt(key, limit, "raw");
  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j.detail || j.title || j.error || "";
    } catch {
      /* ignore */
    }
    throw new Error(
      res.status === 401 || res.status === 403
        ? "mymind didn't accept that key. Check the key ID and secret on your mymind Extensions page."
        : `mymind returned an error (${res.status})${detail ? `: ${detail}` : ""}.`,
    );
  }
  const data = (await res.json()) as RawObject[] | { objects?: RawObject[] };
  const arr = Array.isArray(data) ? data : (data.objects ?? []);
  return toItems(arr);
}
