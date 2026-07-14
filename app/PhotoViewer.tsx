"use client";

import { PointerEvent, useEffect, useRef, useState, WheelEvent } from "react";
import { Maximize2, Minus, Plus, RotateCcw, X } from "lucide-react";
import type { PhotoRecord } from "./TravelMap";

type PhotoViewerProps = {
  photo: PhotoRecord;
  onClose: () => void;
};

const MIN_SCALE = 1;
const MAX_SCALE = 6;

export default function PhotoViewer({ photo, onClose }: PhotoViewerProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ pointerX: number; pointerY: number; imageX: number; imageY: number } | null>(null);

  function setZoom(nextScale: number) {
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale));
    setScale(clamped);
    if (clamped === 1) setOffset({ x: 0, y: 0 });
  }

  function resetView() {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "+" || event.key === "=") setZoom(scale + 0.5);
      if (event.key === "-") setZoom(scale - 0.5);
      if (event.key === "0") resetView();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, scale]);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (scale <= 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { pointerX: event.clientX, pointerY: event.clientY, imageX: offset.x, imageY: offset.y };
    setDragging(true);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;
    setOffset({
      x: dragStart.current.imageX + event.clientX - dragStart.current.pointerX,
      y: dragStart.current.imageY + event.clientY - dragStart.current.pointerY,
    });
  }

  function endDrag() {
    dragStart.current = null;
    setDragging(false);
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    setZoom(scale + (event.deltaY < 0 ? 0.35 : -0.35));
  }

  const details = [
    photo.camera,
    photo.focalLength && `${photo.focalLength}mm`,
    photo.aperture && `f/${photo.aperture}`,
    photo.shutter && `${photo.shutter}s`,
    photo.iso && `ISO ${photo.iso}`,
  ].filter(Boolean).join(" · ");

  return (
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label={`${photo.name}の拡大表示`}>
      <div className="viewer-topbar">
        <div className="viewer-title">
          <strong>{photo.place}</strong>
          <span>{details}</span>
        </div>
        <div className="viewer-tools">
          <button type="button" onClick={() => setZoom(scale - 0.5)} disabled={scale <= MIN_SCALE} title="縮小" aria-label="縮小"><Minus size={18} /></button>
          <span>{Math.round(scale * 100)}%</span>
          <button type="button" onClick={() => setZoom(scale + 0.5)} disabled={scale >= MAX_SCALE} title="拡大" aria-label="拡大"><Plus size={18} /></button>
          <button type="button" onClick={resetView} title="表示をリセット" aria-label="表示をリセット"><RotateCcw size={17} /></button>
          <button type="button" onClick={onClose} title="閉じる" aria-label="閉じる"><X size={20} /></button>
        </div>
      </div>
      <div
        className={`viewer-stage ${scale > 1 ? "can-pan" : ""} ${dragging ? "is-dragging" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
        onDoubleClick={() => setZoom(scale === 1 ? 2.5 : 1)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.url}
          alt={photo.name}
          draggable={false}
          style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})` }}
        />
        {scale === 1 && <div className="viewer-zoom-cue"><Maximize2 size={15} /> ダブルクリックで拡大</div>}
      </div>
    </div>
  );
}
