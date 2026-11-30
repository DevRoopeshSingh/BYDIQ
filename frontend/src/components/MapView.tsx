import { MapContainer, TileLayer, CircleMarker, Popup, Circle } from "react-leaflet";
import { Link } from "react-router-dom";
import type { Property } from "@/lib/types";
import { inr } from "@/lib/format";

export default function MapView({ items, center, radiusKm, height = 560 }: { items: Property[]; center?: [number, number]; radiusKm?: number; height?: number }) {
  const first = items.find((p) => p.lat != null);
  const c: [number, number] = center ?? (first ? [first.lat!, first.lng!] : [19.076, 72.8777]);
  return (
    <div data-testid="map-view" className="overflow-hidden rounded-2xl border border-line" style={{ height }}>
      <MapContainer center={c} zoom={center ? 13 : 10} scrollWheelZoom className="size-full">
        <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {center && radiusKm && <Circle center={center} radius={radiusKm * 1000} pathOptions={{ color: "#C5A059", fillOpacity: 0.06 }} />}
        {items.filter((p) => p.lat != null && p.lng != null).map((p) => (
          <CircleMarker key={p.id} center={[p.lat!, p.lng!]} radius={9} pathOptions={{ color: "#fff", weight: 2, fillColor: p.listing_type === "auction" ? "#0F2740" : "#C5A059", fillOpacity: 1 }}>
            <Popup>
              <div className="min-w-44 font-sans">
                <p className="font-mono text-[11px] font-bold">{p.piq_id}</p>
                <p className="font-serif text-sm font-bold text-navy">{p.title}</p>
                <p className="text-xs">{p.locality} · {inr(p.price)}</p>
                <Link to={`/property/${p.id}`} className="text-xs font-bold text-gold-ink">View details →</Link>
              </div>
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
