'use client';

import { useEffect, useRef, useState } from 'react';
import type { Piece } from '@/lib/cutting/binpacking';
import { stripArea, toPhotoBox, type PhotoBox } from '@/lib/vision/line-boxes';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

/** One line cut out of the photo and put upright, or null when the browser cannot. */
function cutStrip(image: HTMLImageElement, box: PhotoBox): string | null {
  const area = stripArea(box, { width: image.naturalWidth, height: image.naturalHeight });
  const sideways = box.turn === 90 || box.turn === 270;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? area.height : area.width;
  canvas.height = sideways ? area.width : area.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((box.turn * Math.PI) / 180);
  ctx.drawImage(image, area.x, area.y, area.width, area.height, -area.width / 2, -area.height / 2, area.width, area.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * For each piece read on a photo still held by this page, its line cut out of
 * that photo. `photos` are the sheets in order (`Piece.scanIndex` counts from
 * 1), null for one whose full image is not in memory. A strip is cut once:
 * typing in the list does not cut it again.
 */
export function usePhotoStrips(pieces: readonly Piece[], photos: readonly (string | null)[]): (piece: Piece) => string | null {
  // Per photo, then per frame: a sheet removed or moved keeps its strips.
  const cache = useRef(new Map<string, Map<string, string | null>>());
  const [, setCut] = useState(0);

  const find = (piece: Piece): { photo: string; box: PhotoBox; key: string } | null => {
    const photo = typeof piece.scanIndex === 'number' ? photos[piece.scanIndex - 1] : null;
    const box = photo ? toPhotoBox(piece.photoBox) : undefined;
    return photo && box ? { photo, box, key: Object.values(box).join() } : null;
  };

  useEffect(() => {
    const wanted = new Map<string, Map<string, PhotoBox>>();
    for (const piece of pieces) {
      const line = find(piece);
      if (!line || cache.current.get(line.photo)?.has(line.key)) continue;
      if (!wanted.has(line.photo)) wanted.set(line.photo, new Map());
      wanted.get(line.photo)?.set(line.key, line.box);
    }
    for (const photo of Array.from(cache.current.keys())) if (!photos.includes(photo)) cache.current.delete(photo);
    wanted.forEach((boxes, photo) => {
      const strips = cache.current.get(photo) ?? new Map<string, string | null>();
      cache.current.set(photo, strips);
      // Taken before the image loads: the next render does not ask again.
      boxes.forEach((_box, key) => strips.set(key, null));
      loadImage(photo)
        .then((image) => {
          boxes.forEach((box, key) => strips.set(key, cutStrip(image, box)));
          setCut((n) => n + 1);
        })
        // The strips are a help: without them the list works as before.
        .catch(() => {});
    });
  });

  return (piece) => {
    const line = find(piece);
    return line ? cache.current.get(line.photo)?.get(line.key) ?? null : null;
  };
}
