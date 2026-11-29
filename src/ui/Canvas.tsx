import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Bitmap } from '../model/types';
import {
  createField,
  defaultNameFor,
  totalBits,
  uniqueFieldName,
  usedBits,
} from '../model/doc';
import { groupHex, parseBigInt, toHex } from '../model/bits';
import { canPlace, makeNotice, parseValueInput, useEditor } from '../store/editor';
import { useView } from './view';
import { Button, IconButton, Segmented, TextInput } from './primitives';
import { BitGrid } from './BitGrid';
import { BottomPanel } from './BottomPanel';

const PANEL_KEY = 'bitmapstudio.panel.v1';

function loadPanelHeight(): number {
  try {
    const raw = localStorage.getItem(PANEL_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n >= 140) return Math.min(560, Math.max(140, n));
  } catch {
    /* 忽略 */
  }
  return 236;
}

export function Canvas() {
  const { state, dispatch, bitmap, selected } = useEditor();
  const locked = state.readOnly;
  const {
    zoom,
    setZoom,
    requestFit,
    format,
    setFormat,
    showValueInCells,
    setShowValueInCells,
    debug,
    setDebug,
  } = useView();
  const [panelH, setPanelH] = useState(loadPanelHeight);
  const dragRef = useRef<{ y: number; h: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_KEY, String(Math.round(panelH)));
    } catch {
      /* 忽略 */
    }
  }, [panelH]);

  const onSplitDown = (e: React.PointerEvent) => {
    e.preventDefault();
    dragRef.current = { y: e.clientY, h: panelH };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      setPanelH(Math.max(140, Math.min(560, d.h - (ev.clientY - d.y))));
    };
    const up = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('is-row-resizing');
    };
    document.body.classList.add('is-row-resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const addField = useCallback(
    (width = 1) => {
      if (!bitmap) return;
      const total = totalBits(bitmap);
      const primary = bitmap.fields.find((f) => f.id === state.primaryId);
      const from = primary ? primary.startBit + primary.width : 0;
      const type = width === 1 ? 'flag' : 'uint';
      const tryAt = (s: number): boolean => {
        if (s < 0 || s + width > total) return false;
        if (!canPlace(bitmap, s, width)) return false;
        dispatch({
          t: 'field/add',
          field: createField(bitmap, {
            startBit: s,
            width,
            type,
            name: uniqueFieldName(bitmap, defaultNameFor(type, s)),
          }),
        });
        return true;
      };
      for (let s = from; s < total; s += 1) if (tryAt(s)) return;
      for (let s = 0; s < total; s += 1) if (tryAt(s)) return;
      dispatch({ t: 'notice', notice: makeNotice('没有足够的空闲位', 'error') });
    },
    [bitmap, dispatch, state.primaryId],
  );

  const primary = selected.length === 1 ? selected[0] : null;
  const total = bitmap ? totalBits(bitmap) : 0;
  const used = bitmap ? usedBits(bitmap) : 0;

  if (!bitmap) {
    return (
      <div className="canvas is-empty">
        <div className="empty-canvas">
          <h2>还没有位图</h2>
          <p>从左侧新建一个位图，或载入一个模板开始。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="canvas">
      <div className="toolbar" role="toolbar" aria-label="编辑工具栏">
        <div className="tb-group">
          <Button size="sm" icon="plus" disabled={locked} onClick={() => addField(1)} title="新建 1 bit 字段">
            新建
          </Button>
          <IconButton
            icon="copy"
            label="复制字段 (Ctrl+D)"
            disabled={locked || !state.selIds.length}
            onClick={() => dispatch({ t: 'field/duplicate', ids: state.selIds })}
          />
          <IconButton
            icon="trash"
            label="删除字段 (Delete)"
            disabled={locked || !state.selIds.length}
            onClick={() => dispatch({ t: 'delete/ask', pending: { kind: 'fields', ids: state.selIds, label: `${state.selIds.length} 个字段` } })}
          />
        </div>

        <span className="tb-sep" />

        <div className="tb-group">
          <IconButton
            icon="undo"
            label="撤销 (Ctrl+Z)"
            disabled={locked || !state.past.length}
            onClick={() => dispatch({ t: 'undo' })}
          />
          <IconButton
            icon="redo"
            label="重做 (Ctrl+Y)"
            disabled={locked || !state.future.length}
            onClick={() => dispatch({ t: 'redo' })}
          />
        </div>

        <span className="tb-sep" />

        <div className="tb-group zoom-group">
          <IconButton
            icon="zoom-out"
            label="缩小"
            onClick={() => setZoom(Math.max(0.5, Math.round((zoom - 0.1) * 10) / 10))}
          />
          <button className="zoom-value" onClick={() => setZoom(1)} title="点击恢复 100%">
            {Math.round(zoom * 100)}%
          </button>
          <IconButton
            icon="zoom-in"
            label="放大"
            onClick={() => setZoom(Math.min(2, Math.round((zoom + 0.1) * 10) / 10))}
          />
          <IconButton icon="fit" label="适配宽度 (Ctrl+0)" onClick={requestFit} />
        </div>

        <span className="tb-sep" />

        <Segmented
          size="sm"
          ariaLabel="数值格式"
          value={format}
          options={[
            { value: 'hex', label: 'HEX' },
            { value: 'dec', label: 'DEC' },
            { value: 'bin', label: 'BIN' },
          ]}
          onChange={setFormat}
        />
        <IconButton
          icon="eye"
          label="在单元格内显示解析后的值"
          active={showValueInCells}
          onClick={() => setShowValueInCells(!showValueInCells)}
        />
        <IconButton
          icon="bolt"
          label={debug ? '退出位翻转调试' : '位翻转调试：点击网格翻转对应位'}
          active={debug}
          onClick={() => setDebug(!debug)}
        />

        <span className="tb-spring" />

        <span className="tb-stat">
          {primary ? (
            <>
              <b>{primary.name}</b>
              <span className="tb-stat-dim">
                {primary.width > 1 ? `[${primary.startBit + primary.width - 1}:${primary.startBit}]` : `[${primary.startBit}]`}
              </span>
            </>
          ) : selected.length > 1 ? (
            <b>已选 {selected.length} 个字段</b>
          ) : (
            <span className="tb-stat-dim">
              {bitmap.fields.length} 个字段 · 已用 {used}/{total} 位
            </span>
          )}
        </span>
      </div>

      <ValueBar bitmap={bitmap} />

      <BitGrid />

      <div
        className="row-splitter"
        onPointerDown={onSplitDown}
        role="separator"
        aria-orientation="horizontal"
        title="拖动调整面板高度"
      >
        <span />
      </div>

      <div className="panel" style={{ height: panelH }}>
        <BottomPanel />
      </div>
    </div>
  );
}

/* ------------------------------- 寄存器值条 ------------------------------- */

function ValueBar({ bitmap }: { bitmap: Bitmap }) {
  const { state, dispatch } = useEditor();
  const locked = state.readOnly;
  const total = totalBits(bitmap);
  const value = parseBigInt(bitmap.value) ?? 0n;
  const masked = value & ((1n << BigInt(total)) - 1n);
  const hex = toHex(masked, total);
  const dec = masked.toString(10);
  const bin = masked.toString(2).padStart(total, '0').replace(/(.{4})(?=.)/g, '$1 ');

  return (
    <div className="valuebar">
      <div className="vb-top">
        <label className="vb-label" htmlFor="register-value">
          寄存器值
        </label>
        <div className="vb-input">
          <TextInput
            ariaLabel="寄存器值，可输入十六进制、十进制或二进制"
            mono
            disabled={locked}
            value={hex}
            maxLength={Math.max(12, Math.ceil(total / 4) + 6)}
            validate={(v) => (parseValueInput(v, total) ? '' : '请输入合法的数值')}
            onCommit={(v) => {
              const norm = parseValueInput(v, total);
              if (norm !== null) dispatch({ t: 'value/set', value: norm });
            }}
          />
          <IconButton
            icon="copy"
            label="复制当前值"
            onClick={() => {
              navigator.clipboard?.writeText(hex).catch(() => undefined);
              dispatch({
                t: 'notice',
                notice: { id: `cp${Date.now()}`, text: '已复制寄存器值', tone: 'success' },
              });
            }}
          />
        </div>

        <span className="vb-spring" />

        <div className="vb-actions">
          <Button size="sm" variant="ghost" disabled={locked} onClick={() => dispatch({ t: 'resets/apply' })} title="按各字段复位值拼出寄存器值">
            复位值
          </Button>
          <Button size="sm" variant="ghost" disabled={locked} onClick={() => dispatch({ t: 'value/set', value: '0x0' })}>
            清零
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            onClick={() => dispatch({ t: 'value/set', value: toHex((1n << BigInt(total)) - 1n, total) })}
            title="把所有位设为 1"
          >
            全 1
          </Button>
        </div>
      </div>

      <div className="vb-readouts">
        <span className="vb-read" title={groupHex(hex)}>
          <i>HEX</i>
          {groupHex(hex)}
        </span>
        <span className="vb-read" title={dec}>
          <i>DEC</i>
          {dec}
        </span>
        <span className="vb-read vb-read-bin" title={bin}>
          <i>BIN</i>
          {bin}
        </span>
      </div>
    </div>
  );
}
