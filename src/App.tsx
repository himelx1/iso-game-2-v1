import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, LocateFixed, Minus, Plus, RefreshCw } from 'lucide-react';
import {
  IsometricWorldCanvas,
  type CameraViewInfo,
  type CanvasControlsRef,
} from './components/IsometricWorldCanvas';
import { loadAllTileAssets, type LoadedTileAssets } from './world/assets';
import { IsometricWorld } from './world/terrain';

function randomSeedString(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export default function App() {
  const [assets, setAssets] = useState<LoadedTileAssets | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [activeSeed, setActiveSeed] = useState<string>(() => '482910');
  const [seedInput, setSeedInput] = useState<string>(() => '482910');
  const [cameraInfo, setCameraInfo] = useState<CameraViewInfo>({
    gridX: 0,
    gridY: 0,
    zoom: 2,
  });

  const controlsRef = useRef<CanvasControlsRef | null>(null);
  const seedInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);

    loadAllTileAssets()
      .then((loaded) => {
        if (!cancelled) {
          setAssets(loaded);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load tile textures.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const world = useMemo(() => new IsometricWorld(activeSeed), [activeSeed]);

  const handleCameraChange = useCallback((info: CameraViewInfo) => {
    setCameraInfo(info);
  }, []);

  const handleApplySeed = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = seedInput.trim();
    const nextSeed = trimmed.length > 0 ? trimmed : randomSeedString();
    setSeedInput(nextSeed);
    setActiveSeed(nextSeed);
    controlsRef.current?.centerOrigin();
    seedInputRef.current?.blur();
  };

  const handleRegenerate = () => {
    const nextSeed = randomSeedString();
    setSeedInput(nextSeed);
    setActiveSeed(nextSeed);
    controlsRef.current?.centerOrigin();
    seedInputRef.current?.blur();
  };

  const isSeedDirty = seedInput.trim() !== activeSeed && seedInput.trim().length > 0;

  return (
    <main className="relative w-full h-[100dvh] overflow-hidden bg-[#0d131a] text-slate-100">
      {/* Full-screen Isometric World Canvas */}
      {assets && (
        <IsometricWorldCanvas
          world={world}
          assets={assets}
          controlsRef={controlsRef}
          onCameraChange={handleCameraChange}
        />
      )}

      {/* Asset Loading State */}
      {!assets && !loadError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <p className="text-sm font-medium text-slate-200">Loading pixel world textures...</p>
        </div>
      )}

      {/* Asset Load Error State */}
      {loadError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="max-w-xs text-sm text-slate-300">{loadError}</p>
          <button
            type="button"
            onClick={() => setReloadToken((n) => n + 1)}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-sm font-semibold active:scale-95 transition-transform"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top Edge Compact Bar (stays within top edge, non-blocking) */}
      <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 px-3 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/75 px-3 py-1 backdrop-blur-md">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="truncate text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
              Isometric World
            </h1>
            <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap">
              {cameraInfo.gridX}, {cameraInfo.gridY}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {cameraInfo.zoom}x
            </span>
          </div>

          <button
            type="button"
            onClick={() => controlsRef.current?.centerOrigin()}
            aria-label="Center camera on origin"
            title="Center on origin (0, 0)"
            className="pointer-events-auto flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white active:scale-95 transition-colors"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Bottom Thumb-Zone Controls */}
      <footer className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
          {/* Seed Input & Regenerate Dock */}
          <form
            onSubmit={handleApplySeed}
            className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 rounded-2xl border border-white/10 bg-slate-950/80 p-1 backdrop-blur-md sm:max-w-sm"
          >
            <label htmlFor="world-seed" className="sr-only">
              World seed
            </label>
            <input
              id="world-seed"
              ref={seedInputRef}
              type="text"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              enterKeyHint="go"
              placeholder="Seed"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-900/90 px-3 text-sm text-slate-100 font-mono-tabular placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />

            {isSeedDirty && (
              <button
                type="submit"
                aria-label="Apply seed"
                title="Apply seed"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-sky-500 text-slate-950 active:scale-95 transition-transform"
              >
                <Check className="h-4 w-4 stroke-[2.5]" />
              </button>
            )}

            <button
              type="button"
              onClick={handleRegenerate}
              className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 active:scale-95 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Regenerate</span>
            </button>
          </form>

          {/* Thumb Zoom Controls */}
          <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-2xl border border-white/10 bg-slate-950/80 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => controlsRef.current?.zoomOut()}
              disabled={cameraInfo.zoom <= 0.5}
              aria-label="Zoom out"
              title="Zoom out"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-200 hover:bg-white/10 active:scale-95 disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => controlsRef.current?.zoomIn()}
              disabled={cameraInfo.zoom >= 3}
              aria-label="Zoom in"
              title="Zoom in"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-200 hover:bg-white/10 active:scale-95 disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>
    </main>
  );
}
