"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { IdeaMapData, Link } from "@/lib/types";
import { strengthWord } from "@/lib/types";
import { fetchMymind } from "@/lib/mymind";
import { api, linkEnds, newIdea, newLink } from "./model";

export function ListDialog({
  open,
  onOpenChange,
  map,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  map: IdeaMapData;
  onPick: (id: string) => void;
}) {
  const byId = new Map(map.ideas.map((i) => [i.id, i]));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent side="right" className="overflow-y-auto">
        <DialogHeader>
          <DialogTitle>List view</DialogTitle>
          <DialogDescription>Every idea on the map, with its strongest links.</DialogDescription>
        </DialogHeader>
        {map.ideas.length === 0 ? (
          <p className="text-muted-foreground text-sm">No ideas yet.</p>
        ) : (
          <ul className="space-y-3">
            {map.ideas.map((i) => {
              const links = map.links
                .map((l) => {
                  const [s, t] = linkEnds(l);
                  if (s !== i.id && t !== i.id) return null;
                  const o = byId.get(s === i.id ? t : s);
                  return o ? { o, strength: l.strength } : null;
                })
                .filter((x): x is NonNullable<typeof x> => !!x)
                .sort((a, b) => b.strength - a.strength)
                .slice(0, 5);
              return (
                <li key={i.id}>
                  <button className="text-left text-sm font-medium hover:underline" onClick={() => onPick(i.id)}>
                    {i.text}
                    {i.kind === "draft" && <span className="text-muted-foreground font-normal"> (draft)</span>}
                    {i.kind === "tag" && <span className="text-muted-foreground font-normal"> (tag)</span>}
                  </button>
                  {links.length > 0 && (
                    <ul className="text-muted-foreground mt-1 space-y-0.5 pl-3 text-xs">
                      {links.map(({ o, strength }) => (
                        <li key={o.id}>
                          {strengthWord(strength)} link to {o.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ShareDialog({
  open,
  onOpenChange,
  url,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  url: string | null;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share link</DialogTitle>
          <DialogDescription>
            Anyone who can open this app can view the map and remix their own copy. Draft ideas aren&apos;t included.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={url ?? ""} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
          <Button
            variant="outline"
            onClick={async () => {
              if (!url) return;
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ImportDialog({
  open,
  onOpenChange,
  onImported,
  onStrengths,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onImported: (map: Pick<IdeaMapData, "ideas" | "links">) => void;
  onStrengths: (updates: Map<string, number>) => void;
}) {
  const [kid, setKid] = useState("");
  const [secret, setSecret] = useState("");
  const [limit, setLimit] = useState(50);
  const [aiTags, setAiTags] = useState(false);
  const [score, setScore] = useState(true);
  const [busy, setBusy] = useState(false);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const items = await fetchMymind({ kid, secret }, limit);
      if (items.length === 0) {
        toast("mymind returned no saves for this key.");
        return;
      }
      const ideas: IdeaMapData["ideas"] = [];
      const links: Link[] = [];
      const tagIds = new Map<string, string>();
      const scoring: { id: string; text: string; tags: string[]; linkIds: string[] }[] = [];
      for (const item of items) {
        const node = newIdea(item.title, "item");
        ideas.push(node);
        const tags = item.tags.filter((t) => aiTags || t.manual).slice(0, 12);
        const linkIds: string[] = [];
        for (const t of tags) {
          const key = t.name.toLowerCase();
          if (!tagIds.has(key)) {
            const tagNode = newIdea(t.name, "tag");
            tagIds.set(key, tagNode.id);
            ideas.push(tagNode);
          }
          const l = newLink(node.id, tagIds.get(key)!, 0.5);
          links.push(l);
          linkIds.push(l.id);
        }
        if (tags.length) scoring.push({ id: node.id, text: item.text, tags: tags.map((t) => t.name), linkIds });
      }
      onImported({ ideas, links });
      onOpenChange(false);
      setSecret("");
      toast.success(`Imported ${items.length} saves and ${tagIds.size} tags.`);

      if (score && scoring.length) {
        const batch = scoring.slice(0, 60);
        toast("Scoring tag strength with Jev...");
        const { results } = await api<{ results: { id: string; strengths: number[] }[] }>("/api/tagstrength", {
          items: batch.map(({ id, text, tags }) => ({ id, text, tags })),
        });
        const updates = new Map<string, number>();
        for (const r of results) {
          const row = batch.find((b) => b.id === r.id);
          row?.linkIds.forEach((lid, i) => updates.set(lid, r.strengths[i] ?? 0.5));
        }
        onStrengths(updates);
        toast.success("Tag strength scored. Thicker lines mean an item is more about that tag.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={run} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Import from mymind</DialogTitle>
            <DialogDescription>
              Use your own access key from your mymind Extensions page. Each save becomes an idea, linked to its tags.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="mm-kid">Key ID</Label>
            <Input id="mm-kid" value={kid} onChange={(e) => setKid(e.target.value)} required autoComplete="off" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="mm-secret">Secret</Label>
            <Input
              id="mm-secret"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              required
              autoComplete="off"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="mm-limit">Number of saves</Label>
            <Input
              id="mm-limit"
              type="number"
              min={1}
              max={500}
              value={limit}
              onChange={(e) => setLimit(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={aiTags} onChange={(e) => setAiTags(e.target.checked)} />
            Include AI tags (these link almost everything)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={score} onChange={(e) => setScore(e.target.checked)} />
            Score tag strength with Jev (first 60 saves; sends their text to Jev)
          </label>
          <p className="text-muted-foreground flex gap-2 text-xs">
            <ShieldCheck className="size-4 shrink-0" aria-hidden />
            Your secret stays in this browser and isn&apos;t saved. Each request is signed here with a five-minute
            token. Reading saves uses mymind API credits.
          </p>
          <DialogFooter>
            <Button type="submit" disabled={busy || !kid || !secret}>
              {busy && <Loader2 className="animate-spin" />} Import
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SearchDialog({
  open,
  onOpenChange,
  map,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  map: IdeaMapData;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const results = term
    ? map.ideas
        .filter((i) => i.text.toLowerCase().includes(term))
        .sort((a, b) => {
          const sa = a.text.toLowerCase().startsWith(term) ? 0 : 1;
          const sb = b.text.toLowerCase().startsWith(term) ? 0 : 1;
          return sa - sb || a.text.length - b.text.length;
        })
        .slice(0, 30)
    : [];
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setQ("");
        onOpenChange(o);
      }}
    >
      <DialogContent className="top-4 translate-y-0 sm:top-[20%]">
        <DialogHeader>
          <DialogTitle>Find an idea</DialogTitle>
          <DialogDescription>Pick one to focus on it and its closest links.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (results[0]) {
              setQ("");
              onPick(results[0].id);
            }
          }}
        >
          <Label htmlFor="idea-search" className="sr-only">
            Search ideas
          </Label>
          <Input
            id="idea-search"
            type="search"
            autoFocus
            autoComplete="off"
            enterKeyHint="go"
            placeholder="Type a word from an idea or tag"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </form>
        {term && results.length === 0 && <p className="text-muted-foreground text-sm">No ideas match.</p>}
        {results.length > 0 && (
          <ul className="max-h-[50dvh] space-y-1 overflow-y-auto">
            {results.map((i) => (
              <li key={i.id}>
                <button
                  className="hover:bg-accent w-full rounded-md px-2 py-2 text-left text-sm"
                  onClick={() => {
                    setQ("");
                    onPick(i.id);
                  }}
                >
                  {i.text}
                  {i.kind === "draft" && <span className="text-muted-foreground"> (draft)</span>}
                  {i.kind === "tag" && <span className="text-muted-foreground"> (tag)</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
