function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// 8 unit-length 2D gradient directions
const INV_SQRT2 = Math.SQRT1_2;
const GRADS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [INV_SQRT2, INV_SQRT2],
  [-INV_SQRT2, INV_SQRT2],
  [INV_SQRT2, -INV_SQRT2],
  [-INV_SQRT2, -INV_SQRT2],
];

export class SeededPerlin2D {
  private readonly perm: Uint8Array;

  constructor(seed: string) {
    const rng = mulberry32(hashString(seed));
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      p[i] = i;
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  /**
   * Single-octave 2D Perlin noise normalized into [0, 1].
   */
  public noise01(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const X = xi & 255;
    const Y = yi & 255;

    const xf = x - xi;
    const yf = y - yi;

    const u = fade(xf);
    const v = fade(yf);

    const aa = this.perm[this.perm[X] + Y];
    const ab = this.perm[this.perm[X] + Y + 1];
    const ba = this.perm[this.perm[X + 1] + Y];
    const bb = this.perm[this.perm[X + 1] + Y + 1];

    const gAA = GRADS[aa & 7];
    const gBA = GRADS[ba & 7];
    const gAB = GRADS[ab & 7];
    const gBB = GRADS[bb & 7];

    const dAA = gAA[0] * xf + gAA[1] * yf;
    const dBA = gBA[0] * (xf - 1) + gBA[1] * yf;
    const dAB = gAB[0] * xf + gAB[1] * (yf - 1);
    const dBB = gBB[0] * (xf - 1) + gBB[1] * (yf - 1);

    const x1 = lerp(dAA, dBA, u);
    const x2 = lerp(dAB, dBB, u);
    const raw = lerp(x1, x2, v);

    // With unit gradients, theoretical range is [-sqrt(2)/2, +sqrt(2)/2].
    // Scale to [0, 1] with mild contrast expansion so fBm spans [0, 1] well.
    return clamp01(raw * Math.SQRT2 * 0.5 + 0.5);
  }

  /**
   * Multi-octave fractional Brownian motion (fBm) returning values in [0, 1].
   * frequency *= 2.0, amplitude *= 0.5 per octave, normalized by total amplitude.
   */
  public fbm01(x: number, y: number, octaves: number, baseFrequency: number): number {
    let frequency = baseFrequency;
    let amplitude = 1.0;
    let sum = 0;
    let totalAmplitude = 0;

    for (let i = 0; i < octaves; i++) {
      sum += this.noise01(x * frequency, y * frequency) * amplitude;
      totalAmplitude += amplitude;
      frequency *= 2.0;
      amplitude *= 0.5;
    }

    return totalAmplitude > 0 ? clamp01(sum / totalAmplitude) : 0.5;
  }
}
