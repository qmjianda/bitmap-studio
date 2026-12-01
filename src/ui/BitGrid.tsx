import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Bitmap, Field } from '../model/types';
import {
  bitAtCell,
  createField,
  fieldRect,
  rowOfBit,
  uniqueFieldName,
} from '../model/doc';
import { parseBigInt, toHexWidth } from '../model/bits';
import { canPlace, makeNotice, useEditor } from '../store/editor';
import { useView } from './view';
import { Kbd, Menu, type MenuItemDef } from './primitives';

/* ------------------------------- 布局常量 ------------------------------- */

const BASE_CELL = 30;
const BASE_ROW = 40;
const LABEL_W = 118;
const HEADER_H = 24;
const EDGE_SCROLL = 52;

/** 滚动容器；jsdom / 老浏览器没有 Element.scrollTo，退回直接赋值。 */
function smoothScroll(el: HTMLElement, pos: { left?: number; top?: number }) {
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ ...pos, behavior: 'smooth' });
    return;
  }
  if (pos.left !== undefined) el.scrollLeft = pos.left;
  if (pos.top !== undefined) el.scrollTop = pos.top;
}

type DragKind = 'create' | 'move' | 'resize-l' | 'resize-r';

interface Rect {
  id: string;
  row: number;
  col: number;
  span: number;
}

interface DragSession {
  kind: DragKind;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  pointer: { x: number; y: number };
  anchorRow: number;
  anchorCol: number;
  origin: Rect[];
  deltaCols: number;
  candidate: Array<{ id: string; startBit: number; width: number }> | null;
  valid: boolean;
  row: number;
  col: number;
}

interface DragView {
  kind: DragKind;
  row: number;
  col: number;
  span: number;
  valid: boolean;
  label: string;
  movedIds: string[];
}

let clipboard: Field[] = [];

export function BitGrid() {
  const { state, dispatch, bitmap, slot, selected, issuesByField } = useEditor();
  const { zoom, setZoom, format, showValueInCells, requestFocusName, fitSignal, debug } = useView();
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  const [hover, setHover] = useState<{ row: number; col: number; bit: number } | null>(null);
  const [dragView, setDragView] = useState<DragView | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const autoScrollRaf = useRef<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; fieldId: string | null; bit: number } | null>(null);
  const [tip, setTip] = useState<{ field: Field; x: number; y: number } | null>(null);
  const tipTimer = useRef<number | null>(null);

  const cell = Math.max(14, Math.round(BASE_CELL * zoom));
  const rowH = Math.max(24, Math.round(BASE_ROW * zoom));

  /* --------------------------- 自动适配宽度 --------------------------- */
  const fitted = useRef<Set<string>>(new Set());

  const fitWidth = useCallback(
    (maxZoom: number) => {
      const el = scrollRef.current;
      if (!el || !bitmap) return;
      const avail = el.clientWidth - LABEL_W - 24;
      if (avail <= 0) return;
      const want = avail / (bitmap.bitsPerRow * BASE_CELL);
      setZoom(Math.max(0.5, Math.min(maxZoom, Math.floor(want * 20) / 20)));
    },
    [bitmap, setZoom],
  );

  useEffect(() => {
    if (!bitmap) return;
    if (fitted.current.has(bitmap.id)) return;
    fitWidth(1);
    fitted.current.add(bitmap.id);
  }, [bitmap, fitWidth]);

  useEffect(() => {
    if (fitSignal > 0) fitWidth(1.6);
    // 仅在显式请求适配时触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  /* ------------------------------ 坐标换算 ------------------------------ */

  const colAt = useCallback(
    (clientX: number): number => {
      const inner = innerRef.current;
      if (!inner || !bitmap) return 0;
      const rect = inner.getBoundingClientRect();
      const col = Math.floor((clientX - rect.left - LABEL_W) / cell);
      return Math.max(0, Math.min(bitmap.bitsPerRow - 1, col));
    },
    [bitmap, cell],
  );

  const rowAt = useCallback(
    (clientY: number): number => {
      const inner = innerRef.current;
      if (!inner || !bitmap) return 0;
      const rect = inner.getBoundingClientRect();
      const row = Math.floor((clientY - rect.top - HEADER_H) / rowH);
      return Math.max(0, Math.min(bitmap.rows - 1, row));
    },
    [bitmap, rowH],
  );

  const fieldAt = useCallback(
    (clientX: number, clientY: number): Field | null => {
      const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      const host = el?.closest?.('[data-fid]') as HTMLElement | null;
      if (!host || !bitmap) return null;
      const id = host.dataset.fid;
      return bitmap.fields.find((f) => f.id === id) ?? null;
    },
    [bitmap],
  );

  /* ------------------------------ 拖拽逻辑 ------------------------------ */

  const bitsFromCols = useCallback(
    (b: Bitmap, row: number, a: number, c: number) => {
      const lo = Math.min(a, c);
      const hi = Math.max(a, c);
      const bitA = bitAtCell(b, row, lo);
      const bitB = bitAtCell(b, row, hi);
      const startBit = Math.min(bitA, bitB);
      return { startBit, width: Math.abs(bitA - bitB) + 1 };
    },
    [],
  );

  const overlaps = useCallback((b: Bitmap, exclude: Set<string>, ranges: Array<{ startBit: number; width: number }>) => {
    const others = b.fields.filter((f) => !exclude.has(f.id));
    return ranges.some((r) =>
      others.some((o) => r.startBit < o.startBit + o.width && o.startBit < r.startBit + r.width),
    );
  }, []);

  const compute = useCallback(
    (session: DragSession): DragSession => {
      const b = bitmap;
      if (!b) return session;
      const s: DragSession = { ...session };
      const col = colAt(s.pointer.x);
      s.col = col;

      if (s.kind === 'create') {
        const { startBit, width } = bitsFromCols(b, s.anchorRow, s.anchorCol, col);
        // 向左拖与向右拖要给出同一个矩形：锚点不一定是最左列
        s.col = Math.min(s.anchorCol, col);
        s.row = s.anchorRow;
        s.candidate = [{ id: 'new', startBit, width }];
        s.valid = canPlace(b, startBit, width);
      } else if (s.kind === 'move') {
        const moved = new Set(s.origin.map((o) => o.id));
        let lo = -Infinity;
        let hi = Infinity;
        for (const o of s.origin) {
          lo = Math.max(lo, -o.col);
          hi = Math.min(hi, b.bitsPerRow - o.span - o.col);
        }
        const rawDelta = col - s.anchorCol;
        const delta = Math.max(lo, Math.min(hi, rawDelta));
        s.deltaCols = delta;
        s.row = s.origin[0].row;
        s.col = s.origin[0].col + delta;
        s.candidate = s.origin.map((o) => {
          const bits = bitsFromCols(b, o.row, o.col + delta, o.col + delta + o.span - 1);
          return { id: o.id, startBit: bits.startBit, width: bits.width };
        });
        s.valid = !overlaps(b, moved, s.candidate);
      } else {
        const o = s.origin[0];
        if (!o) return s;
        let colStart = o.col;
        let colEnd = o.col + o.span - 1;
        if (s.kind === 'resize-l') colStart = Math.min(col, colEnd);
        else colEnd = Math.max(col, colStart);
        const bits = bitsFromCols(b, o.row, colStart, colEnd);
        s.row = o.row;
        s.col = colStart;
        s.candidate = [{ id: o.id, startBit: bits.startBit, width: bits.width }];
        s.valid = !overlaps(b, new Set([o.id]), s.candidate);
      }
      return s;
    },
    [bitmap, colAt, rowAt, bitsFromCols, overlaps],
  );

  const syncDragView = useCallback((s: DragSession | null) => {
    if (!s || !s.active || !s.candidate || !s.candidate.length) {
      setDragView(null);
      return;
    }
    const b = bitmap;
    if (!b) return;
    const c = s.candidate[0];
    const rect = s.kind === 'move' ? { row: s.row, col: s.col, span: s.origin[0]?.span ?? 1 } : { row: s.row, col: s.col, span: Math.max(1, Math.ceil(c.width)) };
    const bits = s.kind === 'move'
      ? bitsFromCols(b, s.row, s.col, s.col + (s.origin[0]?.span ?? 1) - 1)
      : { startBit: c.startBit, width: c.width };
    setDragView({
      kind: s.kind,
      row: rect.row,
      col: rect.col,
      span: s.kind === 'move' ? (s.origin[0]?.span ?? 1) : rect.span,
      valid: s.valid,
      label:
        bits.width <= 1
          ? `bit ${bits.startBit}`
          : `bit ${bits.startBit + bits.width - 1}:${bits.startBit} · ${bits.width}b`,
      movedIds: s.origin.map((o) => o.id),
    });
  }, [bitmap, bitsFromCols]);

  const stopAutoScroll = () => {
    if (autoScrollRaf.current !== null) {
      cancelAnimationFrame(autoScrollRaf.current);
      autoScrollRaf.current = null;
    }
  };

  const tickAutoScroll = useCallback(() => {
    const s = dragRef.current;
    const sc = scrollRef.current;
    if (!s || !sc) {
      autoScrollRaf.current = null;
      return;
    }
    const r = sc.getBoundingClientRect();
    let dx = 0;
    let dy = 0;
    if (s.pointer.x < r.left + EDGE_SCROLL) dx = -Math.ceil((r.left + EDGE_SCROLL - s.pointer.x) / 6);
    else if (s.pointer.x > r.right - EDGE_SCROLL) dx = Math.ceil((s.pointer.x - (r.right - EDGE_SCROLL)) / 6);
    if (s.pointer.y < r.top + EDGE_SCROLL) dy = -Math.ceil((r.top + EDGE_SCROLL - s.pointer.y) / 6);
    else if (s.pointer.y > r.bottom - EDGE_SCROLL) dy = Math.ceil((s.pointer.y - (r.bottom - EDGE_SCROLL)) / 6);
    if (dx || dy) {
      sc.scrollLeft += dx;
      sc.scrollTop += dy;
      const next = compute(s);
      dragRef.current = next;
      syncDragView(next);
      autoScrollRaf.current = requestAnimationFrame(tickAutoScroll);
    } else {
      autoScrollRaf.current = null;
    }
  }, [compute, syncDragView]);

  const finishDrag = useCallback(
    (commit: boolean) => {
      const s = dragRef.current;
      dragRef.current = null;
      stopAutoScroll();
      setDragView(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      if (!s || !commit) return;
      if (!s.active || !s.candidate || !s.valid) return;

      if (s.kind === 'create') {
        const c = s.candidate[0];
        const b = bitmap;
        if (!b || !canPlace(b, c.startBit, c.width)) return;
        const type = c.width === 1 ? 'flag' : 'uint';
        const field = createField(b, {
          startBit: c.startBit,
          width: c.width,
          type,
          name: uniqueFieldName(b, c.width === 1 ? `BIT_${c.startBit}` : `FIELD_${c.startBit}`),
        });
        dispatch({ t: 'field/add', field });
        return;
      }
      if (s.kind === 'move' && s.deltaCols === 0) return;
      dispatch({ t: 'field/geometry', changes: s.candidate });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bitmap, dispatch],
  );

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      const s = dragRef.current;
      if (!s) return;
      if (!s.active) {
        const dist = Math.hypot(e.clientX - s.startX, e.clientY - s.startY);
        if (dist < 4) return;
        s.active = true;
      }
      s.pointer = { x: e.clientX, y: e.clientY };
      const next = compute(s);
      dragRef.current = next;
      syncDragView(next);
      if (autoScrollRaf.current === null) tickAutoScroll();
    },
    [compute, syncDragView, tickAutoScroll],
  );

  const onPointerUp = useCallback(() => {
    finishDrag(true);
  }, [finishDrag]);

  const onPointerCancel = useCallback(() => {
    finishDrag(false);
  }, [finishDrag]);

  /* ------------------------------ 交互入口 ------------------------------ */

  const beginSession = (e: React.PointerEvent, session: DragSession) => {
    if (e.button !== 0) return;
    dragRef.current = session;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!bitmap || e.button !== 0) return;
    const target = e.target as HTMLElement;
    const scroll = scrollRef.current;
    if (!scroll) return;

    // 点在表头（位号）/行标签上不做拖拽：顺手回到寄存器属性
    if (target.closest('.grid-head') || target.closest('.row-label')) {
      scroll.focus();
      if (state.selIds.length) dispatch({ t: 'select', ids: [] });
      return;
    }

    e.preventDefault();
    scroll.focus();

    const rect = target.closest('[data-fid]') as HTMLElement | null;
    const handle = target.closest('[data-handle]') as HTMLElement | null;
    const col = colAt(e.clientX);
    const row = rowAt(e.clientY);
    dispatch({ t: 'cursor', pos: { row, col } });

    // 调试模式：点哪一位就翻哪一位，不做选择/拖拽
    if (debug) {
      const bit = bitAtCell(bitmap, row, col);
      const cur = parseBigInt(bitmap.value) ?? 0n;
      const next = cur ^ (1n << BigInt(bit));
      dispatch({ t: 'value/set', value: `0x${next.toString(16).toUpperCase()}` });
      return;
    }

    if (rect) {
      const id = rect.dataset.fid as string;
      const f = bitmap.fields.find((x) => x.id === id);
      if (!f) return;
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      if (additive) {
        const exists = state.selIds.includes(id);
        const ids = exists ? state.selIds.filter((x) => x !== id) : [...state.selIds, id];
        dispatch({ t: 'select', ids, primary: exists ? ids[ids.length - 1] ?? null : id });
      } else if (!state.selIds.includes(id)) {
        dispatch({ t: 'select', ids: [id], primary: id });
      } else if (state.selIds.length > 1) {
        dispatch({ t: 'select', ids: [id], primary: id });
      }

      const idsForDrag = additive
        ? state.selIds
        : state.selIds.includes(id)
          ? state.selIds
          : [id];
      const activeIds = idsForDrag.length ? idsForDrag : [id];
      const origin: Rect[] = activeIds
        .map((fid) => {
          const ff = bitmap.fields.find((x) => x.id === fid);
          if (!ff) return null;
          const r = fieldRect(bitmap, ff);
          return { id: ff.id, row: r.row, col: r.col, span: r.span };
        })
        .filter((x): x is Rect => !!x);

      const kind: DragKind = handle?.dataset.handle === 'l' ? 'resize-l' : handle?.dataset.handle === 'r' ? 'resize-r' : 'move';
      // 只读预览：允许点选，但不进入拖拽（避免拖了一半被 reducer 拦下的割裂感）
      if (state.readOnly) return;
      const originForDrag = kind === 'move' ? origin : [{ id: f.id, row: fieldRect(bitmap, f).row, col: fieldRect(bitmap, f).col, span: fieldRect(bitmap, f).span }];

      beginSession(e, {
        kind,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        pointer: { x: e.clientX, y: e.clientY },
        anchorRow: row,
        anchorCol: col,
        origin: originForDrag,
        deltaCols: 0,
        candidate: null,
        valid: true,
        row,
        col,
      });
      return;
    }

    // 空白：创建
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    if (!additive) dispatch({ t: 'select', ids: [], primary: null });
    if (state.readOnly) return;
    beginSession(e, {
      kind: 'create',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      pointer: { x: e.clientX, y: e.clientY },
      anchorRow: row,
      anchorCol: col,
      origin: [],
      deltaCols: 0,
      candidate: null,
      valid: true,
      row,
      col,
    });
  };

  const handlePointerMoveHover = (e: React.PointerEvent) => {
    if (!bitmap || dragRef.current) return;
    const col = colAt(e.clientX);
    const row = rowAt(e.clientY);
    setHover({ row, col, bit: bitAtCell(bitmap, row, col) });
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!bitmap) return;
    e.preventDefault();
    const target = e.target as HTMLElement;
    if (target.closest('.grid-head') || target.closest('.row-label')) return;
    const f = fieldAt(e.clientX, e.clientY);
    const col = colAt(e.clientX);
    const row = rowAt(e.clientY);
    setMenu({ x: e.clientX, y: e.clientY, fieldId: f?.id ?? null, bit: bitAtCell(bitmap, row, col) });
    if (f && !state.selIds.includes(f.id)) dispatch({ t: 'select', ids: [f.id], primary: f.id });
  };

  /* ------------------------------- 键盘 ------------------------------- */

  const scrollToField = useCallback(
    (f: Field) => {
      const sc = scrollRef.current;
      if (!sc || !bitmap) return;
      const r = fieldRect(bitmap, f);
      const left = LABEL_W + r.col * cell;
      const right = left + r.span * cell;
      const viewLeft = sc.scrollLeft + LABEL_W;
      const viewRight = sc.scrollLeft + sc.clientWidth;
      if (left < viewLeft + 8) smoothScroll(sc, { left: Math.max(0, left - LABEL_W - 24) });
      else if (right > viewRight - 8) smoothScroll(sc, { left: right - sc.clientWidth + 24 });
      const top = HEADER_H + r.row * rowH;
      const viewTop = sc.scrollTop + HEADER_H;
      const viewBottom = sc.scrollTop + sc.clientHeight;
      if (top < viewTop) smoothScroll(sc, { top: Math.max(0, top - HEADER_H - 12) });
      else if (top + rowH > viewBottom) smoothScroll(sc, { top: top + rowH - sc.clientHeight + 12 });
    },
    [bitmap, cell, rowH],
  );

  useEffect(() => {
    if (!bitmap || !state.primaryId) return;
    const f = bitmap.fields.find((x) => x.id === state.primaryId);
    if (f) scrollToField(f);
    // 仅在主选中项变化时滚动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.primaryId, bitmap?.id]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!bitmap) return;
    const meta = e.metaKey || e.ctrlKey;
    const key = e.key;

    if (meta && key.toLowerCase() === 'z') {
      e.preventDefault();
      dispatch({ t: e.shiftKey ? 'redo' : 'undo' });
      return;
    }
    if (meta && key.toLowerCase() === 'y') {
      e.preventDefault();
      dispatch({ t: 'redo' });
      return;
    }
    if (meta && key.toLowerCase() === 'a') {
      e.preventDefault();
      dispatch({ t: 'select', ids: bitmap.fields.map((f) => f.id), primary: bitmap.fields[0]?.id ?? null });
      return;
    }
    if (meta && key.toLowerCase() === 'd') {
      e.preventDefault();
      if (state.selIds.length) dispatch({ t: 'field/duplicate', ids: state.selIds });
      return;
    }
    if (meta && key.toLowerCase() === 'c') {
      if (!state.selIds.length) return;
      e.preventDefault();
      clipboard = selected.map((f) => ({ ...f }));
      dispatch({ t: 'notice', notice: { id: `c${Date.now()}`, text: `已复制 ${clipboard.length} 个字段`, tone: 'info' } });
      return;
    }
    if (meta && key.toLowerCase() === 'v') {
      if (!clipboard.length) return;
      e.preventDefault();
      dispatch({ t: 'field/paste', fields: clipboard.map((f) => ({ ...f })) });
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      if (!state.selIds.length) return;
      e.preventDefault();
      // 删除本身与撤销提示都由 reducer 负责；只读时 reducer 会拦下并给出提示
      dispatch({ t: 'delete/ask', pending: { kind: 'fields', ids: state.selIds, label: `${state.selIds.length} 个字段` } });
      return;
    }
    if (key === 'Escape') {
      if (dragRef.current) {
        finishDrag(false);
      } else if (state.selIds.length) {
        dispatch({ t: 'select', ids: [], primary: null });
      } else {
        dispatch({ t: 'cursor', pos: null });
      }
      return;
    }
    if (key === 'F1' || (meta && key === '/')) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('bs:help'));
      return;
    }
    if (key === 'F2') {
      if (!state.primaryId) return;
      e.preventDefault();
      requestFocusName();
      return;
    }
    if (key === 'Tab') {
      if (!bitmap.fields.length) return;
      e.preventDefault();
      const fields = [...bitmap.fields].sort((a, b) => a.startBit - b.startBit);
      const idx = fields.findIndex((f) => f.id === state.primaryId);
      const nextIdx = (idx + (e.shiftKey ? -1 : 1) + fields.length) % fields.length;
      const target = fields[nextIdx];
      dispatch({ t: 'select', ids: [target.id], primary: target.id });
      return;
    }
    if (key === 'Enter') {
      if (!state.cursor) return;
      e.preventDefault();
      const bit = bitAtCell(bitmap, state.cursor.row, state.cursor.col);
      const hit = bitmap.fields.find((f) => bit >= f.startBit && bit < f.startBit + f.width);
      if (hit) {
        dispatch({ t: 'select', ids: [hit.id], primary: hit.id });
      } else if (canPlace(bitmap, bit, 1)) {
        const field = createField(bitmap, { startBit: bit, width: 1, type: 'flag', name: uniqueFieldName(bitmap, `BIT_${bit}`) });
        dispatch({ t: 'field/add', field });
      }
      return;
    }

    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
    e.preventDefault();

    const dir = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : key === 'ArrowUp' ? -1 : 1;
    const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
    const bitDelta = horizontal ? (bitmap.bitOrder === 'msb' ? -dir : dir) : 0;

    if (state.selIds.length && state.primaryId) {
      const primary = bitmap.fields.find((f) => f.id === state.primaryId);
      if (!primary) return;
      if (e.shiftKey) {
        // 调整位宽（在显示方向的两端伸缩）
        const r = fieldRect(bitmap, primary);
        const grow = !e.altKey;
        let colStart = r.col;
        let colEnd = r.col + r.span - 1;
        if (horizontal) {
          if (grow) {
            if (dir < 0) colStart = Math.max(0, colStart - 1);
            else colEnd = Math.min(bitmap.bitsPerRow - 1, colEnd + 1);
          } else if (r.span > 1) {
            if (dir < 0) colStart = Math.min(colEnd, colStart + 1);
            else colEnd = Math.max(colStart, colEnd - 1);
          }
        } else if (grow) {
          if (dir < 0) colStart = Math.max(0, colStart - 1);
          else colEnd = Math.min(bitmap.bitsPerRow - 1, colEnd + 1);
        } else if (r.span > 1) {
          if (dir < 0) colStart = Math.min(colEnd, colStart + 1);
          else colEnd = Math.max(colStart, colEnd - 1);
        }
        const lo = bitAtCell(bitmap, r.row, Math.min(colStart, colEnd));
        const hi = bitAtCell(bitmap, r.row, Math.max(colStart, colEnd));
        const startBit = Math.min(lo, hi);
        const width = Math.abs(hi - lo) + 1;
        if (startBit === primary.startBit && width === primary.width) return;
        const valid = !bitmap.fields.some(
          (o) => o.id !== primary.id && startBit < o.startBit + o.width && o.startBit < startBit + width,
        );
        if (!valid) return;
        dispatch({ t: 'field/geometry', changes: [{ id: primary.id, startBit, width }] });
        return;
      }
      if (horizontal) {
        dispatch({ t: 'field/move', ids: state.selIds, delta: bitDelta * (meta ? 8 : 1) });
      } else {
        dispatch({ t: 'field/move', ids: state.selIds, delta: dir * bitmap.bitsPerRow });
      }
      return;
    }

    const cur = state.cursor ?? { row: 0, col: 0 };
    let row = cur.row;
    let col = cur.col;
    if (horizontal) {
      col += dir;
      if (col < 0) {
        row = Math.max(0, row - 1);
        col = bitmap.bitsPerRow - 1;
      } else if (col >= bitmap.bitsPerRow) {
        row = Math.min(bitmap.rows - 1, row + 1);
        col = 0;
      }
    } else {
      row += dir;
      row = Math.max(0, Math.min(bitmap.rows - 1, row));
    }
    dispatch({ t: 'cursor', pos: { row, col } });
  };

  /* ------------------------------- 渲染 ------------------------------- */

  const addr = useMemo(() => {
    if (!bitmap) return [];
    const base = slot?.start ?? 0n;
    const step = bitmap.bitsPerRow / 8;
    return Array.from({ length: bitmap.rows }, (_, i) => toHexWidth(base + BigInt(i * step), 8));
  }, [bitmap, slot]);

  const fieldIssues = (id: string) => issuesByField.get(id) ?? [];

  if (!bitmap) {
    return (
      <div className="grid-empty">
        <p>还没有位图</p>
      </div>
    );
  }

  const selectedSet = new Set(state.selIds);
  const bits = Array.from({ length: bitmap.bitsPerRow }, (_, i) => (bitmap.bitOrder === 'msb' ? bitmap.bitsPerRow - 1 - i : i));

  const menuItems: MenuItemDef[] = menu
    ? menu.fieldId
      ? [
          { key: 'rename', label: '重命名字段', kbd: 'F2', icon: 'edit', onSelect: () => requestFocusName() },
          { key: 'dup', label: '复制字段', kbd: 'Ctrl D', icon: 'copy', onSelect: () => dispatch({ t: 'field/duplicate', ids: state.selIds }) },
          { key: 'paste', label: '粘贴字段', kbd: 'Ctrl V', icon: 'layers', disabled: clipboard.length === 0, onSelect: () => dispatch({ t: 'field/paste', fields: clipboard.map((f) => ({ ...f })) }) },
          { key: 'd1', label: '', divider: true },
          { key: 'fill-l', label: '向左填充空闲位', onSelect: () => fillSide('l') },
          { key: 'fill-r', label: '向右填充空闲位', onSelect: () => fillSide('r') },
          { key: 'res', label: '切换为保留位', onSelect: () => flipReserved() },
          { key: 'd2', label: '', divider: true },
          { key: 'del', label: '删除字段', kbd: 'Del', icon: 'trash', danger: true, onSelect: () => dispatch({ t: 'delete/ask', pending: { kind: 'fields', ids: state.selIds, label: `${state.selIds.length} 个字段` } }) },
        ]
      : [
          { key: 'new1', label: '在光标处新建 1 bit', kbd: 'Enter', icon: 'plus', onSelect: () => createAt(1) },
          { key: 'new8', label: '新建 8 bit 字段', onSelect: () => createAt(8) },
          { key: 'paste', label: '粘贴字段', kbd: 'Ctrl V', disabled: clipboard.length === 0, onSelect: () => dispatch({ t: 'field/paste', fields: clipboard.map((f) => ({ ...f })) }) },
          { key: 'd1', label: '', divider: true },
          { key: 'all', label: '全选字段', kbd: 'Ctrl A', onSelect: () => dispatch({ t: 'select', ids: bitmap.fields.map((f) => f.id) }) },
        ]
    : [];

  function createAt(width: number) {
    if (!menu || !bitmap) return;
    const row = rowOfBit(bitmap, menu.bit);
    const rowStart = row * bitmap.bitsPerRow;
    let start = menu.bit;
    if (start + width - 1 >= rowStart + bitmap.bitsPerRow) start = rowStart + bitmap.bitsPerRow - width;
    for (let s = start; s >= rowStart; s -= 1) {
      if (canPlace(bitmap, s, width)) {
        start = s;
        break;
      }
    }
    if (!canPlace(bitmap, start, width)) {
      dispatch({ t: 'notice', notice: makeNotice('没有足够的空闲位', 'error') });
      return;
    }
    dispatch({
      t: 'field/add',
      field: createField(bitmap, { startBit: start, width, type: width === 1 ? 'flag' : 'uint', name: uniqueFieldName(bitmap, width === 1 ? `BIT_${start}` : `FIELD_${start}`) }),
    });
  }

  function flipReserved() {
    if (!bitmap) return;
    for (const id of state.selIds) {
      const f = bitmap.fields.find((x) => x.id === id);
      if (!f) continue;
      dispatch({ t: 'field/update', id, patch: { type: f.type === 'reserved' ? 'uint' : 'reserved' } });
    }
  }

  function fillSide(side: 'l' | 'r') {
    if (!bitmap) return;
    const changes: Array<{ id: string; startBit: number; width: number }> = [];
    for (const id of state.selIds) {
      const f = bitmap.fields.find((x) => x.id === id);
      if (!f) continue;
      const r = fieldRect(bitmap, f);
      let colStart = r.col;
      let colEnd = r.col + r.span - 1;
      const freeAt = (col: number) => {
        const bit = bitAtCell(bitmap, r.row, col);
        return !bitmap.fields.some((o) => o.id !== f.id && bit >= o.startBit && bit < o.startBit + o.width);
      };
      if (side === 'l') {
        while (colStart > 0 && freeAt(colStart - 1)) colStart -= 1;
      } else {
        while (colEnd < bitmap.bitsPerRow - 1 && freeAt(colEnd + 1)) colEnd += 1;
      }
      const lo = bitAtCell(bitmap, r.row, colStart);
      const hi = bitAtCell(bitmap, r.row, colEnd);
      changes.push({ id: f.id, startBit: Math.min(lo, hi), width: Math.abs(hi - lo) + 1 });
    }
    if (changes.length) dispatch({ t: 'field/geometry', changes });
  }

  const showTip = (f: Field, e: React.PointerEvent) => {
    if (tipTimer.current) window.clearTimeout(tipTimer.current);
    tipTimer.current = window.setTimeout(() => {
      setTip({ field: f, x: Math.min(e.clientX + 14, window.innerWidth - 280), y: e.clientY + 16 });
    }, 380);
  };
  const hideTip = () => {
    if (tipTimer.current) window.clearTimeout(tipTimer.current);
    setTip(null);
  };

  return (
    <div className="gridwrap">
      <div
        className={`grid-scroll${debug ? ' is-debug' : ''}${state.readOnly ? ' is-locked' : ''}`}
        ref={scrollRef}
        style={{ '--cell': `${cell}px`, '--row-h': `${rowH}px` } as CSSProperties}
        tabIndex={0}
        role="grid"
        aria-label={`${bitmap.name} 位域网格`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMoveHover}
        onPointerLeave={() => {
          setHover(null);
          hideTip();
        }}
        onKeyDown={handleKeyDown}
        onContextMenu={handleContextMenu}
      >
        <div className="grid-inner" ref={innerRef} style={{ width: LABEL_W + bitmap.bitsPerRow * cell }}>
          <div className="grid-head" style={{ height: HEADER_H }}>
            <div className="grid-corner" style={{ width: LABEL_W }}>
              <span>位号</span>
              <span className="corner-order">{bitmap.bitOrder === 'msb' ? 'MSB → LSB' : 'LSB → MSB'}</span>
            </div>
            <div className="grid-head-cells" style={{ width: bitmap.bitsPerRow * cell }}>
              {bits.map((bit) => (
                <div
                  key={bit}
                  className={`bit-head ${bit % 8 === 0 ? 'is-byte' : ''} ${hover?.bit === bit ? 'is-hot' : ''}`}
                  style={{ width: cell }}
                >
                  {cell >= 22 || bit % 4 === 0 ? bit : ''}
                </div>
              ))}
            </div>
          </div>

          {Array.from({ length: bitmap.rows }, (_, row) => {
            const rowFields = bitmap.fields.filter((f) => rowOfBit(bitmap, f.startBit) === row);
            const rowHovered = hover?.row === row;
            return (
              <div className={`grid-row ${rowHovered ? 'is-hover' : ''}`} key={row} style={{ height: rowH }}>
                <div className="row-label" style={{ width: LABEL_W, height: rowH }}>
                  <span className="row-name">{bitmap.bitsPerRow === 64 ? 'QWORD' : 'DW'}{row}</span>
                  <span className="row-addr">{addr[row]}</span>
                </div>
                <div className="row-cells" style={{ width: bitmap.bitsPerRow * cell, height: rowH }}>
                  {rowFields.map((f) => {
                    const r = fieldRect(bitmap, f);
                    const isSel = selectedSet.has(f.id);
                    const isPrimary = state.primaryId === f.id;
                    const dragging = dragView?.movedIds.includes(f.id);
                    const errs = fieldIssues(f.id).filter((i) => i.level === 'error');
                    const w = r.span * cell;
                    return (
                      <div
                        key={f.id}
                        data-fid={f.id}
                        className={[
                          'field',
                          `ft-${f.type}`,
                          isSel ? 'is-selected' : '',
                          isPrimary ? 'is-primary' : '',
                          dragging ? 'is-dragging' : '',
                          errs.length ? 'has-error' : '',
                          f.type === 'reserved' ? 'is-reserved' : '',
                        ].join(' ')}
                        style={{ left: r.col * cell + 2, top: Math.max(2, Math.round(rowH * 0.09)), width: Math.max(6, w - 4), height: rowH - Math.max(4, Math.round(rowH * 0.18)) }}
                        role="gridcell"
                        aria-label={`${f.name}，bit ${f.startBit + f.width - 1}:${f.startBit}`}
                        onPointerEnter={(e) => showTip(f, e)}
                        onPointerLeave={hideTip}
                      >
                        <div className="field-body">
                          {w > 34 ? <span className="field-name">{f.name}</span> : null}
                          {w > 86 && rowH > 30 ? (
                            <span className="field-sub">
                              {f.width > 1 ? `${f.startBit + f.width - 1}:${f.startBit}` : f.startBit}
                              {showValueInCells ? ` · ${fmtCellValue(bitmap, f, format)}` : ''}
                            </span>
                          ) : null}
                        </div>
                        {errs.length ? <span className="field-flag-err" title={errs[0].title} /> : null}
                        {isPrimary && isSel && !dragView ? (
                          <>
                            <span className="field-handle is-left" data-handle="l" />
                            <span className="field-handle is-right" data-handle="r" />
                          </>
                        ) : null}
                      </div>
                    );
                  })}

                  {dragView && dragView.row === row ? (
                    <div
                      className={`drag-ghost ${dragView.valid ? 'is-ok' : 'is-bad'}`}
                      style={{
                        left: dragView.col * cell + 2,
                        top: Math.max(2, Math.round(rowH * 0.09)),
                        width: Math.max(6, dragView.span * cell - 4),
                        height: rowH - Math.max(4, Math.round(rowH * 0.18)),
                      }}
                    >
                      <span className="drag-ghost-label">{dragView.label}</span>
                    </div>
                  ) : null}

                  {hover && hover.row === row && !dragView ? (
                    <div
                      className="cell-hover"
                      style={{ left: hover.col * cell, top: 0, width: cell, height: rowH }}
                    >
                      <span className="cell-hover-bit">{hover.bit}</span>
                    </div>
                  ) : null}

                  {state.cursor && state.cursor.row === row && !state.selIds.length ? (
                    <div
                      className="cursor-cell"
                      style={{ left: state.cursor.col * cell, top: 0, width: cell, height: rowH }}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}

          <div
            className="grid-paper"
            aria-hidden
            style={{
              left: LABEL_W,
              top: HEADER_H + bitmap.rows * rowH,
              width: bitmap.bitsPerRow * cell,
              '--cell': `${cell}px`,
              '--row-h': `${rowH}px`,
            } as CSSProperties}
          />
        </div>
      </div>

      {menu ? <Menu at={{ x: menu.x, y: menu.y }} items={menuItems} onClose={() => setMenu(null)} /> : null}

      {tip ? (
        <div className="hovertip" style={{ left: tip.x, top: tip.y }}>
          <div className="hovertip-head">
            <span className={`dot ft-${tip.field.type}`} />
            <strong>{tip.field.name}</strong>
            <span className="hovertip-bits">{formatBits(tip.field)}</span>
          </div>
          <div className="hovertip-meta">
            {tip.field.type.toUpperCase()} · {tip.field.access} · 复位 {tip.field.reset}
          </div>
          {tip.field.desc ? <p className="hovertip-desc">{tip.field.desc}</p> : null}
          {tip.field.type === 'enum' && tip.field.enums.trim() ? (
            <pre className="hovertip-enums">{tip.field.enums.trim().split(/\r?\n/).slice(0, 6).join('\n')}</pre>
          ) : null}
          <div className="hovertip-foot">
            <Kbd>Enter</Kbd> 选中 <Kbd>F2</Kbd> 重命名 <Kbd>Del</Kbd> 删除
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatBits(f: Field): string {
  return f.width > 1 ? `[${f.startBit + f.width - 1}:${f.startBit}]` : `[${f.startBit}]`;
}

function fmtCellValue(bitmap: Bitmap, f: Field, format: 'hex' | 'dec' | 'bin'): string {
  const value = parseBigInt(bitmap.value) ?? 0n;
  const raw = (value >> BigInt(f.startBit)) & ((1n << BigInt(f.width)) - 1n);
  if (format === 'hex') return toHexWidth(raw, f.width);
  if (format === 'bin') return raw.toString(2).padStart(f.width, '0');
  if (f.type === 'int') {
    const sign = 1n << BigInt(f.width - 1);
    return ((raw & sign) !== 0n ? raw | ~(((1n << BigInt(f.width)) - 1n)) : raw).toString(10);
  }
  return raw.toString(10);
}
