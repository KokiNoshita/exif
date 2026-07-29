"use client";

import dynamic from "next/dynamic";
import { ChangeEvent, DragEvent, useMemo, useRef, useState } from "react";
import {
  Aperture,
  Archive,
  CalendarDays,
  Camera,
  CheckCircle2,
  CircleAlert,
  CircleCheck,
  FileSearch,
  Film,
  ImagePlus,
  Images,
  Info,
  LocateFixed,
  ListChecks,
  PanelsTopLeft,
  MapPin,
  RefreshCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis, Bar, BarChart } from "recharts";
import PhotoViewer from "./PhotoViewer";
import AlbumExporter from "./AlbumExporter";
import VideoExporter from "./VideoExporter";
import type { PhotoRecord } from "./TravelMap";

const TravelMap = dynamic(() => import("./TravelMap"), {
  ssr: false,
  loading: () => <div className="map-loading"><LocateFixed size={22} /> 地図を準備中</div>,
});

const samplePhotos: PhotoRecord[] = [
  {
    id: "sample-1",
    name: "Tokyo arrival.jpg",
    url: "https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=1800&q=88",
    date: "2026-04-12T09:24:00",
    lat: 35.6762,
    lng: 139.6503,
    place: "日本・東京都",
    camera: "Nikon Z7 II",
    maker: "Nikon",
    lens: "NIKKOR Z 24-70mm f/4 S",
    focalLength: 35,
    aperture: 5.6,
    shutter: "1/640",
    iso: 100,
  },
  {
    id: "sample-2",
    name: "Flight to Seoul.jpg",
    url: "https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=1800&q=88",
    date: "2026-04-14T15:32:00",
    lat: 37.4602,
    lng: 126.4407,
    place: "韓国・仁川広域市",
    camera: "Nikon Z7 II",
    maker: "Nikon",
    lens: "NIKKOR Z 24-70mm f/4 S",
    focalLength: 50,
    aperture: 8,
    shutter: "1/1600",
    iso: 400,
  },
  {
    id: "sample-3",
    name: "Busan coast.jpg",
    url: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1800&q=88",
    date: "2026-04-17T17:48:00",
    lat: 35.1587,
    lng: 129.1604,
    place: "韓国・釜山広域市",
    camera: "Canon EOS R6",
    maker: "Canon",
    lens: "RF24-105mm F4 L IS USM",
    focalLength: 70,
    aperture: 8,
    shutter: "1/500",
    iso: 200,
  },
  {
    id: "sample-4",
    name: "Taipei evening.jpg",
    url: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1800&q=88",
    date: "2026-04-20T18:16:00",
    lat: 25.033,
    lng: 121.5654,
    place: "台湾・台北市",
    camera: "Sony α7 IV",
    maker: "Sony",
    lens: "FE 35mm F1.8",
    focalLength: 35,
    aperture: 2.8,
    shutter: "1/320",
    iso: 640,
  },
  {
    id: "sample-5",
    name: "Okinawa return.jpg",
    url: "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1800&q=88",
    date: "2026-04-23T11:05:00",
    lat: 26.2124,
    lng: 127.6809,
    place: "日本・沖縄県",
    camera: "Canon EOS R6",
    maker: "Canon",
    lens: "RF24-105mm F4 L IS USM",
    focalLength: 24,
    aperture: 7.1,
    shutter: "1/800",
    iso: 100,
  },
];

const CHART_COLORS = ["#18776a", "#e49a3a", "#3d72a4", "#b85c5c", "#697963"];
const GEOCODE_CACHE_KEY = "exif-journey-place-cache-v1";
const placeMemoryCache = new Map<string, string>();
let geocodeQueue: Promise<void> = Promise.resolve();
let lastGeocodeRequestAt = 0;

type ReverseGeocodeResponse = {
  display_name?: string;
  address?: Record<string, string>;
};

type ExifMetadata = {
  DateTimeOriginal?: Date;
  CreateDate?: Date;
  ModifyDate?: Date;
  latitude?: number;
  longitude?: number;
  Make?: string;
  Model?: string;
  LensModel?: string;
  Lens?: string;
  FocalLength?: number;
  FNumber?: number;
  ExposureTime?: number;
  ISO?: number;
  GPSLatitude?: unknown;
  GPSLongitude?: unknown;
  errors?: string[];
};

type ImportDiagnosticStatus = "mapped" | "gps-missing" | "gps-invalid" | "parse-error";

type ImportDiagnostic = {
  id: string;
  name: string;
  status: ImportDiagnosticStatus;
  hasExif: boolean;
  type: string;
  size: number;
};

type ImportPlatform = "android" | "ios" | "other";

function isImageFile(file: File) {
  return file.type.startsWith("image/") || /\.(?:jpe?g|heic|heif|tiff?|png)$/i.test(file.name);
}

function getImageMimeType(name: string) {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "heic" || extension === "heif") return `image/${extension}`;
  if (extension === "tif" || extension === "tiff") return "image/tiff";
  if (extension === "png") return "image/png";
  return "application/octet-stream";
}

function isValidCoordinatePair(lat: unknown, lng: unknown): lat is number {
  return typeof lat === "number"
    && Number.isFinite(lat)
    && typeof lng === "number"
    && Number.isFinite(lng)
    && Math.abs(lat) <= 90
    && Math.abs(lng) <= 180;
}

function formatFileSize(size: number) {
  return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

function coordinateKey(lat: number, lng: number) {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function getCachedPlace(key: string) {
  if (placeMemoryCache.has(key)) return placeMemoryCache.get(key);
  try {
    const stored = JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) ?? "{}") as Record<string, string>;
    if (stored[key]) {
      placeMemoryCache.set(key, stored[key]);
      return stored[key];
    }
  } catch {
    // A damaged browser cache should not prevent photo import.
  }
  return undefined;
}

function storePlace(key: string, place: string) {
  placeMemoryCache.set(key, place);
  try {
    const stored = JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) ?? "{}") as Record<string, string>;
    stored[key] = place;
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(stored));
  } catch {
    // Memory caching is enough when browser storage is unavailable.
  }
}

function formatPlaceName(data: ReverseGeocodeResponse) {
  const address = data.address ?? {};
  const country = address.country;
  const region = address.state
    ?? address.province
    ?? address.city
    ?? address.municipality
    ?? address.county
    ?? address.town
    ?? address.village;
  if (country && region && country !== region) return `${country}・${region}`;
  return country ?? region ?? data.display_name?.split(",").slice(0, 2).join("・") ?? "地名を取得できません";
}

async function reverseGeocode(lat: number, lng: number) {
  const key = coordinateKey(lat, lng);
  const cached = getCachedPlace(key);
  if (cached) return cached;

  let resolvePlace!: (value: string) => void;
  const result = new Promise<string>((resolve) => { resolvePlace = resolve; });
  geocodeQueue = geocodeQueue.then(async () => {
    const waitTime = Math.max(0, 1100 - (Date.now() - lastGeocodeRequestAt));
    if (waitTime > 0) await new Promise((resolve) => window.setTimeout(resolve, waitTime));
    lastGeocodeRequestAt = Date.now();
    try {
      const params = new URLSearchParams({
        format: "jsonv2",
        lat: String(lat),
        lon: String(lng),
        zoom: "5",
        addressdetails: "1",
        "accept-language": "ja",
      });
      const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`);
      if (!response.ok) throw new Error("Reverse geocoding failed");
      const place = formatPlaceName(await response.json() as ReverseGeocodeResponse);
      storePlace(key, place);
      resolvePlace(place);
    } catch {
      resolvePlace("地名を取得できません");
    }
  });
  return result;
}

function formatDate(value?: string) {
  if (!value) return "日時情報なし";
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

function formatDateKey(value?: string) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateOption(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return `${year}年${month}月${day}日`;
}

function formatExposure(value: unknown) {
  if (typeof value !== "number" || value <= 0) return undefined;
  if (value < 1) return `1/${Math.round(1 / value)}`;
  return `${value}s`;
}

function getFocalBucket(value?: number) {
  if (!value) return "不明";
  if (value < 28) return "24mm前後";
  if (value < 45) return "35mm前後";
  if (value < 65) return "50mm前後";
  if (value < 100) return "85mm前後";
  return "望遠";
}

export default function Home() {
  const [photos, setPhotos] = useState<PhotoRecord[]>(samplePhotos);
  const [selectedId, setSelectedId] = useState(samplePhotos[1].id);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [notice, setNotice] = useState("サンプル旅程を表示中");
  const [viewerPhotoId, setViewerPhotoId] = useState<string | null>(null);
  const [visiblePhotoIds, setVisiblePhotoIds] = useState<Set<string>>(() => new Set(samplePhotos.map((photo) => photo.id)));
  const [mapDate, setMapDate] = useState("");
  const [isAlbumOpen, setIsAlbumOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [importDiagnostics, setImportDiagnostics] = useState<ImportDiagnostic[]>([]);
  const [importPlatform, setImportPlatform] = useState<ImportPlatform>("other");
  const inputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const geocodeBatchRef = useRef(0);

  const selected = photos.find((photo) => photo.id === selectedId) ?? photos[0];
  const viewerPhoto = photos.find((photo) => photo.id === viewerPhotoId);
  const mapDateOptions = useMemo(() => {
    const counts = new Map<string, number>();
    photos.forEach((photo) => {
      const dateKey = formatDateKey(photo.date);
      if (dateKey) counts.set(dateKey, (counts.get(dateKey) ?? 0) + 1);
    });
    return [...counts.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([value, count]) => ({ value, count, label: formatDateOption(value) }));
  }, [photos]);
  const visibleLocationCount = photos.filter((photo) => photo.lat != null && photo.lng != null && visiblePhotoIds.has(photo.id)).length;
  const albumPhotos = photos.filter((photo) => visiblePhotoIds.has(photo.id));
  const mappedDiagnosticCount = importDiagnostics.filter((item) => item.status === "mapped").length;
  const problemDiagnostics = importDiagnostics.filter((item) => item.status !== "mapped");

  const cameraData = useMemo(() => {
    const counts = new Map<string, number>();
    photos.forEach((photo) => counts.set(photo.maker || photo.camera || "不明", (counts.get(photo.maker || photo.camera || "不明") ?? 0) + 1));
    return [...counts].map(([name, value]) => ({ name, value }));
  }, [photos]);

  const focalData = useMemo(() => {
    const order = ["24mm前後", "35mm前後", "50mm前後", "85mm前後", "望遠", "不明"];
    const counts = new Map<string, number>();
    photos.forEach((photo) => {
      const label = getFocalBucket(photo.focalLength);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    });
    return order.filter((name) => counts.has(name)).map((name) => ({ name, value: counts.get(name) ?? 0 }));
  }, [photos]);

  async function enrichPhotoPlaces(records: PhotoRecord[], batchId: number) {
    const geoRecords = records.filter((photo): photo is PhotoRecord & { lat: number; lng: number } => photo.lat != null && photo.lng != null);
    for (let index = 0; index < geoRecords.length; index += 1) {
      const photo = geoRecords[index];
      if (geocodeBatchRef.current !== batchId) return;
      setNotice(`地名を確認中 ${index + 1}/${geoRecords.length}`);
      const place = await reverseGeocode(photo.lat, photo.lng);
      if (geocodeBatchRef.current !== batchId) return;
      setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, place } : item));
    }
    if (geocodeBatchRef.current === batchId) setNotice(`${records.length}枚の旅程を表示中`);
  }

  async function parseFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).filter(isImageFile);
    if (!files.length) {
      setNotice("画像ファイルを選択してください");
      return;
    }

    setIsParsing(true);
    const batchId = geocodeBatchRef.current + 1;
    geocodeBatchRef.current = batchId;
    setNotice(`${files.length}枚の撮影情報を解析中…`);
    try {
      const exifr = await import("exifr");
      const parsedFiles = await Promise.all(files.map(async (file, index): Promise<{ record: PhotoRecord; diagnostic: ImportDiagnostic }> => {
        let meta: ExifMetadata = {};
        let parseFailed = false;
        try {
          meta = await exifr.parse(file, {
            gps: true,
            tiff: true,
            exif: true,
            translateValues: false,
            reviveValues: true,
          }) as ExifMetadata ?? {};
        } catch {
          meta = {};
          parseFailed = true;
        }
        const dateValue = meta.DateTimeOriginal ?? meta.CreateDate ?? meta.ModifyDate;
        const date = dateValue instanceof Date ? dateValue.toISOString() : undefined;
        let lat: number | undefined;
        let lng: number | undefined;
        if (isValidCoordinatePair(meta.latitude, meta.longitude)) {
          lat = meta.latitude;
          lng = meta.longitude as number;
        } else {
          try {
            const gps = await exifr.gps(file);
            if (isValidCoordinatePair(gps?.latitude, gps?.longitude)) {
              lat = gps.latitude;
              lng = gps.longitude;
            }
          } catch {
            // The full parser result below still identifies the most useful diagnostic state.
          }
        }
        const model = [meta.Make, meta.Model].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        const id = `${file.name}-${file.lastModified}-${index}`;
        const hasExif = Boolean(dateValue || meta.Make || meta.Model || meta.FocalLength || meta.FNumber || meta.ISO);
        const hasGpsTags = meta.GPSLatitude != null || meta.GPSLongitude != null;
        const status: ImportDiagnosticStatus = lat != null && lng != null
          ? "mapped"
          : parseFailed || Boolean(meta.errors?.length)
            ? "parse-error"
            : hasGpsTags
              ? "gps-invalid"
              : "gps-missing";
        const record: PhotoRecord = {
          id,
          name: file.name,
          url: URL.createObjectURL(file),
          date,
          lat,
          lng,
          place: lat != null && lng != null ? "地名を確認中…" : "位置情報なし",
          camera: model || meta.Model || "機材情報なし",
          maker: meta.Make || "不明",
          lens: meta.LensModel || meta.Lens || "レンズ情報なし",
          focalLength: typeof meta.FocalLength === "number" ? meta.FocalLength : undefined,
          aperture: typeof meta.FNumber === "number" ? meta.FNumber : undefined,
          shutter: formatExposure(meta.ExposureTime),
          iso: typeof meta.ISO === "number" ? meta.ISO : undefined,
        };
        return {
          record,
          diagnostic: { id, name: file.name, status, hasExif, type: file.type || "形式不明", size: file.size },
        };
      }));
      const records = parsedFiles.map((item) => item.record);
      setImportDiagnostics(parsedFiles.map((item) => item.diagnostic));
      setImportPlatform(/Android/i.test(navigator.userAgent) ? "android" : /iPad|iPhone|iPod/i.test(navigator.userAgent) ? "ios" : "other");
      const sortedRecords = records.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
      setPhotos(sortedRecords);
      setSelectedId(sortedRecords[0].id);
      setViewerPhotoId(null);
      setVisiblePhotoIds(new Set(sortedRecords.filter((photo) => photo.lat != null && photo.lng != null).map((photo) => photo.id)));
      setMapDate("");
      const geoCount = sortedRecords.filter((photo) => photo.lat != null && photo.lng != null).length;
      setNotice(`${records.length}枚を追加・GPS付き ${geoCount}枚`);
      if (geoCount > 0) void enrichPhotoPlaces(sortedRecords, batchId);
    } finally {
      setIsParsing(false);
    }
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void parseFiles(event.target.files);
    event.target.value = "";
  }

  async function handleZipInput(event: ChangeEvent<HTMLInputElement>) {
    const archiveFile = event.target.files?.[0];
    event.target.value = "";
    if (!archiveFile) return;

    setIsParsing(true);
    setNotice("ZIP内の元画像を展開中…");
    try {
      const { unzip } = await import("fflate");
      const archiveBytes = new Uint8Array(await archiveFile.arrayBuffer());
      const archive = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
        unzip(archiveBytes, (error, entries) => {
          if (error) reject(error);
          else resolve(entries);
        });
      });
      const imageFiles = Object.entries(archive)
        .filter(([name]) => /\.(?:jpe?g|heic|heif|tiff?|png)$/i.test(name) && !name.startsWith("__MACOSX/"))
        .map(([name, bytes], index) => {
          const fileName = name.split("/").pop() || `photo-${index + 1}.jpg`;
          return new File([new Uint8Array(bytes).buffer], fileName, {
            type: getImageMimeType(fileName),
            lastModified: archiveFile.lastModified,
          });
        });
      if (!imageFiles.length) {
        setNotice("ZIP内に対応する画像がありません");
        setIsParsing(false);
        return;
      }
      await parseFiles(imageFiles);
    } catch {
      setNotice("ZIPを展開できませんでした");
      setIsParsing(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    void parseFiles(event.dataTransfer.files);
  }

  function removePhoto(id: string) {
    const next = photos.filter((photo) => photo.id !== id);
    setPhotos(next);
    if (selectedId === id) setSelectedId(next[0]?.id ?? "");
    if (viewerPhotoId === id) setViewerPhotoId(null);
    setVisiblePhotoIds((current) => {
      const nextIds = new Set(current);
      nextIds.delete(id);
      return nextIds;
    });
    setImportDiagnostics((current) => current.filter((item) => item.id !== id));
    setNotice(`${next.length}枚を表示中`);
  }

  function resetSamples() {
    geocodeBatchRef.current += 1;
    photos.forEach((photo) => {
      if (photo.url.startsWith("blob:")) URL.revokeObjectURL(photo.url);
    });
    setPhotos(samplePhotos);
    setSelectedId(samplePhotos[1].id);
    setViewerPhotoId(null);
    setVisiblePhotoIds(new Set(samplePhotos.map((photo) => photo.id)));
    setMapDate("");
    setImportDiagnostics([]);
    setNotice("サンプル旅程を表示中");
  }

  function setPhotoMapVisibility(photo: PhotoRecord, visible: boolean) {
    if (photo.lat == null || photo.lng == null) return;
    setMapDate("");
    setVisiblePhotoIds((current) => {
      const nextIds = new Set(current);
      if (visible) nextIds.add(photo.id);
      else nextIds.delete(photo.id);
      return nextIds;
    });
  }

  function filterMapByDate(date: string) {
    setMapDate(date);
    if (!date) {
      setVisiblePhotoIds(new Set(photos.filter((photo) => photo.lat != null && photo.lng != null).map((photo) => photo.id)));
      return;
    }
    setVisiblePhotoIds(new Set(photos.filter((photo) => photo.lat != null && photo.lng != null && formatDateKey(photo.date) === date).map((photo) => photo.id)));
  }

  function showAllPhotosOnMap() {
    setMapDate("");
    setVisiblePhotoIds(new Set(photos.filter((photo) => photo.lat != null && photo.lng != null).map((photo) => photo.id)));
  }

  function selectPhotosInArea(photoIds: string[]) {
    setMapDate("");
    setVisiblePhotoIds(new Set(photoIds));
    setNotice(photoIds.length ? `範囲内の${photoIds.length}枚を地図に表示` : "選択範囲内に写真がありません");
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark"><Aperture size={21} /></div>
        <div className="brand-copy">
          <strong>EXIF JOURNEY</strong>
          <span>Travel log portfolio</span>
        </div>
        <div className="header-status"><CheckCircle2 size={15} /> {notice}</div>
        <button className="album-open-button" type="button" onClick={() => setIsAlbumOpen(true)} disabled={!albumPhotos.length} title="選択中の写真でアルバムを作成">
          <PanelsTopLeft size={17} /> アルバム
        </button>
        <button className="video-open-button" type="button" onClick={() => setIsVideoOpen(true)} disabled={!albumPhotos.length} title="選択中の写真でスライドショーを作成">
          <Film size={17} /> スライドショー
        </button>
        <button className="icon-button" type="button" onClick={resetSamples} title="サンプルに戻す" aria-label="サンプルに戻す">
          <RefreshCcw size={18} />
        </button>
      </header>

      <div className="workspace">
        <section className="map-region" aria-label="撮影ルート地図">
          <TravelMap photos={photos} visiblePhotoIds={[...visiblePhotoIds]} selectedId={selectedId} onSelect={setSelectedId} onOpenPhoto={setViewerPhotoId} onAreaSelect={selectPhotosInArea} />
          <div className="map-summary">
            <span><MapPin size={15} /> {visibleLocationCount} locations</span>
            <span>{photos.length} photos</span>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">地名 © OpenStreetMap</a>
          </div>
        </section>

        <aside className="side-panel">
          <section className="panel-section upload-section">
            <div className="section-heading">
              <div><span className="eyebrow">DATA INPUT</span><h1>写真を読み込む</h1></div>
              <span className="count-badge">{photos.length}</span>
            </div>
            <div
              className={`drop-zone ${isDragging ? "is-dragging" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <input ref={inputRef} type="file" accept="image/jpeg,image/tiff,image/heic,image/heif,image/png" multiple onChange={handleInput} />
              <input ref={zipInputRef} className="original-file-input" type="file" accept="application/zip,.zip" onChange={handleZipInput} />
              <ImagePlus size={22} />
              <div><strong>{isParsing ? "解析しています…" : "画像をドロップ"}</strong><span>JPEG / TIFF / HEIC</span></div>
              <button type="button" className="primary-button" onClick={() => inputRef.current?.click()} disabled={isParsing}>
                <Upload size={16} /> 選択
              </button>
            </div>
            {importDiagnostics.length > 0 && (
              <div className={`import-diagnostic ${problemDiagnostics.length ? "has-problems" : "is-success"}`} role="status" aria-live="polite">
                <div className="diagnostic-heading">
                  {problemDiagnostics.length ? <CircleAlert size={17} /> : <CircleCheck size={17} />}
                  <div>
                    <strong>位置情報診断</strong>
                    <span>GPS {mappedDiagnosticCount}/{importDiagnostics.length}枚</span>
                  </div>
                </div>
                {problemDiagnostics.length > 0 && (
                  <>
                    <p>
                      {importPlatform === "android"
                        ? "Androidの画像選択経路でGPSが秘匿された可能性があります。ZIP内の元画像ならExifを保持したまま読み込めます。"
                        : "GPSタグがない、値が不正、またはExifを解析できない写真があります。"}
                    </p>
                    <div className="diagnostic-list">
                      {problemDiagnostics.slice(0, 4).map((item) => (
                        <div key={item.id} className="diagnostic-item">
                          <FileSearch size={14} />
                          <span><strong>{item.name}</strong><small>{item.type} · {formatFileSize(item.size)}</small></span>
                          <b>{item.status === "gps-missing" ? (item.hasExif ? "GPSタグなし" : "Exifなし") : item.status === "gps-invalid" ? "GPS値不正" : "解析失敗"}</b>
                        </div>
                      ))}
                      {problemDiagnostics.length > 4 && <span className="diagnostic-more">ほか{problemDiagnostics.length - 4}枚</span>}
                    </div>
                    {importPlatform === "android" && (
                      <button type="button" className="original-file-button" onClick={() => zipInputRef.current?.click()} disabled={isParsing} title="元画像をまとめたZIPを選択">
                        <Archive size={15} /> ZIPから元画像を読み込む
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </section>

          <section className="panel-section gallery-section">
            <div className="section-title"><Images size={16} /><h2>写真</h2><span>{photos.length} files</span></div>
            <div className="thumbnail-strip">
              {photos.map((photo) => (
                <button key={photo.id} type="button" className={`thumbnail ${photo.id === selected?.id ? "is-selected" : ""}`} onClick={() => setSelectedId(photo.id)} onDoubleClick={() => setViewerPhotoId(photo.id)} aria-label={`${photo.name}を選択`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt="" />
                  {photo.lat != null && <MapPin size={12} />}
                </button>
              ))}
            </div>
            {selected && (
              <div className="selected-summary">
                <div>
                  <strong>{selected.place}</strong>
                  <span>{formatDate(selected.date)} · {selected.focalLength ? `${selected.focalLength}mm` : selected.lens}</span>
                </div>
                <button className="icon-button compact" type="button" onClick={() => removePhoto(selected.id)} title="この写真を削除" aria-label="この写真を削除"><Trash2 size={15} /></button>
              </div>
            )}
          </section>

          <section className="panel-section analytics-section">
            <div className="section-title"><Camera size={16} /><h2>機材と設定</h2></div>
            <div className="charts-grid">
              <div className="chart-block">
                <h3>Camera usage</h3>
                <div className="chart-wrap">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={cameraData} dataKey="value" nameKey="name" innerRadius={31} outerRadius={53} paddingAngle={2} stroke="none">
                        {cameraData.map((entry, index) => <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                      </Pie>
                      <ChartTooltip contentStyle={{ borderRadius: 4, border: "1px solid #d6ddd9", fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="legend-row">
                  {cameraData.slice(0, 3).map((item, index) => <span key={item.name}><i style={{ background: CHART_COLORS[index] }} />{item.name}</span>)}
                </div>
              </div>
              <div className="chart-block">
                <h3>Focal length</h3>
                <div className="chart-wrap">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={focalData} margin={{ top: 7, right: 2, left: -28, bottom: 0 }}>
                      <XAxis dataKey="name" tick={{ fontSize: 9, fill: "#67706c" }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "#67706c" }} axisLine={false} tickLine={false} />
                      <ChartTooltip contentStyle={{ borderRadius: 4, border: "1px solid #d6ddd9", fontSize: 12 }} />
                      <Bar dataKey="value" fill="#3d72a4" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </section>

          <section className="panel-section timeline-section">
            <div className="section-title"><Info size={16} /><h2>タイムライン</h2><span>{visibleLocationCount}/{photos.filter((photo) => photo.lat != null && photo.lng != null).length} on map</span></div>
            <div className="map-date-filter">
              <label className="date-input-wrap">
                <CalendarDays size={15} />
                <select
                  value={mapDate}
                  onChange={(event) => filterMapByDate(event.target.value)}
                  disabled={!mapDateOptions.length}
                  aria-label="地図に表示する撮影日"
                >
                  <option value="">撮影日を選択</option>
                  {mapDateOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}（{option.count}枚）</option>
                  ))}
                </select>
              </label>
              <button type="button" className="show-all-button" onClick={showAllPhotosOnMap} title="すべての写真を地図に表示">
                <ListChecks size={15} /> すべて表示
              </button>
            </div>
            <div className="timeline-list">
              {photos.map((photo, index) => (
                <div key={photo.id} className={`timeline-item ${photo.id === selected?.id ? "is-active" : ""} ${visiblePhotoIds.has(photo.id) ? "" : "is-map-hidden"}`}>
                  <button type="button" className="timeline-select" onClick={() => setSelectedId(photo.id)}>
                    <span className="timeline-index">{String(index + 1).padStart(2, "0")}</span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt="" />
                    <span className="timeline-copy">
                      <strong>{photo.place}</strong>
                      <small>{formatDate(photo.date)}</small>
                    </span>
                    <span className="timeline-gear">
                      <strong>{photo.camera}</strong>
                      <small>{[photo.focalLength && `${photo.focalLength}mm`, photo.aperture && `f/${photo.aperture}`, photo.shutter && `${photo.shutter}s`, photo.iso && `ISO ${photo.iso}`].filter(Boolean).join(" · ") || photo.lens}</small>
                    </span>
                  </button>
                  <label className="map-visibility-check" title={photo.lat == null || photo.lng == null ? "位置情報がないため地図に表示できません" : "地図への表示を切り替え"}>
                    <input
                      type="checkbox"
                      checked={visiblePhotoIds.has(photo.id)}
                      disabled={photo.lat == null || photo.lng == null}
                      onChange={(event) => setPhotoMapVisibility(photo, event.target.checked)}
                      aria-label={`${photo.name}を地図に表示`}
                    />
                  </label>
                </div>
              ))}
              {!photos.length && <div className="empty-state"><Camera size={24} /><span>写真を追加すると、ここに旅程が並びます</span></div>}
            </div>
          </section>
        </aside>
      </div>
      {viewerPhoto && <PhotoViewer photo={viewerPhoto} onClose={() => setViewerPhotoId(null)} />}
      {isAlbumOpen && <AlbumExporter photos={albumPhotos} onClose={() => setIsAlbumOpen(false)} />}
      {isVideoOpen && <VideoExporter photos={albumPhotos} onClose={() => setIsVideoOpen(false)} />}
    </main>
  );
}
