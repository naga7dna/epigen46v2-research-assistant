"use client";

import { useMemo, useRef, useState, useCallback } from "react";
import { Plus, Minus, Maximize2 } from "lucide-react";
import type { MindMapData } from "@/lib/types";
import { deriveClusters, hexWithAlpha, wrapLabel } from "./map-utils";

/**
 * TreeCanvas — horizontal dendrogram of the topic map: root on the left,
 * cluster branches stacked vertically, subtopics fanning out to the right.
 */

const COL_ROOT = 40;
const COL_BRANCH = 300;
const COL_CHILD = 590;
const COL_GRAND = 845;

type Props = {
  data: MindMapData;
  selected: string | null;
  onSelect: (label: string | null) => void;
};

export default function TreeCanvas({ data, selected, onSelect }: Props) {
  const clusters = useMemo(() => deriveClusters(data), [data]);

  const layout = useMemo(() => {
    const rowH = 46;
    /* count rows: each cluster header + its children (grandchildren inline
       with their parent as tiny chips below the label) */
    type Row = {
      kind: "branch" | "child";
      clusterIdx: number;
      label: string;
      count?: string;
      y: number;
      extra?: string[];
    };
    const rows: Row[] = [];
    clusters.forEach((c, ci) => {
      rows.push({ kind: "branch", clusterIdx: ci, label: c.label, count: c.count, y: 0 });
      for (const ch of c.children ?? []) {
        rows.push({
          kind: "child",
          clusterIdx: ci,
          label: ch.label,
          count: ch.count,
          y: 0,
          extra: (ch.children ?? []).map((g) => g.label),
        });
      }
    });
    const height = Math.max(rows.length * rowH + 60, 420);
    rows.forEach((r, i) => {
      r.y = 46 + i * rowH;
    });
    return { rows, height, rowH };
  }, [clusters]);

  const W = 1120;
  const H = layout.height;

  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const movedRef = useRef(false);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
      movedRef.current = false;
      (e.target as Element).setPointerCapture?.(e.pointerId);
    },
    [pan]
  );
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
    setZoom((z) => Math.min(2.4, Math.max(0.3, z - e.deltaY * 0.0012)));
  }, []);

  const branchY = useMemo(() => {
    /* vertical center of each cluster's rows, for the branch spine */
    const map = new Map<number, number[]>();
    layout.rows.forEach((r) => {
      const arr = map.get(r.clusterIdx) ?? [];
      arr.push(r.y);
      map.set(r.clusterIdx, arr);
    });
    const res = new Map<number, number>();
    for (const [k, ys] of map) {
      res.set(k, (Math.min(...ys) + Math.max(...ys)) / 2);
    }
    return res;
  }, [layout]);

  return (
    <div className="relative w-full h-full bg-[#F8FAFC] rounded-xl border border-gray-200 overflow-hidden">
      <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-white border border-gray-200 rounded-lg shadow-sm px-2 py-1.5">
        <span className="text-xs font-medium text-gray-500 mr-1">Controls</span>
        <button onClick={() => setZoom((z) => Math.min(2.4, z + 0.15))} className="p-1 hover:bg-gray-100 rounded" aria-label="Zoom in">
          <Plus className="w-4 h-4 text-gray-600" />
        </button>
        <button onClick={() => setZoom((z) => Math.max(0.3, z - 0.15))} className="p-1 hover:bg-gray-100 rounded" aria-label="Zoom out">
          <Minus className="w-4 h-4 text-gray-600" />
        </button>
        <button
          onClick={() => {
            setZoom(0.85);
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
        aria-label={`Topic tree for ${data.topic}`}
      >
        <g
          transform={`translate(${pan.x} ${pan.y}) scale(${zoom}) translate(${(W - W) / 2} ${
            (H - H) / 2
          })`}
        >
          {/* root */}
          <g
            className="mindmap-node"
            onClick={(ev) => {
              ev.stopPropagation();
              if (!movedRef.current) onSelect(null);
            }}
          >
            <circle cx={COL_ROOT} cy={H / 2} r={11} fill="#0F766E" />
            <circle cx={COL_ROOT} cy={H / 2} r={18} fill="none" stroke="#0F766E" strokeOpacity={0.3} strokeWidth={5} />
            <text
              x={COL_ROOT - 8}
              y={H / 2 - 30}
              textAnchor="start"
              transform={`rotate(-90 ${COL_ROOT - 8} ${H / 2 - 30})`}
              fontSize={11}
              fontWeight={800}
              fill="#0F172A"
            >
              {data.displayCount} papers
            </text>
            {/* root spine */}
            <path
              d={`M ${COL_ROOT + 14} ${H / 2} H ${COL_ROOT + 52} V ${branchY.get(0) ?? H / 2} H ${COL_BRANCH - 8}`}
              fill="none"
              stroke="#CBD5E1"
              strokeWidth={2}
            />
          </g>

          {clusters.map((c, ci) => {
            const by = branchY.get(ci) ?? H / 2;
            const isSelBranch = selected === c.label;
            const dimBranch = Boolean(selected) && !isSelBranch && !(selected && (c.children ?? []).some((ch) => ch.label === selected));
            return (
              <g key={c.id} opacity={dimBranch ? 0.35 : 1}>
                {/* connector root → branch */}
                <path
                  d={`M ${COL_ROOT + 52} ${branchY.get(0) ?? H / 2} V ${by} H ${COL_BRANCH - 8}`}
                  fill="none"
                  stroke={c.color}
                  strokeWidth={isSelBranch ? 3 : 2}
                  strokeOpacity={0.65}
                />
                {/* branch node */}
                <g
                  className="mindmap-node"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (!movedRef.current) onSelect(isSelBranch ? null : c.label);
                  }}
                >
                  <rect
                    x={COL_BRANCH}
                    y={by - 19}
                    width={230}
                    height={38}
                    rx={12}
                    fill={isSelBranch ? c.color : hexWithAlpha(c.color, 0.12)}
                    stroke={c.color}
                    strokeWidth={isSelBranch ? 2.5 : 1.6}
                  />
                  {(() => {
                    const lines = wrapLabel(c.label, 22, 1);
                    return (
                      <>
                        <text
                          x={COL_BRANCH + 14}
                          y={by + 4}
                          fontSize={12}
                          fontWeight={700}
                          fill={isSelBranch ? "white" : "#0F172A"}
                        >
                          {lines[0]}
                        </text>
                        <text
                          x={COL_BRANCH + 216}
                          y={by + 4}
                          textAnchor="end"
                          fontSize={10}
                          fontWeight={800}
                          fill={isSelBranch ? "#CCFBF1" : c.color}
                        >
                          {c.count}
                        </text>
                      </>
                    );
                  })()}
                </g>

                {/* children */}
                {layout.rows
                  .filter((r) => r.kind === "child" && r.clusterIdx === ci)
                  .map((r, ri) => {
                    const isSelChild = selected === r.label;
                    const childX = COL_CHILD;
                    return (
                      <g key={`${c.id}-ch-${ri}`}>
                        <path
                          d={`M ${COL_BRANCH + 230} ${by} C ${COL_BRANCH + 268} ${by}, ${childX - 42} ${r.y}, ${childX - 10} ${r.y}`}
                          fill="none"
                          stroke={c.color}
                          strokeWidth={isSelChild ? 2.4 : 1.4}
                          strokeOpacity={isSelChild ? 0.9 : 0.45}
                        />
                        <g
                          className="mindmap-node"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            if (!movedRef.current) onSelect(isSelChild ? null : r.label);
                          }}
                        >
                          <rect
                            x={childX}
                            y={r.y - 15}
                            width={200}
                            height={30}
                            rx={9}
                            fill={isSelChild ? c.color : "white"}
                            stroke={c.color}
                            strokeWidth={isSelChild ? 2 : 1.3}
                            strokeOpacity={0.7}
                          />
                          <text
                            x={childX + 11}
                            y={r.y + 4}
                            fontSize={10.5}
                            fontWeight={600}
                            fill={isSelChild ? "white" : "#334155"}
                          >
                            {wrapLabel(r.label, 20, 1)[0]}
                          </text>
                          {r.count && (
                            <text
                              x={childX + 190}
                              y={r.y + 4}
                              textAnchor="end"
                              fontSize={9.5}
                              fontWeight={700}
                              fill={isSelChild ? "#CCFBF1" : c.color}
                            >
                              {r.count}
                            </text>
                          )}
                        </g>
                        {/* grandchildren as small labels */}
                        {(r.extra ?? []).slice(0, 2).map((g, gi) => (
                          <text
                            key={gi}
                            x={COL_GRAND}
                            y={r.y - 2 + gi * 15}
                            fontSize={9.5}
                            fontWeight={500}
                            fill="#64748B"
                          >
                            • {wrapLabel(g, 30, 1)[0]}
                          </text>
                        ))}
                      </g>
                    );
                  })}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
