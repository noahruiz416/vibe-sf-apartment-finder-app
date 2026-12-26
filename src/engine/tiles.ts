/**
 * Map tiles for the phone. OpenStreetMap asks apps to identify themselves, which a web view
 * cannot do, so tiles go through the native HTTP client.
 */
import { CapacitorHttp } from "@capacitor/core";
import L from "leaflet";

const cache = new Map<string, Promise<string>>();
const MAX_CACHED = 400;

async function load(url: string): Promise<string> {
  const reply = await CapacitorHttp.get({
    url,
    headers: { "User-Agent": "VibeApartmentFinder/0.1 (iOS)" },
    responseType: "blob",
    connectTimeout: 20_000,
    readTimeout: 20_000,
  });
  if (reply.status !== 200) throw new Error(`tile answered HTTP ${reply.status}`);
  return `data:image/png;base64,${reply.data}`;
}

export const NativeTiles = L.TileLayer.extend({
  createTile(coords: L.Coords, done: L.DoneCallback) {
    const image = document.createElement("img");
    image.alt = "";
    const url = (this as unknown as L.TileLayer).getTileUrl(coords);
    let tile = cache.get(url);
    if (!tile) {
      tile = load(url);
      cache.set(url, tile);
      tile.catch(() => cache.delete(url));
      if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    }
    tile.then(
      (data) => {
        image.src = data;
        done(undefined, image);
      },
      (error) => done(error, image),
    );
    return image;
  },
}) as unknown as new (url: string, options?: L.TileLayerOptions) => L.TileLayer;
