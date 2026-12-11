export type TileAssetKey =
  | 'grass'
  | 'desert'
  | 'snow'
  | 'underNormal'
  | 'underwater'
  | 'water';

export const ASSET_URLS: Record<TileAssetKey, string> = {
  grass: 'https://raw.githubusercontent.com/mh1703876-creator/Assets/main/game1/normalgress-biome-tile.png',
  desert: 'https://raw.githubusercontent.com/mh1703876-creator/Assets/main/game1/desert-biome-tile.png',
  snow: 'https://raw.githubusercontent.com/mh1703876-creator/Assets/main/game1/snow-biome-tile.png',
  underNormal: 'https://raw.githubusercontent.com/mh1703876-creator/Assets/main/game1/undernoramltile-all-biome-tile.png',
  underwater: 'https://raw.githubusercontent.com/mh1703876-creator/Assets/main/iso/underwater-tile.png',
  water: 'https://raw.githubusercontent.com/mh1703876-creator/Assets/main/watertile.png',
};

export type LoadedTileAssets = Record<TileAssetKey, HTMLImageElement>;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load tile texture: ${url}`));
    img.src = url;
  });
}

export async function loadAllTileAssets(): Promise<LoadedTileAssets> {
  const keys = Object.keys(ASSET_URLS) as TileAssetKey[];
  const entries = await Promise.all(
    keys.map(async (key) => {
      const img = await loadImage(ASSET_URLS[key]);
      return [key, img] as const;
    })
  );
  return Object.fromEntries(entries) as LoadedTileAssets;
}
