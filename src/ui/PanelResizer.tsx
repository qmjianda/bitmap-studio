import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { PanelSide } from './panelLayout';

interface PanelResizerProps {
  side: PanelSide;
  width: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
  onReset: () => void;
}

/**
 * 面板之间的竖向拖拽条。
 * 指针拖动改宽度；双击恢复默认；聚焦后用左右方向键（Shift 加速）微调。
 */
export function PanelResizer({ side, width, min, max, onChange, onReset }: PanelResizerProps) {
  const [active, setActive] = useState(false);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    if (!active) return;

    const onMove = (e: PointerEvent) => {
      const start = drag.current;
      if (!start) return;
      const delta = e.clientX - start.startX;
      onChangeRef.current(start.startWidth + (side === 'left' ? delta : -delta));
    };
    const stop = () => {
      drag.current = null;
      setActive(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    document.body.classList.add('is-resizing');
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      document.body.classList.remove('is-resizing');
    };
  }, [active, side]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* jsdom 等环境不支持捕获，窗口监听已经足够 */
    }
    drag.current = { startX: e.clientX, startWidth: width };
    setActive(true);
  };

  const nudge = (delta: number) => {
    onChangeRef.current(Math.max(min, Math.min(max, widthRef.current + delta)));
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 20 : 4;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      nudge(side === 'left' ? -step : step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      nudge(side === 'left' ? step : -step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      nudge(-10000);
    } else if (e.key === 'End') {
      e.preventDefault();
      nudge(10000);
    }
  };

  return (
    <div
      className={`resizer resizer--${side}${active ? ' is-active' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`调整${side === 'left' ? '位图库' : '属性面板'}宽度`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width)}
      aria-valuetext={`${Math.round(width)} 像素`}
      tabIndex={0}
      title="拖动调整宽度，双击恢复默认；聚焦后可用左右方向键微调"
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
