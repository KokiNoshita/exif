"use client";

import { Download, Image as ImageIcon, LayoutGrid, RectangleVertical, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PhotoRecord } from "./TravelMap";

type AlbumExporterProps = {
  photos: PhotoRecord[];
  onClose: () => void;
};

type AlbumFormat = "portrait" | "square";

const FORMATS: Record<AlbumFormat, { width: number; height: number; label: string }> = {
  portrait: { width: 1200, height: 1500, label: "縦 4:5" },
  square: { width: 1200, height: 1200, label: "正方形" },
};
const albumImageCache = new Map<string, Promise<HTMLImageElement | null>>();

function formatAlbumDate(value?: string) {
  if (!value) return "DATE UNKNOWN";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function getDateRange(photos: PhotoRecord[]) {
  const dates = photos
    .map((photo) => photo.date ? new Date(photo.date) : null)
    .filter((date): date is Date => Boolean(date && !Number.isNaN(date.getTime())))
    .sort((left, right) => left.getTime() - right.getTime());
  if (!dates.length) return "撮影日情報なし";
  const first = formatAlbumDate(dates[0].toISOString());
  const last = formatAlbumDate(dates[dates.length - 1].toISOString());
  return first === last ? first : `${first} - ${last}`;
}

function truncateText(context: CanvasRenderingContext2D, value: string, maxWidth: number) {
  if (context.measureText(value).width <= maxWidth) return value;
  let output = value;
  while (output.length && context.measureText(`${output}...`).width > maxWidth) output = output.slice(0, -1);
  return `${output}...`;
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

async function loadAlbumImage(url: string) {
  const cached = albumImageCache.get(url);
  if (cached) return cached;
  const request = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    if (url.startsWith("http")) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
  albumImageCache.set(url, request);
  return request;
}

export default function AlbumExporter({ photos, onClose }: AlbumExporterProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [title, setTitle] = useState("MY JOURNEY");
  const [format, setFormat] = useState<AlbumFormat>("portrait");
  const [isRendering, setIsRendering] = useState(true);
  const [exportStatus, setExportStatus] = useState<"idle" | "saved" | "error">("idle");

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    async function renderAlbum() {
      setIsRendering(true);
      setExportStatus("idle");
      await document.fonts.ready;
      const images = await Promise.all(photos.map((photo) => loadAlbumImage(photo.url)));
      if (cancelled || !canvasRef.current) return;

      const { width, height } = FORMATS[format];
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = width;
      canvas.height = height;

      context.fillStyle = "#f4f6f2";
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#17201d";
      context.fillRect(0, 0, width, 18);

      const margin = 64;
      const headerHeight = 174;
      const footerHeight = 70;
      const contentTop = margin + headerHeight;
      const contentHeight = height - contentTop - footerHeight - margin;
      const count = Math.max(1, photos.length);
      const columns = count <= 2 ? count : count <= 6 ? 2 : count <= 12 ? 3 : 4;
      const rows = Math.ceil(count / columns);
      const gap = count > 12 ? 10 : 16;
      const tileWidth = (width - margin * 2 - gap * (columns - 1)) / columns;
      const tileHeight = (contentHeight - gap * (rows - 1)) / rows;
      const captionHeight = Math.min(72, Math.max(42, tileHeight * 0.2));

      context.fillStyle = "#18776a";
      context.fillRect(margin, 60, 42, 8);
      context.fillStyle = "#17201d";
      context.font = `700 58px ${getComputedStyle(document.body).fontFamily}`;
      context.fillText(truncateText(context, title.trim() || "MY JOURNEY", width - margin * 2), margin, 126);
      context.fillStyle = "#61706a";
      context.font = `500 22px ${getComputedStyle(document.body).fontFamily}`;
      context.fillText(getDateRange(photos), margin, 166);
      context.textAlign = "right";
      context.fillStyle = "#18776a";
      context.font = `700 20px ${getComputedStyle(document.body).fontFamily}`;
      context.fillText(`${photos.length} PHOTOS`, width - margin, 166);
      context.textAlign = "left";

      photos.forEach((photo, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = margin + column * (tileWidth + gap);
        const y = contentTop + row * (tileHeight + gap);
        const imageHeight = tileHeight - captionHeight;

        context.fillStyle = "#dfe5e1";
        context.fillRect(x, y, tileWidth, imageHeight);
        if (images[index]) {
          drawImageCover(context, images[index], x, y, tileWidth, imageHeight);
        } else {
          context.fillStyle = "#73807a";
          context.font = `600 18px ${getComputedStyle(document.body).fontFamily}`;
          context.textAlign = "center";
          context.fillText("IMAGE", x + tileWidth / 2, y + imageHeight / 2);
          context.textAlign = "left";
        }

        context.fillStyle = "#ffffff";
        context.fillRect(x, y + imageHeight, tileWidth, captionHeight);
        context.fillStyle = "#e39735";
        context.fillRect(x, y + imageHeight, 8, captionHeight);
        context.fillStyle = "#17201d";
        context.font = `700 ${captionHeight < 52 ? 15 : 18}px ${getComputedStyle(document.body).fontFamily}`;
        const place = `${String(index + 1).padStart(2, "0")}  ${photo.place}`;
        context.fillText(truncateText(context, place, tileWidth - 34), x + 22, y + imageHeight + captionHeight * 0.43);
        if (captionHeight >= 52) {
          context.fillStyle = "#6c7772";
          context.font = `500 14px ${getComputedStyle(document.body).fontFamily}`;
          context.fillText(formatAlbumDate(photo.date), x + 22, y + imageHeight + captionHeight * 0.75);
        }
      });

      context.fillStyle = "#65716c";
      context.font = `600 16px ${getComputedStyle(document.body).fontFamily}`;
      context.fillText("EXIF JOURNEY", margin, height - 40);
      context.textAlign = "right";
      context.fillText("TRAVEL LOG", width - margin, height - 40);
      context.textAlign = "left";
      setIsRendering(false);
    }
    void renderAlbum();
    return () => { cancelled = true; };
  }, [format, photos, title]);

  function downloadAlbum() {
    const canvas = canvasRef.current;
    if (!canvas || isRendering) return;
    try {
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `exif-journey-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportStatus("saved");
    } catch {
      setExportStatus("error");
    }
  }

  return (
    <div className="album-exporter" role="dialog" aria-modal="true" aria-label="旅のアルバムを作成">
      <header className="album-toolbar">
        <div className="album-heading"><LayoutGrid size={19} /><strong>旅のアルバム</strong><span>{photos.length}枚を使用</span></div>
        <label className="album-title-input">
          <span>タイトル</span>
          <input value={title} maxLength={32} onChange={(event) => setTitle(event.target.value)} aria-label="アルバムのタイトル" />
        </label>
        <div className="album-format-control" aria-label="画像サイズ">
          {(Object.keys(FORMATS) as AlbumFormat[]).map((value) => (
            <button key={value} type="button" className={format === value ? "is-active" : ""} onClick={() => setFormat(value)} title={FORMATS[value].label} aria-label={FORMATS[value].label}>
              {value === "portrait" ? <RectangleVertical size={17} /> : <ImageIcon size={17} />}
              <span>{FORMATS[value].label}</span>
            </button>
          ))}
        </div>
        <span className={`album-export-status ${exportStatus === "error" ? "is-error" : ""}`} role="status">
          {exportStatus === "saved" ? "保存しました" : exportStatus === "error" ? "画像を保存できません" : ""}
        </span>
        <button type="button" className="album-download-button" onClick={downloadAlbum} disabled={isRendering}><Download size={17} /> PNG保存</button>
        <button type="button" className="album-close-button" onClick={onClose} title="閉じる" aria-label="閉じる"><X size={20} /></button>
      </header>
      <div className="album-stage">
        <canvas ref={canvasRef} className={format === "square" ? "is-square" : ""} aria-label="生成されたアルバム画像" />
        {isRendering && <div className="album-rendering">アルバムを作成中</div>}
      </div>
    </div>
  );
}
