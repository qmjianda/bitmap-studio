import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import type { Bitmap, Doc, Field, Group } from '../model/types';
import {
  addressIssues,
  createField,
  createGroup,
  groupOf,
  moveTarget,
  newId,
  parseDoc,
  seedDoc,
  serializeDoc,
  slotOf,
  sortFields,
  totalBits,
  uniqueFieldName,
  valueFromResets,
  rowOfBit,
  validate,
  type Issue,
  type Slot,
} from '../model/doc';
import { parseBigInt, toHex } from '../model/bits';

const STORAGE_KEY = 'bitmapstudio.v4';
const HISTORY_LIMIT = 120;

export interface Notice {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  action?: () => void;
  /** 提示条上的撤销动作交给 UI 层（reducer 里没有 dispatch） */
  undo?: boolean;
}

export interface HistoryEntry {
  doc: Doc;
  label: string;
}

export interface EditorState {
  doc: Doc;
  selIds: string[];
  primaryId: string | null;
  cursor: { row: number; col: number } | null;
  past: HistoryEntry[];
  future: HistoryEntry[];
  savedAt: number | null;
  saving: boolean;
  /** 打开的是别人分享的只读视图 */
  readOnly: boolean;
  notice: Notice | null;
  /** 选中的文件夹（属性面板显示文件夹属性） */
  groupId: string | null;
  /** 等待二次确认的删除 */
  pendingDelete: PendingDelete | null;
  /** 供撤销合并使用：上一条历史标签与时间 */
  lastLabel: string;
  lastAt: number;
}

export type PendingDelete =
  | { kind: 'fields'; ids: string[]; label: string }
  | { kind: 'bitmap'; id: string; label: string }
  | { kind: 'group'; id: string; label: string };

export type Action =
  | { t: 'select'; ids: string[]; primary?: string | null }
  | { t: 'cursor'; pos: { row: number; col: number } | null }
  | { t: 'bitmap/activate'; id: string }
  | { t: 'bitmap/add'; bitmap: Bitmap; groupId?: string; index?: number }
  | { t: 'bitmap/move'; id: string; groupId: string; index: number }
  | { t: 'bitmap/lock'; id: string; base: string | null }
  | { t: 'group/select'; id: string }
  | { t: 'group/add'; group: Group }
  | { t: 'group/update'; id: string; patch: Partial<Group>; label?: string }
  | { t: 'group/delete'; id: string }
  | { t: 'delete/ask'; pending: PendingDelete }
  | { t: 'delete/cancel' }
  | { t: 'delete/confirm' }
  | { t: 'bitmap/update'; id?: string; patch: Partial<Bitmap>; label: string }
  | { t: 'bitmap/delete'; id: string }
  | { t: 'bitmap/duplicate'; id: string }
  | { t: 'field/add'; field: Field; select?: boolean }
  | { t: 'field/update'; id: string; patch: Partial<Field>; label?: string }
  | { t: 'field/delete'; ids: string[] }
  | { t: 'field/duplicate'; ids: string[] }
  | { t: 'field/move'; ids: string[]; delta: number }
  | { t: 'field/geometry'; changes: Array<{ id: string; startBit: number; width: number }> }
  | { t: 'field/paste'; fields: Field[] }
  | { t: 'value/set'; value: string }
  | { t: 'resets/apply' }
  | { t: 'doc/import'; doc: Doc; mode: 'merge' | 'replace' }
  | { t: 'doc/load'; doc: Doc }
  | { t: 'undo' }
  | { t: 'redo' }
  | { t: 'notice'; notice: Notice | null }
  | { t: 'saved'; at: number }
  | { t: 'doc/lock'; on: boolean };

/** 只读预览下仍然允许的动作：不动文档，只改界面状态 */
const PASSIVE_ACTIONS: ReadonlySet<Action['t']> = new Set<Action['t']>([
  'select',
  'cursor',
  'bitmap/activate',
  'group/select',
  'delete/ask',
  'delete/cancel',
  'notice',
  'saved',
  'doc/lock',
  'doc/load',
]);

export const activeBitmap = (state: EditorState): Bitmap | null =>
  state.doc.bitmaps.find((b) => b.id === state.doc.activeId) ?? null;

export const selectedFields = (state: EditorState, b: Bitmap | null): Field[] => {
  if (!b) return [];
  const set = new Set(state.selIds);
  return b.fields.filter((f) => set.has(f.id));
};

/* ---------------------------------- 历史 ---------------------------------- */

function pushHistory(
  state: EditorState,
  nextDoc: Doc,
  label: string,
  coalesce = false,
): EditorState {
  if (nextDoc === state.doc) return state;
  const now = Date.now();
  const mergeable = coalesce && state.lastLabel === label && now - state.lastAt < 1000 && state.past.length > 0;
  const past = mergeable
    ? state.past
    : [...state.past, { doc: state.doc, label }].slice(-HISTORY_LIMIT);
  return {
    ...state,
    doc: nextDoc,
    past,
    future: [],
    lastLabel: label,
    lastAt: now,
    saving: true,
  };
}

const pruneSelection = (selIds: string[], doc: Doc): string[] => {
  const b = doc.bitmaps.find((x) => x.id === doc.activeId);
  if (!b) return [];
  const alive = new Set(b.fields.map((f) => f.id));
  return selIds.filter((id) => alive.has(id));
};

/* --------------------------------- 工具 ---------------------------------- */

function mapActive(state: EditorState, fn: (b: Bitmap) => Bitmap): Doc {
  const b = activeBitmap(state);
  if (!b) return state.doc;
  const next = fn(b);
  return { ...state.doc, bitmaps: state.doc.bitmaps.map((x) => (x.id === b.id ? next : x)) };
}

/* --------------------------------- reducer -------------------------------- */

export function reducer(state: EditorState, action: Action): EditorState {
  if (state.readOnly && !PASSIVE_ACTIONS.has(action.t)) {
    return { ...state, notice: makeNotice('只读预览：先点「接管这份文档」再编辑', 'info') };
  }
  switch (action.t) {
    case 'select':
      return {
        ...state,
        selIds: action.ids,
        primaryId: action.primary !== undefined ? action.primary : action.ids[action.ids.length - 1] ?? null,
        groupId: action.ids.length ? null : state.groupId,
      };

    case 'cursor':
      return { ...state, cursor: action.pos };

    case 'notice':
      return { ...state, notice: action.notice };

    case 'saved':
      return { ...state, savedAt: action.at, saving: false };

    case 'doc/lock':
      return {
        ...state,
        readOnly: action.on,
        savedAt: action.on ? state.savedAt : Date.now(),
        notice: action.on ? null : makeNotice('已接管文档，现在可以编辑了', 'success'),
      };

    case 'bitmap/activate': {
      const same = action.id === state.doc.activeId;
      // 点的是同一张位图、也没选字段：没有可变化的东西
      if (same && state.selIds.length === 0 && state.primaryId === null && state.groupId === null) return state;
      return {
        ...state,
        doc: same ? state.doc : { ...state.doc, activeId: action.id },
        // 激活位图 = 回到「这个寄存器」这一层，右侧显示寄存器属性
        selIds: [],
        primaryId: null,
        cursor: null,
        groupId: null,
      };
    }

    case 'bitmap/add': {
      const home = state.doc.activeId ? groupOf(state.doc, state.doc.activeId) : undefined;
      const targetId = action.groupId ?? home?.id ?? state.doc.groups[0]?.id;
      if (!targetId) return state;
      const groups = state.doc.groups.map((g) => {
        if (g.id !== targetId) return g;
        const items = [...g.items];
        const at = Math.max(0, Math.min(items.length, action.index ?? items.length));
        items.splice(at, 0, action.bitmap.id);
        return { ...g, items };
      });
      const doc: Doc = {
        ...state.doc,
        bitmaps: [...state.doc.bitmaps, action.bitmap],
        groups,
        activeId: action.bitmap.id,
      };
      return pushHistory(
        { ...state, selIds: [], primaryId: null, cursor: null, groupId: null, doc: state.doc },
        doc,
        '新建位图',
      );
    }

    case 'bitmap/move': {
      const res = moveTarget(state.doc, action.id, action.groupId, action.index);
      if (!res.ok) return { ...state, notice: makeNotice(res.reason, 'error') };
      const groups = state.doc.groups.map((g) => {
        const items = g.items.filter((id) => id !== action.id);
        if (g.id !== res.groupId) return { ...g, items };
        const at = Math.max(0, Math.min(items.length, res.index));
        items.splice(at, 0, action.id);
        return { ...g, items };
      });
      return pushHistory(state, { ...state.doc, groups }, '调整顺序');
    }

    case 'bitmap/lock': {
      const doc: Doc = {
        ...state.doc,
        bitmaps: state.doc.bitmaps.map((b) =>
          b.id === action.id ? { ...b, base: action.base } : b,
        ),
      };
      return pushHistory(state, doc, action.base === null ? '解锁地址' : '锁定地址');
    }

    case 'group/select':
      return { ...state, groupId: action.id, selIds: [], primaryId: null, cursor: null };

    case 'group/add': {
      const doc: Doc = { ...state.doc, groups: [...state.doc.groups, action.group] };
      return pushHistory(
        { ...state, selIds: [], primaryId: null, groupId: action.group.id },
        doc,
        '新建文件夹',
      );
    }

    case 'group/update': {
      const doc: Doc = {
        ...state.doc,
        groups: state.doc.groups.map((g) => (g.id === action.id ? { ...g, ...action.patch } : g)),
      };
      return pushHistory(state, doc, action.label ?? '编辑文件夹');
    }

    case 'delete/ask':
      return { ...state, pendingDelete: action.pending };

    case 'delete/cancel':
      return { ...state, pendingDelete: null };

    case 'delete/confirm': {
      const pending = state.pendingDelete;
      if (!pending) return state;
      const cleared = { ...state, pendingDelete: null };
      if (pending.kind === 'fields') return reducer(cleared, { t: 'field/delete', ids: pending.ids });
      if (pending.kind === 'bitmap') return reducer(cleared, { t: 'bitmap/delete', id: pending.id });
      return reducer(cleared, { t: 'group/delete', id: pending.id });
    }

    case 'group/delete': {
      const group = state.doc.groups.find((g) => g.id === action.id);
      if (!group) return state;
      const doomed = new Set(group.items);
      let groups = state.doc.groups.filter((g) => g.id !== action.id);
      const bitmaps = state.doc.bitmaps.filter((b) => !doomed.has(b.id));
      let groupId: string | null = groups[0]?.id ?? null;
      if (groups.length === 0) {
        const empty = createGroup({ name: '新建文件夹', base: '0x40000000' });
        groups = [empty];
        groupId = empty.id;
      }
      const activeId = doomed.has(state.doc.activeId ?? '') ? groups[0]?.items[0] ?? bitmaps[0]?.id ?? null : state.doc.activeId;
      const next = pushHistory(
        { ...state, selIds: [], primaryId: null, groupId },
        { ...state.doc, groups, bitmaps, activeId },
        '删除文件夹',
      );
      return {
        ...next,
        notice: {
          id: newId(),
          text: `已删除文件夹「${group.name}」${doomed.size > 0 ? `和 ${doomed.size} 个位图` : ''}`,
          tone: 'info',
          actionLabel: '撤销',
          undo: true,
        },
      };
    }

    case 'bitmap/update': {
      const target = action.id ?? state.doc.activeId;
      const doc: Doc = {
        ...state.doc,
        bitmaps: state.doc.bitmaps.map((b) => (b.id === target ? { ...b, ...action.patch } : b)),
      };
      return pushHistory(state, doc, action.label);
    }

    case 'bitmap/delete': {
      const home = groupOf(state.doc, action.id);
      if (!home) return state;
      const idx = home.items.indexOf(action.id);
      const groups = state.doc.groups.map((g) =>
        g.id === home.id ? { ...g, items: g.items.filter((id) => id !== action.id) } : g,
      );
      const bitmaps = state.doc.bitmaps.filter((b) => b.id !== action.id);
      const sibling = home.items[idx + 1] ?? home.items[idx - 1];
      const nextActive =
        state.doc.activeId === action.id ? sibling ?? bitmaps[0]?.id ?? null : state.doc.activeId;
      const next = pushHistory(
        { ...state, selIds: [], primaryId: null },
        { ...state.doc, groups, bitmaps, activeId: nextActive },
        '删除位图',
      );
      return {
        ...next,
        notice: { id: newId(), text: '已删除位图', tone: 'info', actionLabel: '撤销', undo: true },
      };
    }

    case 'bitmap/duplicate': {
      const src = state.doc.bitmaps.find((b) => b.id === action.id);
      const home = groupOf(state.doc, action.id);
      if (!src || !home) return state;
      let name = `${src.name}_COPY`;
      const taken = new Set(state.doc.bitmaps.map((b) => b.name.toLowerCase()));
      let i = 2;
      while (taken.has(name.toLowerCase())) {
        name = `${src.name}_COPY_${i}`;
        i += 1;
      }
      const copy: Bitmap = {
        ...src,
        id: newId(),
        name,
        /* 副本跟着链走，不锁地址 */
        base: null,
        fields: src.fields.map((f) => ({ ...f, id: newId() })),
        value: src.value,
      };
      const at = home.items.indexOf(action.id) + 1;
      const groups = state.doc.groups.map((g) => {
        if (g.id !== home.id) return g;
        const items = [...g.items];
        items.splice(at, 0, copy.id);
        return { ...g, items };
      });
      return pushHistory(
        { ...state, selIds: [], primaryId: null },
        { ...state.doc, groups, bitmaps: [...state.doc.bitmaps, copy], activeId: copy.id },
        '复制位图',
      );
    }

    case 'field/add': {
      const doc = mapActive(state, (b) => ({ ...b, fields: sortFields([...b.fields, action.field]) }));
      const next = pushHistory(state, doc, '新建字段');
      if (action.select === false) return next;
      return { ...next, selIds: [action.field.id], primaryId: action.field.id };
    }

    case 'field/update': {
      const doc = mapActive(state, (b) => ({
        ...b,
        fields: sortFields(b.fields.map((f) => (f.id === action.id ? { ...f, ...action.patch } : f))),
      }));
      return pushHistory(state, doc, action.label ?? '编辑字段');
    }

    case 'field/delete': {
      if (action.ids.length === 0) return state;
      const set = new Set(action.ids);
      const removed = activeBitmap(state)?.fields.filter((f) => set.has(f.id)).length ?? 0;
      const doc = mapActive(state, (b) => ({ ...b, fields: b.fields.filter((f) => !set.has(f.id)) }));
      const next = pushHistory(state, doc, action.ids.length > 1 ? `删除 ${action.ids.length} 个字段` : '删除字段');
      return {
        ...next,
        selIds: pruneSelection(state.selIds, doc),
        primaryId: null,
        notice: {
          id: `d${Date.now()}`,
          text: removed > 1 ? `已删除 ${removed} 个字段` : '已删除字段',
          tone: 'info',
          actionLabel: '撤销',
          undo: true,
        },
      };
    }

    case 'field/duplicate': {
      const b = activeBitmap(state);
      if (!b || action.ids.length === 0) return state;
      const set = new Set(action.ids);
      const picked = b.fields.filter((f) => set.has(f.id));
      if (!picked.length) return state;
      const created: Field[] = [];
      let next = state;
      let working = b;
      for (const f of picked) {
        // 优先放在右侧第一个能放下的位置，放不下再找整张图的空闲
        let start = f.startBit + f.width;
        let found = false;
        for (let s = start; s + f.width <= totalBits(working); s += 1) {
          if (canPlace(working, s, f.width)) {
            start = s;
            found = true;
            break;
          }
        }
        if (!found) {
          for (let s = 0; s + f.width <= totalBits(working); s += 1) {
            if (canPlace(working, s, f.width)) {
              start = s;
              found = true;
              break;
            }
          }
        }
        if (!found) continue;
        const copy: Field = {
          ...f,
          id: newId(),
          name: uniqueFieldName(working, `${f.name}_COPY`),
          startBit: start,
        };
        created.push(copy);
        working = { ...working, fields: sortFields([...working.fields, copy]) };
      }
      if (!created.length) {
        return { ...next, notice: makeNotice('没有空闲位可以放置副本', 'error') };
      }
      next = pushHistory(
        state,
        { ...state.doc, bitmaps: state.doc.bitmaps.map((x) => (x.id === working.id ? working : x)) },
        '复制字段',
      );
      return { ...next, selIds: created.map((f) => f.id), primaryId: created[0].id };
    }

    case 'field/move': {
      const b = activeBitmap(state);
      if (!b || !action.delta) return state;
      const set = new Set(action.ids);
      const picked = b.fields.filter((f) => set.has(f.id));
      if (!picked.length) return state;
      const rowStart = (f: Field) => rowOfBit(b, f.startBit) * b.bitsPerRow;
      const rowEnd = (f: Field) => rowStart(f) + b.bitsPerRow;
      let lo = -Infinity;
      let hi = Infinity;
      for (const f of picked) {
        lo = Math.max(lo, rowStart(f) - f.startBit);
        hi = Math.min(hi, rowEnd(f) - (f.startBit + f.width));
      }
      const delta = Math.max(lo, Math.min(hi, action.delta));
      if (!delta) return state;
      const moved = picked.map((f) => ({ ...f, startBit: f.startBit + delta }));
      const others = b.fields.filter((f) => !set.has(f.id));
      const collides = moved.some((f) =>
        others.some((o) => f.startBit < o.startBit + o.width && o.startBit < f.startBit + f.width),
      );
      if (collides) return state;
      const movedMap = new Map(moved.map((f) => [f.id, f]));
      const doc = mapActive(state, (bb) => ({
        ...bb,
        fields: sortFields(bb.fields.map((f) => movedMap.get(f.id) ?? f)),
      }));
      return pushHistory(state, doc, '微调位置', true);
    }

    case 'field/geometry': {
      const b = activeBitmap(state);
      if (!b) return state;
      const map = new Map(action.changes.map((c) => [c.id, c]));
      let changed = false;
      const doc = mapActive(state, (bb) => ({
        ...bb,
        fields: sortFields(
          bb.fields.map((f) => {
            const c = map.get(f.id);
            if (!c || (c.startBit === f.startBit && c.width === f.width)) return f;
            changed = true;
            return { ...f, startBit: c.startBit, width: c.width };
          }),
        ),
      }));
      if (!changed) return state;
      return pushHistory(state, doc, '调整位域');
    }

    case 'field/paste': {
      const b = activeBitmap(state);
      if (!b || !action.fields.length) return state;
      const created: Field[] = [];
      let working = b;
      for (const f of action.fields) {
        const width = Math.min(f.width, b.bitsPerRow);
        let placed: { startBit: number; width: number } | null = null;
        for (let s = 0; s + width <= totalBits(working); s += 1) {
          if (canPlace(working, s, width)) {
            placed = { startBit: s, width };
            break;
          }
        }
        if (!placed) continue;
        const copy: Field = {
          ...f,
          id: newId(),
          name: uniqueFieldName(working, f.name),
          startBit: placed.startBit,
          width: placed.width,
        };
        created.push(copy);
        working = { ...working, fields: sortFields([...working.fields, copy]) };
      }
      if (!created.length) return state;
      const next = pushHistory(
        state,
        { ...state.doc, bitmaps: state.doc.bitmaps.map((x) => (x.id === working.id ? working : x)) },
        '粘贴字段',
      );
      return { ...next, selIds: created.map((f) => f.id), primaryId: created[0].id };
    }

    case 'value/set': {
      const b = activeBitmap(state);
      if (!b) return state;
      const doc = mapActive(state, (bb) => ({ ...bb, value: action.value }));
      return pushHistory(state, doc, '修改寄存器值', true);
    }

    case 'resets/apply': {
      const b = activeBitmap(state);
      if (!b) return state;
      const doc = mapActive(state, (bb) => ({ ...bb, value: valueFromResets(bb) }));
      return pushHistory(state, doc, '载入复位值');
    }

    case 'doc/import': {
      let groups = state.doc.groups;
      let bitmaps = state.doc.bitmaps;
      if (action.mode === 'replace') {
        groups = [];
        bitmaps = [];
      }
      const usedIds = new Set(bitmaps.map((b) => b.id));
      const idMap = new Map<string, string>();
      const incomingBitmaps = action.doc.bitmaps.map((b) => {
        const id = usedIds.has(b.id) ? newId() : b.id;
        usedIds.add(id);
        idMap.set(b.id, id);
        return { ...b, id };
      });
      const usedNames = new Set(bitmaps.map((b) => b.name.toLowerCase()));
      const named = incomingBitmaps.map((b) => {
        let name = b.name;
        let i = 2;
        while (usedNames.has(name.toLowerCase())) {
          name = `${b.name}_${i}`;
          i += 1;
        }
        usedNames.add(name.toLowerCase());
        return { ...b, name };
      });
      const usedGroupNames = new Set(groups.map((g) => g.name.toLowerCase()));
      const incomingGroups = action.doc.groups.map((g) => {
        let name = g.name;
        let i = 2;
        while (usedGroupNames.has(name.toLowerCase())) {
          name = `${g.name}_${i}`;
          i += 1;
        }
        usedGroupNames.add(name.toLowerCase());
        return {
          ...g,
          id: usedIds.has(g.id) ? newId() : g.id,
          name,
          items: g.items.map((id) => idMap.get(id)).filter((id): id is string => !!id),
        };
      });
      const nextGroups = [...groups, ...incomingGroups.filter((g) => g.items.length > 0)];
      const nextList = [...bitmaps, ...named];
      const activeMapped = action.doc.activeId ? idMap.get(action.doc.activeId) : undefined;
      const doc: Doc = {
        ...state.doc,
        groups: nextGroups.length > 0 ? nextGroups : [createGroup({ name: '新建文件夹', base: '0x40000000' })],
        bitmaps: nextList,
        activeId: activeMapped ?? named[0]?.id ?? nextList[0]?.id ?? null,
      };
      return pushHistory(
        { ...state, selIds: [], primaryId: null, groupId: nextGroups[0]?.id ?? null },
        doc,
        '导入',
      );
    }

    case 'doc/load':
      return {
        ...state,
        doc: action.doc,
        selIds: [],
        primaryId: null,
        past: [],
        future: [],
        savedAt: Date.now(),
        saving: false,
      };

    case 'undo': {
      const last = state.past[state.past.length - 1];
      if (!last) return state;
      return {
        ...state,
        doc: last.doc,
        past: state.past.slice(0, -1),
        future: [{ doc: state.doc, label: last.label }, ...state.future],
        selIds: pruneSelection(state.selIds, last.doc),
        primaryId: null,
        saving: true,
        lastLabel: '',
        lastAt: 0,
      } as EditorState;
    }

    case 'redo': {
      const nextEntry = state.future[0];
      if (!nextEntry) return state;
      return {
        ...state,
        doc: nextEntry.doc,
        past: [...state.past, { doc: state.doc, label: nextEntry.label }],
        future: state.future.slice(1),
        selIds: pruneSelection(state.selIds, nextEntry.doc),
        primaryId: null,
        saving: true,
        lastLabel: '',
        lastAt: 0,
      } as EditorState;
    }

    default:
      return state;
  }
}

export function canPlace(b: Bitmap, startBit: number, width: number): boolean {
  if (width <= 0) return false;
  if (startBit < 0) return false;
  if (startBit + width > totalBits(b)) return false;
  if (rowOfBit(b, startBit) !== rowOfBit(b, startBit + width - 1)) return false;
  return !b.fields.some((f) => startBit < f.startBit + f.width && f.startBit < startBit + width);
}

/* -------------------------------- 持久化 --------------------------------- */

function loadDoc(): Doc | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const res = parseDoc(JSON.parse(raw));
    return res.ok ? res.doc : null;
  } catch {
    return null;
  }
}

export function createInitialState(): EditorState {
  const loaded = loadDoc();
  const doc = loaded ?? seedDoc();
  return {
    doc,
    selIds: [],
    primaryId: null,
    cursor: null,
    past: [],
    future: [],
    savedAt: loaded ? Date.now() : null,
    saving: false,
    readOnly: false,
    notice: null,
    groupId: null,
    pendingDelete: null,
    lastLabel: '',
    lastAt: 0,
  } as EditorState;
}

/* --------------------------------- context -------------------------------- */

interface EditorContextValue {
  state: EditorState;
  dispatch: React.Dispatch<Action>;
  bitmap: Bitmap | null;
  /** 当前位图在地址链上占的格子 */
  slot: Slot | null;
  /** 当前选中的文件夹 */
  group: Group | null;
  selected: Field[];
  issues: Issue[];
  issuesByField: Map<string, Issue[]>;
}

const EditorContext = createContext<EditorContextValue | null>(null);

export function EditorProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  const bitmap = activeBitmap(state);
  const selected = selectedFields(state, bitmap);
  const slot = useMemo(() => (bitmap ? slotOf(state.doc, bitmap.id) ?? null : null), [state.doc, bitmap]);
  const group = useMemo(
    () =>
      (state.groupId ? state.doc.groups.find((g) => g.id === state.groupId) : undefined) ??
      (bitmap ? groupOf(state.doc, bitmap.id) : undefined) ??
      null,
    [state.doc, state.groupId, bitmap],
  );
  const issues = useMemo(() => {
    if (!bitmap) return [];
    return [...addressIssues(state.doc).filter((i) => i.bitmapId === bitmap.id), ...validate(bitmap)];
  }, [state.doc, bitmap]);
  const issuesByField = useMemo(() => {
    const map = new Map<string, Issue[]>();
    for (const issue of issues) {
      if (!issue.fieldId) continue;
      const arr = map.get(issue.fieldId) ?? [];
      arr.push(issue);
      map.set(issue.fieldId, arr);
    }
    return map;
  }, [issues]);

  const saveTimer = useRef<number | null>(null);
  useEffect(() => {
    // 只读预览是别人的文档副本，不写回本地存储
    if (state.readOnly) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeDoc(state.doc)));
        dispatch({ t: 'saved', at: Date.now() });
      } catch {
        /* 存储已满或不可用 */
      }
    }, 350);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [state.doc, state.readOnly]);

  const value = useMemo<EditorContextValue>(
    () => ({ state, dispatch, bitmap, slot, group, selected, issues, issuesByField }),
    [state, bitmap, slot, group, selected, issues, issuesByField],
  );

  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used inside EditorProvider');
  return ctx;
}

/* -------------------------------- 帮助函数 ------------------------------- */

export function makeNotice(text: string, tone: Notice['tone'] = 'info', actionLabel?: string, action?: () => void): Notice {
  return { id: newId(), text, tone, actionLabel, action };
}

export function parseValueInput(raw: string, totalBitCount: number): string | null {
  const v = parseBigInt(raw);
  if (v === null || v < 0n) return null;
  if (v >= 1n << BigInt(totalBitCount)) return null;
  return toHex(v, totalBitCount);
}

export { createField, uniqueFieldName };
