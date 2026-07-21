"use client";

import { divIcon, latLngBounds } from "leaflet";
import type { LatLng } from "leaflet";
import { ScanSearch, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LayersControl, MapContainer, Marker, Polyline, Rectangle, TileLayer, useMap, useMapEvents } from "react-leaflet";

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
  visiblePhotoIds: string[];
  selectedId: string;
  onSelect: (id: string) => void;
  onOpenPhoto: (id: string) => void;
  onAreaSelect: (ids: string[]) => void;
};

type GeoPhoto = PhotoRecord & { lat: number; lng: number; sequence: number };

type PhotoCluster = {
  photos: GeoPhoto[];
  x: number;
  y: number;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;",
  })[character] ?? character);
}

function MapFitter({ photos, selectedId }: Pick<TravelMapProps, "photos" | "selectedId">) {
  const map = useMap();
  const signature = photos.map((photo) => `${photo.lat},${photo.lng}`).join("|");

  useEffect(() => {
    const points = photos.flatMap((photo) => photo.lat != null && photo.lng != null ? [[photo.lat, photo.lng] as [number, number]] : []);
    if (points.length === 1) map.setView(points[0], 7, { animate: true });
    if (points.length > 1) map.fitBounds(points, { padding: [90, 90], maxZoom: 8, animate: true });
    // The coordinate signature is the stable trigger; photo object identity can change independently.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, signature]);

  useEffect(() => {
    const selected = photos.find((photo) => photo.id === selectedId);
    if (selected?.lat != null && selected.lng != null) map.panTo([selected.lat, selected.lng], { animate: true });
  }, [map, photos, selectedId]);

  return null;
}

function ClusteredPhotoMarkers({ photos, selectedId, onSelect, onOpenPhoto }: { photos: GeoPhoto[] } & Pick<TravelMapProps, "selectedId" | "onSelect" | "onOpenPhoto">) {
  const map = useMap();
  const [viewRevision, setViewRevision] = useState(0);

  useMapEvents({
    zoomend: () => setViewRevision((value) => value + 1),
    moveend: () => setViewRevision((value) => value + 1),
  });

  const clusters = useMemo(() => {
    const zoom = map.getZoom();
    const threshold = zoom <= 5 ? 190 : zoom <= 7 ? 165 : zoom <= 9 ? 140 : 112;
    const nextClusters: PhotoCluster[] = [];

    photos.forEach((photo) => {
      const point = map.project([photo.lat, photo.lng], zoom);
      const nearby = nextClusters.find((cluster) => Math.hypot(cluster.x - point.x, cluster.y - point.y) < threshold);
      if (nearby) {
        nearby.photos.push(photo);
        const count = nearby.photos.length;
        nearby.x = (nearby.x * (count - 1) + point.x) / count;
        nearby.y = (nearby.y * (count - 1) + point.y) / count;
      } else {
        nextClusters.push({ photos: [photo], x: point.x, y: point.y });
      }
    });

    return nextClusters;
  }, [map, photos, viewRevision]);

  return clusters.map((cluster) => {
    const representative = cluster.photos.find((photo) => photo.id === selectedId) ?? cluster.photos[0];
    const isSelected = cluster.photos.some((photo) => photo.id === selectedId);
    const hiddenCount = cluster.photos.length - 1;
    const details = [representative.camera, representative.focalLength && `${representative.focalLength}mm`].filter(Boolean).join(" · ");
    const markerIcon = divIcon({
      className: "map-photo-icon",
      iconSize: [172, 166],
      iconAnchor: [86, 164],
      html: `
        <div class="map-photo-marker${isSelected ? " is-selected" : ""}">
          <div class="map-photo-card">
            <img src="${escapeHtml(representative.url)}" alt="" />
            <div class="map-photo-copy">
              <strong>${escapeHtml(representative.place)}</strong>
              <span>${representative.lat.toFixed(3)}°, ${representative.lng.toFixed(3)}°</span>
              <small>${escapeHtml(details)}</small>
            </div>
            ${hiddenCount > 0 ? `<b class="cluster-count">+${hiddenCount}</b>` : ""}
          </div>
          <i class="map-photo-stem"></i>
        </div>`,
    });

    return (
      <Marker
        key={cluster.photos.map((photo) => photo.id).join("|")}
        position={[representative.lat, representative.lng]}
        icon={markerIcon}
        title={`${representative.sequence}. ${representative.place}`}
        keyboard
        zIndexOffset={300}
        eventHandlers={{
          click: () => {
            onSelect(representative.id);
            onOpenPhoto(representative.id);
          },
        }}
      />
    );
  });
}

function NumberedLocationMarkers({ photos, selectedId, onSelect }: { photos: GeoPhoto[] } & Pick<TravelMapProps, "selectedId" | "onSelect">) {
  return photos.map((photo) => {
    const selected = photo.id === selectedId;
    const locationIcon = divIcon({
      className: "map-location-icon",
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      html: `<span class="map-location-marker${selected ? " is-selected" : ""}">${photo.sequence}</span>`,
    });

    return (
      <Marker
        key={`location-${photo.id}`}
        position={[photo.lat, photo.lng]}
        icon={locationIcon}
        title={`${photo.sequence}. ${photo.place}`}
        keyboard
        zIndexOffset={900}
        eventHandlers={{ click: () => onSelect(photo.id) }}
      />
    );
  });
}

function AreaSelection({ photos, onComplete, onCancel }: {
  photos: GeoPhoto[];
  onComplete: (ids: string[]) => void;
  onCancel: () => void;
}) {
  const map = useMap();
  const [start, setStart] = useState<LatLng | null>(null);
  const [current, setCurrent] = useState<LatLng | null>(null);

  useEffect(() => {
    const container = map.getContainer();
    map.dragging.disable();
    map.boxZoom.disable();
    map.doubleClickZoom.disable();
    container.classList.add("is-area-selecting");
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      map.dragging.enable();
      map.boxZoom.enable();
      map.doubleClickZoom.enable();
      container.classList.remove("is-area-selecting");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [map, onCancel]);

  useMapEvents({
    mousedown: (event) => {
      setStart(event.latlng);
      setCurrent(event.latlng);
    },
    mousemove: (event) => {
      if (start) setCurrent(event.latlng);
    },
    mouseup: (event) => {
      if (!start) return;
      const bounds = latLngBounds(start, event.latlng);
      const selectedIds = photos
        .filter((photo) => bounds.contains([photo.lat, photo.lng]))
        .map((photo) => photo.id);
      setStart(null);
      setCurrent(null);
      onComplete(selectedIds);
    },
  });

  const bounds = start && current ? latLngBounds(start, current) : null;
  return bounds ? <Rectangle bounds={bounds} pathOptions={{ color: "#b86d13", weight: 2, fillColor: "#e39735", fillOpacity: 0.16, dashArray: "6 5" }} /> : null;
}

export default function TravelMap({ photos, visiblePhotoIds, selectedId, onSelect, onOpenPhoto, onAreaSelect }: TravelMapProps) {
  const [areaSelecting, setAreaSelecting] = useState(false);
  const visibleSet = new Set(visiblePhotoIds);
  const allGeoPhotos: GeoPhoto[] = photos.flatMap((photo, index) => photo.lat != null && photo.lng != null ? [{ ...photo, lat: photo.lat, lng: photo.lng, sequence: index + 1 }] : []);
  const geoPhotos = areaSelecting ? allGeoPhotos : allGeoPhotos.filter((photo) => visibleSet.has(photo.id));
  const route = geoPhotos.map((photo) => [photo.lat, photo.lng] as [number, number]);
  const cancelAreaSelection = useCallback(() => setAreaSelecting(false), []);
  const completeAreaSelection = useCallback((ids: string[]) => {
    setAreaSelecting(false);
    onAreaSelect(ids);
  }, [onAreaSelect]);

  return (
    <>
      <MapContainer center={[32.4, 132.2]} zoom={5} zoomControl attributionControl className="travel-map">
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked name="標準地図">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name="衛星写真">
            <TileLayer
              attribution='Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
            />
          </LayersControl.BaseLayer>
        </LayersControl>
        <MapFitter photos={geoPhotos} selectedId={selectedId} />
        {areaSelecting && <AreaSelection photos={allGeoPhotos} onComplete={completeAreaSelection} onCancel={cancelAreaSelection} />}
        {route.length > 1 && <Polyline positions={route} pathOptions={{ color: "#276d75", weight: 2.5, opacity: 0.75, dashArray: "7 7" }} />}
        <ClusteredPhotoMarkers photos={geoPhotos} selectedId={selectedId} onSelect={onSelect} onOpenPhoto={onOpenPhoto} />
        <NumberedLocationMarkers photos={geoPhotos} selectedId={selectedId} onSelect={onSelect} />
      </MapContainer>
      <button
        type="button"
        className={`map-area-select-button ${areaSelecting ? "is-active" : ""}`}
        onClick={() => setAreaSelecting((current) => !current)}
        title={areaSelecting ? "範囲選択を中止" : "ドラッグした範囲の写真だけを表示"}
        aria-pressed={areaSelecting}
      >
        {areaSelecting ? <X size={15} /> : <ScanSearch size={15} />}
        <span>{areaSelecting ? "選択を中止" : "範囲選択"}</span>
      </button>
    </>
  );
}
