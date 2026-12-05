import { useEffect, useRef } from "react";
import { downsampleOscilloscopeSeries, smoothTrafficValues, trafficScale } from "./traffic-chart.mjs";

export { downsampleOscilloscopeSeries };

const HEX_RGB_CACHE = new Map();

export function OscilloscopeCanvas({
  primaryValues = [],
  secondaryValues = [],
  overlayValues = [],
  primaryColor = "#38bdf8",
  secondaryColor = "#b264eb",
  overlayColor = "#38d891",
  gridColor = "rgba(42, 64, 82, 0.34)",
  bgColor = "#060a0f",
  mutedColor = "#95a8ba",
  textColor = "#eef3f8",
  unit = "Mbps",
  emptyLabel = "Waiting for live telemetry",
  lastArrivalAt = 0,
  paused = false,
  reduceMotion = false,
  className = "",
}) {
  const canvasRef = useRef(null);
  const stateRef = useRef({});
  const startedAtRef = useRef(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const repaintNowRef = useRef(null);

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
    textColor,
    unit,
    emptyLabel,
    lastArrivalAt,
    paused,
    reduceMotion,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    const context = canvas.getContext("2d");
    if (!context) return undefined;

    if (startedAtRef.current === null) {
      startedAtRef.current = performance.now();
    }
    const startedAt = startedAtRef.current;

    const repaintOnce = (now = performance.now()) => {
      const { width, height } = sizeRef.current;
      if (width <= 1 || height <= 1) return;
      drawOscilloscope(context, width, height, now - startedAt, stateRef.current, stateRef.current.paused);
    };
    repaintNowRef.current = repaintOnce;

    const resize = (repaint = false) => {
      const bounds = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const nextCssW = Math.max(1, Math.round(bounds.width));
      const nextCssH = Math.max(1, Math.round(bounds.height));
      const nextBufW = Math.max(1, Math.round(nextCssW * dpr));
      const nextBufH = Math.max(1, Math.round(nextCssH * dpr));
      const prev = sizeRef.current;
      const changed = canvas.width !== nextBufW || canvas.height !== nextBufH || prev.width !== nextCssW || prev.height !== nextCssH;
      if (!changed) return;
      sizeRef.current = { width: nextCssW, height: nextCssH };
      canvas.width = nextBufW;
      canvas.height = nextBufH;
      context.setTransform(nextBufW / nextCssW, 0, 0, nextBufH / nextCssH, 0, 0);
      if (repaint) repaintOnce();
    };
    resize(true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => resize(true)) : null;
    observer?.observe(host);

    return () => {
      repaintNowRef.current = null;
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (paused) {
      repaintNowRef.current?.();
      return undefined;
    }
    let frameId = null;
    let lastPaintAt = -Infinity;
    const paint = (timestamp) => {
      const budget = reduceMotion ? 110 : 34;
      if (timestamp - lastPaintAt >= budget || lastPaintAt === -Infinity) {
        lastPaintAt = timestamp;
        repaintNowRef.current?.(timestamp);
      }
      frameId = requestAnimationFrame(paint);
    };
    frameId = requestAnimationFrame(paint);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [paused, reduceMotion]);

  useEffect(() => {
    if (paused) repaintNowRef.current?.();
  }, [
    paused,
    primaryValues,
    secondaryValues,
    overlayValues,
    primaryColor,
    secondaryColor,
    overlayColor,
    gridColor,
    bgColor,
    mutedColor,
    textColor,
  ]);

  return (
    <div className={`oscilloscope-wrap ${className}`}>
      <canvas ref={canvasRef} className="oscilloscope-canvas" aria-hidden="true" />
    </div>
  );
}

function drawOscilloscope(context, width, height, elapsed, state, paused) {
  if (width <= 1 || height <= 1) return;
  context.save();
  context.fillStyle = state.bgColor;
  context.fillRect(0, 0, width, height);

  const padTop = 22;
  const padBottom = 16;
  const plotRight = width - 6;
  const plotH = Math.max(24, height - padTop - padBottom);

  // Half-pixel aligned hairline grid + center reticle subdivisions
  context.strokeStyle = state.gridColor;
  context.lineWidth = 1;
  context.setLineDash([2, 4]);
  for (let row = 0; row <= 3; row += 1) {
    const y = Math.round(padTop + (plotH / 3) * row) + 0.5;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(plotRight, y);
    context.stroke();
  }
  for (let col = 1; col <= 4; col += 1) {
    const x = Math.round((plotRight / 5) * col) + 0.5;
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
    context.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(state.emptyLabel, width * 0.5, height * 0.5);
    context.restore();
    return;
  }

  const maxVertices = Math.max(48, Math.min(115, Math.floor(plotRight / 5)));
  const prepare = (raw) => {
    const dense = raw.length > maxVertices;
    const sampled = downsampleOscilloscopeSeries(raw, maxVertices);
    return dense ? sampled : smoothTrafficValues(sampled);
  };

  const pSeries = hasPrimary ? prepare(state.primaryValues) : [];
  const sSeries = state.secondaryValues.length > 1 ? prepare(state.secondaryValues) : [];
  const primaryMax = hasPrimary ? trafficScale([pSeries, sSeries.length ? sSeries : pSeries]) : 1;
  const oSeries = hasOverlay ? prepare(state.overlayValues) : [];
  const oMax = hasOverlay ? Math.max(10, ...oSeries) * 1.15 : 1;

  const arrivalAge = state.lastArrivalAt ? Date.now() - state.lastArrivalAt : 9999;
  const arrivalBoost = arrivalAge >= 0 && arrivalAge < 520 ? (1 - arrivalAge / 520) : 0;

  if (hasOverlay) {
    drawCrispSeries(context, oSeries, oMax, plotRight, padTop, plotH, state.overlayColor, 0.04, 1.65, true, arrivalBoost);
    drawBurstTicks(context, oSeries, plotRight, padTop, state.overlayColor);
    const lastY = seriesY(oSeries.at(-1), oMax, padTop, plotH);
    drawLiveNode(context, plotRight, lastY, state.overlayColor, elapsed, paused, 2.6 + arrivalBoost * 0.8);
  }

  if (sSeries.length > 1) {
    drawCrispSeries(context, sSeries, primaryMax, plotRight, padTop, plotH, state.secondaryColor, 0.07, 1.7, true, arrivalBoost * 0.5);
    const lastY = seriesY(sSeries.at(-1), primaryMax, padTop, plotH);
    drawLiveNode(context, plotRight, lastY, state.secondaryColor, elapsed + 450, paused, 2.8);
  }

  if (pSeries.length > 1) {
    drawCrispSeries(context, pSeries, primaryMax, plotRight, padTop, plotH, state.primaryColor, 0.14, 2.05, true, arrivalBoost);
    if (!hasOverlay) drawBurstTicks(context, pSeries, plotRight, padTop, state.primaryColor);
    const lastY = seriesY(pSeries.at(-1), primaryMax, padTop, plotH);
    drawLiveNode(context, plotRight, lastY, state.primaryColor, elapsed, paused, 3.2 + arrivalBoost);
  }

  // Phosphor persistence sweep beam strictly inside plot window
  if (!paused) {
    const scanPhase = (elapsed % 3400) / 3400;
    const scanX = plotRight * scanPhase;
    const sweepW = Math.min(54, plotRight * 0.16);
    const grad = context.createLinearGradient(scanX - sweepW, 0, scanX, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.82, hexAlpha(state.primaryColor, 0.038));
    grad.addColorStop(1, hexAlpha(state.primaryColor, 0.095));
    context.fillStyle = grad;
    context.fillRect(Math.max(0, scanX - sweepW), padTop, sweepW, plotH);

    context.fillStyle = hexAlpha(state.primaryColor, 0.22);
    context.fillRect(Math.round(scanX), padTop, 1, plotH);
  }

  const cursorAlpha = arrivalBoost > 0 ? 0.26 + arrivalBoost * 0.42 : 0.24;
  context.strokeStyle = hexAlpha("#ffffff", cursorAlpha);
  context.lineWidth = 1;
  context.setLineDash([2, 4]);
  const cursorX = Math.round(plotRight) - 0.5;
  context.beginPath();
  context.moveTo(cursorX, padTop);
  context.lineTo(cursorX, padTop + plotH);
  context.stroke();
  context.setLineDash([]);

  const scaleText = hasPrimary && hasOverlay
    ? `PEAK ${Math.ceil(primaryMax)} ${state.unit} · ${compactScale(oMax)} TPS`
    : hasPrimary
      ? `PEAK ${Math.ceil(primaryMax)} ${state.unit}`
      : `PEAK ${compactScale(oMax)} TPS`;
  context.fillStyle = hexAlpha(state.textColor, 0.88);
  context.font = "700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  context.textAlign = "right";
  context.textBaseline = "top";
  context.fillText(scaleText, width - 8, 5);

  context.fillStyle = state.mutedColor;
  context.globalAlpha = 0.9;
  context.font = "700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  context.textBaseline = "bottom";
  context.textAlign = "left";
  context.fillText("-60s", 6, height - 3);
  context.textAlign = "center";
  context.fillText("-30s", width * 0.5, height - 3);
  context.textAlign = "right";
  context.fillText("NOW", width - 6, height - 3);

  context.restore();
}

function drawBurstTicks(context, series, plotRight, padTop, color) {
  if (series.length < 6) return;
  const mean = series.reduce((sum, v) => sum + (Number(v) || 0), 0) / series.length;
  const threshold = Math.max(12, mean * 1.85);
  context.save();
  context.fillStyle = color;
  context.globalAlpha = 0.68;
  for (let i = 2; i < series.length - 1; i += 1) {
    const val = Number(series[i]) || 0;
    if (val >= threshold && val >= (Number(series[i - 1]) || 0) && val >= (Number(series[i + 1]) || 0)) {
      const x = Math.round((i / (series.length - 1)) * plotRight);
      context.fillRect(x - 1, padTop - 4, 2, 4);
    }
  }
  context.restore();
}

function drawCrispSeries(context, values, max, width, padTop, plotH, color, fillAlpha, lineWidth, fill, arrivalBoost = 0) {
  if (values.length < 2) return;
  const coords = values.map((value, index) => ({
    x: (index / (values.length - 1)) * width,
    y: seriesY(value, max, padTop, plotH),
  }));

  context.save();
  if (fill && fillAlpha > 0) {
    const grad = context.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(0, hexAlpha(color, fillAlpha + arrivalBoost * 0.05));
    grad.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = grad;
    context.beginPath();
    traceSmooth(context, coords);
    context.lineTo(coords.at(-1).x, padTop + plotH);
    context.lineTo(0, padTop + plotH);
    context.closePath();
    context.fill();
  }

  // Phosphor outer bloom + sharp core trace
  context.strokeStyle = hexAlpha(color, 0.14 + arrivalBoost * 0.12);
  context.lineWidth = lineWidth + 2.1;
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
    context.globalAlpha = (1 - pulse) * 0.65;
    context.lineWidth = 1.25;
    context.beginPath();
    context.arc(x, y, radius + pulse * (radius * 1.8), 0, Math.PI * 2);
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
  const key = String(hex || "#38bdf8");
  let rgb = HEX_RGB_CACHE.get(key);
  if (!rgb) {
    const clean = key.replace("#", "");
    rgb = clean.length === 6
      ? `${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}`
      : "56, 189, 248";
    if (HEX_RGB_CACHE.size > 128) HEX_RGB_CACHE.clear();
    HEX_RGB_CACHE.set(key, rgb);
  }
  return `rgba(${rgb}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}
