"use client";

import { useMemo, useRef, useState, useCallback } from "react";
import { Plus, Minus, Maximize2 } from "lucide-react";
import type { MindMapData, MindMapBranch, MindMapNode } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ------------------------------ layout types ------------------------------ */

type LaidNode = {
  id: string;
  label: string;
  count?: string;
  x: number;
  y: number;
  r: number;
  level: number;
  parentId?: string;
};

type LaidEdge = {
  from: LaidNode;
  to: LaidNode;
  relation?: string;
};

const W = 1200;
const H = 900;
const CX = W / 2;
const CY = H / 2;

const R1 = 175; // branch radius
const R2 = 330;
const R3 = 455;

const LEVEL_STYLE = [
  { r: 58, fill: "#FFFFFF", stroke: "#2563EB", sw: 3, text: "#1E293B" },
  { r: 46, fill: "#FBCFE8", stroke: "#F472B6", sw: 2, text: "#831843" },
  { r: 38, fill: "#FEF08A", stroke: "#EAB308", sw: 2, text: "#713F12" },
  { r: 30, fill: "#D1FAE5", stroke: "#34D399", sw: 2, text: "#064E3B" },
];

/* --------------------------- radial tree layout --------------------------- */

function layout(data: MindMapData): { nodes: LaidNode[]; edges: LaidEdge[] } {
  const nodes: LaidNode[] = [];
  const edges: LaidEdge[] = [];

  const center: LaidNode = {
    id: "center",
    label: data.topic,
    count: data.displayCount,
    x: CX,
    y: CY,
    r: LEVEL_STYLE[0].r,
    level: 0,
  };
  nodes.push(center);

  const branches = data.branches ?? [];
  const n = Math.max(branches.length, 1);
  // Start at -90deg (top) and go clockwise.
  const startAngle = -Math.PI / 2;

  branches.forEach((b: MindMapBranch, bi: number) => {
    const sector = (2 * Math.PI) / n;
    const angle = startAngle + bi * sector;
    const bx = CX + R1 * Math.cos(angle);
    const by = CY + R1 * Math.sin(angle);
    const bNode: LaidNode = {
      id: `b${bi}`,
      label: b.label,
      count: b.count,
      x: bx,
      y: by,
      r: LEVEL_STYLE[1].r,
      level: 1,
      parentId: "center",
    };
    nodes.push(bNode);
    edges.push({ from: center, to: bNode, relation: b.relation });

    const children = b.children ?? [];
    const cn = children.length;
    if (cn === 0) return;

    // Spread children inside the branch's sector, closer to the branch angle.
    const spread = Math.min(sector * 0.72, (Math.PI / 4) * 1.5);
    children.forEach((c: MindMapNode, ci: number) => {
      const cAngle =
        angle + (cn === 1 ? 0 : -spread / 2 + (spread / (cn - 1)) * ci);
      const cx = CX + R2 * Math.cos(cAngle);
      const cy = CY + R2 * Math.sin(cAngle);
      const cNode: LaidNode = {
        id: c.id || `b${bi}-c${ci}`,
        label: c.label,
        count: c.count,
        x: cx,
        y: cy,
        r: LEVEL_STYLE[2].r,
        level: 2,
        parentId: bNode.id,
      };
      nodes.push(cNode);
      edges.push({ from: bNode, to: cNode });

      const gChildren = c.children ?? [];
      const gn = gChildren.length;
      if (gn === 0) return;

      const gSpread = cn > 1 ? spread / cn : spread;
      gChildren.forEach((g: MindMapNode, gi: number) => {
        const gAngle =
          cAngle +
          (gn === 1 ? 0 : -gSpread / 2.4 + (gSpread / 2.4 / Math.max(gn - 1, 1)) * gi);
        const gx = CX + R3 * Math.cos(gAngle);
        const gy = CY + R3 * Math.sin(gAngle);
        const gNode: LaidNode = {
          id: g.id || `b${bi}-c${ci}-g${gi}`,
          label: g.label,
          count: g.count,
          x: gx,
          y: gy,
          r: LEVEL_STYLE[3].r,
          level: 3,
          parentId: cNode.id,
        };
        nodes.push(gNode);
        edges.push({ from: cNode, to: gNode });
      });
    });
  });

  return { nodes, edges };
}

/* ------------------------------ label helper ------------------------------ */

function wrapLabel(label: string, maxChars: number, maxLines: number): string[] {
  const words = label.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current.trim());
      current = w;
    } else {
      current = `${current} ${w}`.trim();
    }
  }
  if (current) lines.push(current.trim());
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].slice(0, maxChars - 1) + "…";
    return kept;
  }
  return lines;
}

/* -------------------------------- component ------------------------------- */

export default function MindMapCanvas({
  data,
  selected,
  onSelect,
}: {
  data: MindMapData;
  selected: string | null;
  onSelect: (label: string | null, level: number) => void;
}) {
  const { nodes, edges } = useMemo(() => layout(data), [data]);
  const [zoom, setZoom] = useState(0.82);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const movedRef = useRef(false);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    movedRef.current = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }, [pan]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) movedRef.current = true;
    setPan({ x: d.px + dx, y: d.py + dy });
  }, []);

  const onPointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => Math.min(2.2, Math.max(0.35, z - e.deltaY * 0.0012)));
  }, []);

  const isPathToSelected = useCallback(
    (node: LaidNode): boolean => {
      if (!selected) return false;
      // build parent map
      const byId = new Map(nodes.map((n) => [n.id, n]));
      let cur: LaidNode | undefined = node;
      while (cur) {
        if (cur.label === selected) return true;
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return false;
    },
    [nodes, selected]
  );

  return (
    <div className="relative w-full h-full bg-gray-50/60 rounded-xl border border-gray-200 overflow-hidden">
      {/* Controls */}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-white border border-gray-200 rounded-lg shadow-sm px-2 py-1.5">
        <span className="text-xs font-medium text-gray-500 mr-1">Controls</span>
        <button
          onClick={() => setZoom((z) => Math.min(2.2, z + 0.15))}
          className="p-1 hover:bg-gray-100 rounded"
          aria-label="Zoom in"
        >
          <Plus className="w-4 h-4 text-gray-600" />
        </button>
        <button
          onClick={() => setZoom((z) => Math.max(0.35, z - 0.15))}
          className="p-1 hover:bg-gray-100 rounded"
          aria-label="Zoom out"
        >
          <Minus className="w-4 h-4 text-gray-600" />
        </button>
        <button
          onClick={() => {
            setZoom(0.82);
            setPan({ x: 0, y: 0 });
          }}
          className="p-1 hover:bg-gray-100 rounded"
          aria-label="Reset view"
        >
          <Maximize2 className="w-4 h-4 text-gray-600" />
        </button>
      </div>

      <div className="absolute bottom-2 right-3 z-10 text-[10px] text-gray-400">
        Drag to pan · Scroll to zoom · Click a node
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-full mindmap-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onWheel={onWheel}
        role="img"
        aria-label={`Topic map for ${data.topic}`}
      >
        <defs>
          <radialGradient id="canvasGlow" cx="50%" cy="50%" r="65%">
            <stop offset="0%" stopColor="#EFF6FF" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#F9FAFB" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width={W} height={H} fill="url(#canvasGlow)" />

        <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom}) translate(${(W - W) / 2} ${(H - H) / 2})`}>
          {/* edges */}
          {edges.map((e, i) => {
            const midX = (e.from.x + e.to.x) / 2;
            const midY = (e.from.y + e.to.y) / 2 - 24;
            const active = selected ? isPathToSelected(e.from) && isPathToSelected(e.to) : false;
            return (
              <g key={`e${i}`}>
                <path
                  d={`M ${e.from.x} ${e.from.y} Q ${midX} ${midY} ${e.to.x} ${e.to.y}`}
                  fill="none"
                  stroke={active ? "#2563EB" : "#CBD5E1"}
                  strokeWidth={active ? 2.2 : 1.4}
                  className={active ? "epi-edge-anim" : ""}
                />
                {e.relation && e.from.level === 0 && (
                  <text
                    x={midX}
                    y={midY - 2}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={700}
                    fill="#94A3B8"
                    letterSpacing={0.6}
                  >
                    {e.relation}
                  </text>
                )}
              </g>
            );
          })}

          {/* nodes */}
          {nodes.map((nd) => {
            const st = LEVEL_STYLE[Math.min(nd.level, 3)];
            const isSel = selected === nd.label;
            const inPath = selected ? isPathToSelected(nd) : false;
            const dim = Boolean(selected) && !inPath;
            const lines = nd.level === 0
              ? wrapLabel(nd.label, 16, 2)
              : wrapLabel(nd.label, nd.level === 1 ? 13 : nd.level === 2 ? 12 : 11, 3);
            const fontSize = nd.level === 0 ? 11 : nd.level === 1 ? 10.5 : nd.level === 2 ? 9.5 : 8.5;
            return (
              <g
                key={nd.id}
                className="mindmap-node"
                opacity={dim ? 0.35 : 1}
                onClick={(ev) => {
                  ev.stopPropagation();
                  if (!movedRef.current) onSelect(nd.level === 0 ? null : nd.label, nd.level);
                }}
              >
                {isSel && (
                  <circle cx={nd.x} cy={nd.y} r={nd.r + 6} fill="none" stroke="#2563EB" strokeWidth={2} strokeDasharray="4 3" />
                )}
                <circle
                  cx={nd.x}
                  cy={nd.y}
                  r={nd.r}
                  fill={st.fill}
                  stroke={isSel ? "#2563EB" : st.stroke}
                  strokeWidth={isSel ? st.sw + 1 : st.sw}
                />
                {/* label */}
                {lines.map((ln, li) => (
                  <text
                    key={li}
                    x={nd.x}
                    y={nd.y - 4 + li * (fontSize + 1.5) + (lines.length - 1) * (fontSize + 1.5) / 2 - (nd.count ? 6 : 0)}
                    textAnchor="middle"
                    fontSize={fontSize}
                    fontWeight={nd.level === 0 ? 700 : 500}
                    fill={st.text}
                  >
                    {ln}
                  </text>
                ))}
                {/* count badge */}
                {nd.count && (
                  <g>
                    <rect
                      x={nd.x - 20}
                      y={nd.y + nd.r - 9}
                      width={40}
                      height={16}
                      rx={8}
                      fill={
                        nd.level === 0
                          ? "#DBEAFE"
                          : nd.level === 1
                            ? "#10B981"
                            : nd.level === 2
                              ? "#F472B6"
                              : "#93C5FD"
                      }
                      stroke="white"
                      strokeWidth={1.5}
                    />
                    <text
                      x={nd.x}
                      y={nd.y + nd.r + 3}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fill={nd.level === 0 ? "#1D4ED8" : "#FFFFFF"}
                    >
                      {nd.count}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
