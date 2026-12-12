"use client";

// force-graph keeps layout state on the node objects, so this view reuses
// them across renders through a ref cache on purpose.
/* eslint-disable react-hooks/refs, react-hooks/purity */

import { useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import ForceGraph3D from "react-force-graph-3d";
import type { IdeaKind, IdeaMapData } from "@/lib/types";
import { strengthWord } from "@/lib/types";
import { linkEnds, visibleLinkIds } from "./model";

type GNode = {
  id: string;
  text: string;
  kind: IdeaKind;
  why?: string;
  x?: number;
  y?: number;
  z?: number;
  vx?: number;
  vy?: number;
  fx?: number;
  fy?: number;
  __w?: number;
  __h?: number;
  /** Radius of this tag's cluster, set while drawing the zoomed-out view. */
  __r?: number;
};
type GLink = { id: string; source: string | GNode; target: string | GNode; strength: number; draft?: boolean };

export type GraphApi = {
  centerOn: (ids: string[]) => void;
  fit: () => void;
  toPng: () => string | null;
};

type Props = {
  map: IdeaMapData;
  mode: "2d" | "3d";
  selected: string[];
  focus: boolean;
  dark: boolean;
  width: number;
  height: number;
  onNodeClick: (id: string, additive: boolean) => void;
  onBackgroundClick: () => void;
  onDropOnto: (dragged: string, target: string) => void;
  onPin: (id: string, x: number, y: number) => void;
  onReady: (api: GraphApi) => void;
};

const PALETTE = {
  light: { idea: "#4f46e5", item: "#0d9488", tag: "#d97706", draft: "#71717a", text: "#fafafa", bg: "#ffffff", link: "113,113,122" },
  dark: { idea: "#818cf8", item: "#2dd4bf", tag: "#fbbf24", draft: "#a1a1aa", text: "#09090b", bg: "#0a0a0a", link: "161,161,170" },
};

/** Below this zoom, a crowded map shows tag clusters and hides other labels. */
const CLUSTER_ZOOM = 1;
/** Maps with fewer ideas than this always show every label. */
const CLUSTER_MIN_IDEAS = 30;
/** How many of an idea's strongest links focus mode keeps. */
const FOCUS_NEIGHBORS = 6;
/** A touch that moves farther than this, in pixels, is a pan, not a tap. */
const TAP_SLOP = 10;
/** A touch held longer than this, in milliseconds, is not a tap. */
const TAP_MAX_MS = 600;

/** True on phones and tablets, where the main pointer is a finger. */
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(hover: none) and (pointer: coarse)");
    const update = () => setCoarse(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return coarse;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function GraphView(props: Props) {
  const { map, mode, selected, focus, dark, width, height } = props;
  const fg2 = useRef<ForceGraphMethods | undefined>(undefined);
  const cacheRef = useRef(new Map<string, GNode>());
  const dropTarget = useRef<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const colors = dark ? PALETTE.dark : PALETTE.light;
  const coarse = useCoarsePointer();

  // Touch tracking. A touch counts as a tap only when one finger went down,
  // barely moved and lifted quickly. Pinches and pans never select anything.
  const touch = useRef({
    active: new Map<number, { x: number; y: number }>(),
    start: 0,
    multi: false,
    moved: false,
    lastTapOk: true,
  });
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const t = touch.current;
    if (t.active.size === 0) {
      t.start = performance.now();
      t.multi = false;
      t.moved = false;
    }
    t.active.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (t.active.size > 1) t.multi = true;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = touch.current.active.get(e.pointerId);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP) touch.current.moved = true;
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const t = touch.current;
    if (!t.active.has(e.pointerId)) return;
    t.lastTapOk =
      e.type === "pointerup" &&
      t.active.size === 1 &&
      !t.multi &&
      !t.moved &&
      performance.now() - t.start < TAP_MAX_MS;
    t.active.delete(e.pointerId);
  };
  /** Mouse clicks always count; a touch counts only if it was a clean tap. */
  const isRealClick = (ev?: Event) => {
    const type = (ev as PointerEvent | undefined)?.pointerType;
    if (!type || type === "mouse") return true;
    return touch.current.lastTapOk;
  };

  // Zoom level, kept in a ref so the canvas can read it without re-rendering.
  const zoomRef = useRef(1);
  const [zoomedOut, setZoomedOut] = useState(false);

  const graphData = useMemo(() => {
    const cache = cacheRef.current;
    const keep = new Set(map.ideas.map((i) => i.id));
    for (const id of cache.keys()) if (!keep.has(id)) cache.delete(id);

    const nodes: GNode[] = map.ideas.map((i) => {
      let n = cache.get(i.id);
      if (!n) {
        n = { id: i.id, text: i.text, kind: i.kind };
        // New ideas grow out of a parent that already has a position.
        const parentLink = map.links.find((l) => {
          const [s, t] = linkEnds(l);
          return (t === i.id && cache.get(s)?.x !== undefined) || (s === i.id && cache.get(t)?.x !== undefined);
        });
        if (parentLink) {
          const [s, t] = linkEnds(parentLink);
          const p = cache.get(s === i.id ? t : s)!;
          n.x = (p.x ?? 0) + (Math.random() - 0.5) * 30;
          n.y = (p.y ?? 0) + (Math.random() - 0.5) * 30;
        }
        cache.set(i.id, n);
      }
      n.text = i.text;
      n.kind = i.kind;
      n.why = i.why;
      if (i.fx !== undefined && i.fy !== undefined) {
        n.fx = i.fx;
        n.fy = i.fy;
      } else {
        delete n.fx;
        delete n.fy;
      }
      return n;
    });
    const links: GLink[] = map.links.map((l) => {
      const [s, t] = linkEnds(l);
      return { id: l.id, source: s, target: t, strength: l.strength, draft: l.draft };
    });
    return { nodes, links };
  }, [map]);

  const visibleLinks = useMemo(() => visibleLinkIds(map), [map]);

  // Each idea joins the cluster of the tag it links to most strongly.
  const clusters = useMemo(() => {
    const tags = new Set(map.ideas.filter((i) => i.kind === "tag").map((i) => i.id));
    const best = new Map<string, { tag: string; s: number }>();
    for (const l of map.links) {
      const [a, b] = linkEnds(l);
      let tag: string;
      let other: string;
      if (tags.has(a) && !tags.has(b)) [tag, other] = [a, b];
      else if (tags.has(b) && !tags.has(a)) [tag, other] = [b, a];
      else continue;
      const cur = best.get(other);
      if (!cur || l.strength > cur.s) best.set(other, { tag, s: l.strength });
    }
    const of = new Map<string, string>();
    const members = new Map<string, string[]>();
    for (const [id, { tag }] of best) {
      of.set(id, tag);
      const list = members.get(tag) ?? [];
      list.push(id);
      members.set(tag, list);
    }
    for (const t of tags) if (!members.has(t)) members.set(t, []);
    return { of, members, on: tags.size > 0 && map.ideas.length >= CLUSTER_MIN_IDEAS };
  }, [map]);

  // Focus mode: the selected ideas plus their strongest links, nothing else.
  const lit = useMemo(() => {
    if (!focus || selected.length === 0) return null;
    const s = new Set(selected);
    for (const id of selected) {
      map.links
        .map((l) => {
          const [a, b] = linkEnds(l);
          if (a === id) return { other: b, strength: l.strength };
          if (b === id) return { other: a, strength: l.strength };
          return null;
        })
        .filter((x): x is { other: string; strength: number } => !!x)
        .sort((x, y) => y.strength - x.strength)
        .slice(0, FOCUS_NEIGHBORS)
        .forEach((x) => s.add(x.other));
    }
    return s;
  }, [focus, selected, map.links]);

  // Pull each idea toward its tag so clusters form on the map.
  useEffect(() => {
    const fg = fg2.current;
    if (mode !== "2d" || !fg) return;
    let nodes: GNode[] = [];
    const force = (alpha: number) => {
      if (!clusters.on) return;
      for (const n of nodes) {
        const tagId = clusters.of.get(n.id);
        const t = tagId ? cacheRef.current.get(tagId) : undefined;
        if (!t || t.x === undefined || t.y === undefined || n.x === undefined || n.y === undefined) continue;
        const k = 0.06 * alpha;
        n.vx = (n.vx ?? 0) + (t.x - n.x) * k;
        n.vy = (n.vy ?? 0) + (t.y - n.y) * k;
      }
    };
    force.initialize = (ns: GNode[]) => {
      nodes = ns;
    };
    fg.d3Force("cluster", force as unknown as Parameters<typeof fg.d3Force>[1]);
    fg.d3ReheatSimulation();
  }, [clusters, mode]);

  // In focus mode, frame the focused ideas.
  useEffect(() => {
    if (!lit || mode !== "2d") return;
    const id = setTimeout(
      () => fg2.current?.zoomToFit(prefersReducedMotion() ? 0 : 500, 80, (n) => lit.has((n as GNode).id)),
      120,
    );
    return () => clearTimeout(id);
  }, [lit, mode]);

  /** Zoom into one tag's cluster. */
  const openCluster = (tagId: string) => {
    const fg = fg2.current;
    if (!fg) return;
    const ms = prefersReducedMotion() ? 0 : 500;
    fg.zoomToFit(ms, 40, (n) => (n as GNode).id === tagId || clusters.of.get((n as GNode).id) === tagId);
    setTimeout(() => {
      if ((fg.zoom() ?? 1) < CLUSTER_ZOOM) fg.zoom(CLUSTER_ZOOM * 1.15, ms ? 300 : 0);
    }, ms + 20);
  };

  const clusterView = (scale: number) => clusters.on && !lit && scale < CLUSTER_ZOOM;

  useEffect(() => {
    props.onReady({
      centerOn: (ids) => {
        const ns = ids.map((id) => cacheRef.current.get(id)).filter((n): n is GNode => !!n && n.x !== undefined);
        if (!ns.length || !fg2.current) return;
        const x = ns.reduce((a, n) => a + (n.x ?? 0), 0) / ns.length;
        const y = ns.reduce((a, n) => a + (n.y ?? 0), 0) / ns.length;
        fg2.current.centerAt(x, y, prefersReducedMotion() ? 0 : 600);
      },
      fit: () => fg2.current?.zoomToFit(prefersReducedMotion() ? 0 : 500, 60),
      toPng: () => {
        const src = document.querySelector<HTMLCanvasElement>("[data-graph-root] canvas");
        if (!src) return null;
        const out = document.createElement("canvas");
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(src, 0, 0);
        const scale = out.width / src.clientWidth || 1;
        ctx.font = `${12 * scale}px sans-serif`;
        ctx.fillStyle = dark ? "#a1a1aa" : "#71717a";
        ctx.fillText("Made with Idea map", 16 * scale, out.height - 16 * scale);
        return out.toDataURL("image/png");
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark, mode]);

  const nodeAlpha = (n: GNode) => {
    if (lit && !lit.has(n.id)) return 0.12;
    if (n.kind === "draft") return 0.6;
    return 1;
  };

  const linkVisible = (l: GLink) => {
    const s = typeof l.source === "object" ? l.source.id : l.source;
    const t = typeof l.target === "object" ? l.target.id : l.target;
    if (lit) return lit.has(s) && lit.has(t);
    if (selected.includes(s) || selected.includes(t)) return true;
    // Zoomed out, the groups stand in for the links.
    if (clusterView(zoomRef.current)) return false;
    if (hover && (s === hover || t === hover)) return true;
    return visibleLinks.has(l.id);
  };

  const linkColor = (l: GLink) => {
    const a = 0.25 + 0.6 * l.strength;
    return `rgba(${colors.link},${l.draft ? a * 0.7 : a})`;
  };

  const linkLabel = (l: GLink) => `${strengthWord(l.strength)} link (${Math.round(l.strength * 100)}%)`;
  const nodeLabel = (n: GNode) => (n.why ? `${n.text}: ${n.why}` : n.text);

  if (mode === "3d") {
    return (
      <div
        data-graph-root
        onPointerDownCapture={onPointerDown}
        onPointerMoveCapture={onPointerMove}
        onPointerUpCapture={onPointerEnd}
        onPointerCancelCapture={onPointerEnd}
      >
        <ForceGraph3D
          width={width}
          height={height}
          graphData={graphData}
          backgroundColor={colors.bg}
          nodeLabel={(n) => nodeLabel(n as GNode)}
          nodeColor={(n) => colors[(n as GNode).kind]}
          nodeOpacity={0.9}
          nodeVal={(n) => ((n as GNode).kind === "tag" ? 4 : selected.includes((n as GNode).id) ? 6 : 2)}
          nodeVisibility={(n) => !lit || lit.has((n as GNode).id)}
          linkVisibility={(l) => linkVisible(l as GLink)}
          linkColor={(l) => linkColor(l as GLink)}
          linkWidth={(l) => 0.3 + 2 * (l as GLink).strength}
          linkLabel={(l) => linkLabel(l as GLink)}
          onNodeClick={(n, e) => {
            if (!isRealClick(e)) return;
            props.onNodeClick((n as GNode).id, e.shiftKey || e.metaKey || e.ctrlKey);
          }}
          onBackgroundClick={(e) => {
            if (isRealClick(e)) props.onBackgroundClick();
          }}
          enableNodeDrag={false}
          showNavInfo={false}
        />
      </div>
    );
  }

  return (
    <div
      data-graph-root
      className="relative"
      onPointerDownCapture={onPointerDown}
      onPointerMoveCapture={onPointerMove}
      onPointerUpCapture={onPointerEnd}
      onPointerCancelCapture={onPointerEnd}
    >
      {(zoomedOut || (focus && selected.length === 0)) && (
        <p className="bg-card/90 text-muted-foreground pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border px-3 py-1 text-xs whitespace-nowrap shadow-sm">
          {focus && selected.length === 0
            ? "Focus mode: tap an idea to see it and its closest links"
            : "Zoomed out: tap a group to open it"}
        </p>
      )}
      <ForceGraph2D
        ref={fg2}
        width={width}
        height={height}
        graphData={graphData}
        backgroundColor="rgba(0,0,0,0)"
        cooldownTicks={prefersReducedMotion() ? 30 : 200}
        nodeLabel={(n) => ((n as GNode).why ? nodeLabel(n as GNode) : "")}
        linkLabel={(l) => linkLabel(l as GLink)}
        linkVisibility={(l) => linkVisible(l as GLink)}
        linkColor={(l) => linkColor(l as GLink)}
        linkWidth={(l) => 0.5 + 3.5 * (l as GLink).strength}
        linkLineDash={(l) => ((l as GLink).draft ? [4, 3] : null)}
        nodeVisibility={(n) => !lit || lit.has((n as GNode).id)}
        // On a phone, one finger pans and two fingers zoom. Dragging ideas
        // would grab the finger first, so it stays a mouse feature.
        enableNodeDrag={!coarse}
        onZoom={({ k }) => {
          zoomRef.current = k;
          const out = clusterView(k);
          if (out !== zoomedOut) setZoomedOut(out);
        }}
        onNodeHover={(n) => setHover(n ? (n as GNode).id : null)}
        onNodeClick={(n, e) => {
          if (!isRealClick(e)) return;
          const node = n as GNode;
          if (node.kind === "tag" && clusterView(zoomRef.current)) {
            openCluster(node.id);
            return;
          }
          props.onNodeClick(node.id, e.shiftKey || e.metaKey || e.ctrlKey);
        }}
        onBackgroundClick={(e) => {
          if (isRealClick(e)) props.onBackgroundClick();
        }}
        onRenderFramePre={(ctx, scale) => {
          if (!clusterView(scale)) return;
          // A soft circle behind each tag's group.
          for (const [tagId, ids] of clusters.members) {
            const t = cacheRef.current.get(tagId);
            if (!t || t.x === undefined || t.y === undefined) continue;
            const dists = ids
              .map((id) => cacheRef.current.get(id))
              .filter((n): n is GNode => !!n && n.x !== undefined && n.y !== undefined)
              .map((n) => Math.hypot((n.x ?? 0) - (t.x ?? 0), (n.y ?? 0) - (t.y ?? 0)))
              .sort((a, b) => a - b);
            // Ignore the farthest few so one stray idea doesn't make a huge circle.
            const far = dists.length ? dists[Math.floor(dists.length * 0.85)] : 0;
            const r = far + 14 / scale;
            t.__r = r;
            ctx.beginPath();
            ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
            ctx.globalAlpha = 0.1;
            ctx.fillStyle = colors.tag;
            ctx.fill();
            ctx.globalAlpha = 0.35;
            ctx.lineWidth = 1 / scale;
            ctx.strokeStyle = colors.tag;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }}
        onNodeDrag={(n) => {
          const d = n as GNode;
          let best: string | null = null;
          let bestDist = Infinity;
          for (const o of graphData.nodes) {
            if (o.id === d.id || o.kind === "draft" || o.x === undefined) continue;
            const dx = (o.x ?? 0) - (d.x ?? 0);
            const dy = (o.y ?? 0) - (d.y ?? 0);
            const dist = Math.hypot(dx, dy);
            const reach = Math.max(14, ((o.__w ?? 40) + (d.__w ?? 40)) / 4);
            if (dist < reach && dist < bestDist) {
              best = o.id;
              bestDist = dist;
            }
          }
          dropTarget.current = best;
        }}
        onNodeDragEnd={(n) => {
          const d = n as GNode;
          const target = dropTarget.current;
          dropTarget.current = null;
          if (target && d.kind !== "draft") {
            props.onDropOnto(d.id, target);
            // Let the dragged idea float free again.
            delete d.fx;
            delete d.fy;
          } else if (d.x !== undefined && d.y !== undefined) {
            d.fx = d.x;
            d.fy = d.y;
            props.onPin(d.id, d.x, d.y);
          }
        }}
        nodeCanvasObject={(n, ctx, scale) => {
          const node = n as GNode;
          const isSel = selected.includes(node.id);
          const isTarget = dropTarget.current === node.id;
          if (clusterView(scale) && !isSel) {
            if (node.kind !== "tag") {
              // Zoomed out: other ideas are small dots.
              const r = 3 / scale;
              node.__w = node.__h = r * 2;
              ctx.globalAlpha = node.kind === "draft" ? 0.5 : 0.8;
              ctx.beginPath();
              ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, Math.PI * 2);
              ctx.fillStyle = colors[node.kind];
              ctx.fill();
              ctx.globalAlpha = 1;
              return;
            }
            // Zoomed out: the tag names its group and says how many ideas it holds.
            const count = clusters.members.get(node.id)?.length ?? 0;
            const fs = 14 / scale;
            ctx.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
            const text = count ? `${node.text} (${count})` : node.text;
            const tw = ctx.measureText(text).width;
            const h = fs * 1.9;
            const w = tw + fs * 1.4;
            node.__w = w;
            node.__h = h;
            ctx.beginPath();
            ctx.roundRect((node.x ?? 0) - w / 2, (node.y ?? 0) - h / 2, w, h, h / 2);
            ctx.fillStyle = colors.tag;
            ctx.fill();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = colors.text;
            ctx.fillText(text, node.x ?? 0, (node.y ?? 0) + fs * 0.05);
            return;
          }
          const fontSize = (node.kind === "tag" ? 13 : 12) / Math.max(scale, 0.6);
          ctx.font = `${node.kind === "tag" ? "600 " : ""}${fontSize}px ui-sans-serif, system-ui, sans-serif`;
          // Hide small labels when zoomed far out; the dot stays.
          const showLabel = scale > 0.7 || node.kind === "tag" || isSel || hover === node.id;
          const label = node.text.length > 42 ? `${node.text.slice(0, 40)}...` : node.text;
          const tw = showLabel ? ctx.measureText(label).width : 0;
          const padX = fontSize * 0.7;
          const h = fontSize * 1.9;
          const w = showLabel ? tw + padX * 2 : h;
          node.__w = w;
          node.__h = h;
          const x = (node.x ?? 0) - w / 2;
          const y = (node.y ?? 0) - h / 2;
          ctx.globalAlpha = nodeAlpha(node);
          ctx.beginPath();
          ctx.roundRect(x, y, w, h, h / 2);
          if (node.kind === "draft") {
            ctx.fillStyle = dark ? "#27272a" : "#f4f4f5";
            ctx.fill();
            ctx.setLineDash([3 / scale, 2 / scale]);
            ctx.strokeStyle = colors.draft;
            ctx.lineWidth = 1.2 / scale;
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            ctx.fillStyle = colors[node.kind];
            ctx.fill();
          }
          if (isSel || isTarget) {
            ctx.lineWidth = (isTarget ? 3 : 2.5) / scale;
            ctx.strokeStyle = isTarget ? "#ef4444" : dark ? "#fafafa" : "#09090b";
            ctx.beginPath();
            ctx.roundRect(x - 2 / scale, y - 2 / scale, w + 4 / scale, h + 4 / scale, h / 2 + 2 / scale);
            ctx.stroke();
          }
          if (showLabel) {
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = node.kind === "draft" ? (dark ? "#e4e4e7" : "#3f3f46") : colors.text;
            ctx.fillText(label, node.x ?? 0, (node.y ?? 0) + fontSize * 0.05);
          }
          ctx.globalAlpha = 1;
        }}
        nodePointerAreaPaint={(n, color, ctx) => {
          const node = n as GNode;
          if (clusterView(zoomRef.current) && !selected.includes(node.id)) {
            // Zoomed out, only groups can be tapped, anywhere inside their circle.
            if (node.kind !== "tag") return;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(node.x ?? 0, node.y ?? 0, Math.max(node.__r ?? 0, (node.__w ?? 20) / 2), 0, Math.PI * 2);
            ctx.fill();
            return;
          }
          const w = node.__w ?? 20;
          const h = node.__h ?? 20;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect((node.x ?? 0) - w / 2, (node.y ?? 0) - h / 2, w, h, h / 2);
          ctx.fill();
        }}
      />
    </div>
  );
}
