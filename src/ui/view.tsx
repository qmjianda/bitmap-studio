import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Format } from '../model/types';

const PREFS_KEY = 'bitmapstudio.prefs.v1';

interface Prefs {
  zoom: number;
  format: Format;
  showValueInCells: boolean;
}

const DEFAULTS: Prefs = { zoom: 1, format: 'hex', showValueInCells: true };

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      zoom: typeof p.zoom === 'number' && p.zoom >= 0.5 && p.zoom <= 2 ? p.zoom : DEFAULTS.zoom,
      format: p.format === 'dec' || p.format === 'bin' ? p.format : 'hex',
      showValueInCells: p.showValueInCells !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

interface ViewValue {
  zoom: number;
  setZoom: (z: number) => void;
  format: Format;
  setFormat: (f: Format) => void;
  showValueInCells: boolean;
  setShowValueInCells: (v: boolean) => void;
  fitSignal: number;
  requestFit: () => void;
  focusNameSignal: number;
  requestFocusName: () => void;
  /** 位翻转调试：点击网格单元直接翻转该位，而不是选择/拖拽字段 */
  debug: boolean;
  setDebug: (v: boolean) => void;
}

const ViewContext = createContext<ViewValue | null>(null);

export function ViewProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [fitSignal, setFitSignal] = useState(0);
  const [focusNameSignal, setFocusNameSignal] = useState(0);
  const [debug, setDebug] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* 忽略 */
    }
  }, [prefs]);

  const value = useMemo<ViewValue>(
    () => ({
      zoom: prefs.zoom,
      setZoom: (zoom: number) => setPrefs((p) => ({ ...p, zoom: Math.max(0.5, Math.min(2, zoom)) })),
      format: prefs.format,
      setFormat: (format: Format) => setPrefs((p) => ({ ...p, format })),
      showValueInCells: prefs.showValueInCells,
      setShowValueInCells: (showValueInCells: boolean) => setPrefs((p) => ({ ...p, showValueInCells })),
      fitSignal,
      requestFit: () => setFitSignal((n) => n + 1),
      focusNameSignal,
      requestFocusName: () => setFocusNameSignal((n) => n + 1),
      debug,
      setDebug,
    }),
    [prefs, fitSignal, focusNameSignal, debug],
  );

  return <ViewContext.Provider value={value}>{children}</ViewContext.Provider>;
}

export function useView(): ViewValue {
  const ctx = useContext(ViewContext);
  if (!ctx) throw new Error('useView must be used inside ViewProvider');
  return ctx;
}
