import { Capacitor } from "@capacitor/core";
import L from "leaflet";
import { useEffect, useRef } from "react";
import type { Listing, Place, Point } from "../engine/model";
import { NativeTiles } from "../engine/tiles";
import { shortPrice } from "../shared/format";

interface Props {
  listings: Listing[];
  selected: string | null;
  places: Place[];
  picking: boolean;
  /** Null when the empty map is tapped. */
  onSelect: (id: string | null) => void;
  onPick: (point: Point) => void;
}

const LABEL_ZOOM = 15; // below this, prices would overlap, so draw dots
const color = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function MapView({ listings, selected, places, picking, onSelect, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const pin = useRef<L.LayerGroup>(null);
  // Leaflet handlers outlive renders, so they read the latest props from here.
  const latest = useRef({ listings, selected, picking, onSelect, onPick });
  latest.current = { listings, selected, picking, onSelect, onPick };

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
              radius: 4.5,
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

  useEffect(draw, [listings, selected]);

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

  // Leaflet adds its own classes to this element, so className must never change.
  useEffect(() => void box.current!.classList.toggle("picking", picking), [picking]);

  return <div ref={box} className="map" aria-label="Map of listings" />;
}
