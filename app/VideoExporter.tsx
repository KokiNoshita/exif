"use client";

import { Download, Film, Play, RotateCcw, Timer, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PhotoRecord } from "./TravelMap";

type VideoExporterProps = {
  photos: PhotoRecord[];
  onClose: () => void;
};

type GeoPhoto = PhotoRecord & { lat: number; lng: number };
type CameraState = { lat: number; lng: number; zoom: number };
type Scene = { camera: CameraState; photoIndex: number; locationProgress: number };

const VIDEO_WIDTH = 1280;
const VIDEO_HEIGHT = 720;
const MAP_WIDTH = 800;
const TRANSITION_DURATION = 2000;
const LOCATION_ZOOM = 10;
const TILE_SIZE = 256;

const videoImageCache = new Map<string, HTMLImageElement | null>();
const videoImageRequests = new Map<string, Promise<HTMLImageElement | null>>();
const tileCache = new Map<string, HTMLImageElement | null>();
const tileRequests = new Map<string, Promise<HTMLImageElement | null>>();

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function lerp(start: number, end: number, progress: number) {
  return start + (end - start) * progress;
}

function ease(progress: number) {
  return progress * progress * (3 - 2 * progress);
}

function interpolateLongitude(start: number, end: number, progress: number) {
  let difference = end - start;
  if (difference > 180) difference -= 360;
  if (difference < -180) difference += 360;
  const longitude = start + difference * progress;
  return ((longitude + 540) % 360) - 180;
}

function distanceKm(left: GeoPhoto, right: GeoPhoto) {
  const radius = 6371;
  const lat1 = left.lat * Math.PI / 180;
  const lat2 = right.lat * Math.PI / 180;
  const deltaLat = (right.lat - left.lat) * Math.PI / 180;
  const deltaLng = (right.lng - left.lng) * Math.PI / 180;
  const value = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function transitionZoom(left: GeoPhoto, right: GeoPhoto) {
  const distance = Math.max(5, distanceKm(left, right));
  const zoomDrop = 0.6 + Math.log2(distance / 50 + 1) * 0.5;
  return clamp(LOCATION_ZOOM - zoomDrop, 5.5, 9.2);
}

function totalDuration(photos: GeoPhoto[], holdDuration: number) {
  return photos.length * holdDuration + Math.max(0, photos.length - 1) * TRANSITION_DURATION;
}

function getScene(photos: GeoPhoto[], elapsed: number, holdDuration: number): Scene {
  let cursor = Math.max(0, elapsed);
  for (let index = 0; index < photos.length; index += 1) {
    const current = photos[index];
    if (cursor <= holdDuration || index === photos.length - 1) {
      return {
        camera: { lat: current.lat, lng: current.lng, zoom: LOCATION_ZOOM },
        photoIndex: index,
        locationProgress: clamp(cursor / holdDuration, 0, 1),
      };
    }
    cursor -= holdDuration;
    const next = photos[index + 1];
    if (cursor <= TRANSITION_DURATION) {
      const progress = clamp(cursor / TRANSITION_DURATION, 0, 1);
      const movement = ease(progress);
      const zoomOut = transitionZoom(current, next);
      let zoom = zoomOut;
      if (progress < 0.35) zoom = lerp(LOCATION_ZOOM, zoomOut, ease(progress / 0.35));
      if (progress > 0.65) zoom = lerp(zoomOut, LOCATION_ZOOM, ease((progress - 0.65) / 0.35));
      return {
        camera: {
          lat: lerp(current.lat, next.lat, movement),
          lng: interpolateLongitude(current.lng, next.lng, movement),
          zoom,
        },
        photoIndex: progress < 0.52 ? index : index + 1,
        locationProgress: progress < 0.52 ? 1 : 0,
      };
    }
    cursor -= TRANSITION_DURATION;
  }
  const lastIndex = photos.length - 1;
  return {
    camera: { lat: photos[lastIndex].lat, lng: photos[lastIndex].lng, zoom: LOCATION_ZOOM },
    photoIndex: lastIndex,
    locationProgress: 1,
  };
}

function loadImage(url: string, cache: Map<string, HTMLImageElement | null>, requests: Map<string, Promise<HTMLImageElement | null>>) {
  if (cache.has(url)) return Promise.resolve(cache.get(url) ?? null);
  const existing = requests.get(url);
  if (existing) return existing;
  const request = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    if (url.startsWith("http")) image.crossOrigin = "anonymous";
    image.onload = () => {
      cache.set(url, image);
      resolve(image);
    };
    image.onerror = () => {
      cache.set(url, null);
      resolve(null);
    };
    image.src = url;
  });
  requests.set(url, request);
  return request;
}

function tileKey(zoom: number, x: number, y: number) {
  const tileCount = 2 ** zoom;
  const wrappedX = ((x % tileCount) + tileCount) % tileCount;
  return `${zoom}/${wrappedX}/${y}`;
}

function loadTile(key: string) {
  return loadImage(`https://tile.openstreetmap.org/${key}.png`, tileCache, tileRequests);
}

function worldPoint(lat: number, lng: number, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const sinLat = Math.sin(clamp(lat, -85.0511, 85.0511) * Math.PI / 180);
  return {
    x: (lng + 180) / 360 * scale,
    y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale,
  };
}

function visibleTileKeys(camera: CameraState) {
  const tileZoom = clamp(Math.floor(camera.zoom), 2, 18);
  const scale = 2 ** (camera.zoom - tileZoom);
  const center = worldPoint(camera.lat, camera.lng, tileZoom);
  const halfWidth = MAP_WIDTH / scale / 2;
  const halfHeight = VIDEO_HEIGHT / scale / 2;
  const minX = Math.floor((center.x - halfWidth) / TILE_SIZE);
  const maxX = Math.floor((center.x + halfWidth) / TILE_SIZE);
  const minY = Math.max(0, Math.floor((center.y - halfHeight) / TILE_SIZE));
  const maxY = Math.min(2 ** tileZoom - 1, Math.floor((center.y + halfHeight) / TILE_SIZE));
  const keys: string[] = [];
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) keys.push(tileKey(tileZoom, x, y));
  }
  return keys;
}

function drawImageCover(context: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const imageRatio = image.naturalWidth / image.naturalHeight;
  const frameRatio = width / height;
  const sourceWidth = imageRatio > frameRatio ? image.naturalHeight * frameRatio : image.naturalWidth;
  const sourceHeight = imageRatio > frameRatio ? image.naturalHeight : image.naturalWidth / frameRatio;
  const sourceX = (image.naturalWidth - sourceWidth) / 2;
  const sourceY = (image.naturalHeight - sourceHeight) / 2;
  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
}

function formatVideoDate(value?: string) {
  if (!value) return "撮影日情報なし";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function truncate(context: CanvasRenderingContext2D, value: string, maxWidth: number) {
  if (context.measureText(value).width <= maxWidth) return value;
  let output = value;
  while (output.length && context.measureText(`${output}...`).width > maxWidth) output = output.slice(0, -1);
  return `${output}...`;
}

function projectToMap(camera: CameraState, lat: number, lng: number) {
  const zoom = clamp(Math.floor(camera.zoom), 2, 18);
  const scale = 2 ** (camera.zoom - zoom);
  const center = worldPoint(camera.lat, camera.lng, zoom);
  const point = worldPoint(lat, lng, zoom);
  const worldWidth = TILE_SIZE * 2 ** zoom;
  let deltaX = point.x - center.x;
  if (deltaX > worldWidth / 2) deltaX -= worldWidth;
  if (deltaX < -worldWidth / 2) deltaX += worldWidth;
  return {
    x: MAP_WIDTH / 2 + deltaX * scale,
    y: VIDEO_HEIGHT / 2 + (point.y - center.y) * scale,
  };
}

function drawMap(context: CanvasRenderingContext2D, photos: GeoPhoto[], scene: Scene) {
  const camera = scene.camera;
  const tileZoom = clamp(Math.floor(camera.zoom), 2, 18);
  const scale = 2 ** (camera.zoom - tileZoom);
  const center = worldPoint(camera.lat, camera.lng, tileZoom);
  const left = center.x - MAP_WIDTH / scale / 2;
  const top = center.y - VIDEO_HEIGHT / scale / 2;

  context.save();
  context.beginPath();
  context.rect(0, 0, MAP_WIDTH, VIDEO_HEIGHT);
  context.clip();
  context.fillStyle = "#d8e1dc";
  context.fillRect(0, 0, MAP_WIDTH, VIDEO_HEIGHT);

  const minX = Math.floor(left / TILE_SIZE);
  const maxX = Math.floor((left + MAP_WIDTH / scale) / TILE_SIZE);
  const minY = Math.max(0, Math.floor(top / TILE_SIZE));
  const maxY = Math.min(2 ** tileZoom - 1, Math.floor((top + VIDEO_HEIGHT / scale) / TILE_SIZE));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const key = tileKey(tileZoom, x, y);
      const image = tileCache.get(`https://tile.openstreetmap.org/${key}.png`);
      if (!tileCache.has(`https://tile.openstreetmap.org/${key}.png`)) void loadTile(key);
      if (image) {
        context.drawImage(
          image,
          (x * TILE_SIZE - left) * scale,
          (y * TILE_SIZE - top) * scale,
          TILE_SIZE * scale + 1,
          TILE_SIZE * scale + 1,
        );
      }
    }
  }

  context.strokeStyle = "rgba(24,119,106,.72)";
  context.lineWidth = 4;
  context.setLineDash([10, 8]);
  context.beginPath();
  photos.forEach((photo, index) => {
    const point = projectToMap(camera, photo.lat, photo.lng);
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  context.stroke();
  context.setLineDash([]);

  photos.forEach((photo, index) => {
    const point = projectToMap(camera, photo.lat, photo.lng);
    const active = index === scene.photoIndex;
    context.beginPath();
    context.arc(point.x, point.y, active ? 15 : 8, 0, Math.PI * 2);
    context.fillStyle = active ? "#e39735" : "#18776a";
    context.fill();
    context.lineWidth = active ? 5 : 3;
    context.strokeStyle = "#ffffff";
    context.stroke();
    if (active) {
      context.fillStyle = "#ffffff";
      context.font = "700 12px sans-serif";
      context.textAlign = "center";
      context.fillText(String(index + 1), point.x, point.y + 4);
      context.textAlign = "left";
    }
  });

  context.fillStyle = "rgba(255,255,255,.9)";
  context.fillRect(14, VIDEO_HEIGHT - 31, 152, 21);
  context.fillStyle = "#4e5d57";
  context.font = "600 10px sans-serif";
  context.fillText("© OpenStreetMap", 22, VIDEO_HEIGHT - 17);
  context.restore();
}

function drawFrame(canvas: HTMLCanvasElement, photos: GeoPhoto[], elapsed: number, holdDuration: number) {
  const context = canvas.getContext("2d");
  if (!context || !photos.length) return;
  const scene = getScene(photos, elapsed, holdDuration);
  const photo = photos[scene.photoIndex];
  const duration = totalDuration(photos, holdDuration);
  const image = videoImageCache.get(photo.url);
  if (!videoImageCache.has(photo.url)) void loadImage(photo.url, videoImageCache, videoImageRequests);

  context.fillStyle = "#17201d";
  context.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
  drawMap(context, photos, scene);

  context.fillStyle = "#17201d";
  context.fillRect(MAP_WIDTH, 0, VIDEO_WIDTH - MAP_WIDTH, VIDEO_HEIGHT);
  context.fillStyle = "#2a3531";
  context.fillRect(MAP_WIDTH + 36, 55, 408, 456);
  if (image) drawImageCover(context, image, MAP_WIDTH + 36, 55, 408, 456);

  context.fillStyle = "#e39735";
  context.fillRect(MAP_WIDTH + 36, 539, 42, 7);
  context.fillStyle = "#ffffff";
  context.font = "700 28px sans-serif";
  context.fillText(truncate(context, photo.place, 408), MAP_WIDTH + 36, 590);
  context.fillStyle = "#aeb9b5";
  context.font = "500 16px sans-serif";
  context.fillText(formatVideoDate(photo.date), MAP_WIDTH + 36, 623);
  context.fillStyle = "#77b9ae";
  context.font = "700 13px monospace";
  context.fillText(`${String(scene.photoIndex + 1).padStart(2, "0")} / ${String(photos.length).padStart(2, "0")}`, MAP_WIDTH + 36, 658);
  context.textAlign = "right";
  context.fillStyle = "#8f9d97";
  context.fillText("EXIF JOURNEY", VIDEO_WIDTH - 36, 658);
  context.textAlign = "left";

  const progress = clamp(elapsed / duration, 0, 1);
  context.fillStyle = "#33423d";
  context.fillRect(MAP_WIDTH + 36, 688, 408, 4);
  context.fillStyle = "#e39735";
  context.fillRect(MAP_WIDTH + 36, 688, 408 * progress, 4);
}

function getRecordingType() {
  if (typeof MediaRecorder === "undefined") return undefined;
  return [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4;codecs=avc1",
    "video/mp4",
  ].find((type) => MediaRecorder.isTypeSupported(type));
}

export default function VideoExporter({ photos, onClose }: VideoExporterProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewPausedRef = useRef(false);
  const generatedUrlRef = useRef<string | null>(null);
  const geoPhotos = useMemo(() => photos
    .filter((photo): photo is GeoPhoto => photo.lat != null && photo.lng != null)
    .sort((left, right) => {
      const leftTime = left.date ? new Date(left.date).getTime() : Number.POSITIVE_INFINITY;
      const rightTime = right.date ? new Date(right.date).getTime() : Number.POSITIVE_INFINITY;
      return leftTime - rightTime;
    }), [photos]);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingProgress, setRecordingProgress] = useState(0);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedExtension, setGeneratedExtension] = useState("webm");
  const [error, setError] = useState("");
  const [holdSeconds, setHoldSeconds] = useState(4);
  const holdDuration = holdSeconds * 1000;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isRecording) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isRecording, onClose]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !geoPhotos.length) return;
    canvas.width = VIDEO_WIDTH;
    canvas.height = VIDEO_HEIGHT;
    let animationFrame = 0;
    const previewDuration = totalDuration(geoPhotos, holdDuration);
    const startedAt = performance.now();
    const render = (now: number) => {
      if (!previewPausedRef.current) drawFrame(canvas, geoPhotos, (now - startedAt) % previewDuration, holdDuration);
      animationFrame = requestAnimationFrame(render);
    };
    animationFrame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animationFrame);
  }, [geoPhotos, holdDuration]);

  useEffect(() => () => {
    if (generatedUrlRef.current) URL.revokeObjectURL(generatedUrlRef.current);
  }, []);

  async function preloadAssets() {
    const duration = totalDuration(geoPhotos, holdDuration);
    const keys = new Set<string>();
    for (let elapsed = 0; elapsed <= duration; elapsed += 500) {
      visibleTileKeys(getScene(geoPhotos, elapsed, holdDuration).camera).forEach((key) => keys.add(key));
    }
    await Promise.all([
      ...geoPhotos.map((photo) => loadImage(photo.url, videoImageCache, videoImageRequests)),
      ...[...keys].map(loadTile),
    ]);
  }

  async function generateVideo() {
    const canvas = canvasRef.current;
    const mimeType = getRecordingType();
    if (!canvas || !geoPhotos.length || !mimeType) {
      setError("このブラウザはスライドショー生成に対応していません");
      return;
    }

    setError("");
    setGeneratedUrl(null);
    if (generatedUrlRef.current) URL.revokeObjectURL(generatedUrlRef.current);
    generatedUrlRef.current = null;
    setIsPreparing(true);
    previewPausedRef.current = true;
    let stream: MediaStream | undefined;
    try {
      await preloadAssets();
      setIsPreparing(false);
      setIsRecording(true);
      setRecordingProgress(0);

      stream = canvas.captureStream(30);
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      const stopped = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("recording failed"));
      });
      recorder.start(1000);

      const duration = totalDuration(geoPhotos, holdDuration);
      const startedAt = performance.now();
      await new Promise<void>((resolve) => {
        const render = (now: number) => {
          const elapsed = Math.min(duration, now - startedAt);
          drawFrame(canvas, geoPhotos, elapsed, holdDuration);
          setRecordingProgress(elapsed / duration);
          if (elapsed >= duration) resolve();
          else requestAnimationFrame(render);
        };
        requestAnimationFrame(render);
      });

      recorder.stop();
      await stopped;
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      generatedUrlRef.current = url;
      setGeneratedUrl(url);
      setGeneratedExtension(mimeType.startsWith("video/mp4") ? "mp4" : "webm");
    } catch {
      setError("スライドショーを生成できませんでした");
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      setIsPreparing(false);
      setIsRecording(false);
      previewPausedRef.current = false;
    }
  }

  function changeHoldSeconds(value: number) {
    setHoldSeconds(clamp(value || 1, 1, 30));
    setGeneratedUrl(null);
    if (generatedUrlRef.current) URL.revokeObjectURL(generatedUrlRef.current);
    generatedUrlRef.current = null;
  }

  const durationSeconds = Math.ceil(totalDuration(geoPhotos, holdDuration) / 1000);

  return (
    <div className="video-exporter" role="dialog" aria-modal="true" aria-label="旅のスライドショーを作成">
      <header className="video-toolbar">
        <div className="video-heading"><Film size={19} /><strong>旅のスライドショー</strong><span>{geoPhotos.length}地点 · 約{durationSeconds}秒</span></div>
        <label className="video-duration-control">
          <Timer size={15} />
          <span>表示時間</span>
          <input
            type="number"
            min="1"
            max="30"
            step="1"
            value={holdSeconds}
            disabled={isPreparing || isRecording}
            onChange={(event) => changeHoldSeconds(Number(event.target.value))}
            aria-label="写真1枚あたりの表示時間"
          />
          <span>秒</span>
        </label>
        <div className="video-status" role="status">
          {isPreparing ? "地図を準備中" : isRecording ? `録画中 ${Math.round(recordingProgress * 100)}%` : generatedUrl ? "生成完了" : error}
        </div>
        {generatedUrl ? (
          <a className="video-download-button" href={generatedUrl} download={`exif-journey-slideshow.${generatedExtension}`}><Download size={17} /> スライドショーを保存</a>
        ) : (
          <button type="button" className="video-generate-button" onClick={generateVideo} disabled={isPreparing || isRecording || geoPhotos.length === 0}>
            {isRecording ? <RotateCcw size={17} /> : <Play size={17} />} {isPreparing ? "準備中" : isRecording ? "生成中" : "スライドショーを保存"}
          </button>
        )}
        <button type="button" className="video-close-button" onClick={onClose} disabled={isRecording} title="閉じる" aria-label="閉じる"><X size={20} /></button>
      </header>
      <div className="video-stage">
        <canvas ref={canvasRef} aria-label="スライドショーのプレビュー" />
        {isRecording && <div className="video-recording-progress"><i style={{ width: `${recordingProgress * 100}%` }} /></div>}
      </div>
    </div>
  );
}
