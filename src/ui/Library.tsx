import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bitmap, Group } from '../model/types';
import {
  align4,
  bitmapFromTemplate,
  createBitmap,
  createGroup,
  exportPayload,
  formatAddr,
  layoutAll,
  layoutGroup,
  TEMPLATES,
  type Slot,
} from '../model/doc';
import { useEditor } from '../store/editor';
import { Icon, IconButton, Menu, type MenuItemDef } from './primitives';

/* ---------------------------------- 工具 ---------------------------------- */

function uniqueName(used: string[], base: string): string {
  const set = new Set(used.map((n) => n.toLowerCase()));
  if (!set.has(base.toLowerCase())) return base;
  let i = 2;
  while (set.has(`${base}_${i}`.toLowerCase())) i += 1;
  return `${base}_${i}`;
}

function nextGroupBase(doc: { groups: Group[]; bitmaps: Bitmap[] }): string {
  const slots = layoutAll({ ...doc, schemaVersion: 5, activeId: null } as never);
  const last = slots.reduce<bigint>((max, s) => (s.end > max ? s.end : max), 0x40000000n);
  return formatAddr(align4(last));
}

/* ---------------------------------- 主组件 --------------------------------- */

type Editing = { kind: 'group' | 'bitmap'; id: string; value: string };
type MenuState = { x: number; y: number; kind: 'group' | 'bitmap'; id: string };
type DropState = { gid: string; index: number };

export function Library() {
  const { state, dispatch, bitmap } = useEditor();
  const doc = state.doc;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [addOpen, setAddOpen] = useState<{ x: number; y: number } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('bitmapstudio.tree.v1');
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });
  const [query, setQuery] = useState('');
  const [drop, setDrop] = useState<DropState | null>(null);
  const addBtn = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: string; x: number; y: number; active: boolean } | null>(null);
  const dropRef = useRef<DropState | null>(null);

  const slots = useMemo(() => layoutAll(doc), [doc]);
  const slotById = useMemo(() => {
    const map = new Map<string, Slot>();
    for (const s of slots) map.set(s.bitmap.id, s);
    return map;
  }, [slots]);
  const byId = useMemo(() => new Map(doc.bitmaps.map((b) => [b.id, b])), [doc.bitmaps]);

  const addBitmap = (groupId: string, draft?: Bitmap) => {
    const target = groupId || doc.groups[0]?.id;
    if (!target) return;
    const bmp =
      draft ??
      createBitmap({
        name: uniqueName(
          doc.bitmaps.map((b) => b.name),
          'NEW_REG',
        ),
        rows: 1,
        bitsPerRow: 32,
      });
    dispatch({ t: 'bitmap/add', bitmap: bmp, groupId: target });
  };

  const addTemplate = (t: (typeof TEMPLATES)[number]) => {
    const draft = bitmapFromTemplate(t);
    /* 模板自带地址：单独开一个文件夹，正好对上「一个文件夹一个基址」 */
    const group = createGroup({
      name: uniqueName(
        doc.groups.map((g) => g.name),
        t.name,
      ),
      base: t.base,
    });
    dispatch({ t: 'group/add', group });
    dispatch({
      t: 'bitmap/add',
      groupId: group.id,
      bitmap: { ...draft, base: null, name: uniqueName(doc.bitmaps.map((b) => b.name), draft.name) },
    });
    setAddOpen(null);
  };

  const addGroup = () => {
    const base = nextGroupBase(doc);
    const group = createGroup({
      name: uniqueName(
        doc.groups.map((g) => g.name),
        'PERIPH',
      ),
      base,
    });
    dispatch({ t: 'group/add', group });
    setAddOpen(null);
  };

  /* -------------------------------- 拖动排序 -------------------------------- */

  const locateDrop = (x: number, y: number): DropState | null => {
    const root = listRef.current;
    if (!root) return null;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('.tree-row'));
    // 找到鼠标所在（或其上方最近的）文件夹行，确定目标文件夹
    let target: HTMLElement | null = null;
    for (const row of rows) {
      if (row.dataset.bid) continue;
      const r = row.getBoundingClientRect();
      if (y >= r.top - 4) target = row;
    }
    if (!target) return null;
    const gid = target.dataset.gid as string;
    const group = doc.groups.find((g) => g.id === gid);
    if (!group) return null;
    const items = Array.from(root.querySelectorAll<HTMLElement>(`.tree-row[data-gid="${gid}"][data-bid]`));
    let index = items.length;
    for (let i = 0; i < items.length; i += 1) {
      const r = items[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        index = i;
        break;
      }
    }
    void x;
    return { gid, index };
  };

  const startDrag = (e: React.PointerEvent, id: string) => {
    if (state.readOnly || e.button !== 0) return;
    const from = { x: e.clientX, y: e.clientY };
    dragRef.current = { id, ...from, active: false };

    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.active && Math.abs(ev.clientX - from.x) + Math.abs(ev.clientY - from.y) < 5) return;
      d.active = true;
      const next = locateDrop(ev.clientX, ev.clientY);
      dropRef.current = next;
      setDrop(next);
    };

    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const d = dragRef.current;
      const target = dropRef.current;
      dragRef.current = null;
      dropRef.current = null;
      setDrop(null);
      if (!d) return;
      if (!d.active) {
        dispatch({ t: 'bitmap/activate', id: d.id });
        return;
      }
      if (target) dispatch({ t: 'bitmap/move', id: d.id, groupId: target.gid, index: target.index });
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /* ---------------------------------- 菜单 ---------------------------------- */

  const menuItems: MenuItemDef[] = useMemo(() => {
    if (!menu) return [];
    if (menu.kind === 'group') {
      const group = doc.groups.find((g) => g.id === menu.id);
      if (!group) return [];
      return [
        { key: 'rename', label: '重命名文件夹', icon: 'edit', onSelect: () => setEditing({ kind: 'group', id: group.id, value: group.name }) },
        {
          key: 'fold',
          label: collapsed.has(group.id) ? '展开文件夹' : '折叠文件夹',
          icon: collapsed.has(group.id) ? 'chevron' : 'chevron-right',
          onSelect: () => toggle(group.id),
        },
        { key: 'new', label: '在文件夹里新建位图', icon: 'plus', onSelect: () => addBitmap(group.id) },
        { key: 'd1', label: '', divider: true },
        { key: 'del', label: '删除文件夹', icon: 'trash', danger: true, onSelect: () => dispatch({ t: 'delete/ask', pending: { kind: 'group', id: group.id, label: group.name } }) },
      ];
    }
    const target = byId.get(menu.id);
    if (!target) return [];
    return [
      { key: 'rename', label: '重命名', icon: 'edit', onSelect: () => setEditing({ kind: 'bitmap', id: target.id, value: target.name }) },
      { key: 'dup', label: '复制位图', icon: 'copy', onSelect: () => dispatch({ t: 'bitmap/duplicate', id: target.id }) },
      {
        key: 'export',
        label: '导出 JSON',
        icon: 'download',
        onSelect: () => {
          const blob = new Blob([JSON.stringify(exportPayload(doc, [target.id]), null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${target.name}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
        },
      },
      {
        key: 'lock',
        label: target.base === null ? '锁定地址' : '解锁地址',
        icon: target.base === null ? 'lock' : 'unlock',
        onSelect: () => {
          const slot = slotById.get(target.id);
          dispatch({ t: 'bitmap/lock', id: target.id, base: target.base === null ? (slot ? formatAddr(slot.start) : null) : null });
        },
      },
      { key: 'd2', label: '', divider: true },
      { key: 'del', label: '删除位图', icon: 'trash', danger: true, onSelect: () => dispatch({ t: 'delete/ask', pending: { kind: 'bitmap', id: target.id, label: target.name } }) },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, doc, byId, slotById, dispatch]);

  /* ---------------------------------- 渲染 ---------------------------------- */

  const toggle = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem('bitmapstudio.tree.v1', JSON.stringify([...collapsed]));
    } catch {
      /* 隐私模式忽略 */
    }
  }, [collapsed]);

  const allClosed = doc.groups.length > 0 && doc.groups.every((g) => collapsed.has(g.id));
  const toggleAll = () => {
    setCollapsed(allClosed ? new Set() : new Set(doc.groups.map((g) => g.id)));
  };

  const q = query.trim().toLowerCase();
  const groups = doc.groups
    .map((g) => {
      const nameHit = q !== '' && g.name.toLowerCase().includes(q);
      const items = g.items
        .map((id) => byId.get(id))
        .filter((b): b is Bitmap => Boolean(b))
        .filter((b) => q === '' || nameHit || b.name.toLowerCase().includes(q));
      return { g, items, nameHit };
    })
    .filter((row) => q === '' || row.nameHit || row.items.length > 0);
  const shown = groups.reduce((n, row) => n + row.items.length, 0);

  /* ------------------------------ 行交互（键盘 / 菜单） ------------------------------ */

  const rowEls = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('.tree-row') ?? []);

  const focusAt = (i: number) => {
    const list = rowEls();
    if (!list.length) return;
    const el = list[Math.max(0, Math.min(list.length - 1, i))];
    el.focus();
    if (el.dataset.bid) dispatch({ t: 'bitmap/activate', id: el.dataset.bid });
    else if (el.dataset.gid) dispatch({ t: 'group/select', id: el.dataset.gid });
  };

  const startRename = (kind: 'group' | 'bitmap', id: string) => {
    if (kind === 'group') {
      const g = doc.groups.find((x) => x.id === id);
      if (g) setEditing({ kind: 'group', id, value: g.name });
    } else {
      const b = byId.get(id);
      if (b) setEditing({ kind: 'bitmap', id, value: b.name });
    }
  };

  const askDelete = (kind: 'group' | 'bitmap', id: string) => {
    if (kind === 'group') {
      const g = doc.groups.find((x) => x.id === id);
      if (g) dispatch({ t: 'delete/ask', pending: { kind: 'group', id, label: g.name } });
    } else {
      const b = byId.get(id);
      if (b) dispatch({ t: 'delete/ask', pending: { kind: 'bitmap', id, label: b.name } });
    }
  };

  /** 树的标准键盘操作：↑↓ 移动、←→ 折叠展开、F2 重命名、Delete 删除、Enter 折叠 */
  const onRowKey = (e: React.KeyboardEvent<HTMLElement>, kind: 'group' | 'bitmap', id: string) => {
    const el = e.currentTarget;
    const list = rowEls();
    const idx = list.indexOf(el);
    switch (e.key) {
      case 'F2':
        e.preventDefault();
        startRename(kind, id);
        break;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        askDelete(kind, id);
        break;
      case 'ArrowDown':
        e.preventDefault();
        focusAt(idx + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(idx - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(list.length - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (kind === 'group') {
          if (collapsed.has(id) && q === '') toggle(id);
          else if (!collapsed.has(id)) focusAt(idx + 1);
        }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (kind === 'group') {
          if (!collapsed.has(id)) toggle(id);
        } else {
          const parent = el.dataset.gid;
          const gi = list.findIndex((x) => !x.dataset.bid && x.dataset.gid === parent);
          if (gi >= 0) focusAt(gi);
        }
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (kind === 'group') toggle(id);
        break;
      default:
        break;
    }
  };

  /** hover 出来的「⋯」按钮：菜单贴在按钮下方，不抢行的选中/拖动 */
  const openRowMenu = (e: React.MouseEvent, kind: 'group' | 'bitmap', id: string) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, kind, id });
  };

  const stopDbl = (e: React.MouseEvent) => e.stopPropagation();

  const renderName = (kind: 'group' | 'bitmap', id: string, name: string, onSave: (v: string) => void) =>
    editing?.kind === kind && editing.id === id ? (
      <input
        className="inline-input"
        autoFocus
        value={editing.value}
        onFocus={(e) => e.currentTarget.select()}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => setEditing({ kind, id, value: e.target.value })}
        onBlur={() => {
          const v = editing.value.trim();
          setEditing(null);
          if (v && v !== name) onSave(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setEditing(null);
          e.stopPropagation();
        }}
      />
    ) : (
      <span className="tree-name">{name}</span>
    );

  return (
    <aside className="sidebar">
      <div className="side-head">
        <span className="side-title">位图库</span>
        <span className="side-head-actions">
          <IconButton
            icon={allClosed ? 'expand-all' : 'collapse-all'}
            label={allClosed ? '全部展开' : '全部折叠'}
            onClick={toggleAll}
          />
          <span ref={addBtn}>
            <IconButton
              icon="plus"
              label="新建文件夹或位图"
              onClick={() => {
                const r = addBtn.current?.getBoundingClientRect();
                setAddOpen({ x: (r?.left ?? 16) + 4, y: (r?.bottom ?? 40) + 6 });
              }}
            />
          </span>
        </span>
      </div>

      <div className="side-search">
        <Icon name="search" size={12} />
        <input
          className="side-search-input"
          value={query}
          placeholder="搜索寄存器"
          aria-label="搜索寄存器"
          onChange={(e) => setQuery(e.target.value)}
        />
        {query ? (
          <button type="button" className="side-search-clear" aria-label="清空搜索" onClick={() => setQuery('')}>
            <Icon name="close" size={11} />
          </button>
        ) : null}
      </div>

      <div className="side-list tree" role="tree" aria-label="位图库" ref={listRef}>
        {groups.map(({ g, items }) => {
          const open = q !== '' ? true : !collapsed.has(g.id);
          const gSlots = layoutGroup(doc, g);
          const isSel = state.groupId === g.id;
          return (
            <div className="tree-group" key={g.id} role="group">
              <div
                className={'tree-row is-group' + (isSel ? ' is-selected' : '') + (open ? ' is-open' : '')}
                data-gid={g.id}
                role="treeitem"
                aria-expanded={open}
                aria-level={1}
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.focus();
                  dispatch({ t: 'group/select', id: g.id });
                }}
                onKeyDown={(e) => onRowKey(e, 'group', g.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.currentTarget.focus();
                  dispatch({ t: 'group/select', id: g.id });
                  setMenu({ x: e.clientX, y: e.clientY, kind: 'group', id: g.id });
                }}
              >
                <button
                  type="button"
                  className={'tree-twist' + (open ? ' is-open' : '')}
                  aria-label={open ? '折叠文件夹' : '展开文件夹'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(g.id);
                  }}
                >
                  <Icon name="chevron" size={13} />
                </button>
                <span className="tree-folder">
                  <Icon name={open ? 'folder' : 'folder'} size={14} />
                </span>
                <span
                  className="tree-main"
                  onDoubleClick={(e) => {
                    if ((e.target as HTMLElement).tagName === 'INPUT') return;
                    e.stopPropagation();
                    setEditing({ kind: 'group', id: g.id, value: g.name });
                  }}
                >
                  {renderName('group', g.id, g.name, (v) =>
                    dispatch({ t: 'group/update', id: g.id, patch: { name: v }, label: '重命名文件夹' }),
                  )}
                </span>
                <span className="tree-chip mono" title="文件夹基址">
                  {formatAddr((gSlots[0]?.start ?? parseAddr(g.base)) ?? 0n)}
                </span>
                <span className="tree-count">{q ? items.length : g.items.length}</span>
                <span className="tree-actions">
                  <button
                    type="button"
                    className="tree-add"
                    title="在这个文件夹里新建位图"
                    onDoubleClick={stopDbl}
                    onClick={(e) => {
                      e.stopPropagation();
                      addBitmap(g.id);
                    }}
                  >
                    <Icon name="plus" size={12} />
                  </button>
                  <button
                    type="button"
                    className="tree-more"
                    aria-label="文件夹操作"
                    title="文件夹操作"
                    onDoubleClick={stopDbl}
                    onClick={(e) => openRowMenu(e, 'group', g.id)}
                  >
                    <Icon name="more" size={13} />
                  </button>
                </span>
              </div>

              {open ? (
                <div
                  className={'tree-children' + (drop && drop.gid === g.id ? ' is-drop' : '')}
                  role="group"
                  aria-label={g.name}
                >
                  {items.map((b) => {
                    const index = g.items.indexOf(b.id);
                    const slot = slotById.get(b.id);
                    const active = bitmap?.id === b.id;
                    const lineBefore = drop && drop.gid === g.id && drop.index === index;
                    const lineAfter =
                      drop && drop.gid === g.id && drop.index === g.items.length && index === g.items.length - 1;
                    return (
                      <div
                        key={b.id}
                        role="treeitem"
                        aria-selected={active}
                        aria-level={2}
                        data-gid={g.id}
                        data-bid={b.id}
                        className={
                          'tree-row is-bitmap' +
                          (active ? ' is-active' : '') +
                          (lineBefore ? ' is-drop-before' : '') +
                          (lineAfter ? ' is-drop-after' : '')
                        }
                        tabIndex={-1}
                        onPointerDown={(e) => startDrag(e, b.id)}
                        onClick={(e) => {
                          e.currentTarget.focus();
                          dispatch({ t: 'bitmap/activate', id: b.id });
                        }}
                        onKeyDown={(e) => onRowKey(e, 'bitmap', b.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.currentTarget.focus();
                          dispatch({ t: 'bitmap/activate', id: b.id });
                          setMenu({ x: e.clientX, y: e.clientY, kind: 'bitmap', id: b.id });
                        }}
                        title={`${b.name} · ${slot ? `${formatAddr(slot.start)} – ${formatAddr(slot.end - 1n)}` : ''}`}
                      >
                        <span className="tree-tick" aria-hidden="true" />
                        <span
                          className="tree-main"
                          onDoubleClick={(e) => {
                            if ((e.target as HTMLElement).tagName === 'INPUT') return;
                            e.stopPropagation();
                            setEditing({ kind: 'bitmap', id: b.id, value: b.name });
                          }}
                        >
                          {renderName('bitmap', b.id, b.name, (v) =>
                            dispatch({ t: 'bitmap/update', id: b.id, patch: { name: v }, label: '重命名位图' }),
                          )}
                        </span>
                        <span className="tree-meta">
                          {b.rows}×{b.bitsPerRow}
                        </span>
                        <span className="tree-addr mono">{slot ? formatAddr(slot.start) : '—'}</span>
                        {b.base !== null ? (
                          <span className="tree-lock" title="地址已锁定">
                            <Icon name="lock" size={11} />
                          </span>
                        ) : null}
                        <span className="tree-actions" onPointerDown={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="tree-more"
                            aria-label="位图操作"
                            title="位图操作"
                            onDoubleClick={stopDbl}
                            onClick={(e) => openRowMenu(e, 'bitmap', b.id)}
                          >
                            <Icon name="more" size={13} />
                          </button>
                        </span>
                      </div>
                    );
                  })}
                  {!items.length ? (
                    <div className={'tree-empty' + (drop && drop.gid === g.id ? ' is-drop' : '')}>
                      {q ? '没有匹配的寄存器' : '空文件夹不占地址，把位图拖到这里'}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
        {!doc.groups.length ? <p className="side-empty">还没有文件夹。点右上角 + 新建。</p> : null}
        {q && !shown ? <p className="side-empty">没有名字匹配「{query.trim()}」的寄存器。</p> : null}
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
        本地自动保存 · schema v5
      </div>

      {menu ? <Menu at={{ x: menu.x, y: menu.y }} items={menuItems} onClose={() => setMenu(null)} /> : null}

      {addOpen ? (
        <Menu
          at={addOpen}
          minWidth={200}
          onClose={() => setAddOpen(null)}
          items={[
            { key: 'group', label: '新建文件夹', icon: 'folder', onSelect: addGroup },
            {
              key: 'blank',
              label: '空白位图',
              icon: 'file',
              onSelect: () => {
                addBitmap(state.groupId ?? '');
                setAddOpen(null);
              },
            },
            { key: 'd', label: '', divider: true },
            ...TEMPLATES.map((t) => ({ key: t.key, label: t.name, icon: 'layers', onSelect: () => addTemplate(t) })),
          ]}
        />
      ) : null}
    </aside>
  );
}

/** 组基址读不出来时保底显示 */
function parseAddr(text: string): bigint | null {
  const m = /^(?:0x)?([0-9a-f]+)$/i.exec(text.trim());
  return m ? BigInt('0x' + m[1]) : null;
}

