import React, { useEffect, useRef } from 'react';
import type { LoadedTileAssets } from '../world/assets';
import {
  IsometricWorld,
  TILE_WIDTH,
} from '../world/terrain';

export const ZOOM_PRESETS = [0.5, 1, 2, 3] as const;
export type ZoomPreset = (typeof ZOOM_PRESETS)[number];

export interface CameraViewInfo {
  gridX: number;
  gridY: number;
  zoom: ZoomPreset;
}

export interface CanvasControlsRef {
  zoomIn: () => void;
  zoomOut: () => void;
  centerOrigin: () => void;
}

interface IsometricWorldCanvasProps {
  world: IsometricWorld;
  assets: LoadedTileAssets;
  controlsRef: React.MutableRefObject<CanvasControlsRef | null>;
  onCameraChange: (info: CameraViewInfo) => void;
}

function snapToZoomPreset(rawZoom: number): ZoomPreset {
  if (rawZoom < Math.SQRT1_2) return 0.5; // < ~0.707
  if (rawZoom < Math.SQRT2) return 1; // < ~1.414
  if (rawZoom < Math.sqrt(6)) return 2; // < ~2.449
  return 3;
}

export const IsometricWorldCanvas: React.FC<IsometricWorldCanvasProps> = ({
  world,
  assets,
  controlsRef,
  onCameraChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<{ u: number; v: number; zoom: ZoomPreset }>({
    u: 0,
    v: 0,
    zoom: 2,
  });
  const sizeRef = useRef({
    cssWidth: 0,
    cssHeight: 0,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  });

  const dirtyRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const lastReportedRef = useRef<{ gridX: number; gridY: number; zoom: ZoomPreset | 0 }>({
    gridX: NaN,
    gridY: NaN,
    zoom: 0,
  });

  // Active pointer tracking for 1-finger pan and 2-finger pinch-to-zoom
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    baseDist: number;
    baseZoom: ZoomPreset;
    prevMidX: number;
    prevMidY: number;
  } | null>(null);

  const reportCamera = () => {
    const { u, v, zoom } = cameraRef.current;
    const gridX = Math.round((u / 16 + v / 8) / 2);
    const gridY = Math.round((v / 8 - u / 16) / 2);

    const prev = lastReportedRef.current;
    if (prev.gridX !== gridX || prev.gridY !== gridY || prev.zoom !== zoom) {
      lastReportedRef.current = { gridX, gridY, zoom };
      onCameraChange({ gridX, gridY, zoom });
    }
  };

  // Expose imperative zoom & center actions for thumb buttons
  useEffect(() => {
    controlsRef.current = {
      zoomIn: () => {
        const idx = ZOOM_PRESETS.indexOf(cameraRef.current.zoom);
        if (idx < ZOOM_PRESETS.length - 1) {
          cameraRef.current.zoom = ZOOM_PRESETS[idx + 1];
          dirtyRef.current = true;
          reportCamera();
        }
      },
      zoomOut: () => {
        const idx = ZOOM_PRESETS.indexOf(cameraRef.current.zoom);
        if (idx > 0) {
          cameraRef.current.zoom = ZOOM_PRESETS[idx - 1];
          dirtyRef.current = true;
          reportCamera();
        }
      },
      centerOrigin: () => {
        cameraRef.current.u = 0;
        cameraRef.current.v = 0;
        dirtyRef.current = true;
        reportCamera();
      },
    };
  }, [controlsRef]);

  // Mark canvas dirty when world seed changes
  useEffect(() => {
    dirtyRef.current = true;
    reportCamera();
  }, [world]);

  // ResizeObserver & High-DPI backing store management
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const updateSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const cssWidth = Math.max(1, rect.width);
      const cssHeight = Math.max(1, rect.height);
      const pixelW = Math.max(1, Math.round(cssWidth * dpr));
      const pixelH = Math.max(1, Math.round(cssHeight * dpr));

      if (
        canvas.width !== pixelW ||
        canvas.height !== pixelH ||
        sizeRef.current.dpr !== dpr
      ) {
        canvas.width = pixelW;
        canvas.height = pixelH;
        if (waterCanvasRef.current) {
          waterCanvasRef.current.width = pixelW;
          waterCanvasRef.current.height = pixelH;
        }
        sizeRef.current = { cssWidth, cssHeight, dpr };
        dirtyRef.current = true;
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(canvas);
    window.addEventListener('resize', updateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // Main render loop (draws only when dirty to save mobile battery)
  useEffect(() => {
    let active = true;

    const renderFrame = () => {
      if (!active) return;

      if (dirtyRef.current) {
        dirtyRef.current = false;
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            if (!waterCanvasRef.current) {
              waterCanvasRef.current = document.createElement('canvas');
              waterCanvasRef.current.width = canvas.width;
              waterCanvasRef.current.height = canvas.height;
            }
            const waterCanvas = waterCanvasRef.current;
            if (waterCanvas.width !== canvas.width || waterCanvas.height !== canvas.height) {
              waterCanvas.width = canvas.width;
              waterCanvas.height = canvas.height;
            }
            const waterCtx = waterCanvas.getContext('2d');

            const { cssWidth, cssHeight, dpr } = sizeRef.current;
            const { u: camU, v: camV, zoom } = cameraRef.current;
            const totalScale = zoom * dpr;

            ctx.imageSmoothingEnabled = false;
            ctx.globalAlpha = 1.0;
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            if (waterCtx) {
              waterCtx.imageSmoothingEnabled = false;
              waterCtx.globalCompositeOperation = 'source-over';
              waterCtx.globalAlpha = 1.0;
              waterCtx.clearRect(0, 0, waterCanvas.width, waterCanvas.height);
            }

            const halfW = cssWidth / (2 * zoom);
            const halfH = cssHeight / (2 * zoom);

            const uMin = camU - halfW;
            const uMax = camU + halfW;
            const vMin = camV - halfH;
            const vMax = camV + halfH;

            // Generous padding in world units so tall cliffs and deep ocean columns near edges render cleanly
            const uPadMin = uMin - 64;
            const uPadMax = uMax + 64;
            const vPadMin = vMin - 96;
            const vPadMax = vMax + 128;

            const c1x = (uPadMin / 16 + vPadMin / 8) * 0.5;
            const c2x = (uPadMax / 16 + vPadMin / 8) * 0.5;
            const c3x = (uPadMin / 16 + vPadMax / 8) * 0.5;
            const c4x = (uPadMax / 16 + vPadMax / 8) * 0.5;

            const c1y = (vPadMin / 8 - uPadMin / 16) * 0.5;
            const c2y = (vPadMin / 8 - uPadMax / 16) * 0.5;
            const c3y = (vPadMax / 8 - uPadMin / 16) * 0.5;
            const c4y = (vPadMax / 8 - uPadMax / 16) * 0.5;

            const minX = Math.floor(Math.min(c1x, c2x, c3x, c4x)) - 1;
            const maxX = Math.ceil(Math.max(c1x, c2x, c3x, c4x)) + 1;
            const minY = Math.floor(Math.min(c1y, c2y, c3y, c4y)) - 1;
            const maxY = Math.ceil(Math.max(c1y, c2y, c3y, c4y)) + 1;

            const items = world.collectVisibleRenderItems(minX, maxX, minY, maxY);

            // Snap pan offset once in integer device pixels so adjacent tiles never jitter or leave seams
            const panPxX = Math.round(camU * totalScale);
            const panPxY = Math.round(camV * totalScale);
            const originPxX = Math.round(canvas.width * 0.5) - panPxX;
            const originPxY = Math.round(canvas.height * 0.5) - panPxY;
            const halfTileW = TILE_WIDTH * 0.5;

            for (let i = 0; i < items.length; i++) {
              const item = items[i];
              const img = assets[item.asset];
              const spriteH = img.naturalHeight || (item.isWater ? 16 : 32);

              if (
                item.u + halfTileW < uMin ||
                item.u - halfTileW > uMax ||
                item.v + spriteH < vMin ||
                item.v > vMax
              ) {
                continue;
              }

              const x0 = originPxX + Math.round((item.u - halfTileW) * totalScale);
              const y0 = originPxY + Math.round(item.v * totalScale);
              const x1 = originPxX + Math.round((item.u + halfTileW) * totalScale);
              const y1 = originPxY + Math.round((item.v + spriteH) * totalScale);
              const w = x1 - x0;
              const h = y1 - y0;

              if (item.isWater) {
                if (waterCtx) {
                  waterCtx.globalCompositeOperation = 'source-over';
                  waterCtx.drawImage(img, x0, y0, w, h);
                } else {
                  ctx.globalAlpha = 0.6;
                  ctx.drawImage(img, x0, y0, w, h);
                  ctx.globalAlpha = 1.0;
                }
              } else {
                ctx.drawImage(img, x0, y0, w, h);
                // Erase water pixels behind solid blocks at or above sea level to preserve isometric occlusion
                if (waterCtx && item.z >= 0) {
                  waterCtx.globalCompositeOperation = 'destination-out';
                  waterCtx.drawImage(img, x0, y0, w, h);
                }
              }
            }

            if (waterCtx) {
              waterCtx.globalCompositeOperation = 'source-over';
              ctx.globalAlpha = 0.6;
              ctx.drawImage(waterCanvas, 0, 0);
              ctx.globalAlpha = 1.0;
            }
          }
        }
      }

      rafRef.current = requestAnimationFrame(renderFrame);
    };

    rafRef.current = requestAnimationFrame(renderFrame);
    return () => {
      active = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [world, assets]);

  // Pointer & touch gesture handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      pinchRef.current = {
        baseDist: Math.hypot(dx, dy) || 1,
        baseZoom: cameraRef.current.zoom,
        prevMidX: (pts[0].x + pts[1].x) * 0.5,
        prevMidY: (pts[0].y + pts[1].y) * 0.5,
      };
    } else {
      pinchRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;

    const curX = e.clientX;
    const curY = e.clientY;

    if (pointersRef.current.size === 1) {
      const dx = curX - prev.x;
      const dy = curY - prev.y;
      pointersRef.current.set(e.pointerId, { x: curX, y: curY });

      cameraRef.current.u -= dx / cameraRef.current.zoom;
      cameraRef.current.v -= dy / cameraRef.current.zoom;
      dirtyRef.current = true;
      reportCamera();
      return;
    }

    pointersRef.current.set(e.pointerId, { x: curX, y: curY });

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;

      const { baseDist, baseZoom, prevMidX, prevMidY } = pinchRef.current;
      const oldZoom = cameraRef.current.zoom;
      const newZoom = snapToZoomPreset(baseZoom * (dist / baseDist));

      const { cssWidth, cssHeight } = sizeRef.current;
      const halfCssW = cssWidth * 0.5;
      const halfCssH = cssHeight * 0.5;

      // Anchor preset zoom transitions at pinch midpoint while panning cleanly
      const worldU = cameraRef.current.u + (prevMidX - halfCssW) / oldZoom;
      const worldV = cameraRef.current.v + (prevMidY - halfCssH) / oldZoom;

      cameraRef.current.zoom = newZoom;
      cameraRef.current.u = worldU - (midX - halfCssW) / newZoom;
      cameraRef.current.v = worldV - (midY - halfCssH) / newZoom;

      pinchRef.current.prevMidX = midX;
      pinchRef.current.prevMidY = midY;
      dirtyRef.current = true;
      reportCamera();
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    const oldZoom = cameraRef.current.zoom;
    const idx = ZOOM_PRESETS.indexOf(oldZoom);
    const nextIdx =
      e.deltaY < 0
        ? Math.min(ZOOM_PRESETS.length - 1, idx + 1)
        : Math.max(0, idx - 1);
    const newZoom = ZOOM_PRESETS[nextIdx];
    if (newZoom === oldZoom) return;

    const halfCssW = sizeRef.current.cssWidth * 0.5;
    const halfCssH = sizeRef.current.cssHeight * 0.5;

    const worldU = cameraRef.current.u + (cursorX - halfCssW) / oldZoom;
    const worldV = cameraRef.current.v + (cursorY - halfCssH) / oldZoom;

    cameraRef.current.zoom = newZoom;
    cameraRef.current.u = worldU - (cursorX - halfCssW) / newZoom;
    cameraRef.current.v = worldV - (cursorY - halfCssH) / newZoom;

    dirtyRef.current = true;
    reportCamera();
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onWheel={handleWheel}
      className="block w-full h-full touch-none pixelated cursor-grab active:cursor-grabbing"
      aria-label="Isometric pixel-art world map"
    />
  );
};
