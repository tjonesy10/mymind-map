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
  fx?: number;
  fy?: number;
  __w?: number;
  __h?: number;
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

  // Which ideas stay bright in focus mode.
  const lit = useMemo(() => {
    if (!focus || selected.length === 0) return null;
    const s = new Set(selected);
    for (const l of map.links) {
      const [a, b] = linkEnds(l);
      if (selected.includes(a)) s.add(b);
      if (selected.includes(b)) s.add(a);
    }
    return s;
  }, [focus, selected, map.links]);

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
    if (hover && (s === hover || t === hover)) return true;
    if (selected.includes(s) || selected.includes(t)) return true;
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
      <div data-graph-root>
        <ForceGraph3D
          width={width}
          height={height}
          graphData={graphData}
          backgroundColor={colors.bg}
          nodeLabel={(n) => nodeLabel(n as GNode)}
          nodeColor={(n) => colors[(n as GNode).kind]}
          nodeOpacity={0.9}
          nodeVal={(n) => ((n as GNode).kind === "tag" ? 4 : selected.includes((n as GNode).id) ? 6 : 2)}
          linkVisibility={(l) => linkVisible(l as GLink)}
          linkColor={(l) => linkColor(l as GLink)}
          linkWidth={(l) => 0.3 + 2 * (l as GLink).strength}
          linkLabel={(l) => linkLabel(l as GLink)}
          onNodeClick={(n, e) => props.onNodeClick((n as GNode).id, e.shiftKey || e.metaKey || e.ctrlKey)}
          onBackgroundClick={props.onBackgroundClick}
          enableNodeDrag={false}
          showNavInfo={false}
        />
      </div>
    );
  }

  return (
    <div data-graph-root>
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
        onNodeHover={(n) => setHover(n ? (n as GNode).id : null)}
        onNodeClick={(n, e) => props.onNodeClick((n as GNode).id, e.shiftKey || e.metaKey || e.ctrlKey)}
        onBackgroundClick={props.onBackgroundClick}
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
