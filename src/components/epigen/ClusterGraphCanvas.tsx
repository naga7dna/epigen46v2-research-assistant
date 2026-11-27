"use client";

import { useMemo, useRef, useState, useCallback } from "react";
import { Plus, Minus, Maximize2 } from "lucide-react";
import type { MindMapData } from "@/lib/types";
import { deriveClusters, hexWithAlpha, wrapLabel, ClusterInfo } from "./map-utils";

/**
 * ClusterGraphCanvas — reference-style topic map: a central root concept
 * connected to color-coded cluster bubbles (paper counts + match %), with a
 * category legend at the bottom. Click a bubble to select the cluster.
 */

const W = 1200;
const H = 820;
const CX = W / 2;
const CY = (H - 46) / 2; /* leave room for the legend strip */

type Props = {
  data: MindMapData;
  selected: string | null;
  onSelect: (label: string | null) => void;
};

export default function ClusterGraphCanvas({ data, selected, onSelect }: Props) {
  const clusters = useMemo(() => deriveClusters(data), [data]);

  /* bubble geometry: ellipse around the root, radius scaled by paper count */
  const laid = useMemo(() => {
    const maxCount = Math.max(...clusters.map((c) => c.countNum), 1);
    const minCount = Math.min(...clusters.map((c) => c.countNum), maxCount);
    const n = Math.max(clusters.length, 1);
    const rx = 370;
    const ry = 235;
    return clusters.map((c: ClusterInfo, i: number) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / n + Math.PI / n;
      const t =
        maxCount === minCount
          ? 0.6
          : 0.35 + (0.65 * (c.countNum - minCount)) / (maxCount - minCount);
      return {
        ...c,
        x: CX + rx * Math.cos(angle),
        y: CY + ry * Math.sin(angle),
        r: 46 + t * 40, // 46..86
      };
    });
  }, [clusters]);

  const [zoom, setZoom] = useState(0.9);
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
    setZoom((z) => Math.min(2.4, Math.max(0.35, z - e.deltaY * 0.0012)));
  }, []);

  const rootLines = wrapLabel(data.topic, 24, 3);

  return (
    <div className="relative w-full h-full bg-[#F8FAFC] rounded-xl border border-gray-200 overflow-hidden">
      {/* controls */}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-white border border-gray-200 rounded-lg shadow-sm px-2 py-1.5">
        <span className="text-xs font-medium text-gray-500 mr-1">Controls</span>
        <button
          onClick={() => setZoom((z) => Math.min(2.4, z + 0.15))}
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
            setZoom(0.9);
            setPan({ x: 0, y: 0 });
          }}
          className="p-1 hover:bg-gray-100 rounded"
          aria-label="Reset view"
        >
          <Maximize2 className="w-4 h-4 text-gray-600" />
        </button>
      </div>

      <div className="absolute bottom-14 right-3 z-10 text-[10px] text-gray-400">
        Drag to pan · Scroll to zoom · Click a cluster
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
        aria-label={`Cluster map for ${data.topic}`}
      >
        <defs>
          <radialGradient id="clusterGlow" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stopColor="#EFF6FF" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="rootGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0F766E" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill="url(#clusterGlow)" />

        <g
          transform={`translate(${pan.x} ${pan.y}) scale(${zoom}) translate(${(W - W) / 2} ${
            (H - H) / 2
          })`}
        >
          {/* edges root → cluster */}
          {laid.map((c) => {
            const active = !selected || selected === c.label;
            const mx = (CX + c.x) / 2;
            const my = (CY + c.y) / 2 - 18;
            return (
              <g key={`edge-${c.id}`} opacity={active ? 1 : 0.25}>
                <path
                  d={`M ${CX} ${CY} Q ${mx} ${my} ${c.x} ${c.y}`}
                  fill="none"
                  stroke={c.color}
                  strokeWidth={selected === c.label ? 3 : 1.8}
                  strokeOpacity={0.55}
                  strokeDasharray={selected === c.label ? undefined : "1 0"}
                />
                {c.relation && (
                  <text
                    x={mx}
                    y={my - 4}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={700}
                    fill="#94A3B8"
                    letterSpacing={0.8}
                  >
                    {c.relation}
                  </text>
                )}
              </g>
            );
          })}

          {/* cluster bubbles */}
          {laid.map((c) => {
            const isSel = selected === c.label;
            const dim = Boolean(selected) && !isSel;
            const lines = wrapLabel(c.label, 15, 3);
            const fontSize = c.r > 70 ? 11.5 : 10.5;
            return (
              <g
                key={c.id}
                className="mindmap-node"
                opacity={dim ? 0.4 : 1}
                onClick={(ev) => {
                  ev.stopPropagation();
                  if (!movedRef.current) onSelect(isSel ? null : c.label);
                }}
              >
                {isSel && (
                  <circle cx={c.x} cy={c.y} r={c.r + 7} fill="none" stroke={c.color} strokeWidth={2.5} strokeDasharray="5 4" />
                )}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={c.r}
                  fill={hexWithAlpha(c.color, isSel ? 0.22 : 0.13)}
                  stroke={c.color}
                  strokeWidth={isSel ? 3.2 : 2}
                />
                {/* label */}
                {lines.map((ln, li) => (
                  <text
                    key={li}
                    x={c.x}
                    y={c.y - c.r / 2 + 18 + li * (fontSize + 2)}
                    textAnchor="middle"
                    fontSize={fontSize}
                    fontWeight={600}
                    fill="#1E293B"
                  >
                    {ln}
                  </text>
                ))}
                {/* paper count */}
                <text
                  x={c.x}
                  y={c.y + c.r / 2 - 14}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={800}
                  fill={c.color}
                >
                  {c.count} papers
                </text>
                {/* match pill */}
                <g>
                  <rect
                    x={c.x + c.r * 0.28}
                    y={c.y - c.r - 13}
                    width={62}
                    height={20}
                    rx={10}
                    fill={c.color}
                    stroke="white"
                    strokeWidth={1.5}
                  />
                  <text
                    x={c.x + c.r * 0.28 + 31}
                    y={c.y - c.r + 1}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fill="white"
                  >
                    {c.matchPct}% match
                  </text>
                </g>
              </g>
            );
          })}

          {/* root concept */}
          <g
            className="mindmap-node"
            onClick={(ev) => {
              ev.stopPropagation();
              if (!movedRef.current) onSelect(null);
            }}
          >
            <circle cx={CX} cy={CY} r={97} fill="url(#rootGrad)" opacity={0.96} />
            <circle cx={CX} cy={CY} r={97} fill="none" stroke="white" strokeWidth={2.5} opacity={0.7} />
            {/* 100% focus pill */}
            <g>
              <rect
                x={CX - 34}
                y={CY - 128}
                width={68}
                height={21}
                rx={10.5}
                fill="white"
                stroke="#0F766E"
                strokeWidth={1.4}
              />
              <text x={CX} y={CY - 113.5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#0F766E">
                100% FOCUS
              </text>
            </g>
            {rootLines.map((ln, li) => (
              <text
                key={li}
                x={CX}
                y={CY - 26 + li * 15}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={700}
                fill="white"
              >
                {ln}
              </text>
            ))}
            <text x={CX} y={CY + 42} textAnchor="middle" fontSize={15} fontWeight={800} fill="white">
              {data.displayCount}
            </text>
            <text x={CX} y={CY + 58} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="#CCFBF1">
              research papers
            </text>
          </g>
        </g>
      </svg>

      {/* legend */}
      <div className="absolute bottom-0 inset-x-0 h-11 bg-white/92 backdrop-blur border-t border-gray-200 flex items-center justify-center gap-4 px-4 overflow-x-auto">
        {clusters.map((c) => (
          <button
            key={c.id}
            onClick={() => onSelect(selected === c.label ? null : c.label)}
            className={`flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap px-2 py-0.5 rounded-md transition-colors ${
              selected === c.label ? "bg-gray-100 text-gray-900" : "text-gray-500 hover:text-gray-800"
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c.color }} />
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}
