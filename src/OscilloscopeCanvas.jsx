import { useEffect, useRef } from "react";
import { smoothTrafficValues, trafficScale } from "./traffic-chart.mjs";

export function OscilloscopeCanvas({
  primaryValues = [],
  secondaryValues = [],
  overlayValues = [],
  primaryColor = "#38bdf8",
  secondaryColor = "#b264eb",
  overlayColor = "#38d891",
  gridColor = "rgba(42, 64, 82, 0.34)",
  bgColor = "#060a0f",
  mutedColor = "#7d8b98",
  unit = "Mbps",
  emptyLabel = "Waiting for live telemetry",
  lastArrivalAt = 0,
  paused = false,
  reduceMotion = false,
  className = "",
}) {
  const canvasRef = useRef(null);
  const stateRef = useRef({});
  stateRef.current = {
    primaryValues,
    secondaryValues,
    overlayValues,
    primaryColor,
    secondaryColor,
    overlayColor,
    gridColor,
    bgColor,
    mutedColor,
    unit,
    emptyLabel,
    lastArrivalAt,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    const context = canvas.getContext("2d");
    if (!context) return undefined;

    let width = 0;
    let height = 0;
    const resize = () => {
      const bounds = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    observer?.observe(host);

    const startedAt = performance.now();
    let frameId = null;
    let lastPaintAt = -Infinity;
    const paint = (timestamp) => {
      const budget = paused ? Number.POSITIVE_INFINITY : reduceMotion ? 110 : 34;
      if (timestamp - lastPaintAt >= budget || lastPaintAt === -Infinity) {
        lastPaintAt = timestamp;
        drawOscilloscope(context, width, height, timestamp - startedAt, stateRef.current, paused);
      }
      if (!paused) frameId = requestAnimationFrame(paint);
    };
    paint(startedAt);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      observer?.disconnect();
    };
  }, [paused, reduceMotion, primaryValues, secondaryValues, overlayValues, primaryColor, secondaryColor, overlayColor, bgColor, gridColor, lastArrivalAt]);

  return (
    <div className={`oscilloscope-wrap ${className}`}>
      <canvas ref={canvasRef} className="oscilloscope-canvas" aria-hidden="true" />
    </div>
  );
}

function drawOscilloscope(context, width, height, elapsed, state, paused) {
  if (width <= 1 || height <= 1) return;
  context.save();
  context.clearRect(0, 0, width, height);
  context.fillStyle = state.bgColor;
  context.fillRect(0, 0, width, height);

  const padTop = 26;
  const padBottom = 18;
  const plotRight = width - 8;
  const plotH = Math.max(24, height - padTop - padBottom);

  // Subtle horizontal & vertical grid strictly inside plot bounds
  context.strokeStyle = state.gridColor;
  context.lineWidth = 1;
  context.setLineDash([3, 5]);
  for (let row = 0; row <= 3; row += 1) {
    const y = Math.round(padTop + (plotH / 3) * row);
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(plotRight, y);
    context.stroke();
  }
  for (let col = 1; col <= 4; col += 1) {
    const x = Math.round((plotRight / 5) * col);
    context.beginPath();
    context.moveTo(x, padTop);
    context.lineTo(x, padTop + plotH);
    context.stroke();
  }
  context.setLineDash([]);

  const hasPrimary = state.primaryValues.length > 1;
  const hasOverlay = state.overlayValues.length > 1 && state.overlayValues.some((v) => Number(v) > 0.005);

  if (!hasPrimary && !hasOverlay) {
    context.fillStyle = state.mutedColor;
    context.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(state.emptyLabel, width * 0.5, height * 0.5);
    context.restore();
    return;
  }

  const pSmooth = hasPrimary ? smoothTrafficValues(state.primaryValues) : [];
  const sSmooth = state.secondaryValues.length > 1 ? smoothTrafficValues(state.secondaryValues) : [];
  const primaryMax = hasPrimary ? trafficScale([pSmooth, sSmooth.length ? sSmooth : pSmooth]) : 1;
  const oSmooth = hasOverlay ? smoothTrafficValues(state.overlayValues) : [];
  const oMax = hasOverlay ? Math.max(10, ...oSmooth) * 1.15 : 1;

  if (hasOverlay) {
    drawGlowSeries(context, oSmooth, oMax, plotRight, padTop, plotH, state.overlayColor, 0.14, 1.8, false);
    const lastY = seriesY(oSmooth.at(-1), oMax, padTop, plotH);
    drawLiveNode(context, plotRight, lastY, state.overlayColor, elapsed, paused, 2.5);
  }

  if (sSmooth.length > 1) {
    drawGlowSeries(context, sSmooth, primaryMax, plotRight, padTop, plotH, state.secondaryColor, 0.15, 2.2, true);
    const lastY = seriesY(sSmooth.at(-1), primaryMax, padTop, plotH);
    drawLiveNode(context, plotRight, lastY, state.secondaryColor, elapsed + 450, paused, 3);
  }

  if (pSmooth.length > 1) {
    drawGlowSeries(context, pSmooth, primaryMax, plotRight, padTop, plotH, state.primaryColor, 0.24, 2.5, true);
    const lastY = seriesY(pSmooth.at(-1), primaryMax, padTop, plotH);
    drawLiveNode(context, plotRight, lastY, state.primaryColor, elapsed, paused, 3.5);
  }

  // Soft radar sweep strictly inside plot window
  if (!paused) {
    const scanPhase = (elapsed % 3600) / 3600;
    const scanX = plotRight * scanPhase;
    const grad = context.createLinearGradient(scanX - 32, 0, scanX, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(1, hexAlpha(state.primaryColor, 0.038));
    context.fillStyle = grad;
    context.fillRect(Math.max(0, scanX - 32), padTop, 32, plotH);
  }

  const arrivalAge = state.lastArrivalAt ? Date.now() - state.lastArrivalAt : 9999;
  const cursorAlpha = arrivalAge < 700 ? 0.52 - (arrivalAge / 700) * 0.32 : 0.2;
  context.strokeStyle = hexAlpha("#ffffff", cursorAlpha);
  context.lineWidth = 1;
  context.setLineDash([2, 4]);
  context.beginPath();
  context.moveTo(plotRight, padTop);
  context.lineTo(plotRight, padTop + plotH);
  context.stroke();
  context.setLineDash([]);

  // Clear top-right scale header strictly above padTop (zero curve collision)
  const scaleText = hasPrimary && hasOverlay
    ? `WAN ${Math.ceil(primaryMax)} ${state.unit} · TPS ${compactScale(oMax)}`
    : hasPrimary
      ? `SCALE ${Math.ceil(primaryMax)} ${state.unit}`
      : `PEAK ${compactScale(oMax)} TPS`;
  context.fillStyle = state.mutedColor;
  context.font = "700 9px ui-monospace, SFMono-Regular, Menlo, monospace";
  context.textAlign = "right";
  context.textBaseline = "top";
  context.fillText(scaleText, width - 10, 7);

  // Clean bottom time ticks strictly below padTop + plotH
  context.fillStyle = state.mutedColor;
  context.globalAlpha = 0.72;
  context.font = "600 8px ui-monospace, SFMono-Regular, Menlo, monospace";
  context.textBaseline = "bottom";
  context.textAlign = "left";
  context.fillText("-60s", 8, height - 3);
  context.textAlign = "center";
  context.fillText("-30s", width * 0.5, height - 3);
  context.textAlign = "right";
  context.fillText("NOW", width - 8, height - 3);

  context.restore();
}

function drawGlowSeries(context, values, max, width, padTop, plotH, color, fillAlpha, lineWidth, fill) {
  if (values.length < 2) return;
  const coords = values.map((value, index) => ({
    x: (index / (values.length - 1)) * width,
    y: seriesY(value, max, padTop, plotH),
  }));

  context.save();
  if (fill) {
    const grad = context.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(0, hexAlpha(color, fillAlpha));
    grad.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = grad;
    context.beginPath();
    traceSmooth(context, coords);
    context.lineTo(coords.at(-1).x, padTop + plotH);
    context.lineTo(0, padTop + plotH);
    context.closePath();
    context.fill();
  }

  context.strokeStyle = hexAlpha(color, 0.26);
  context.lineWidth = lineWidth * 2.6;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  traceSmooth(context, coords);
  context.stroke();

  context.strokeStyle = color;
  context.lineWidth = lineWidth;
  context.beginPath();
  traceSmooth(context, coords);
  context.stroke();
  context.restore();
}

function traceSmooth(context, coords) {
  context.moveTo(coords[0].x, coords[0].y);
  for (let i = 1; i < coords.length - 1; i += 1) {
    const midX = (coords[i].x + coords[i + 1].x) * 0.5;
    const midY = (coords[i].y + coords[i + 1].y) * 0.5;
    context.quadraticCurveTo(coords[i].x, coords[i].y, midX, midY);
  }
  context.lineTo(coords.at(-1).x, coords.at(-1).y);
}

function drawLiveNode(context, x, y, color, elapsed, paused, radius) {
  context.save();
  if (!paused) {
    const pulse = (elapsed % 1400) / 1400;
    context.strokeStyle = color;
    context.globalAlpha = (1 - pulse) * 0.72;
    context.lineWidth = 1.4;
    context.beginPath();
    context.arc(x, y, radius + pulse * (radius * 2), 0, Math.PI * 2);
    context.stroke();
  }
  context.fillStyle = color;
  context.globalAlpha = 1;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function seriesY(value, max, padTop, plotH) {
  const ratio = Math.max(0, Math.min(1, (Number(value) || 0) / Math.max(1, max)));
  return padTop + plotH * (1 - ratio);
}

function compactScale(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(Math.ceil(n));
}

function hexAlpha(hex, alpha) {
  const clean = String(hex || "#38bdf8").replace("#", "");
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}
