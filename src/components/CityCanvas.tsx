import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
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
  isExpanded?: boolean;
  onToggleExpand?: () => void;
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

const TARGET_SPAN_X = 600;
const TARGET_SPAN_Y = 556;

// SUMO-inspired realistic fleet palette (dominant iconic yellow + realistic traffic cars)
const CAR_PALETTE = [
  '#FACC15', // SUMO Taxi/Probe Yellow
  '#FDE047', // Bright Signal Yellow
  '#FACC15',
  '#EAB308', // Amber Yellow
  '#CBD5E1', // Silver Sedan
  '#64748B', // Slate Grey
  '#334155', // Charcoal SUV
  '#FACC15',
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

  tctx.fillStyle = '#3E4145';
  tctx.fillRect(0, 0, 96, 96);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 720; i++) {
    const x = rand() * 96;
    const y = rand() * 96;
    const size = 0.6 + rand() * 1.1;
    const tone = rand();
    if (tone < 0.35) {
      tctx.fillStyle = 'rgba(255,255,255,0.05)';
    } else if (tone < 0.72) {
      tctx.fillStyle = 'rgba(0,0,0,0.16)';
    } else {
      tctx.fillStyle = 'rgba(200,205,210,0.04)';
    }
    tctx.fillRect(x, y, size, size);
  }

  return ctx.createPattern(tile, 'repeat');
}

function createGrassPattern(
  ctx: CanvasRenderingContext2D
): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 64;
  tile.height = 64;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  tctx.fillStyle = '#658059';
  tctx.fillRect(0, 0, 64, 64);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 380; i++) {
    const x = rand() * 64;
    const y = rand() * 64;
    const r = 0.7 + rand() * 1.4;
    tctx.fillStyle =
      rand() > 0.5 ? 'rgba(130, 162, 112, 0.25)' : 'rgba(54, 77, 45, 0.25)';
    tctx.fillRect(x, y, r, r);
  }

  return ctx.createPattern(tile, 'repeat');
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export const CityCanvas: React.FC<CityCanvasProps> = ({
  engineRef,
  roadClosureMode,
  onToggleCorridor,
  isExpanded = false,
  onToggleExpand,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoveredCorridorIdRef = useRef<string | null>(null);
  const hoveredIntersectionIdRef = useRef<string | null>(null);
  const prevPhasesRef = useRef<Record<string, Phase>>({});

  const [zoomNodeId, setZoomNodeId] = useState<string | null>(null);
  const [userZoom, setUserZoom] = useState<number>(1.0);
  const zoomNodeIdRef = useRef<string | null>(null);
  zoomNodeIdRef.current = zoomNodeId;
  const userZoomRef = useRef<number>(1.0);
  userZoomRef.current = userZoom;
  const panOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
  });

  // Smooth animated camera state in world coordinates
  const camRef = useRef({
    cx: WORLD_SIZE / 2,
    cy: WORLD_SIZE / 2,
    zoom: 1.0,
  });

  const [hoveredIntersection, setHoveredIntersection] =
    useState<HoveredIntersection | null>(null);
  const [hoveredCorridor, setHoveredCorridor] =
    useState<HoveredCorridor | null>(null);

  const getCameraTransform = (cssWidth: number, cssHeight: number) => {
    const padX = 8;
    const padY = 6;
    const baseScaleY = Math.max(
      0.25,
      (cssHeight - padY * 2) / TARGET_SPAN_Y
    );
    const fitScaleX = Math.max(
      baseScaleY,
      (cssWidth - padX * 2) / TARGET_SPAN_X
    );
    const maxWideScaleX = baseScaleY * 1.92;
    const wideScaleX = Math.min(fitScaleX, maxWideScaleX);

    // Blend rectangular blocks smoothly back to 1:1 square aerial view when zoomed in
    const camZoom = camRef.current.zoom;
    const aspectBlend = Math.max(0, Math.min(1, 1 - (camZoom - 1) / 1.15));
    const scaleY = baseScaleY * camZoom;
    const scaleX = (baseScaleY + (wideScaleX - baseScaleY) * aspectBlend) * camZoom;
    const uScale = scaleY * 1.04;
    const cx = camRef.current.cx;
    const cy = camRef.current.cy;
    return {
      scaleX,
      scaleY,
      uScale,
      toScreenX: (wx: number) => cssWidth / 2 + (wx - cx) * scaleX,
      toScreenY: (wy: number) => cssHeight / 2 + (wy - cy) * scaleY,
    };
  };

  const hitTest = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { uScale, toScreenX, toScreenY } = getCameraTransform(
      rect.width,
      rect.height
    );

    const engine = engineRef.current;
    const graph = engine.graph;

    let foundNode: Intersection | null = null;
    const nodeHitRadius = Math.max(15, 22 * uScale);
    for (const id of graph.intersectionIds) {
      const node = graph.intersections[id];
      const dx = sx - toScreenX(node.x);
      const dy = sy - toScreenY(node.y);
      if (Math.hypot(dx, dy) <= nodeHitRadius) {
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

    let foundCorridor: {
      corridorId: string;
      label: string;
      status: 'OPEN' | 'CLOSED';
    } | null = null;

    const roadHitRadius = Math.max(12, 18 * uScale);
    for (const corridorId of graph.corridorIds) {
      const edgeIds = graph.corridorToEdgeIds[corridorId];
      const edge = graph.edges[edgeIds[0]];
      const a = getNodeCoords(graph, edge.fromNodeId);
      const b = getNodeCoords(graph, edge.toNodeId);
      const ax = toScreenX(a.x);
      const ay = toScreenY(a.y);
      const bx = toScreenX(b.x);
      const by = toScreenY(b.y);

      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      if (lenSq === 0) continue;
      const t = ((sx - ax) * abx + (sy - ay) * aby) / lenSq;
      if (t < 0.14 || t > 0.86) continue;
      const projX = ax + t * abx;
      const projY = ay + t * aby;
      const dist = Math.hypot(sx - projX, sy - projY);
      if (dist <= roadHitRadius) {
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

  const resetCameraView = () => {
    setZoomNodeId(null);
    setUserZoom(1.0);
    panOffsetRef.current = { x: 0, y: 0 };
  };

  const adjustManualZoom = (delta: number) => {
    setZoomNodeId(null);
    setUserZoom((prev) => {
      const next = Math.max(1.0, Math.min(3.2, Number((prev + delta).toFixed(2))));
      if (next <= 1.01) panOffsetRef.current = { x: 0, y: 0 };
      return next;
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.22 : -0.22;
    adjustManualZoom(step);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panOffsetRef.current.x,
      origPanY: panOffsetRef.current.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active && (userZoomRef.current > 1.02 || zoomNodeIdRef.current)) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
        const canvas = canvasRef.current;
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          const { scaleX, scaleY } = getCameraTransform(rect.width, rect.height);
          panOffsetRef.current = {
            x: Math.max(-240, Math.min(240, dragRef.current.origPanX - dx / scaleX)),
            y: Math.max(-240, Math.min(240, dragRef.current.origPanY - dy / scaleY)),
          };
        }
        return;
      }
    }
    hitTest(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    soundEngine.unlock();
    hitTest(e.clientX, e.clientY);
    if (hoveredIntersectionIdRef.current && !roadClosureMode) {
      const clickedId = hoveredIntersectionIdRef.current;
      panOffsetRef.current = { x: 0, y: 0 };
      setUserZoom(1.0);
      setZoomNodeId((prev) => (prev === clickedId ? null : clickedId));
      return;
    }
    if (hoveredCorridorIdRef.current) {
      onToggleCorridor(hoveredCorridorIdRef.current);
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
    let grassPattern: CanvasPattern | null = null;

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

    const drawTreeCluster = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      r: number
    ) => {
      // Soft southeast ground shadow
      ctx.fillStyle = 'rgba(15, 22, 18, 0.28)';
      ctx.beginPath();
      ctx.arc(cx + r * 0.42, cy + r * 0.42, r * 1.02, 0, Math.PI * 2);
      ctx.fill();

      // Outer shaded canopy
      ctx.fillStyle = '#3F613B';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit upper-left crown highlights
      ctx.fillStyle = '#5B8351';
      ctx.beginPath();
      ctx.arc(cx - r * 0.2, cy - r * 0.22, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#759F67';
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawParkingLot = (
      ctx: CanvasRenderingContext2D,
      px: number,
      py: number,
      pw: number,
      ph: number,
      uScale: number
    ) => {
      ctx.fillStyle = '#6A6F76';
      ctx.strokeStyle = '#9EA3A9';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 2.5 * uScale);
      ctx.fill();
      ctx.stroke();

      // Crisp white parking stall lines along top & bottom rows
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.65)';
      ctx.lineWidth = Math.max(0.7, 0.8 * uScale);
      const stalls = Math.max(3, Math.floor(pw / (9 * uScale)));
      const step = pw / stalls;
      const stallLen = Math.min(ph * 0.3, 9 * uScale);
      for (let i = 1; i < stalls; i++) {
        const sx = px + i * step;
        ctx.beginPath();
        ctx.moveTo(sx, py + 1.5);
        ctx.lineTo(sx, py + stallLen);
        ctx.moveTo(sx, ph + py - 1.5);
        ctx.lineTo(sx, ph + py - stallLen);
        ctx.stroke();
      }

      // A couple of subtle parked vehicles
      const parkedColors = ['#E2E8F0', '#475569', '#94A3B8'];
      for (let i = 0; i < Math.min(3, stalls - 1); i++) {
        if ((i + Math.round(px)) % 2 === 0) {
          ctx.fillStyle = parkedColors[i % parkedColors.length];
          ctx.fillRect(
            px + i * step + step * 0.22,
            py + 2,
            step * 0.56,
            stallLen * 0.78
          );
        }
      }
    };

    const drawAerialBuilding = (
      ctx: CanvasRenderingContext2D,
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      roofColor: string,
      uScale: number
    ) => {
      // Directional southeast building shadow
      ctx.fillStyle = 'rgba(18, 22, 28, 0.24)';
      ctx.beginPath();
      ctx.roundRect(rx + 3.8 * uScale, ry + 3.8 * uScale, rw, rh, 2 * uScale);
      ctx.fill();

      // Main roof deck
      ctx.fillStyle = roofColor;
      ctx.strokeStyle = '#9E9B93';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 2 * uScale);
      ctx.fill();
      ctx.stroke();

      // Parapet inner border
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(
        rx + 2 * uScale,
        ry + 2 * uScale,
        Math.max(2, rw - 4 * uScale),
        Math.max(2, rh - 4 * uScale)
      );

      // Rooftop HVAC & skylight equipment
      ctx.fillStyle = 'rgba(148, 154, 160, 0.55)';
      ctx.fillRect(rx + rw * 0.2, ry + rh * 0.24, rw * 0.24, rh * 0.22);
      ctx.fillStyle = 'rgba(100, 108, 116, 0.45)';
      ctx.fillRect(rx + rw * 0.56, ry + rh * 0.5, rw * 0.22, rh * 0.22);
    };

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

      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.roundRect(-3, -7.5, 7, 16, 1.8);
      ctx.fill();

      ctx.fillStyle = '#18181B';
      ctx.strokeStyle = '#52525B';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.roundRect(-3.5, -8, 7, 16, 1.8);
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
          y: -4.6,
          active: state === 'RED',
          onColor: '#EF4444',
          glow: 'rgba(239, 68, 68, 0.8)',
          offColor: '#451A1A',
        },
        {
          y: 0,
          active: state === 'YELLOW',
          onColor: '#F59E0B',
          glow: 'rgba(245, 158, 11, 0.8)',
          offColor: '#453211',
        },
        {
          y: 4.6,
          active: state === 'GREEN',
          onColor: '#22C55E',
          glow: 'rgba(34, 197, 94, 0.85)',
          offColor: '#143A22',
        },
      ];

      for (const lamp of lamps) {
        if (lamp.active) {
          ctx.fillStyle = lamp.glow;
          ctx.beginPath();
          ctx.arc(0, lamp.y, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = lamp.active ? lamp.onColor : lamp.offColor;
        ctx.beginPath();
        ctx.arc(0, lamp.y, 1.85, 0, Math.PI * 2);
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
      ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
      const stripeCount = 5;
      const span = roadWidth - 6;
      const step = span / stripeCount;
      for (let s = 0; s < stripeCount; s++) {
        const offset = -span / 2 + s * step + 1.0;
        if (verticalRoad) {
          ctx.fillRect(cx + offset, cy - 3.2, step - 2.0, 6.4);
        } else {
          ctx.fillRect(cx - 3.2, cy + offset, 6.4, step - 2.0);
        }
      }
      ctx.restore();
    };

    const drawLaneArrow = (
      ctx: CanvasRenderingContext2D,
      ax: number,
      ay: number,
      angle: number,
      uScale: number
    ) => {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(angle);
      ctx.scale(uScale, uScale);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.62)';
      ctx.beginPath();
      ctx.moveTo(4.5, 0);
      ctx.lineTo(0.8, -2.5);
      ctx.lineTo(0.8, -0.9);
      ctx.lineTo(-4.5, -0.9);
      ctx.lineTo(-4.5, 0.9);
      ctx.lineTo(0.8, 0.9);
      ctx.lineTo(0.8, 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const renderFrame = (nowMs: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (!asphaltPattern) asphaltPattern = createAsphaltPattern(ctx);
      if (!grassPattern) grassPattern = createGrassPattern(ctx);

      // Smoothly animate camera toward target (full grid, manual zoom/pan, or focused intersection)
      const engine = engineRef.current;
      const graph = engine.graph;
      const zId = zoomNodeIdRef.current;
      const targetNode = zId ? graph.intersections[zId] : null;
      const targetCx =
        (targetNode ? targetNode.x : WORLD_SIZE / 2) + panOffsetRef.current.x;
      const targetCy =
        (targetNode ? targetNode.y : WORLD_SIZE / 2) + panOffsetRef.current.y;
      const targetZoom = targetNode ? 2.5 : userZoomRef.current;

      camRef.current.cx += (targetCx - camRef.current.cx) * 0.16;
      camRef.current.cy += (targetCy - camRef.current.cy) * 0.16;
      camRef.current.zoom += (targetZoom - camRef.current.zoom) * 0.16;

      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Aerial landscaped grass terrain covering entire frame
      ctx.fillStyle = grassPattern ?? '#658059';
      ctx.fillRect(0, 0, width, height);

      const { uScale, toScreenX, toScreenY } = getCameraTransform(width, height);

      const roadWidth = 33 * uScale;
      const roadHalf = roadWidth / 2;
      const laneOffset = 8.4 * uScale;

      // 0. Outer aerial city context parcels & continuous avenues filling wide margins
      const gridLeft = toScreenX(20);
      const gridRight = toScreenX(700);
      const gridTop = toScreenY(20);
      const gridBottom = toScreenY(700);
      const rowYs = [120, 280, 440, 600].map(toScreenY);
      const colXs = [120, 280, 440, 600].map(toScreenX);

      const drawOuterParcel = (
        ox: number,
        oy: number,
        ow: number,
        oh: number,
        seedIdx: number
      ) => {
        if (ow < 18 || oh < 18) return;
        ctx.fillStyle = '#D7D4CC';
        ctx.strokeStyle = '#B2AEA4';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(ox, oy, ow, oh, 5 * uScale);
        ctx.fill();
        ctx.stroke();

        const pad = 4.5 * uScale;
        ctx.fillStyle = grassPattern ?? '#658059';
        ctx.fillRect(
          ox + pad,
          oy + pad,
          Math.max(4, ow - pad * 2),
          Math.max(4, oh - pad * 2)
        );

        if (ow > 44 * uScale && oh > 44 * uScale) {
          drawParkingLot(
            ctx,
            ox + ow * 0.12,
            oy + oh * 0.56,
            ow * 0.76,
            oh * 0.32,
            uScale
          );
          drawAerialBuilding(
            ctx,
            ox + ow * 0.14,
            oy + oh * 0.12,
            ow * 0.72,
            oh * 0.36,
            seedIdx % 2 === 0 ? '#D8D6D0' : '#B49A8E',
            uScale
          );
        }
        drawTreeCluster(
          ctx,
          ox + ow * 0.16,
          oy + oh * 0.85,
          5.5 * uScale
        );
        drawTreeCluster(
          ctx,
          ox + ow * 0.84,
          oy + oh * 0.18,
          5.0 * uScale
        );
      };

      const wingCols = [
        { x1: 6, x2: colXs[0] - roadHalf - 3 },
        { x1: colXs[3] + roadHalf + 3, x2: width - 6 },
      ];
      for (let w = 0; w < wingCols.length; w++) {
        const wing = wingCols[w];
        for (let r = 0; r < 3; r++) {
          drawOuterParcel(
            wing.x1,
            rowYs[r] + roadHalf + 3,
            wing.x2 - wing.x1,
            rowYs[r + 1] - rowYs[r] - roadWidth - 6,
            w * 3 + r
          );
        }
      }

      // Continuous highway extensions to all 4 canvas edges
      for (const ry of rowYs) {
        for (const [sx, ex] of [
          [0, gridLeft],
          [gridRight, width],
        ]) {
          if (Math.abs(ex - sx) < 2) continue;
          ctx.strokeStyle = '#D5D2CA';
          ctx.lineWidth = roadWidth + 3.5;
          ctx.beginPath();
          ctx.moveTo(sx, ry);
          ctx.lineTo(ex, ry);
          ctx.stroke();

          ctx.strokeStyle = asphaltPattern ?? '#3E4145';
          ctx.lineWidth = roadWidth;
          ctx.beginPath();
          ctx.moveTo(sx, ry);
          ctx.lineTo(ex, ry);
          ctx.stroke();

          ctx.strokeStyle = '#C9C6BE';
          ctx.lineWidth = 3 * uScale;
          ctx.beginPath();
          ctx.moveTo(sx, ry);
          ctx.lineTo(ex, ry);
          ctx.stroke();
        }
      }
      for (const cx of colXs) {
        for (const [sy, ey] of [
          [0, gridTop],
          [gridBottom, height],
        ]) {
          if (Math.abs(ey - sy) < 2) continue;
          ctx.strokeStyle = '#D5D2CA';
          ctx.lineWidth = roadWidth + 3.5;
          ctx.beginPath();
          ctx.moveTo(cx, sy);
          ctx.lineTo(cx, ey);
          ctx.stroke();

          ctx.strokeStyle = asphaltPattern ?? '#3E4145';
          ctx.lineWidth = roadWidth;
          ctx.beginPath();
          ctx.moveTo(cx, sy);
          ctx.lineTo(cx, ey);
          ctx.stroke();

          ctx.strokeStyle = '#C9C6BE';
          ctx.lineWidth = 3 * uScale;
          ctx.beginPath();
          ctx.moveTo(cx, sy);
          ctx.lineTo(cx, ey);
          ctx.stroke();
        }
      }

      // 1. Aerial Satellite City Blocks (sidewalks, lawns, parking lots, buildings, trees)
      const blockStarts = [120, 280, 440];
      const curbPad = 2.5 * uScale;
      for (let r = 0; r < blockStarts.length; r++) {
        for (let c = 0; c < blockStarts.length; c++) {
          const bx = toScreenX(blockStarts[c]) + roadHalf + curbPad;
          const by = toScreenY(blockStarts[r]) + roadHalf + curbPad;
          const bx2 = toScreenX(blockStarts[c] + 160) - roadHalf - curbPad;
          const by2 = toScreenY(blockStarts[r] + 160) - roadHalf - curbPad;
          const bw = Math.max(20, bx2 - bx);
          const bh = Math.max(20, by2 - by);

          // Concrete sidewalk apron
          ctx.fillStyle = '#D8D5CD';
          ctx.strokeStyle = '#ABA79E';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 6 * uScale);
          ctx.fill();
          ctx.stroke();

          // Landscaped green lawn courtyard
          const inset = 5 * uScale;
          const px = bx + inset;
          const py = by + inset;
          const pw = Math.max(10, bw - inset * 2);
          const ph = Math.max(10, bh - inset * 2);
          ctx.fillStyle = grassPattern ?? '#658059';
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 3.5 * uScale);
          ctx.fill();

          const variant = (r * 3 + c) % 3;
          if (variant === 0) {
            drawParkingLot(ctx, px + pw * 0.08, py + ph * 0.56, pw * 0.84, ph * 0.36, uScale);
            drawAerialBuilding(ctx, px + pw * 0.08, py + ph * 0.08, pw * 0.44, ph * 0.4, '#DCDAD3', uScale);
            drawAerialBuilding(ctx, px + pw * 0.58, py + ph * 0.1, pw * 0.34, ph * 0.36, '#B89D90', uScale);
          } else if (variant === 1) {
            drawParkingLot(ctx, px + pw * 0.52, py + ph * 0.08, pw * 0.4, ph * 0.84, uScale);
            drawAerialBuilding(ctx, px + pw * 0.08, py + ph * 0.08, pw * 0.38, ph * 0.46, '#E4E2DC', uScale);
            drawAerialBuilding(ctx, px + pw * 0.08, py + ph * 0.6, pw * 0.38, ph * 0.32, '#C8C5BE', uScale);
          } else {
            drawParkingLot(ctx, px + pw * 0.08, py + ph * 0.08, pw * 0.84, ph * 0.36, uScale);
            drawAerialBuilding(ctx, px + pw * 0.08, py + ph * 0.5, pw * 0.46, ph * 0.42, '#DEDCD6', uScale);
            drawAerialBuilding(ctx, px + pw * 0.6, py + ph * 0.52, pw * 0.32, ph * 0.38, '#C5A99B', uScale);
          }

          // Lush 3D-shaded tree clusters along sidewalks & medians
          const trees = [
            { x: px + pw * 0.05, y: py + ph * 0.06, rad: 5.8 },
            { x: px + pw * 0.94, y: py + ph * 0.06, rad: 5.0 },
            { x: px + pw * 0.06, y: py + ph * 0.93, rad: 5.4 },
            { x: px + pw * 0.93, y: py + ph * 0.93, rad: 6.0 },
            { x: px + pw * 0.5, y: py + ph * 0.49, rad: 4.8 },
          ];
          for (const tr of trees) {
            drawTreeCluster(ctx, tr.x, tr.y, tr.rad * uScale);
          }

          // Subtle architectural block badge
          ctx.fillStyle = 'rgba(28, 27, 24, 0.55)';
          ctx.font = `600 ${Math.max(7.5, Math.round(7.5 * uScale))}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(`BLK-${r * 3 + c + 1}`, px + 3, py + 2);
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

      // 3. Draw perimeter road stubs
      for (const edgeId of graph.edgeIds) {
        const edge = graph.edges[edgeId];
        if (!edge.isPerimeter || !edge.isEntry) continue;
        const pNode = graph.perimeterNodes[edge.fromNodeId];
        const iNode = graph.intersections[edge.toNodeId];
        const px = toScreenX(pNode.x);
        const py = toScreenY(pNode.y);
        const ix = toScreenX(iNode.x);
        const iy = toScreenY(iNode.y);

        ctx.strokeStyle = '#D5D2CA';
        ctx.lineWidth = roadWidth + 3.5;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ix, iy);
        ctx.stroke();

        ctx.strokeStyle = asphaltPattern ?? '#3E4145';
        ctx.lineWidth = roadWidth;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ix, iy);
        ctx.stroke();

        // Raised concrete median
        ctx.strokeStyle = '#C9C6BE';
        ctx.lineWidth = 3 * uScale;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ix, iy);
        ctx.stroke();
      }

      // 4. Draw internal multi-lane corridors with medians, lane arrows & barriers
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
          ctx.strokeStyle = 'rgba(34, 197, 94, 0.35)';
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
              ? 'rgba(239, 68, 68, 0.42)'
              : 'rgba(34, 197, 94, 0.42)';
          ctx.lineWidth = roadWidth + 9;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();
        }

        // Concrete road curb
        ctx.strokeStyle = '#D5D2CA';
        ctx.lineWidth = roadWidth + 3.5;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        // Asphalt pavement
        ctx.strokeStyle = isClosed
          ? '#5C4A47'
          : (asphaltPattern ?? '#3E4145');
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
          const nxVec = -uy;
          const nyVec = ux;
          const fwdAngle = Math.atan2(uy, ux);
          const bwdAngle = Math.atan2(-uy, -ux);

          // Subtle dual-lane dashed markings inside each direction
          ctx.save();
          ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
          ctx.lineWidth = 0.9;
          ctx.setLineDash([5 * uScale, 6 * uScale]);
          for (const sideSign of [-1, 1]) {
            const off = laneOffset * 1.15 * sideSign;
            ctx.beginPath();
            ctx.moveTo(ax + nxVec * off, ay + nyVec * off);
            ctx.lineTo(bx + nxVec * off, by + nyVec * off);
            ctx.stroke();
          }
          ctx.restore();

          // Raised concrete center median strip (like SUMO satellite view)
          ctx.strokeStyle = '#8F8E88';
          ctx.lineWidth = 4.2 * uScale;
          ctx.beginPath();
          ctx.moveTo(ax + ux * roadHalf, ay + uy * roadHalf);
          ctx.lineTo(bx - ux * roadHalf, by - uy * roadHalf);
          ctx.stroke();

          ctx.strokeStyle = '#D6D3CB';
          ctx.lineWidth = 2.6 * uScale;
          ctx.beginPath();
          ctx.moveTo(ax + ux * roadHalf, ay + uy * roadHalf);
          ctx.lineTo(bx - ux * roadHalf, by - uy * roadHalf);
          ctx.stroke();

          // White painted lane directional arrows before approaches
          drawLaneArrow(
            ctx,
            bx - ux * (roadHalf + 18 * uScale) + nxVec * laneOffset,
            by - uy * (roadHalf + 18 * uScale) + nyVec * laneOffset,
            fwdAngle,
            uScale
          );
          drawLaneArrow(
            ctx,
            ax + ux * (roadHalf + 18 * uScale) - nxVec * laneOffset,
            ay + uy * (roadHalf + 18 * uScale) - nyVec * laneOffset,
            bwdAngle,
            uScale
          );

          // Subtle saturation accent along outer shoulder when congested
          for (const dirEdge of [e1, e2]) {
            const sat = dirEdge.vehicleIds.length / dirEdge.capacity;
            if (sat >= 0.55) {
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
                  ? 'rgba(239, 68, 68, 0.78)'
                  : 'rgba(245, 158, 11, 0.55)';
              ctx.lineWidth = 2.5 * uScale;
              ctx.beginPath();
              ctx.moveTo(fx + dnx * 14.5 * uScale, fy + dny * 14.5 * uScale);
              ctx.lineTo(tx + dnx * 14.5 * uScale, ty + dny * 14.5 * uScale);
              ctx.stroke();
              ctx.restore();
            }
          }
        } else {
          // Closed road barricades
          const midX = (ax + bx) / 2;
          const midY = (ay + by) / 2;
          const isHoriz = Math.abs(bx - ax) > Math.abs(by - ay);

          ctx.save();
          ctx.strokeStyle = '#EF4444';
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
            ctx.strokeStyle = '#DC2626';
            ctx.lineWidth = 1.2;
            ctx.fillRect(-3, -13, 6, 26);
            ctx.strokeRect(-3, -13, 6, 26);
            ctx.fillStyle = '#DC2626';
            ctx.fillRect(-3, -11, 6, 4.5);
            ctx.fillRect(-3, -2, 6, 4.5);
            ctx.fillRect(-3, 6.5, 6, 4.5);
            ctx.restore();
          }

          ctx.save();
          ctx.translate(midX, midY);
          ctx.scale(uScale, uScale);
          ctx.fillStyle = '#DC2626';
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

      // 5. Intersections, Crosswalks, SUMO Green/Red Stop Bars & 3-Lamp Signal Heads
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
        const isZoomed = zoomNodeIdRef.current === id;
        const isPreempted = node.preemptedByEvId !== null;

        if (isPreempted) {
          const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.009);
          ctx.save();
          ctx.strokeStyle = `rgba(34, 197, 94, ${0.5 + pulse * 0.45})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(nx, ny, (27 + pulse * 4) * uScale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Paved junction box
        ctx.fillStyle = asphaltPattern ?? '#3E4145';
        ctx.fillRect(
          nx - roadHalf - 2,
          ny - roadHalf - 2,
          roadWidth + 4,
          roadWidth + 4
        );

        // Zebra crosswalks on all 4 arms
        drawZebraCrosswalk(ctx, nx, ny - 22 * uScale, true, roadWidth);
        drawZebraCrosswalk(ctx, nx, ny + 22 * uScale, true, roadWidth);
        drawZebraCrosswalk(ctx, nx - 22 * uScale, ny, false, roadWidth);
        drawZebraCrosswalk(ctx, nx + 22 * uScale, ny, false, roadWidth);

        if (isHovered || isZoomed) {
          ctx.strokeStyle = isZoomed ? '#22C55E' : '#FACC15';
          ctx.lineWidth = 2.2;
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

        // Crisp SUMO-style Green / Amber / Red stop bars directly across incoming lanes!
        const nsBar =
          nsState === 'GREEN'
            ? '#22C55E'
            : nsState === 'YELLOW'
              ? '#F59E0B'
              : '#EF4444';
        const ewBar =
          ewState === 'GREEN'
            ? '#22C55E'
            : ewState === 'YELLOW'
              ? '#F59E0B'
              : '#EF4444';

        // North incoming (top left lane) & South incoming (bottom right lane)
        ctx.fillStyle = nsBar;
        ctx.fillRect(nx - 14.5 * uScale, ny - 17.5 * uScale, 13 * uScale, 3.2 * uScale);
        ctx.fillRect(nx + 1.5 * uScale, ny + 14.3 * uScale, 13 * uScale, 3.2 * uScale);

        // West incoming (bottom left lane) & East incoming (top right lane)
        ctx.fillStyle = ewBar;
        ctx.fillRect(nx - 17.5 * uScale, ny + 1.5 * uScale, 3.2 * uScale, 13 * uScale);
        ctx.fillRect(nx + 14.3 * uScale, ny - 14.5 * uScale, 3.2 * uScale, 13 * uScale);

        // Compact 3-lamp signal heads
        ctx.save();
        ctx.translate(nx - 21 * uScale, ny - 21 * uScale);
        ctx.scale(uScale, uScale);
        drawSignalHead(ctx, 0, 0, false, nsState);
        ctx.restore();

        ctx.save();
        ctx.translate(nx + 21 * uScale, ny + 21 * uScale);
        ctx.scale(uScale, uScale);
        drawSignalHead(ctx, 0, 0, true, ewState);
        ctx.restore();

        // Crisp dark pill label for intersection ID
        ctx.fillStyle = 'rgba(24, 24, 27, 0.78)';
        ctx.beginPath();
        ctx.roundRect(nx + 15 * uScale, ny - 27 * uScale, 28 * uScale, 11 * uScale, 2.5 * uScale);
        ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        ctx.font = `600 ${Math.max(7.5, Math.round(7.8 * uScale))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.id, nx + 29 * uScale, ny - 21.5 * uScale);
      }

      // 6. SUMO-Style Yellow Vehicles (with smooth corner-turning heading + brake lights) & Ambulance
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
        const baseAngle = Math.atan2(uy, ux);

        for (const vId of edge.vehicleIds) {
          const v = engine.vehicles[vId];
          if (!v) continue;

          const ratio = Math.max(0, Math.min(1, v.positionOnEdge / edge.length));
          let cx = fx + ux * (ratio * dist) + nxVec * laneOffset;
          let cy = fy + uy * (ratio * dist) + nyVec * laneOffset;
          let angle = baseAngle;

          // Smooth corner-turning blend as vehicle enters intersection toward nextEdge
          if (ratio > 0.88 && v.currentEdgeIndex + 1 < v.routeEdgeIds.length) {
            const nextEdge = graph.edges[v.routeEdgeIds[v.currentEdgeIndex + 1]];
            if (nextEdge && nextEdge.direction !== edge.direction) {
              const npFrom = getNodeCoords(graph, nextEdge.fromNodeId);
              const npTo = getNodeCoords(graph, nextEdge.toNodeId);
              const nAngle = Math.atan2(
                toScreenY(npTo.y) - toScreenY(npFrom.y),
                toScreenX(npTo.x) - toScreenX(npFrom.x)
              );
              const turnT = (ratio - 0.88) / 0.12;
              angle = lerpAngle(baseAngle, nAngle, turnT * 0.45);
              cx += Math.cos(nAngle) * (turnT * 2.5 * uScale);
              cy += Math.sin(nAngle) * (turnT * 2.5 * uScale);
            }
          }

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(angle);
          ctx.scale(uScale, uScale);

          if (v.type === 'EMERGENCY') {
            const flashRed = Math.floor(nowMs / 135) % 2 === 0;
            const beaconColor = flashRed
              ? 'rgba(239, 68, 68, 0.42)'
              : 'rgba(59, 130, 246, 0.42)';

            ctx.fillStyle = beaconColor;
            ctx.beginPath();
            ctx.arc(0, 0, 14, 0, Math.PI * 2);
            ctx.fill();

            const beam = ctx.createLinearGradient(6, 0, 24, 0);
            beam.addColorStop(0, 'rgba(255, 250, 224, 0.46)');
            beam.addColorStop(1, 'rgba(255, 250, 224, 0)');
            ctx.fillStyle = beam;
            ctx.beginPath();
            ctx.moveTo(6, -3.2);
            ctx.lineTo(24, -7.5);
            ctx.lineTo(24, 7.5);
            ctx.lineTo(6, 3.2);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
            ctx.beginPath();
            ctx.roundRect(-6.8, -3.6, 14.5, 8.2, 2.2);
            ctx.fill();

            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#18181B';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.roundRect(-7.2, -4.1, 14.5, 8.2, 2.2);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#DC2626';
            ctx.fillRect(-6.6, -1.0, 10.2, 2.0);
            ctx.fillRect(-3.2, -2.6, 2.0, 5.2);

            ctx.fillStyle = '#1E293B';
            ctx.fillRect(3.3, -3.2, 2.5, 6.4);

            ctx.fillStyle = flashRed ? '#EF4444' : '#450A0A';
            ctx.fillRect(-0.2, -3.3, 2.3, 2.8);
            ctx.fillStyle = flashRed ? '#172554' : '#3B82F6';
            ctx.fillRect(-0.2, 0.5, 2.3, 2.8);
          } else {
            const len = Math.max(8.0, CAR_LENGTH_M * 1.9);
            const wid = 5.6;
            const isBraking = v.speed < 1.8;

            if (v.speed > 0.8) {
              const beam = ctx.createLinearGradient(len / 2, 0, len / 2 + 13, 0);
              beam.addColorStop(0, 'rgba(254, 249, 195, 0.28)');
              beam.addColorStop(1, 'rgba(254, 249, 195, 0)');
              ctx.fillStyle = beam;
              ctx.beginPath();
              ctx.moveTo(len / 2, -2.1);
              ctx.lineTo(len / 2 + 13, -5.0);
              ctx.lineTo(len / 2 + 13, 5.0);
              ctx.lineTo(len / 2, 2.1);
              ctx.closePath();
              ctx.fill();
            }

            // Soft ground shadow
            ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
            ctx.beginPath();
            ctx.roundRect(-len / 2 + 0.9, -wid / 2 + 1.0, len, wid, 1.9);
            ctx.fill();

            // Iconic SUMO car chassis
            ctx.fillStyle = hashVehicleColor(v.id);
            ctx.strokeStyle = '#18181B';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.roundRect(-len / 2, -wid / 2, len, wid, 1.9);
            ctx.fill();
            ctx.stroke();

            // Windshield & rear window
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(len * 0.12, -wid * 0.36, len * 0.23, wid * 0.72);
            ctx.fillRect(-len * 0.34, -wid * 0.34, len * 0.13, wid * 0.68);

            // Glowing red brake lights when stopped/slowing
            if (isBraking) {
              ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
              ctx.beginPath();
              ctx.arc(-len / 2 - 0.5, 0, 3.6, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = '#EF4444';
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
      {/* Slim Map Toolbar: Aerial Legend + Intersection Zoom Selector */}
      <div className="px-3 py-1.5 border-b border-[#E4DDD0] bg-[#F6F3EC]/85 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#615D54] shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
            Green Stop Bar
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" />
            Red / Blocked
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FACC15] border border-[#18181B]/30" />
            Live Vehicles
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
            Ambulance
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center border border-[#E4DDD0] bg-[#FFFFFF] rounded overflow-hidden">
            <button
              type="button"
              onClick={() => adjustManualZoom(-0.3)}
              title="Zoom Out"
              aria-label="Zoom Out"
              className="px-1.5 py-0.5 text-[#1C1B18] hover:bg-[#EFEAE0] cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={resetCameraView}
              title="Fit Full Grid to Screen"
              className="px-1.5 py-0.5 text-[10px] font-mono border-x border-[#E4DDD0] text-[#1C1B18] hover:bg-[#EFEAE0] cursor-pointer"
            >
              Fit
            </button>
            <button
              type="button"
              onClick={() => adjustManualZoom(0.3)}
              title="Zoom In"
              aria-label="Zoom In"
              className="px-1.5 py-0.5 text-[#1C1B18] hover:bg-[#EFEAE0] cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>

          {zoomNodeId ? (
            <button
              type="button"
              onClick={resetCameraView}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#1C1B18] text-[#FFFFFF] text-[10px] font-medium hover:bg-[#2B2A27] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Focused: {zoomNodeId} • Reset</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                panOffsetRef.current = { x: 0, y: 0 };
                setUserZoom(1.0);
                setZoomNodeId('I-05');
              }}
              title="Zoom into central intersection I-05"
              className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#E4DDD0] bg-[#FFFFFF] text-[#1C1B18] text-[10px] font-medium hover:bg-[#EFEAE0] cursor-pointer"
            >
              <ZoomIn className="w-3 h-3 text-[#2D5A4C]" />
              <span>Zoom I-05</span>
            </button>
          )}

          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={isExpanded ? 'Exit full screen map' : 'Expand map to fill screen'}
              className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                isExpanded
                  ? 'bg-[#2D5A4C] border-[#2D5A4C] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] border-[#E4DDD0] text-[#1C1B18] hover:bg-[#EFEAE0]'
              }`}
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="w-3 h-3" />
                  <span>Exit Full</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" />
                  <span>Full Map</span>
                </>
              )}
            </button>
          )}

          {roadClosureMode ? (
            <span className="bg-[#C84B31] text-[#FFFFFF] text-[10px] font-semibold px-2 py-0.5 rounded">
              Click any street to block/reopen
            </span>
          ) : (
            <span className="hidden 2xl:inline text-[11px] text-[#615D54]">
              Scroll to zoom • Click junction to focus
            </span>
          )}
        </div>
      </div>

      <div ref={containerRef} className="relative flex-1 min-h-0 bg-[#658059]">
        <canvas
          ref={canvasRef}
          onClick={handleClick}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            dragRef.current.active = false;
            hoveredCorridorIdRef.current = null;
            hoveredIntersectionIdRef.current = null;
            setHoveredCorridor(null);
            setHoveredIntersection(null);
          }}
          className={`w-full h-full block ${
            roadClosureMode || hoveredCorridor || hoveredIntersection
              ? 'cursor-pointer'
              : userZoom > 1.02
                ? 'cursor-grab'
                : 'cursor-default'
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
              <div className="text-[10px] font-sans text-[#2D5A4C] pt-1">
                Click junction to {zoomNodeId === hoveredIntersection.node.id ? 'zoom out' : 'zoom in close-up'}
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
