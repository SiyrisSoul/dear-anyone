import type { QualityTier } from '../types';

export interface Insets {
  controls: number;
  cover: number;
  top: number;
  left: number;
  right: number;
}

export const NO_INSETS: Insets = { controls: 0, cover: 0, top: 0, left: 0, right: 0 };

export interface Framing {
  /** Target projected width of the writing surface, in CSS pixels. */
  pageWidth: number;
  heightScale: number;
  coverWidth: number;
  insets: Insets;
}

export function frameJournal(width: number, height: number, insets: Insets = NO_INSETS): Framing {
  const availableWidth = Math.max(1, width - insets.left - insets.right);
  const availableHeight = Math.max(1, height - insets.top - insets.controls);
  const ratio = availableHeight / availableWidth;

  // Change the paper stock with the reading area. Texture and mesh always have
  // the same aspect, so a handwritten letter stays round after a rotation.
  const wide = Math.min(1, Math.max(0, (height - 360) / 380));
  const heightScale = Math.min(1.54, Math.max(0.66 + wide * 0.27, ratio * 1.03));
  const pageWidth = Math.max(1, Math.min(
    availableWidth * (heightScale > 1.2 ? 0.82 : 0.853),
    availableHeight * 0.85 / heightScale,
  ));
  const coverWidth = Math.max(1, Math.min(
    availableWidth * (heightScale > 1.2 ? 0.766 : 0.799),
    (height - insets.top - insets.cover) * (height < 500 ? .782 : .804) / heightScale,
  ));
  return { pageWidth, coverWidth, heightScale, insets };
}

export function pageTextureSize(frame: Framing, tier: QualityTier, dpr: number) {
  const limit = { ultra: 2688, high: 2048, medium: 1600, low: 1344 }[tier];
  const width = Math.min(
    Math.max(1024, Math.ceil(frame.pageWidth * Math.max(dpr * 1.25, 2) / 128) * 128),
    limit / Math.max(1, frame.heightScale),
  );
  const widthPx = Math.round(width);
  return { widthPx, heightPx: Math.round(widthPx * frame.heightScale) };
}
