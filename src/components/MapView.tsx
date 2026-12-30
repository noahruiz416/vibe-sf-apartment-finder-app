import { Capacitor } from "@capacitor/core";
import L from "leaflet";
import { useEffect, useRef } from "react";
import type { CrimeMap } from "../engine/crime";
import type { Listing, Place, Point } from "../engine/model";
import { NativeTiles } from "../engine/tiles";
import { shortPrice } from "../shared/format";

interface Props {
  listings: Listing[];
  selected: string | null;
  places: Place[];
  picking: boolean;
  /** Colors the city by police reports, or null for a plain map. */
  crime: CrimeMap | null;
  /** Null when the empty map is tapped. */
  onSelect: (id: string | null) => void;
  onPick: (point: Point) => void;
}

const LABEL_ZOOM = 15; // below this, prices would overlap, so draw dots
const color = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** One hue from light to dark, so that it reads the same without color vision. `--crime` in the styles is the same scale. */
const REDS = [[255, 226, 218], [246, 164, 146], [222, 84, 64], [148, 16, 22]];

/** One pixel for each square of the grid. The browser smooths them when it stretches the picture over the city. */
function paint({ rows, cols, levels }: CrimeMap): string {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [cols, rows];
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(cols, rows);
  levels.forEach((level, i) => {
    if (level < 0) return;
    const at = (Math.min(level, 100) / 100) * (REDS.length - 1);
    const from = Math.min(Math.floor(at), REDS.length - 2);
    const pixel = ((rows - 1 - Math.floor(i / cols)) * cols + (i % cols)) * 4; // pictures start at the top
    REDS[from].forEach((value, c) => { image.data[pixel + c] = value + (REDS[from + 1][c] - value) * (at - from); });
    image.data[pixel + 3] = 255 * (0.1 + 0.6 * (level / 100)); // streets stay readable, and quiet areas stay plain
  });
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export function MapView({ listings, selected, places, picking, crime, onSelect, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const pin = useRef<L.LayerGroup>(null);
  // Leaflet handlers outlive renders, so they read the latest props from here.
  const latest = useRef({ listings, selected, picking, crime, onSelect, onPick });
  latest.current = { listings, selected, picking, crime, onSelect, onPick };

  const draw = () => {
    const m = map.current!;
    const group = layer.current!.clearLayers();
    const { listings, selected } = latest.current;
    const labels = m.getZoom() >= LABEL_ZOOM;
    const bounds = m.getBounds().pad(0.2);
    for (const l of listings) {
      if (l.lat === null || l.lng === null) continue;
      const active = l.id === selected;
      if (!bounds.contains([l.lat, l.lng]) && !active) continue;
      const marker =
        labels || active
          ? L.marker([l.lat, l.lng], {
              icon: L.divIcon({
                className: `pill${active ? " active" : ""}${l.status === "saved" ? " saved" : ""}`,
                html: shortPrice(l),
                iconSize: [52, 28],
              }),
              alt: `${l.title}, ${shortPrice(l)}`,
              zIndexOffset: active ? 1000 : 0,
            })
          : L.circleMarker([l.lat, l.lng], {
              radius: latest.current.crime ? 3 : 4.5, // small enough to see the colors
              weight: 1,
              color: color("--bg"),
              fillColor: color(l.status === "saved" ? "--tint" : "--ink"),
              fillOpacity: 0.8,
              bubblingMouseEvents: false,
            });
      marker.on("click", () => {
        const { picking, onPick, onSelect } = latest.current;
        if (picking) onPick({ lat: l.lat!, lng: l.lng! });
        else {
          // Homes in one building share a spot, and only the top pin gets the click. Click again for the next one.
          const { listings, selected } = latest.current;
          const here = listings.filter((x) => x.lat === l.lat && x.lng === l.lng);
          const at = here.findIndex((x) => x.id === selected);
          onSelect(at < 0 ? l.id : here[(at + 1) % here.length].id);
        }
      });
      group.addLayer(marker);
    }
  };

  useEffect(() => {
    const m = L.map(box.current!, { preferCanvas: true, zoomControl: !L.Browser.mobile }).setView([37.7625, -122.441], 12);
    const Tiles = Capacitor.isNativePlatform() ? NativeTiles : L.TileLayer;
    new Tiles("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.createPane("crime").style.zIndex = "300"; // above the streets, below the homes
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    pin.current = L.layerGroup().addTo(m);
    m.on("moveend", draw);
    m.on("click", (e) => (latest.current.picking ? latest.current.onPick(e.latlng) : latest.current.onSelect(null)));
    // The map is hidden behind the list on phones; re-measure when it appears.
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(box.current!);
    return () => {
      observer.disconnect();
      m.remove();
    };
  }, []);

  useEffect(draw, [listings, selected, crime]);

  useEffect(() => {
    const l = listings.find((x) => x.id === selected);
    if (l?.lat != null && l.lng != null) map.current!.panTo([l.lat, l.lng]);
  }, [selected]);

  useEffect(() => {
    pin.current!.clearLayers();
    for (const { name, lat, lng } of places)
      pin.current!.addLayer(
        L.marker([lat, lng], {
          icon: L.divIcon({ className: "near", html: "★", iconSize: [32, 32] }),
          alt: name,
          title: name,
          zIndexOffset: 900,
        }),
      );
  }, [places]);

  useEffect(() => {
    if (!crime) return;
    const overlay = L.imageOverlay(paint(crime), [[crime.south, crime.west], [crime.north, crime.east]], { pane: "crime" }).addTo(map.current!);
    return () => void overlay.remove();
  }, [crime]);

  // Leaflet adds its own classes to this element, so className must never change.
  useEffect(() => void box.current!.classList.toggle("picking", picking), [picking]);

  return <div ref={box} className="map" aria-label="Map of listings" />;
}
