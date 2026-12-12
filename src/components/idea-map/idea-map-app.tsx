"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Box,
  Combine,
  Copy,
  Crosshair,
  Download,
  GitBranch,
  ImageDown,
  List,
  Loader2,
  Maximize,
  Plus,
  Search,
  Share2,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { IdeaMapData, Suggestion } from "@/lib/types";
import { strengthWord } from "@/lib/types";
import type { GraphApi } from "./graph-view";
import {
  SEEDS,
  addSuggestions,
  api,
  cleanMap,
  clearDrafts,
  emptyMap,
  keepDraft,
  lineToIdea,
  linkEnds,
  loadLocal,
  neighbors,
  newIdea,
  newLink,
  removeIds,
  saveLocal,
} from "./model";
import { ImportDialog, ListDialog, SearchDialog, ShareDialog } from "./dialogs";
import { hasWebGL, ViewBoundary } from "./view-boundary";

const GraphView = dynamic(() => import("./graph-view"), {
  ssr: false,
  loading: () => (
    <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
      Loading the map...
    </div>
  ),
});

type Busy = null | "collide" | "expand" | "shuffle" | "share" | "import";

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) =>
      setSize({
        width: Math.floor(e.contentRect.width),
        height: Math.floor(e.contentRect.height),
      }),
    );
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

function useDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      setDark(mq.matches);
      document.documentElement.classList.toggle("dark", mq.matches);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return dark;
}

function IconButton({
  label,
  onClick,
  children,
  pressed,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={pressed ? "secondary" : "ghost"}
          size="icon"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function IdeaMapApp({
  initial,
  readOnly = false,
}: {
  initial?: IdeaMapData;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [map, setMap] = useState<IdeaMapData>(() => initial ?? emptyMap());
  const [loaded, setLoaded] = useState(readOnly);
  const [selected, setSelected] = useState<string[]>([]);
  const [focus, setFocus] = useState(false);
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [busy, setBusy] = useState<Busy>(null);
  const [text, setText] = useState("");
  const [steer, setSteer] = useState("");
  const [pickSecond, setPickSecond] = useState(false);
  const [dialog, setDialog] = useState<
    null | "list" | "import" | "share" | "search"
  >(
    null,
  );
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const graphApi = useRef<GraphApi | null>(null);
  const { ref: stageRef, width, height } = useSize<HTMLDivElement>();
  const dark = useDark();

  // Load from this browser once, then save on every change.
  useEffect(() => {
    if (readOnly) return;
    // localStorage only exists in the browser, so load after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMap(loadLocal());
    setLoaded(true);
  }, [readOnly]);
  useEffect(() => {
    if (!loaded || readOnly) return;
    const t = setTimeout(() => saveLocal(cleanMap(map)), 300);
    return () => clearTimeout(t);
  }, [map, loaded, readOnly]);

  const byId = useMemo(
    () => new Map(map.ideas.map((i) => [i.id, i])),
    [map.ideas],
  );
  const realIdeas = map.ideas.filter((i) => i.kind !== "draft");
  const drafts = map.ideas.filter((i) => i.kind === "draft");
  const sel = selected
    .map((id) => byId.get(id))
    .filter((i): i is NonNullable<typeof i> => !!i);

  const addIdeas = useCallback(
    (texts: string[]) => {
      const clean = texts.map((t) => t.trim()).filter(Boolean);
      if (!clean.length) return;
      const parent = selected.length === 1 ? selected[0] : null;
      const parentText = parent ? byId.get(parent)?.text : undefined;
      const created = clean.map((t) => newIdea(t));
      setMap((m) => ({
        ...m,
        ideas: [...m.ideas, ...created],
        links: parent
          ? [...m.links, ...created.map((c) => newLink(parent, c.id, 0.5))]
          : m.links,
      }));
      // Score new links with Jev in the background.
      if (parent && parentText) {
        api<{ strengths: (number | null)[] }>("/api/strength", {
          pairs: created.map((c) => ({ a: parentText, b: c.text })),
        })
          .then(({ strengths }) => {
            setMap((m) => ({
              ...m,
              links: m.links.map((l) => {
                const [s, t] = linkEnds(l);
                const idx = created.findIndex(
                  (c) => c.id === t && s === parent,
                );
                const v = idx >= 0 ? strengths[idx] : null;
                return typeof v === "number"
                  ? { ...l, source: s, target: t, strength: v }
                  : l;
              }),
            }));
          })
          .catch(() => {
            /* link stays at the default strength */
          });
      }
      if (created.length === 1 && !parent) setSelected([created[0].id]);
    },
    [selected, byId],
  );

  const collide = useCallback(
    async (aId: string, bId: string) => {
      const a = byId.get(aId);
      const b = byId.get(bId);
      if (!a || !b || a.id === b.id) return;
      setSelected([a.id, b.id]);
      setBusy("collide");
      try {
        const { suggestions } = await api<{ suggestions: Suggestion[] }>(
          "/api/collide",
          {
            a: a.text,
            b: b.text,
            steer: steer || undefined,
          },
        );
        setMap((m) => addSuggestions(m, [a.id, b.id], suggestions));
        toast.success(
          `${suggestions.length} bridge ideas. Tap one to keep it.`,
        );
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Collide failed.");
      } finally {
        setBusy(null);
      }
    },
    [byId, steer],
  );

  const expand = useCallback(async () => {
    const one = sel[0];
    if (!one) return;
    setBusy("expand");
    try {
      const context = [...neighbors(map, one.id)]
        .map((id) => byId.get(id)?.text)
        .filter(Boolean);
      const { suggestions } = await api<{ suggestions: Suggestion[] }>(
        "/api/expand",
        {
          idea: one.text,
          context,
          steer: steer || undefined,
        },
      );
      setMap((m) => addSuggestions(m, [one.id], suggestions));
      toast.success(`${suggestions.length} branch ideas. Tap one to keep it.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Expand failed.");
    } finally {
      setBusy(null);
    }
  }, [sel, map, byId, steer]);

  const shuffle = useCallback(async () => {
    const pool = realIdeas.filter((i) => i.kind !== "tag");
    if (pool.length < 2) {
      toast("Add at least two ideas to shuffle.");
      return;
    }
    setBusy("shuffle");
    try {
      const r = await api<{ a: string; b: string; judged: boolean }>(
        "/api/shuffle",
        {
          ideas: pool.map((i) => ({ id: i.id, text: i.text })),
        },
      );
      setSelected([r.a, r.b]);
      graphApi.current?.centerOn([r.a, r.b]);
      const a = byId.get(r.a)?.text;
      const b = byId.get(r.b)?.text;
      toast(`What links "${a}" and "${b}"?`, {
        description: r.judged
          ? "Jev picked a far-apart pair that still has a link."
          : "A random pair.",
        action: { label: "Collide", onClick: () => collide(r.a, r.b) },
        duration: 10000,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Shuffle failed.");
    } finally {
      setBusy(null);
    }
  }, [realIdeas, byId, collide]);

  const onNodeClick = useCallback(
    (id: string, additive: boolean) => {
      const idea = byId.get(id);
      if (!idea) return;
      if (readOnly) {
        setSelected([id]);
        return;
      }
      if (idea.kind === "draft") {
        setMap((m) => keepDraft(m, id));
        setSelected([id]);
        return;
      }
      if (pickSecond && selected.length === 1 && selected[0] !== id) {
        setPickSecond(false);
        void collide(selected[0], id);
        return;
      }
      if (additive) {
        setSelected((s) =>
          s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-2),
        );
      } else {
        setSelected((s) => (s.length === 1 && s[0] === id ? [] : [id]));
      }
    },
    [byId, readOnly, pickSecond, selected, collide],
  );

  const share = useCallback(async () => {
    setBusy("share");
    try {
      const { id } = await api<{ id: string }>("/api/share", cleanMap(map));
      const url = `${window.location.origin}/m/${id}`;
      setShareUrl(url);
      setDialog("share");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sharing failed.");
    } finally {
      setBusy(null);
    }
  }, [map]);

  const exportImage = useCallback(() => {
    const url = graphApi.current?.toPng();
    if (!url) {
      toast.error("Switch to the 2D view to export an image.");
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = "idea-map.png";
    a.click();
  }, []);

  const remix = useCallback(() => {
    const current = loadLocal();
    if (
      current.ideas.length > 0 &&
      !window.confirm(
        "Remixing replaces the map saved in this browser. Continue?",
      )
    ) {
      return;
    }
    saveLocal(
      cleanMap({
        ...map,
        ideas: map.ideas.map((i) => ({ ...i, fx: undefined, fy: undefined })),
      }),
    );
    router.push("/");
  }, [map, router]);

  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const t = e.clipboardData.getData("text");
    if (t.includes("\n")) {
      e.preventDefault();
      const lines = t
        .split(/\r?\n/)
        .map(lineToIdea)
        .filter(Boolean)
        .slice(0, 100);
      addIdeas(lines);
      toast.success(`Added ${lines.length} ideas.`);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = lineToIdea(text);
    if (!t) return;
    addIdeas([t]);
    setText("");
  };

  const selLinks = useMemo(() => {
    if (sel.length !== 1) return [];
    const id = sel[0].id;
    return map.links
      .map((l) => {
        const [s, t] = linkEnds(l);
        if (s !== id && t !== id) return null;
        const other = byId.get(s === id ? t : s);
        return other ? { other, strength: l.strength } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 6);
  }, [sel, map.links, byId]);

  const empty = loaded && map.ideas.length === 0;

  return (
    <div className="bg-background text-foreground flex h-dvh flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <div className="flex shrink-0 items-center gap-2 pr-2">
          <Sparkles className="size-5" aria-hidden />
          <h1 className="hidden text-base font-semibold sm:block">Idea map</h1>
          {readOnly && <Badge variant="secondary">Shared map</Badge>}
        </div>
        {/* On a phone the buttons scroll sideways instead of being cut off. */}
        <div className="ml-auto flex min-w-0 items-center gap-1 overflow-x-auto">
          {!readOnly && (
            <IconButton
              label="Shuffle: pick a surprising pair"
              onClick={shuffle}
              disabled={busy !== null}
            >
              {busy === "shuffle" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Shuffle />
              )}
            </IconButton>
          )}
          <IconButton label="Find an idea" onClick={() => setDialog("search")}>
            <Search />
          </IconButton>
          <IconButton
            label="Focus mode: show the selected idea and its closest links"
            onClick={() => setFocus((f) => !f)}
            pressed={focus}
          >
            <Crosshair />
          </IconButton>
          <IconButton
            label={
              mode === "2d" ? "Switch to 3D galaxy view" : "Switch to 2D view"
            }
            onClick={() => {
              if (mode === "2d" && !hasWebGL()) {
                toast.error(
                  "The 3D view needs WebGL, which this browser has switched off.",
                );
                return;
              }
              setMode((m) => (m === "2d" ? "3d" : "2d"));
            }}
            pressed={mode === "3d"}
          >
            {mode === "2d" ? <Box /> : <Square />}
          </IconButton>
          <IconButton
            label="Fit the map to the screen"
            onClick={() => graphApi.current?.fit()}
            disabled={mode === "3d"}
          >
            <Maximize />
          </IconButton>
          <IconButton label="List view" onClick={() => setDialog("list")}>
            <List />
          </IconButton>
          {!readOnly && (
            <>
              <IconButton
                label="Import from mymind"
                onClick={() => setDialog("import")}
              >
                <Download />
              </IconButton>
              <IconButton
                label="Export an image"
                onClick={exportImage}
                disabled={mode === "3d"}
              >
                <ImageDown />
              </IconButton>
              <IconButton
                label="Share a link others can remix"
                onClick={share}
                disabled={busy !== null || realIdeas.length === 0}
              >
                {busy === "share" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Share2 />
                )}
              </IconButton>
              <IconButton
                label="Clear the map"
                onClick={() => {
                  if (
                    window.confirm(
                      "Clear every idea on this map? This can't be undone.",
                    )
                  ) {
                    setMap(emptyMap());
                    setSelected([]);
                  }
                }}
                disabled={map.ideas.length === 0}
              >
                <Trash2 />
              </IconButton>
            </>
          )}
          {readOnly && (
            <Button size="sm" onClick={remix}>
              <Copy /> Remix this map
            </Button>
          )}
        </div>
      </header>

      <main
        ref={stageRef}
        className="relative min-h-0 flex-1"
        aria-label="Idea map canvas"
      >
        {loaded && !empty && (
          <ViewBoundary
            key={mode}
            onError={(err) => {
              console.error("Graph view failed:", err);
              if (mode === "3d") {
                toast.error(
                  "The 3D view couldn't start here, so you're back in 2D.",
                );
                setMode("2d");
              } else {
                toast.error(
                  "The map view hit a problem. Reload the page to try again.",
                );
              }
            }}
          >
            <GraphView
              map={map}
              mode={mode}
              selected={selected}
              focus={focus}
              dark={dark}
              width={width}
              height={height}
              onNodeClick={onNodeClick}
              onBackgroundClick={() => {
                setSelected([]);
                setPickSecond(false);
              }}
              onDropOnto={(a, b) => void collide(a, b)}
              onPin={(id, x, y) =>
                setMap((m) => ({
                  ...m,
                  ideas: m.ideas.map((i) =>
                    i.id === id ? { ...i, fx: x, fy: y } : i,
                  ),
                }))
              }
              onReady={(apiObj) => (graphApi.current = apiObj)}
            />
          </ViewBoundary>
        )}

        {empty && (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="max-w-md space-y-4 text-center">
              <h2 className="text-2xl font-semibold text-balance">
                Throw in two ideas. Get a new one.
              </h2>
              <p className="text-muted-foreground text-sm">
                Type an idea below, paste a list, or start from a pair. Then
                drag one idea onto another to collide them.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SEEDS.map(([a, b]) => (
                  <Button
                    key={a}
                    variant="outline"
                    size="sm"
                    onClick={() => addIdeas([a, b])}
                  >
                    {a} + {b}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Selection panel */}
        {sel.length > 0 && (
          <section
            aria-label="Selected ideas"
            className="bg-card/95 absolute top-3 right-3 left-3 z-20 max-h-[45%] space-y-3 overflow-y-auto rounded-lg border p-3 shadow-sm backdrop-blur sm:left-auto sm:max-h-none sm:w-72"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                {sel.map((i) => (
                  <p key={i.id} className="truncate text-sm font-medium">
                    {i.text}
                  </p>
                ))}
                {sel.length === 1 && sel[0].why && (
                  <p className="text-muted-foreground text-xs">{sel[0].why}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant={focus ? "secondary" : "ghost"}
                  size="sm"
                  aria-pressed={focus}
                  className="h-7 px-2"
                  onClick={() => setFocus((f) => !f)}
                >
                  <Crosshair /> {focus ? "Show all" : "Focus"}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear selection"
                  className="size-7"
                  onClick={() => setSelected([])}
                >
                  <X />
                </Button>
              </div>
            </div>

            {sel.length === 1 && selLinks.length > 0 && (
              <ul className="space-y-1">
                {selLinks.map(({ other, strength }) => (
                  <li
                    key={other.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      className="hover:text-foreground text-muted-foreground truncate text-left"
                      onClick={() => onNodeClick(other.id, false)}
                    >
                      {other.text}
                    </button>
                    <span
                      title={`${Math.round(strength * 100)}%`}
                      className="text-muted-foreground shrink-0"
                    >
                      {strengthWord(strength)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                {sel.length === 2 && (
                  <Button
                    size="sm"
                    onClick={() => collide(sel[0].id, sel[1].id)}
                    disabled={busy !== null}
                  >
                    {busy === "collide" ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Combine />
                    )}{" "}
                    Collide
                  </Button>
                )}
                {sel.length === 1 && sel[0].kind !== "draft" && (
                  <>
                    <Button size="sm" onClick={expand} disabled={busy !== null}>
                      {busy === "expand" ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <GitBranch />
                      )}{" "}
                      Expand
                    </Button>
                    <Button
                      size="sm"
                      variant={pickSecond ? "secondary" : "outline"}
                      onClick={() => setPickSecond((p) => !p)}
                      disabled={busy !== null}
                    >
                      <Combine />{" "}
                      {pickSecond ? "Tap a second idea" : "Collide with..."}
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setMap((m) => removeIds(m, new Set(selected)));
                    setSelected([]);
                  }}
                >
                  <Trash2 /> Delete
                </Button>
              </div>
            )}
          </section>
        )}

        {/* Drafts bar */}
        {!readOnly && drafts.length > 0 && (
          <div className="bg-card/95 absolute top-3 left-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-sm">
            <Wand2 className="size-4" aria-hidden />
            <span>{drafts.length} draft ideas. Tap one to keep it.</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMap((m) => clearDrafts(m))}
            >
              Clear drafts
            </Button>
          </div>
        )}

        {busy === "collide" || busy === "expand" ? (
          <div
            className="bg-card/95 absolute bottom-24 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border px-4 py-2 text-sm shadow-sm"
            role="status"
          >
            <Loader2 className="size-4 animate-spin" />{" "}
            {busy === "collide" ? "Colliding ideas..." : "Growing branches..."}
          </div>
        ) : null}
      </main>

      {!readOnly && (
        <footer className="border-t p-3">
          <form
            onSubmit={submit}
            className="mx-auto flex max-w-3xl flex-col gap-2 sm:flex-row"
          >
            <label htmlFor="idea-input" className="sr-only">
              New idea
            </label>
            <Input
              id="idea-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={onPaste}
              placeholder={
                sel.length === 1
                  ? `Add an idea linked to "${sel[0].text.slice(0, 24)}"`
                  : "Type an idea, or paste a list"
              }
              autoComplete="off"
              maxLength={120}
            />
            <label htmlFor="steer-input" className="sr-only">
              Steer the AI (optional)
            </label>
            <Input
              id="steer-input"
              value={steer}
              onChange={(e) => setSteer(e.target.value)}
              placeholder="Steer it (optional): for a kids' book"
              className="sm:max-w-64"
              maxLength={80}
            />
            <Button type="submit" disabled={!text.trim()}>
              <Plus /> Add
            </Button>
          </form>
          <p className="text-muted-foreground mx-auto mt-2 max-w-3xl text-xs">
            Drag one idea onto another to collide them. Shift-click to pick two.
            Line thickness shows how strongly ideas link.
          </p>
        </footer>
      )}

      <ListDialog
        open={dialog === "list"}
        onOpenChange={(o) => setDialog(o ? "list" : null)}
        map={map}
        onPick={(id) => {
          setDialog(null);
          // Go through the same path as a tap on the map, so a list pick
          // keeps a draft and finishes "Collide with..." too.
          if (pickSecond || !(selected.length === 1 && selected[0] === id)) {
            onNodeClick(id, false);
          }
          if (pickSecond) return;
          setTimeout(() => graphApi.current?.centerOn([id]), 50);
        }}
      />
      <SearchDialog
        open={dialog === "search"}
        onOpenChange={(o) => setDialog(o ? "search" : null)}
        map={map}
        onPick={(id) => {
          setDialog(null);
          if (pickSecond || !(selected.length === 1 && selected[0] === id)) {
            onNodeClick(id, false);
          }
          if (pickSecond) return;
          // Focus mode frames the idea and its closest links.
          setFocus(true);
        }}
      />
      {!readOnly && (
        <ImportDialog
          open={dialog === "import"}
          onOpenChange={(o) => setDialog(o ? "import" : null)}
          onImported={(next) => {
            setMap((m) => ({
              ...m,
              ideas: [...m.ideas, ...next.ideas],
              links: [...m.links, ...next.links],
            }));
          }}
          onStrengths={(updates) => {
            setMap((m) => ({
              ...m,
              links: m.links.map((l) => {
                const v = updates.get(l.id);
                if (v === undefined) return l;
                const [s, t] = linkEnds(l);
                return { ...l, source: s, target: t, strength: v };
              }),
            }));
          }}
        />
      )}
      <ShareDialog
        open={dialog === "share"}
        onOpenChange={(o) => setDialog(o ? "share" : null)}
        url={shareUrl}
      />
    </div>
  );
}
