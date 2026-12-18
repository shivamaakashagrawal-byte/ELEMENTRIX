const TARGET_WIDTH = 3840;
const TARGET_HEIGHT = 2160;

// Ultra targets a 4K render buffer when the viewport and GPU budget allow it.
// The other presets retain the display's native pixel ratio with sensible caps.
export function getRenderScale(width, height, preset = 'high', devicePixelRatio = 1) {
  const rawWidth = Number(width);
  const rawHeight = Number(height);
  if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight) || rawWidth <= 0 || rawHeight <= 0) return 1;
  const w = rawWidth;
  const h = rawHeight;
  const dpr = Math.max(1, Number(devicePixelRatio) || 1);

  if (preset === 'ultra') return Math.max(1, Math.min(2.5, TARGET_WIDTH / w, TARGET_HEIGHT / h));
  if (preset === 'balanced') return Math.min(dpr, 1.25);
  if (preset === 'performance') return Math.min(dpr, 1);
  return Math.min(dpr, 1.75);
}
