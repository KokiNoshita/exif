"use client";

import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";

export type PhotoRecord = {
  id: string;
  name: string;
  url: string;
  date?: string;
  lat?: number;
  lng?: number;
  place: string;
  camera: string;
  maker?: string;
  lens: string;
  focalLength?: number;
  aperture?: number;
  shutter?: string;
  iso?: number;
};

type TravelMapProps = {
  photos: PhotoRecord[];
  selectedId: string;
  onSelect: (id: string) => void;
};

function MapFitter({ photos, selectedId }: Pick<TravelMapProps, "photos" | "selectedId">) {
  const map = useMap();
  const signature = photos.map((photo) => `${photo.lat},${photo.lng}`).join("|");

  useEffect(() => {
    const points = photos.flatMap((photo) => photo.lat != null && photo.lng != null ? [[photo.lat, photo.lng] as [number, number]] : []);
    if (points.length === 1) map.setView(points[0], 7, { animate: true });
    if (points.length > 1) map.fitBounds(points, { padding: [52, 52], maxZoom: 8, animate: true });
  }, [map, signature, photos]);

  useEffect(() => {
    const selected = photos.find((photo) => photo.id === selectedId);
    if (selected?.lat != null && selected.lng != null) map.panTo([selected.lat, selected.lng], { animate: true });
  }, [map, photos, selectedId]);

  return null;
}

export default function TravelMap({ photos, selectedId, onSelect }: TravelMapProps) {
  const geoPhotos = photos.filter((photo): photo is PhotoRecord & { lat: number; lng: number } => photo.lat != null && photo.lng != null);
  const route = geoPhotos.map((photo) => [photo.lat, photo.lng] as [number, number]);

  return (
    <MapContainer center={[32.4, 132.2]} zoom={5} zoomControl attributionControl className="travel-map">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapFitter photos={photos} selectedId={selectedId} />
      {route.length > 1 && <Polyline positions={route} pathOptions={{ color: "#276d75", weight: 2.5, opacity: 0.75, dashArray: "7 7" }} />}
      {geoPhotos.map((photo, index) => {
        const selected = photo.id === selectedId;
        return (
          <CircleMarker
            key={photo.id}
            center={[photo.lat, photo.lng]}
            radius={selected ? 13 : 10}
            pathOptions={{ color: "#ffffff", weight: 3, fillColor: selected ? "#e39735" : "#177669", fillOpacity: 1 }}
            eventHandlers={{ click: () => onSelect(photo.id) }}
          >
            <Popup className="photo-popup" minWidth={240}>
              <div className="popup-card">
                <span className="popup-count">STOP {String(index + 1).padStart(2, "0")}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.url} alt={photo.name} />
                <strong>{photo.place}</strong>
                <small>{photo.camera}</small>
                <span>{[photo.focalLength && `${photo.focalLength}mm`, photo.aperture && `f/${photo.aperture}`, photo.shutter && `${photo.shutter}s`, photo.iso && `ISO ${photo.iso}`].filter(Boolean).join(" · ")}</span>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
