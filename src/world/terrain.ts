import type { TileAssetKey } from './assets';
import { SeededPerlin2D } from './noise';

export const CHUNK_SIZE = 16;
export const TILE_WIDTH = 32;
export const TILE_HEIGHT = 16;
export const ELEVATION_STEP = 16;
export const WATER_LEVEL = 0;
export const WATER_DROP_OFFSET = 7;

export type BiomeType = 'desert' | 'grass' | 'snow';

export interface WorldCell {
  x: number;
  y: number;
  zSurface: number;
  biome: BiomeType;
  isWater: boolean;
}

export interface RenderItem {
  x: number;
  y: number;
  z: number;
  asset: TileAssetKey;
  isWater: boolean;
  u: number;
  v: number;
  sortKey: number;
}

/**
 * Step A: 3D grid (x, y, z) -> 2D isometric coordinates (u, v).
 */
export function gridToIso(x: number, y: number, z: number): { u: number; v: number } {
  return {
    u: (x - y) * (TILE_WIDTH / 2),
    v: (x + y) * (TILE_HEIGHT / 2) - z * ELEVATION_STEP,
  };
}

/**
 * Water surface at sea level (z = 0) with +5px vertical drop offset.
 */
export function waterGridToIso(x: number, y: number): { u: number; v: number } {
  return {
    u: (x - y) * (TILE_WIDTH / 2),
    v: (x + y) * (TILE_HEIGHT / 2) + WATER_DROP_OFFSET,
  };
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export class IsometricWorld {
  public readonly seed: string;
  private readonly profileNoise: SeededPerlin2D;
  private readonly detailNoise: SeededPerlin2D;
  private readonly riverNoise: SeededPerlin2D;
  private readonly biomeNoise: SeededPerlin2D;

  private readonly rawCells = new Map<string, { zSurface: number; isRiver: boolean; biome: BiomeType }>();
  private readonly islandSmoothedCells = new Map<string, { zSurface: number; isRiver: boolean; biome: BiomeType }>();
  private readonly cells = new Map<string, WorldCell>();
  private readonly generatedChunks = new Set<string>();

  constructor(seed: string) {
    this.seed = seed;
    this.profileNoise = new SeededPerlin2D(`${seed}::profile`);
    this.detailNoise = new SeededPerlin2D(`${seed}::detail`);
    this.riverNoise = new SeededPerlin2D(`${seed}::river`);
    this.biomeNoise = new SeededPerlin2D(`${seed}::biome`);
  }

  public get loadedCellCount(): number {
    return this.cells.size;
  }

  public get loadedChunkCount(): number {
    return this.generatedChunks.size;
  }

  /**
   * Ensure all 16x16 chunks covering [minX..maxX] x [minY..maxY] are generated and cached.
   */
  public ensureArea(minX: number, maxX: number, minY: number, maxY: number): void {
    const cxMin = Math.floor(minX / CHUNK_SIZE);
    const cxMax = Math.floor(maxX / CHUNK_SIZE);
    const cyMin = Math.floor(minY / CHUNK_SIZE);
    const cyMax = Math.floor(maxY / CHUNK_SIZE);

    for (let cy = cyMin; cy <= cyMax; cy++) {
      for (let cx = cxMin; cx <= cxMax; cx++) {
        this.ensureChunk(cx, cy);
      }
    }
  }

  public ensureChunk(cx: number, cy: number): void {
    const cKey = chunkKey(cx, cy);
    if (this.generatedChunks.has(cKey)) {
      return;
    }

    const startX = cx * CHUNK_SIZE;
    const startY = cy * CHUNK_SIZE;

    for (let dy = 0; dy < CHUNK_SIZE; dy++) {
      const y = startY + dy;
      for (let dx = 0; dx < CHUNK_SIZE; dx++) {
        const x = startX + dx;
        const key = cellKey(x, y);
        if (!this.cells.has(key)) {
          this.cells.set(key, this.generateCell(x, y));
        }
      }
    }

    this.generatedChunks.add(cKey);
  }

  public getCell(x: number, y: number): WorldCell {
    const key = cellKey(x, y);
    const cached = this.cells.get(key);
    if (cached) {
      return cached;
    }
    const cx = Math.floor(x / CHUNK_SIZE);
    const cy = Math.floor(y / CHUNK_SIZE);
    this.ensureChunk(cx, cy);
    return this.cells.get(key)!;
  }

  /**
   * Contrast-stretch fBm smoothly around 0.5 while staying strictly inside [0, 1]
   * so multi-octave averages reliably reach ocean (<0.25), ridge (0.58..0.62),
   * desert (<0.32), and snow (>=0.68) thresholds.
   */
  private stretch01(val: number, gain: number): number {
    const v = 0.5 + (val - 0.5) * gain;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  private getRawCell(x: number, y: number): { zSurface: number; isRiver: boolean; biome: BiomeType } {
    const key = cellKey(x, y);
    const cached = this.rawCells.get(key);
    if (cached) {
      return cached;
    }

    // Step D.1: Base & Detail Elevation
    const nProfile = this.stretch01(this.profileNoise.fbm01(x, y, 2, 0.022), 1.65);

    let zBase: number;
    if (nProfile < 0.25) {
      zBase = -2;
    } else if (nProfile < 0.58) {
      zBase = 1;
    } else if (nProfile < 0.62) {
      zBase = 3; // cliff / ridge step
    } else {
      zBase = 1;
    }

    const nDetail = this.stretch01(this.detailNoise.fbm01(x, y, 3, 0.065), 1.7);
    let deltaZ: number;
    if (nDetail < 0.26) {
      deltaZ = -1;
    } else if (nDetail < 0.58) {
      deltaZ = 0;
    } else if (nDetail < 0.84) {
      deltaZ = 1;
    } else {
      deltaZ = 2;
    }

    let zSurface = zBase + deltaZ;

    // Step D.2: Carved Rivers
    const nRiver = this.stretch01(this.riverNoise.fbm01(x, y, 3, 0.026), 1.45);
    const isRiver = Math.abs(nRiver - 0.5) < 0.035 && zSurface <= 2;
    if (isRiver) {
      zSurface = -1;
    }

    // Step D.3: Biome Selection (lower frequency for broader, cohesive regions; Grass buffers Desert & Snow)
    const nBiome = this.stretch01(this.biomeNoise.fbm01(x, y, 2, 0.0085), 1.75);
    let biome: BiomeType;
    if (nBiome < 0.32) {
      biome = 'desert';
    } else if (nBiome < 0.68) {
      biome = 'grass';
    } else {
      biome = 'snow';
    }

    const raw = { zSurface, isRiver, biome };
    this.rawCells.set(key, raw);
    return raw;
  }

  /**
   * Fix 2: 1-pass orthogonal neighbor smoothing check on non-river cells
   * to remove 1-3 tile micro-islands and tiny isolated puddles.
   */
  private getIslandSmoothedCell(x: number, y: number): { zSurface: number; isRiver: boolean; biome: BiomeType } {
    const key = cellKey(x, y);
    const cached = this.islandSmoothedCells.get(key);
    if (cached) {
      return cached;
    }

    const raw = this.getRawCell(x, y);
    let zSurface = raw.zSurface;

    if (!raw.isRiver) {
      const n = this.getRawCell(x, y - 1);
      const s = this.getRawCell(x, y + 1);
      const e = this.getRawCell(x + 1, y);
      const w = this.getRawCell(x - 1, y);

      const waterCount =
        (n.zSurface < WATER_LEVEL ? 1 : 0) +
        (s.zSurface < WATER_LEVEL ? 1 : 0) +
        (e.zSurface < WATER_LEVEL ? 1 : 0) +
        (w.zSurface < WATER_LEVEL ? 1 : 0);

      const landCount = 4 - waterCount;

      if (zSurface >= WATER_LEVEL && waterCount >= 3) {
        zSurface = -1;
      } else if (zSurface < WATER_LEVEL && landCount >= 3) {
        zSurface = 1;
      }
    }

    const smoothed = { zSurface, isRiver: raw.isRiver, biome: raw.biome };
    this.islandSmoothedCells.set(key, smoothed);
    return smoothed;
  }

  /**
   * Fix 3: Shoreline step smoothing so high cliffs (z >= 2) adjacent to water
   * step down toward z = 1 instead of dropping straight into water as sheer walls.
   */
  private generateCell(x: number, y: number): WorldCell {
    const cell = this.getIslandSmoothedCell(x, y);
    let zSurface = cell.zSurface;

    if (zSurface >= 2) {
      const hasOrthoWater =
        this.getIslandSmoothedCell(x, y - 1).zSurface < WATER_LEVEL ||
        this.getIslandSmoothedCell(x, y + 1).zSurface < WATER_LEVEL ||
        this.getIslandSmoothedCell(x + 1, y).zSurface < WATER_LEVEL ||
        this.getIslandSmoothedCell(x - 1, y).zSurface < WATER_LEVEL;

      if (hasOrthoWater) {
        zSurface = 1;
      } else if (zSurface >= 3) {
        const hasDiagWater =
          this.getIslandSmoothedCell(x - 1, y - 1).zSurface < WATER_LEVEL ||
          this.getIslandSmoothedCell(x + 1, y - 1).zSurface < WATER_LEVEL ||
          this.getIslandSmoothedCell(x - 1, y + 1).zSurface < WATER_LEVEL ||
          this.getIslandSmoothedCell(x + 1, y + 1).zSurface < WATER_LEVEL;

        if (hasDiagWater) {
          zSurface = 2;
        }
      }
    }

    return {
      x,
      y,
      zSurface,
      biome: cell.biome,
      isWater: zSurface < WATER_LEVEL,
    };
  }

  /**
   * Step E: Collect visible column blocks + water tiles with face culling
   * and sort back-to-front using:
   *   sortKey(x, y, z) = (x + y) * 1000 + z * 10 + layerOffset
   */
  public collectVisibleRenderItems(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): RenderItem[] {
    // Ensure cells + immediate front neighbors (+1x, +1y) exist for accurate culling
    this.ensureArea(minX, maxX + 1, minY, maxY + 1);

    const items: RenderItem[] = [];

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const cell = this.getCell(x, y);
        const frontLeft = this.getCell(x, y + 1);
        const frontRight = this.getCell(x + 1, y);

        const zTop = cell.zSurface;
        // A subsurface block at z < zTop is completely enclosed if both
        // front neighbors (+x and +y) reach at least height z.
        const minFrontNeighborZ = Math.min(frontLeft.zSurface, frontRight.zSurface);
        const zStart = Math.min(zTop, minFrontNeighborZ + 1);

        for (let z = zStart; z <= zTop; z++) {
          let solidAsset: TileAssetKey;
          if (cell.isWater) {
            solidAsset = 'underwater';
          } else if (z === zTop) {
            solidAsset = cell.biome;
          } else {
            solidAsset = 'underNormal';
          }
          const { u, v } = gridToIso(x, y, z);
          items.push({
            x,
            y,
            z,
            asset: solidAsset,
            isWater: false,
            u,
            v,
            sortKey: (x + y) * 1000 + z * 10,
          });
        }

        if (cell.isWater) {
          const { u, v } = waterGridToIso(x, y);
          items.push({
            x,
            y,
            z: WATER_LEVEL,
            asset: 'water',
            isWater: true,
            u,
            v,
            sortKey: (x + y) * 1000 + WATER_LEVEL * 10 + 1,
          });
        }
      }
    }

    items.sort((a, b) => a.sortKey - b.sortKey);
    return items;
  }
}
