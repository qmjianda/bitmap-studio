import { useMemo, useRef, useState } from 'react';
import type { Bitmap } from '../model/types';
import {
  bitmapFromTemplate,
  createBitmap,
  exportPayload,
  nextFreeBase,
  overlappingBitmaps,
  spanBytes,
  TEMPLATES,
  totalBits,
} from '../model/doc';
import { makeNotice, useEditor } from '../store/editor';
import { IconButton, Menu, type MenuItemDef } from './primitives';

function uniqueBitmapName(existing: Bitmap[], base: string): string {
  const used = new Set(existing.map((b) => b.name.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  let i = 2;
  while (used.has(`${base}_${i}`.toLowerCase())) i += 1;
  return `${base}_${i}`;
}

export function Library() {
  const { state, dispatch, bitmap } = useEditor();
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [addOpen, setAddOpen] = useState<{ x: number; y: number } | null>(null);
  const addBtn = useRef<HTMLSpanElement>(null);

  const bitmaps = state.doc.bitmaps;

  const addBlank = () => {
    const rows = 1;
    const bitsPerRow = 32;
    const bitmap = createBitmap({
      name: uniqueBitmapName(bitmaps, 'NEW_REG'),
      desc: '',
      /* 地址不再从 0x0 起步：直接落在现有位图之后的第一个空位 */
      base: nextFreeBase(bitmaps, (rows * bitsPerRow) / 8),
      rows,
      bitsPerRow,
      bitOrder: 'msb',
    });
    dispatch({ t: 'bitmap/add', bitmap });
  };

  const addTemplate = (t: (typeof TEMPLATES)[number]) => {
    const draft = bitmapFromTemplate(t);
    const clash = overlappingBitmaps(draft, bitmaps);
    let placed = draft;
    if (clash.length > 0) {
      const base = nextFreeBase(bitmaps, spanBytes(draft));
      placed = { ...draft, base };
      dispatch({
        t: 'notice',
        notice: makeNotice(
          `模板默认地址 ${t.base} 已被占用，已放到 ${base}`,
          'info',
        ),
      });
    }
    dispatch({ t: 'bitmap/add', bitmap: { ...placed, name: uniqueBitmapName(bitmaps, placed.name) } });
    setAddOpen(null);
  };

  const menuItems: MenuItemDef[] = useMemo(() => {
    if (!menu) return [];
    const target = bitmaps.find((b) => b.id === menu.id);
    if (!target) return [];
    return [
      {
        key: 'rename',
        label: '重命名',
        icon: 'edit',
        onSelect: () => setEditing({ id: target.id, value: target.name }),
      },
      { key: 'dup', label: '复制位图', icon: 'copy', onSelect: () => dispatch({ t: 'bitmap/duplicate', id: target.id }) },
      {
        key: 'export',
        label: '导出 JSON',
        icon: 'download',
        onSelect: () => {
          const blob = new Blob([JSON.stringify(exportPayload([target]), null, 2)], {
            type: 'application/json',
          });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${target.name}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
        },
      },
      { key: 'd', label: '', divider: true },
      {
        key: 'del',
        label: '删除位图',
        icon: 'trash',
        danger: true,
        onSelect: () => dispatch({ t: 'bitmap/delete', id: target.id }),
      },
    ];
  }, [aliasBitmaps(bitmaps), menu, dispatch]);

  return (
    <aside className="sidebar">
      <div className="side-head">
        <span className="side-title">位图库</span>
        <span ref={addBtn}>
          <IconButton
            icon="plus"
            label="新建位图"
            onClick={() => {
              const r = addBtn.current?.getBoundingClientRect();
              setAddOpen({ x: (r?.left ?? 16) + 4, y: (r?.bottom ?? 40) + 6 });
            }}
          />
        </span>
      </div>

      <div className="side-list" role="listbox" aria-label="位图列表">
        {bitmaps.map((b) => {
          const active = bitmap?.id === b.id;
          return (
            <div
              key={b.id}
              role="option"
              aria-selected={active}
              className={`side-item ${active ? 'is-active' : ''}`}
              onClick={() => dispatch({ t: 'bitmap/activate', id: b.id })}
              onDoubleClick={() => setEditing({ id: b.id, value: b.name })}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, id: b.id });
              }}
              title={`${b.name} · ${b.base}`}
            >
              <span className="side-item-icon">
                <IconMark />
              </span>
              <span className="side-item-main">
                {editing?.id === b.id ? (
                  <input
                    className="inline-input"
                    autoFocus
                    value={editing.value}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setEditing({ id: b.id, value: e.target.value })}
                    onBlur={() => {
                      const name = editing.value.trim();
                      setEditing(null);
                      if (name && name !== b.name) {
                        dispatch({ t: 'bitmap/update', patch: { name }, label: '重命名位图' });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditing(null);
                      e.stopPropagation();
                    }}
                  />
                ) : (
                  <span className="side-item-name">{b.name}</span>
                )}
                <span className="side-item-meta">
                  {b.rows}×{b.bitsPerRow} · {b.fields.length} 字段
                </span>
              </span>
              <span className="side-item-bits">{totalBits(b)} 位</span>
            </div>
          );
        })}
        {bitmaps.length === 0 ? (
          <p className="side-empty">还没有位图。点右上角 + 新建，或从下方模板开始。</p>
        ) : null}
      </div>

      <div className="side-section">
        <span>模板</span>
      </div>
      <div className="side-templates">
        {TEMPLATES.map((t) => (
          <button key={t.key} className="template-card" onClick={() => addTemplate(t)} title={t.desc ?? t.name}>
            <span className="template-name">{t.name}</span>
            <span className="template-meta">{t.desc}</span>
          </button>
        ))}
      </div>

      <div className="side-foot">
        <span className="side-dot" />
        本地自动保存 · schema v3
      </div>

      {menu ? <Menu at={{ x: menu.x, y: menu.y }} items={menuItems} onClose={() => setMenu(null)} /> : null}

      {addOpen ? (
        <Menu
          at={addOpen}
          minWidth={196}
          onClose={() => setAddOpen(null)}
          items={[
            { key: 'blank', label: '空白位图', icon: 'file', onSelect: () => { addBlank(); setAddOpen(null); } },
            { key: 'd', label: '', divider: true },
            ...TEMPLATES.map((t) => ({
              key: t.key,
              label: t.name,
              icon: 'layers',
              onSelect: () => addTemplate(t),
            })),
          ]}
        />
      ) : null}
    </aside>
  );
}

/** 让 useMemo 依赖稳定：仅在位图集合变化时重算菜单 */
function aliasBitmaps(b: Bitmap[]): Bitmap[] {
  return b;
}

function IconMark() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="4" width="5" height="8" rx="1" fill="currentColor" opacity="0.85" />
      <rect x="9" y="4" width="5" height="3.2" rx="1" fill="currentColor" opacity="0.45" />
      <rect x="9" y="8.8" width="5" height="3.2" rx="1" fill="currentColor" opacity="0.25" />
    </svg>
  );
}
