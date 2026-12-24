import React, { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { getNodeCoords, WORLD_SIZE } from '../engine/network';
import {
  CAR_LENGTH_M,
  type UrbanFlowEngine,
} from '../engine/simulation';
import type { Intersection, Phase } from '../engine/types';

interface CityCanvasProps {
  engineRef: React.MutableRefObject<UrbanFlowEngine>;
  roadClosureMode: boolean;
  onToggleCorridor: (corridorId: string) => void;
}

interface HoveredIntersection {
  node: Intersection;
  screenX: number;
  screenY: number;
  queuedVehicles: number;
}

interface HoveredCorridor {
  corridorId: string;
  label: string;
  status: 'OPEN' | 'CLOSED';
  screenX: number;
  screenY: number;
}

const WORLD_MIN = 4;
const WORLD_SPAN = WORLD_SIZE - 8; // 712 logical units covering 20..700 + margin

const CAR_PALETTE = [
  '#F4F1E8', // Pearl Ivory
  '#7D8C99', // Slate Blue
  '#6E867B', // Sage Metallic
  '#C9C3B8', // Warm Silver
  '#55595E', // Graphite
  '#BA6F58', // Muted Terracotta
];

function hashVehicleColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return CAR_PALETTE[Math.abs(h) % CAR_PALETTE.length];
}

function createAsphaltPattern(
  ctx: CanvasRenderingContext2D
): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 96;
  tile.height = 96;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  tctx.fillStyle = '#2B2A27';
  tctx.fillRect(0, 0, 96, 96);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 650; i++) {
    const x = rand() * 96;
    const y = rand() * 96;
    const size = 0.6 + rand() * 1.1;
    const tone = rand();
    if (tone < 0.35) {
      tctx.fillStyle = 'rgba(255,255,255,0.06)';
    } else if (tone < 0.7) {
      tctx.fillStyle = 'rgba(0,0,0,0.18)';
    } else {
      tctx.fillStyle = 'rgba(218,210,194,0.045)';
    }
    tctx.fillRect(x, y, size, size);
  }

  return ctx.createPattern(tile, 'repeat');
}

export const CityCanvas: React.FC<CityCanvasProps> = ({
  engineRef,
  roadClosureMode,
  onToggleCorridor,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoveredCorridorIdRef = useRef<string | null>(null);
  const hoveredIntersectionIdRef = useRef<string | null>(null);
  const prevPhasesRef = useRef<Record<string, Phase>>({});

  const [hoveredIntersection, setHoveredIntersection] =
    useState<HoveredIntersection | null>(null);
  const [hoveredCorridor, setHoveredCorridor] =
    useState<HoveredCorridor | null>(null);

  // 1:1 uniform square coordinate transform centered in the canvas
  const getTransform = (cssWidth: number, cssHeight: number) => {
    const padX = 14;
    const padY = 10;
    const scale = Math.max(
      0.2,
      Math.min(
        (cssWidth - padX * 2) / WORLD_SPAN,
        (cssHeight - padY * 2) / WORLD_SPAN
      )
    );
    const gridPx = WORLD_SPAN * scale;
    const offsetX = (cssWidth - gridPx) / 2;
    const offsetY = (cssHeight - gridPx) / 2;
    const uScale = scale * 1.08;
    return {
      offsetX,
      offsetY,
      scale,
      uScale,
      toScreenX: (wx: number) => offsetX + (wx - WORLD_MIN) * scale,
      toScreenY: (wy: number) => offsetY + (wy - WORLD_MIN) * scale,
    };
  };

  const hitTest = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { offsetX, offsetY, scale } = getTransform(rect.width, rect.height);
    const wx = WORLD_MIN + (sx - offsetX) / scale;
    const wy = WORLD_MIN + (sy - offsetY) / scale;

    const engine = engineRef.current;
    const graph = engine.graph;

    // 1. Check intersections first (hover inspector)
    let foundNode: Intersection | null = null;
    for (const id of graph.intersectionIds) {
      const node = graph.intersections[id];
      const dx = wx - node.x;
      const dy = wy - node.y;
      if (Math.hypot(dx, dy) <= 24) {
        foundNode = node;
        break;
      }
    }

    if (foundNode) {
      hoveredIntersectionIdRef.current = foundNode.id;
      hoveredCorridorIdRef.current = null;
      setHoveredCorridor(null);

      let queuedVehicles = 0;
      for (const eid of foundNode.incomingEdgeIds) {
        const edge = graph.edges[eid];
        for (const vid of edge.vehicleIds) {
          if ((engine.vehicles[vid]?.speed ?? 1) < 0.5) queuedVehicles++;
        }
      }
      setHoveredIntersection({
        node: { ...foundNode },
        screenX: sx,
        screenY: sy,
        queuedVehicles,
      });
      return;
    }

    hoveredIntersectionIdRef.current = null;
    setHoveredIntersection(null);

    // 2. Check internal road corridors (click to close/open)
    let foundCorridor: {
      corridorId: string;
      label: string;
      status: 'OPEN' | 'CLOSED';
    } | null = null;

    for (const corridorId of graph.corridorIds) {
      const edgeIds = graph.corridorToEdgeIds[corridorId];
      const edge = graph.edges[edgeIds[0]];
      const a = getNodeCoords(graph, edge.fromNodeId);
      const b = getNodeCoords(graph, edge.toNodeId);

      // Distance from point (wx, wy) to segment a-b (excluding junction boxes)
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      if (lenSq === 0) continue;
      const t = ((wx - a.x) * abx + (wy - a.y) * aby) / lenSq;
      if (t < 0.14 || t > 0.86) continue;
      const projX = a.x + t * abx;
      const projY = a.y + t * aby;
      const dist = Math.hypot(wx - projX, wy - projY);
      if (dist <= 18) {
        foundCorridor = {
          corridorId,
          label: `${edge.fromNodeId} ↔ ${edge.toNodeId}`,
          status: edge.status,
        };
        break;
      }
    }

    if (foundCorridor) {
      hoveredCorridorIdRef.current = foundCorridor.corridorId;
      setHoveredCorridor({
        ...foundCorridor,
        screenX: sx,
        screenY: sy,
      });
    } else {
      hoveredCorridorIdRef.current = null;
      setHoveredCorridor(null);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    hitTest(e.clientX, e.clientY);
    if (hoveredCorridorIdRef.current) {
      onToggleCorridor(hoveredCorridorIdRef.current);
      // Refresh hover state after toggle
      hitTest(e.clientX, e.clientY);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let width = container.clientWidth;
    let height = container.clientHeight;
    let asphaltPattern: CanvasPattern | null = null;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;

    const drawSignalHead = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      horizontal: boolean,
      state: 'GREEN' | 'YELLOW' | 'RED'
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      if (horizontal) ctx.rotate(Math.PI / 2);

      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.roundRect(-3.5, -8.5, 8, 18, 2);
      ctx.fill();

      ctx.fillStyle = '#181715';
      ctx.strokeStyle = '#3C3A36';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.roundRect(-4, -9, 8, 18, 2);
      ctx.fill();
      ctx.stroke();

      const lamps: Array<{
        y: number;
        active: boolean;
        onColor: string;
        glow: string;
        offColor: string;
      }> = [
        {
          y: -5.2,
          active: state === 'RED',
          onColor: '#F0523D',
          glow: 'rgba(240, 82, 61, 0.7)',
          offColor: '#41201C',
        },
        {
          y: 0,
          active: state === 'YELLOW',
          onColor: '#F6B442',
          glow: 'rgba(246, 180, 66, 0.7)',
          offColor: '#423418',
        },
        {
          y: 5.2,
          active: state === 'GREEN',
          onColor: '#37A87D',
          glow: 'rgba(55, 168, 125, 0.75)',
          offColor: '#19352A',
        },
      ];

      for (const lamp of lamps) {
        if (lamp.active) {
          ctx.fillStyle = lamp.glow;
          ctx.beginPath();
          ctx.arc(0, lamp.y, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = lamp.active ? lamp.onColor : lamp.offColor;
        ctx.beginPath();
        ctx.arc(0, lamp.y, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawZebraCrosswalk = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      verticalRoad: boolean,
      roadWidth: number
    ) => {
      ctx.save();
      ctx.fillStyle = 'rgba(246, 243, 236, 0.65)';
      const stripeCount = 4;
      const span = roadWidth - 6;
      const step = span / stripeCount;
      for (let s = 0; s < stripeCount; s++) {
        const offset = -span / 2 + s * step + 1.2;
        if (verticalRoad) {
          ctx.fillRect(cx + offset, cy - 3.5, step - 2.4, 7);
        } else {
          ctx.fillRect(cx - 3.5, cy + offset, 7, step - 2.4);
        }
      }
      ctx.restore();
    };

    const renderFrame = (nowMs: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (!asphaltPattern) {
        asphaltPattern = createAsphaltPattern(ctx);
      }

      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Clear background (--bg-canvas)
      ctx.fillStyle = '#F6F3EC';
      ctx.fillRect(0, 0, width, height);

      const { uScale, toScreenX, toScreenY } = getTransform(width, height);

      const engine = engineRef.current;
      const graph = engine.graph;
      const roadWidth = 29 * uScale;
      const roadHalf = roadWidth / 2;
      const laneOffset = 7.4 * uScale;

      // 0. Outer city context blocks & continuous highway extensions filling wide margins
      const gridLeft = toScreenX(20);
      const gridRight = toScreenX(700);
      const rowYs = [120, 280, 440, 600].map(toScreenY);
      const colXs = [120, 280, 440, 600].map(toScreenX);

      // Subtle outer urban park & block context on left/right wings
      const wingCols = [
        { x1: 10, x2: Math.max(10, gridLeft - roadHalf - 6) },
        { x1: Math.min(width - 10, gridRight + roadHalf + 6), x2: width - 10 },
      ];
      for (const wing of wingCols) {
        if (wing.x2 - wing.x1 < 22) continue;
        for (let r = 0; r < 3; r++) {
          const wy1 = rowYs[r] + roadHalf + 4;
          const wy2 = rowYs[r + 1] - roadHalf - 4;
          const wh = wy2 - wy1;
          if (wh < 20) continue;
          ctx.fillStyle = '#EAE4D7';
          ctx.strokeStyle = '#DBD3C3';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(wing.x1, wy1, wing.x2 - wing.x1, wh, 6 * uScale);
          ctx.fill();
          ctx.stroke();

          // Subtle landscaped greenery & outer roof silhouettes
          ctx.fillStyle = 'rgba(93, 128, 114, 0.22)';
          ctx.beginPath();
          ctx.arc(wing.x1 + (wing.x2 - wing.x1) * 0.25, wy1 + wh * 0.3, 5 * uScale, 0, Math.PI * 2);
          ctx.arc(wing.x1 + (wing.x2 - wing.x1) * 0.72, wy1 + wh * 0.7, 4.5 * uScale, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Continuous East/West outer avenue approach extensions to canvas edges
      for (const ry of rowYs) {
        if (gridLeft > 2) {
          ctx.strokeStyle = '#CFC7B6';
          ctx.lineWidth = roadWidth + 3;
          ctx.beginPath();
          ctx.moveTo(0, ry);
          ctx.lineTo(gridLeft, ry);
          ctx.stroke();
          ctx.strokeStyle = asphaltPattern ?? '#2B2A27';
          ctx.lineWidth = roadWidth;
          ctx.beginPath();
          ctx.moveTo(0, ry);
          ctx.lineTo(gridLeft, ry);
          ctx.stroke();
          ctx.save();
          ctx.strokeStyle = 'rgba(244, 236, 214, 0.35)';
          ctx.lineWidth = 1.1;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(0, ry);
          ctx.lineTo(gridLeft, ry);
          ctx.stroke();
          ctx.restore();
        }
        if (gridRight < width - 2) {
          ctx.strokeStyle = '#CFC7B6';
          ctx.lineWidth = roadWidth + 3;
          ctx.beginPath();
          ctx.moveTo(gridRight, ry);
          ctx.lineTo(width, ry);
          ctx.stroke();
          ctx.strokeStyle = asphaltPattern ?? '#2B2A27';
          ctx.lineWidth = roadWidth;
          ctx.beginPath();
          ctx.moveTo(gridRight, ry);
          ctx.lineTo(width, ry);
          ctx.stroke();
          ctx.save();
          ctx.strokeStyle = 'rgba(244, 236, 214, 0.35)';
          ctx.lineWidth = 1.1;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(gridRight, ry);
          ctx.lineTo(width, ry);
          ctx.stroke();
          ctx.restore();
        }
      }
      // Subtle top/bottom edge continuation for N/S avenues
      const gridTop = toScreenY(20);
      const gridBottom = toScreenY(700);
      for (const cx of colXs) {
        if (gridTop > 1) {
          ctx.strokeStyle = asphaltPattern ?? '#2B2A27';
          ctx.lineWidth = roadWidth;
          ctx.beginPath();
          ctx.moveTo(cx, 0);
          ctx.lineTo(cx, gridTop);
          ctx.stroke();
        }
        if (gridBottom < height - 1) {
          ctx.strokeStyle = asphaltPattern ?? '#2B2A27';
          ctx.lineWidth = roadWidth;
          ctx.beginPath();
          ctx.moveTo(cx, gridBottom);
          ctx.lineTo(cx, height);
          ctx.stroke();
        }
      }

      // 1. Realistic 1:1 Square City Blocks
      const blockStarts = [120, 280, 440];
      const curbPad = 3 * uScale;
      for (let r = 0; r < blockStarts.length; r++) {
        for (let c = 0; c < blockStarts.length; c++) {
          const bx = toScreenX(blockStarts[c]) + roadHalf + curbPad;
          const by = toScreenY(blockStarts[r]) + roadHalf + curbPad;
          const bx2 = toScreenX(blockStarts[c] + 160) - roadHalf - curbPad;
          const by2 = toScreenY(blockStarts[r] + 160) - roadHalf - curbPad;
          const bw = Math.max(20, bx2 - bx);
          const bh = Math.max(20, by2 - by);

          ctx.fillStyle = '#E6E0D2';
          ctx.strokeStyle = '#CFC7B6';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 6 * uScale);
          ctx.fill();
          ctx.stroke();

          const inset = 5.5 * uScale;
          const px = bx + inset;
          const py = by + inset;
          const pw = Math.max(10, bw - inset * 2);
          const ph = Math.max(10, bh - inset * 2);
          ctx.fillStyle = '#EFECE2';
          ctx.strokeStyle = '#DED6C6';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 4 * uScale);
          ctx.fill();
          ctx.stroke();

          const variant = (r * 3 + c) % 3;
          const drawBuilding = (
            rx: number,
            ry: number,
            rw: number,
            rh: number,
            roofColor: string
          ) => {
            ctx.fillStyle = 'rgba(28, 27, 24, 0.08)';
            ctx.beginPath();
            ctx.roundRect(rx + 2.5, ry + 2.5, rw, rh, 2.5);
            ctx.fill();

            ctx.fillStyle = roofColor;
            ctx.strokeStyle = '#D5CCBA';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.roundRect(rx, ry, rw, rh, 2.5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = 'rgba(200, 192, 175, 0.45)';
            ctx.fillRect(rx + rw * 0.25, ry + rh * 0.28, rw * 0.5, rh * 0.35);
          };

          if (variant === 0) {
            drawBuilding(px + pw * 0.07, py + ph * 0.08, pw * 0.38, ph * 0.36, '#F9F7F1');
            drawBuilding(px + pw * 0.52, py + ph * 0.1, pw * 0.38, ph * 0.34, '#ECE6D9');
            drawBuilding(px + pw * 0.08, py + ph * 0.54, pw * 0.82, ph * 0.36, '#F4F0E6');
          } else if (variant === 1) {
            drawBuilding(px + pw * 0.08, py + ph * 0.09, pw * 0.36, ph * 0.8, '#F7F4EC');
            drawBuilding(px + pw * 0.52, py + ph * 0.09, pw * 0.38, ph * 0.38, '#EAE4D6');
            drawBuilding(px + pw * 0.52, py + ph * 0.54, pw * 0.38, ph * 0.35, '#F3EFE5');
          } else {
            drawBuilding(px + pw * 0.07, py + ph * 0.08, pw * 0.84, ph * 0.34, '#F6F3EB');
            drawBuilding(px + pw * 0.07, py + ph * 0.52, pw * 0.4, ph * 0.38, '#EBE5D8');
            drawBuilding(px + pw * 0.54, py + ph * 0.52, pw * 0.38, ph * 0.38, '#F9F7F1');
          }

          const treeSpots = [
            { x: px + pw - 7 * uScale, y: py + 8 * uScale },
            { x: px + 8 * uScale, y: py + ph - 7 * uScale },
            { x: px + pw * 0.49, y: py + ph * 0.49 },
          ];
          for (const ts of treeSpots) {
            ctx.fillStyle = 'rgba(45, 90, 76, 0.16)';
            ctx.beginPath();
            ctx.arc(ts.x + 1, ts.y + 1, 4.0 * uScale, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#5D8072';
            ctx.beginPath();
            ctx.arc(ts.x, ts.y, 3.4 * uScale, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = '#A8A090';
          ctx.font = `600 ${Math.max(8, Math.round(8.5 * uScale))}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(`BLK-${r * 3 + c + 1}`, px + 4, py + 3);
        }
      }

      // 2. Collect EV 2-hop preemption edges for green-wave corridor halo
      const evCorridorEdges = new Set<string>();
      if (engine.mode === 'ADAPTIVE_COORDINATED') {
        for (const vId of engine.vehicleOrder) {
          const v = engine.vehicles[vId];
          if (!v || v.type !== 'EMERGENCY') continue;
          for (
            let idx = v.currentEdgeIndex;
            idx < Math.min(v.routeEdgeIds.length, v.currentEdgeIndex + 3);
            idx++
          ) {
            evCorridorEdges.add(v.routeEdgeIds[idx]);
          }
        }
      }

      // 3. Draw perimeter road stubs with asphalt texture & curb
      for (const edgeId of graph.edgeIds) {
        const edge = graph.edges[edgeId];
        if (!edge.isPerimeter || !edge.isEntry) continue;
        const pNode = graph.perimeterNodes[edge.fromNodeId];
        const iNode = graph.intersections[edge.toNodeId];
        const px = toScreenX(pNode.x);
        const py = toScreenY(pNode.y);
        const ix = toScreenX(iNode.x);
        const iy = toScreenY(iNode.y);

        ctx.strokeStyle = '#CFC7B6';
        ctx.lineWidth = roadWidth + 3;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ix, iy);
        ctx.stroke();

        ctx.strokeStyle = asphaltPattern ?? '#2B2A27';
        ctx.lineWidth = roadWidth;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ix, iy);
        ctx.stroke();

        ctx.save();
        ctx.strokeStyle = 'rgba(244, 236, 214, 0.45)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ix, iy);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Draw internal bi-directional corridors
      for (const corridorId of graph.corridorIds) {
        const [e1Id, e2Id] = graph.corridorToEdgeIds[corridorId];
        const e1 = graph.edges[e1Id];
        const e2 = graph.edges[e2Id];
        const aW = getNodeCoords(graph, e1.fromNodeId);
        const bW = getNodeCoords(graph, e1.toNodeId);
        const ax = toScreenX(aW.x);
        const ay = toScreenY(aW.y);
        const bx = toScreenX(bW.x);
        const by = toScreenY(bW.y);
        const isClosed = e1.status === 'CLOSED';
        const isHovered = hoveredCorridorIdRef.current === corridorId;
        const hasEvWave = evCorridorEdges.has(e1Id) || evCorridorEdges.has(e2Id);

        if (hasEvWave && !isClosed) {
          ctx.save();
          ctx.strokeStyle = 'rgba(45, 90, 76, 0.42)';
          ctx.lineWidth = roadWidth + 11;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();
        } else if (isHovered) {
          ctx.save();
          ctx.strokeStyle =
            roadClosureMode || !isClosed
              ? 'rgba(200, 75, 49, 0.4)'
              : 'rgba(45, 90, 76, 0.4)';
          ctx.lineWidth = roadWidth + 9;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();
        }

        ctx.strokeStyle = '#CFC7B6';
        ctx.lineWidth = roadWidth + 3;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.strokeStyle = isClosed
          ? '#4D413D'
          : (asphaltPattern ?? '#2B2A27');
        ctx.lineWidth = roadWidth;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        if (!isClosed) {
          const dx = bx - ax;
          const dy = by - ay;
          const len = Math.hypot(dx, dy);
          const ux = dx / len;
          const uy = dy / len;
          const nx = -uy;
          const ny = ux;

          ctx.strokeStyle = 'rgba(0,0,0,0.22)';
          ctx.lineWidth = 4 * uScale;
          for (const sideSign of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(
              ax + nx * laneOffset * sideSign,
              ay + ny * laneOffset * sideSign
            );
            ctx.lineTo(
              bx + nx * laneOffset * sideSign,
              by + ny * laneOffset * sideSign
            );
            ctx.stroke();
          }

          for (const dirEdge of [e1, e2]) {
            const sat = dirEdge.vehicleIds.length / dirEdge.capacity;
            if (sat >= 0.5) {
              const pFrom = getNodeCoords(graph, dirEdge.fromNodeId);
              const pTo = getNodeCoords(graph, dirEdge.toNodeId);
              const fx = toScreenX(pFrom.x);
              const fy = toScreenY(pFrom.y);
              const tx = toScreenX(pTo.x);
              const ty = toScreenY(pTo.y);
              const ddx = tx - fx;
              const ddy = ty - fy;
              const dlen = Math.hypot(ddx, ddy);
              const dnx = -ddy / dlen;
              const dny = ddx / dlen;
              ctx.save();
              ctx.strokeStyle =
                sat >= 0.85
                  ? 'rgba(200, 75, 49, 0.72)'
                  : 'rgba(212, 154, 58, 0.5)';
              ctx.lineWidth = 2.6 * uScale;
              ctx.beginPath();
              ctx.moveTo(fx + dnx * 13 * uScale, fy + dny * 13 * uScale);
              ctx.lineTo(tx + dnx * 13 * uScale, ty + dny * 13 * uScale);
              ctx.stroke();
              ctx.restore();
            }
          }

          ctx.save();
          ctx.strokeStyle = 'rgba(244, 236, 214, 0.52)';
          ctx.lineWidth = 1.15;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();
        } else {
          const midX = (ax + bx) / 2;
          const midY = (ay + by) / 2;
          const isHoriz = Math.abs(bx - ax) > Math.abs(by - ay);

          ctx.save();
          ctx.strokeStyle = '#C84B31';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();

          for (const t of [0.22, 0.78]) {
            const barX = ax + (bx - ax) * t;
            const barY = ay + (by - ay) * t;
            ctx.save();
            ctx.translate(barX, barY);
            ctx.scale(uScale, uScale);
            if (!isHoriz) ctx.rotate(Math.PI / 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#C84B31';
            ctx.lineWidth = 1.2;
            ctx.fillRect(-3, -12, 6, 24);
            ctx.strokeRect(-3, -12, 6, 24);
            ctx.fillStyle = '#C84B31';
            ctx.fillRect(-3, -10, 6, 4);
            ctx.fillRect(-3, -2, 6, 4);
            ctx.fillRect(-3, 6, 6, 4);
            ctx.restore();
          }

          ctx.save();
          ctx.translate(midX, midY);
          ctx.scale(uScale, uScale);
          ctx.fillStyle = '#C84B31';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-3.6, -3.6);
          ctx.lineTo(3.6, 3.6);
          ctx.moveTo(3.6, -3.6);
          ctx.lineTo(-3.6, 3.6);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 5. Intersections, crosswalks, 3-lamp signal heads & labels
      for (const id of graph.intersectionIds) {
        const node = graph.intersections[id];
        const prevPhase = prevPhasesRef.current[id];
        if (prevPhase && prevPhase !== node.currentPhase) {
          soundEngine.playSignalRelayClick();
        }
        prevPhasesRef.current[id] = node.currentPhase;

        const nx = toScreenX(node.x);
        const ny = toScreenY(node.y);
        const isHovered = hoveredIntersectionIdRef.current === id;
        const isPreempted = node.preemptedByEvId !== null;

        if (isPreempted) {
          const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.009);
          ctx.save();
          ctx.strokeStyle = `rgba(45, 90, 76, ${0.45 + pulse * 0.45})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(nx, ny, (25 + pulse * 4) * uScale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillStyle = asphaltPattern ?? '#2B2A27';
        ctx.fillRect(
          nx - roadHalf - 2,
          ny - roadHalf - 2,
          roadWidth + 4,
          roadWidth + 4
        );

        drawZebraCrosswalk(ctx, nx, ny - 20 * uScale, true, roadWidth);
        drawZebraCrosswalk(ctx, nx, ny + 20 * uScale, true, roadWidth);
        drawZebraCrosswalk(ctx, nx - 20 * uScale, ny, false, roadWidth);
        drawZebraCrosswalk(ctx, nx + 20 * uScale, ny, false, roadWidth);

        if (isHovered) {
          ctx.strokeStyle = '#1C1B18';
          ctx.lineWidth = 2;
          ctx.strokeRect(
            nx - roadHalf - 4,
            ny - roadHalf - 4,
            roadWidth + 8,
            roadWidth + 8
          );
        }

        const nsState: 'GREEN' | 'YELLOW' | 'RED' =
          node.currentPhase === 'NS_GREEN'
            ? 'GREEN'
            : node.currentPhase === 'NS_YELLOW'
              ? 'YELLOW'
              : 'RED';
        const ewState: 'GREEN' | 'YELLOW' | 'RED' =
          node.currentPhase === 'EW_GREEN'
            ? 'GREEN'
            : node.currentPhase === 'EW_YELLOW'
              ? 'YELLOW'
              : 'RED';

        const nsLineColor =
          nsState === 'GREEN'
            ? '#37A87D'
            : nsState === 'YELLOW'
              ? '#F6B442'
              : '#E25742';
        const ewLineColor =
          ewState === 'GREEN'
            ? '#37A87D'
            : ewState === 'YELLOW'
              ? '#F6B442'
              : '#E25742';

        ctx.fillStyle = nsLineColor;
        ctx.fillRect(nx - 12 * uScale, ny - 15.5 * uScale, 11 * uScale, 2.4);
        ctx.fillRect(nx + 1 * uScale, ny + 13.1 * uScale, 11 * uScale, 2.4);

        ctx.fillStyle = ewLineColor;
        ctx.fillRect(nx - 15.5 * uScale, ny + 1 * uScale, 2.4, 11 * uScale);
        ctx.fillRect(nx + 13.1 * uScale, ny - 12 * uScale, 2.4, 11 * uScale);

        ctx.save();
        ctx.translate(nx - 19 * uScale, ny - 19 * uScale);
        ctx.scale(uScale, uScale);
        drawSignalHead(ctx, 0, 0, false, nsState);
        ctx.restore();

        ctx.save();
        ctx.translate(nx + 19 * uScale, ny + 19 * uScale);
        ctx.scale(uScale, uScale);
        drawSignalHead(ctx, 0, 0, true, ewState);
        ctx.restore();

        ctx.fillStyle = '#534F47';
        ctx.font = `600 ${Math.max(8, Math.round(8.5 * uScale))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(node.id, nx + 16 * uScale, ny - 15 * uScale);
      }

      // 6. Draw realistic painted vehicles & flashing ambulance
      for (const edgeId of graph.edgeIds) {
        const edge = graph.edges[edgeId];
        if (edge.vehicleIds.length === 0) continue;
        const pFrom = getNodeCoords(graph, edge.fromNodeId);
        const pTo = getNodeCoords(graph, edge.toNodeId);
        const fx = toScreenX(pFrom.x);
        const fy = toScreenY(pFrom.y);
        const tx = toScreenX(pTo.x);
        const ty = toScreenY(pTo.y);
        const dx = tx - fx;
        const dy = ty - fy;
        const dist = Math.hypot(dx, dy);
        if (dist === 0) continue;
        const ux = dx / dist;
        const uy = dy / dist;
        const nxVec = -uy;
        const nyVec = ux;
        const angle = Math.atan2(uy, ux);

        for (const vId of edge.vehicleIds) {
          const v = engine.vehicles[vId];
          if (!v) continue;

          const ratio = Math.max(0, Math.min(1, v.positionOnEdge / edge.length));
          const cx = fx + ux * (ratio * dist) + nxVec * laneOffset;
          const cy = fy + uy * (ratio * dist) + nyVec * laneOffset;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(angle);
          ctx.scale(uScale, uScale);

          if (v.type === 'EMERGENCY') {
            const flashRed = Math.floor(nowMs / 140) % 2 === 0;
            const beaconColor = flashRed
              ? 'rgba(232, 62, 48, 0.38)'
              : 'rgba(56, 132, 245, 0.38)';

            ctx.fillStyle = beaconColor;
            ctx.beginPath();
            ctx.arc(0, 0, 14, 0, Math.PI * 2);
            ctx.fill();

            const beam = ctx.createLinearGradient(6, 0, 22, 0);
            beam.addColorStop(0, 'rgba(255, 248, 220, 0.42)');
            beam.addColorStop(1, 'rgba(255, 248, 220, 0)');
            ctx.fillStyle = beam;
            ctx.beginPath();
            ctx.moveTo(6, -3);
            ctx.lineTo(22, -7);
            ctx.lineTo(22, 7);
            ctx.lineTo(6, 3);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
            ctx.beginPath();
            ctx.roundRect(-6.5, -3.5, 14, 8, 2.2);
            ctx.fill();

            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#1C1B18';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.roundRect(-7, -4, 14, 8, 2.2);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#C84B31';
            ctx.fillRect(-6.5, -1, 10, 2);
            ctx.fillRect(-3, -2.5, 2, 5);

            ctx.fillStyle = '#1E242B';
            ctx.fillRect(3.2, -3.1, 2.4, 6.2);

            ctx.fillStyle = flashRed ? '#FF3B30' : '#4A1815';
            ctx.fillRect(-0.2, -3.2, 2.2, 2.8);
            ctx.fillStyle = flashRed ? '#1A2D4F' : '#3B82F6';
            ctx.fillRect(-0.2, 0.4, 2.2, 2.8);
          } else {
            const len = Math.max(7.6, CAR_LENGTH_M * 1.8);
            const wid = 5.6;
            const isBraking = v.speed < 1.8;

            if (v.speed > 0.8) {
              const beam = ctx.createLinearGradient(len / 2, 0, len / 2 + 12, 0);
              beam.addColorStop(0, 'rgba(255, 246, 210, 0.25)');
              beam.addColorStop(1, 'rgba(255, 246, 210, 0)');
              ctx.fillStyle = beam;
              ctx.beginPath();
              ctx.moveTo(len / 2, -2);
              ctx.lineTo(len / 2 + 12, -4.8);
              ctx.lineTo(len / 2 + 12, 4.8);
              ctx.lineTo(len / 2, 2);
              ctx.closePath();
              ctx.fill();
            }

            ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
            ctx.beginPath();
            ctx.roundRect(-len / 2 + 0.8, -wid / 2 + 0.9, len, wid, 1.8);
            ctx.fill();

            ctx.fillStyle = hashVehicleColor(v.id);
            ctx.strokeStyle = '#1C1B18';
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            ctx.roundRect(-len / 2, -wid / 2, len, wid, 1.8);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#202429';
            ctx.fillRect(len * 0.12, -wid * 0.36, len * 0.22, wid * 0.72);
            ctx.fillRect(-len * 0.32, -wid * 0.34, len * 0.12, wid * 0.68);

            if (isBraking) {
              ctx.fillStyle = 'rgba(255, 69, 58, 0.45)';
              ctx.beginPath();
              ctx.arc(-len / 2 - 0.5, 0, 3.6, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = '#FF3B30';
              ctx.fillRect(-len / 2 - 0.3, -wid * 0.38, 1.2, 1.4);
              ctx.fillRect(-len / 2 - 0.3, wid * 0.38 - 1.4, 1.2, 1.4);
            }
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [engineRef, roadClosureMode]);

  return (
    <div className="relative w-full h-[460px] lg:h-full bg-[#FFFFFF] rounded-xl border border-[#E4DDD0] overflow-hidden select-none flex flex-col">
      {/* Slim Map Toolbar: Legend + Interaction Hints (never covers the map) */}
      <div className="px-3 py-1.5 border-b border-[#E4DDD0] bg-[#F6F3EC]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#615D54] shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#37A87D]" />
            Green Light / Emergency Wave
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FF3B30]" />
            Brake Lights / Blocked Road
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
            Ambulance Beacon
          </span>
        </div>
        <div className="flex items-center gap-2">
          {roadClosureMode ? (
            <span className="bg-[#C84B31] text-[#FFFFFF] text-[10px] font-semibold px-2 py-0.5 rounded">
              Click any street to block or reopen
            </span>
          ) : (
            <span className="hidden sm:inline text-[11px] text-[#615D54]">
              Click any street to block/reopen • Hover intersection for load
            </span>
          )}
        </div>
      </div>

      <div ref={containerRef} className="relative flex-1 min-h-0 bg-[#F6F3EC]">
        <canvas
          ref={canvasRef}
          onClick={handleClick}
          onMouseMove={(e) => hitTest(e.clientX, e.clientY)}
          onMouseLeave={() => {
            hoveredCorridorIdRef.current = null;
            hoveredIntersectionIdRef.current = null;
            setHoveredCorridor(null);
            setHoveredIntersection(null);
          }}
          className={`w-full h-full block ${
            roadClosureMode || hoveredCorridor ? 'cursor-pointer' : 'cursor-default'
          }`}
        />

        {/* Hovered Intersection Phase Pressure Inspector */}
        {hoveredIntersection && (
          <div
            className="pointer-events-none absolute z-20 w-60 bg-[#FFFFFF] border border-[#E4DDD0] rounded-lg shadow-md p-3 text-xs"
            style={{
              left: Math.min(
                Math.max(12, hoveredIntersection.screenX + 14),
                (containerRef.current?.clientWidth ?? 600) - 252
              ),
              top: Math.min(
                Math.max(12, hoveredIntersection.screenY - 12),
                (containerRef.current?.clientHeight ?? 500) - 150
              ),
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="font-mono font-semibold text-[#1C1B18]">
                {hoveredIntersection.node.id}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                  hoveredIntersection.node.preemptedByEvId
                    ? 'bg-[#2D5A4C]/15 text-[#2D5A4C]'
                    : 'bg-[#F6F3EC] text-[#615D54]'
                }`}
              >
                {hoveredIntersection.node.preemptedByEvId
                  ? `Ambulance Priority (${hoveredIntersection.node.preemptDesiredAxis})`
                  : `${
                      hoveredIntersection.node.currentPhase === 'NS_GREEN'
                        ? 'North-South Green'
                        : hoveredIntersection.node.currentPhase === 'EW_GREEN'
                          ? 'East-West Green'
                          : 'Yellow Clearing'
                    } • ${Math.round(hoveredIntersection.node.phaseElapsed)}s`}
              </span>
            </div>
            <div className="space-y-1 font-mono tabular-nums text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#615D54] font-sans">North–South Load:</span>
                <span className="text-[#1C1B18] font-medium">
                  {hoveredIntersection.node.pressureNS.toFixed(1)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#615D54] font-sans">East–West Load:</span>
                <span className="text-[#1C1B18] font-medium">
                  {hoveredIntersection.node.pressureEW.toFixed(1)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#E4DDD0] pt-1 mt-1">
                <span className="text-[#615D54] font-sans">Waiting Cars:</span>
                <span className="text-[#1C1B18] font-medium">
                  {hoveredIntersection.queuedVehicles} cars
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Hovered Corridor Tooltip */}
        {hoveredCorridor && !hoveredIntersection && (
          <div
            className="pointer-events-none absolute z-20 bg-[#1C1B18] text-[#F6F3EC] rounded-md px-2.5 py-1.5 text-[11px] font-sans shadow-sm whitespace-nowrap"
            style={{
              left: Math.min(
                Math.max(12, hoveredCorridor.screenX + 12),
                (containerRef.current?.clientWidth ?? 600) - 240
              ),
              top: Math.max(12, hoveredCorridor.screenY - 34),
            }}
          >
            <span className="font-mono">{hoveredCorridor.corridorId}</span> ({hoveredCorridor.label}) •{' '}
            <span
              className={
                hoveredCorridor.status === 'CLOSED'
                  ? 'text-[#C84B31] font-semibold'
                  : 'text-[#2D5A4C] font-semibold'
              }
            >
              {hoveredCorridor.status === 'CLOSED' ? 'Blocked' : 'Open'}
            </span>{' '}
            — Click to {hoveredCorridor.status === 'OPEN' ? 'block' : 'reopen'}
          </div>
        )}
      </div>
    </div>
  );
};
