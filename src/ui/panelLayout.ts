/** 左右面板的宽度：默认值、边界与本地持久化。 */

export type PanelSide = 'left' | 'right';

export interface PanelWidths {
  library: number;
  inspector: number;
}

export const PANEL_WIDTHS_KEY = 'bitmapstudio.panels.v1';

export const PANEL_LIMITS: Record<PanelSide, { min: number; max: number }> = {
  left: { min: 180, max: 380 },
  right: { min: 260, max: 460 },
};

const CENTER_MIN = 360;
const SPLITTER_TOTAL = 10;

const viewportWidth = (): number => (typeof window === 'undefined' ? 1280 : window.innerWidth || 1280);

/** 窄屏时沿用原来的紧凑默认值，宽屏用原来的 236 / 308。 */
export function defaultPanelWidths(): PanelWidths {
  const narrow = viewportWidth() <= 1180;
  return { library: narrow ? 208 : 236, inspector: narrow ? 280 : 308 };
}

/**
 * 把宽度夹在“面板自己的边界”和“中间画布至少保留 360px”之间。
 * 视口过窄时优先保证 min，允许画布暂时被压缩。
 */
export function clampPanelWidth(side: PanelSide, width: number, otherWidth: number): number {
  const limits = PANEL_LIMITS[side];
  const numeric = Number.isFinite(width) ? Math.round(width) : limits.min;
  const narrow = viewportWidth() <= 900;
  // 900px 以下右栏隐藏：右栏只保留自身边界，左栏不再为它让宽度。
  if (narrow && side === 'right') return Math.max(limits.min, Math.min(limits.max, numeric));
  const occupied = narrow ? 0 : otherWidth;
  const maxByViewport = viewportWidth() - occupied - CENTER_MIN - SPLITTER_TOTAL;
  return Math.max(limits.min, Math.min(limits.max, maxByViewport, numeric));
}

export function loadPanelWidths(): PanelWidths {
  const fallback = defaultPanelWidths();
  if (typeof window === 'undefined') return fallback;

  let stored: Partial<PanelWidths> | null = null;
  try {
    const raw = window.localStorage.getItem(PANEL_WIDTHS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PanelWidths>;
      if (typeof parsed.library === 'number' || typeof parsed.inspector === 'number') stored = parsed;
    }
  } catch {
    /* 本地存储不可用时用默认值 */
  }

  if (!stored) return fallback;
  const library = clampPanelWidth('left', stored.library ?? fallback.library, stored.inspector ?? fallback.inspector);
  const inspector = clampPanelWidth('right', stored.inspector ?? fallback.inspector, library);
  return { library, inspector };
}

export function savePanelWidths(widths: PanelWidths): void {
  try {
    window.localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(widths));
  } catch {
    /* ignore quota / privacy mode */
  }
}
