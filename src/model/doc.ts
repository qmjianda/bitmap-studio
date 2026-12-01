import type { AccessType, Bitmap, BitOrder, Doc, Field, FieldType, Group } from './types';
import { ACCESS_LIST, FIELD_TYPES } from './types';
import { insertField, maskOf, parseBigInt, toHex } from './bits';

export const SCHEMA_VERSION = 5;

let seq = 0;
export function newId(): string {
  seq += 1;
  return `f${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/* ============================ 几何 ============================ */

export const totalBits = (b: Bitmap): number => b.bitsPerRow * b.rows;
export const rowOfBit = (b: Bitmap, bit: number): number => Math.floor(bit / b.bitsPerRow);
export const endsInRow = (b: Bitmap, start: number, width: number): boolean =>
  rowOfBit(b, start) === rowOfBit(b, start + width - 1);

/** 网格列 → 位号（受位序影响） */
export function bitAtCell(b: Bitmap, row: number, col: number): number {
  const inner = b.bitOrder === 'msb' ? b.bitsPerRow - 1 - col : col;
  return row * b.bitsPerRow + inner;
}

/** 位号 → 网格列 */
export function cellOfBit(b: Bitmap, bit: number): number {
  const inner = bit % b.bitsPerRow;
  return b.bitOrder === 'msb' ? b.bitsPerRow - 1 - inner : inner;
}

export interface FieldRect {
  row: number;
  col: number;
  span: number;
}

/** 字段在网格中占据的行列（跨行字段在 UI 层会被拦截，这里做兜底） */
export function fieldRect(b: Bitmap, f: Field): FieldRect {
  const startCol = cellOfBit(b, f.startBit);
  const endCol = cellOfBit(b, f.startBit + f.width - 1);
  return {
    row: rowOfBit(b, f.startBit),
    col: Math.min(startCol, endCol),
    span: Math.abs(endCol - startCol) + 1,
  };
}

export function sortFields(fields: Field[]): Field[] {
  return [...fields].sort((a, b) => a.startBit - b.startBit || a.width - b.width);
}

/* ============================ 覆盖与空隙 ============================ */

export function usedBits(b: Bitmap): number {
  return b.fields.reduce((sum, f) => sum + f.width, 0);
}

export function occupancyMask(b: Bitmap): bigint {
  let mask = 0n;
  for (const f of b.fields) {
    if (f.width <= 0 || f.startBit < 0) continue;
    mask |= maskOf(f.width) << BigInt(f.startBit);
  }
  return mask;
}

export interface Range {
  start: number;
  width: number;
}

/** 空闲位区间（已按物理位序合并） */
export function freeRanges(b: Bitmap): Range[] {
  const total = totalBits(b);
  let mask = occupancyMask(b);
  mask &= maskOf(total);
  const out: Range[] = [];
  let start = -1;
  for (let i = 0; i < total; i += 1) {
    const used = ((mask >> BigInt(i)) & 1n) === 1n;
    if (!used && start < 0) start = i;
    if (used && start >= 0) {
      out.push({ start, width: i - start });
      start = -1;
    }
  }
  if (start >= 0) out.push({ start, width: total - start });
  return out;
}

/* ============================ 地址 ============================ */

/** 一行占几个字节：8 位一行就是 1 字节，32 位一行就是 4 字节，64 位一行就是 8 字节 */
export const rowBytes = (b: Bitmap): number => Math.max(1, Math.round(b.bitsPerRow / 8));

/** 整个位图占用的地址跨度（字节）= 行数 × 每行字节数 */
export const spanBytes = (b: Bitmap): number => Math.max(1, b.rows) * rowBytes(b);

/** 地址统一按 0x + 大写、至少 8 位显示 */
export function formatAddr(v: bigint): string {
  const hex = v.toString(16).toUpperCase();
  return '0x' + hex.padStart(Math.max(8, hex.length), '0');
}

export const align4 = (v: bigint): bigint => ((v + 3n) / 4n) * 4n;

/** 位图在地址链上占的一个格子：地址是算出来的，不落盘 */
export interface Slot {
  bitmap: Bitmap;
  groupId: string;
  /** 在文件夹里的位置，从 0 开始 */
  index: number;
  start: bigint;
  /** 字节跨度 */
  span: number;
  end: bigint;
  /** 手动锁定了地址 */
  locked: boolean;
  /** 锁定地址落到了上一个区间里面（或组基址之前）时的说明 */
  conflict?: string;
}

export type MoveResult = { ok: true; groupId: string; index: number } | { ok: false; reason: string };

export function bitmapById(doc: Doc): Map<string, Bitmap> {
  return new Map(doc.bitmaps.map((b) => [b.id, b]));
}

/**
 * 按文件夹里的顺序，从组基址往下排：
 * 自动项接在上一个之后（4 字节对齐），锁定项用自己写死的地址并继续当作新起点。
 */
export function layoutGroup(doc: Doc, group: Group, items: string[] = group.items): Slot[] {
  const byId = bitmapById(doc);
  const base = parseBigInt(group.base);
  let cursor = base === null || base < 0n ? 0n : base;
  const slots: Slot[] = [];
  items.forEach((id, index) => {
    const bitmap = byId.get(id);
    if (!bitmap) return;
    const span = spanBytes(bitmap);
    const locked = bitmap.base !== null;
    const pinned = locked ? parseBigInt(bitmap.base as string) : null;
    let start: bigint;
    let conflict: string | undefined;
    if (pinned !== null && pinned >= 0n) {
      start = pinned;
      if (pinned < cursor) {
        conflict =
          pinned < (base ?? 0n)
            ? `锁定地址 ${formatAddr(pinned)} 落在文件夹基址 ${formatAddr(base ?? 0n)} 之前`
            : `锁定地址 ${formatAddr(pinned)} 与上一个位图占用的区间重叠`;
      }
    } else {
      start = align4(cursor);
      if (locked) conflict = `锁定地址读不出来，暂按 ${formatAddr(start)} 排`;
    }
    const end = start + BigInt(span);
    slots.push({ bitmap, groupId: group.id, index, start, span, end, locked, conflict });
    cursor = end;
  });
  return slots;
}

export function layoutAll(doc: Doc): Slot[] {
  return doc.groups.flatMap((g) => layoutGroup(doc, g));
}

export function slotOf(doc: Doc, bitmapId: string): Slot | undefined {
  return layoutAll(doc).find((s) => s.bitmap.id === bitmapId);
}

export function rangeText(s: Slot): string {
  return `${formatAddr(s.start)} – ${formatAddr(s.end - 1n)}`;
}

export function groupOf(doc: Doc, bitmapId: string): Group | undefined {
  return doc.groups.find((g) => g.items.includes(bitmapId));
}

export function locate(doc: Doc, bitmapId: string): { group: Group; index: number } | null {
  for (const group of doc.groups) {
    const index = group.items.indexOf(bitmapId);
    if (index >= 0) return { group, index };
  }
  return null;
}

/** 文件夹里被锁定的位图下标，作为拖动时的栅栏 */
export function lockedIndexes(doc: Doc, group: Group, skipId?: string): number[] {
  const byId = bitmapById(doc);
  return group.items
    .map((id, i) => (id !== skipId && byId.get(id)?.base !== null ? i : -1))
    .filter((i) => i >= 0);
}

/**
 * 判断能否把某个位图放到 (groupId, index)。
 * 规则：锁定的位图不能动；谁也不能跨过锁定的位图；放下后这一段的地址不能被撑爆。
 */
export function moveTarget(doc: Doc, bitmapId: string, toGroupId: string, rawIndex: number): MoveResult {
  const from = locate(doc, bitmapId);
  if (!from) return { ok: false, reason: '找不到这个位图' };
  if (from.group.items.includes(bitmapId) && from.group.id === toGroupId) {
    // 同组内移动：源位置已在栅栏段内，目标也必须在同一段
  }
  const target = doc.groups.find((g) => g.id === toGroupId);
  if (!target) return { ok: false, reason: '找不到这个文件夹' };
  if (from.group.id === target.id && doc.bitmaps.find((b) => b.id === bitmapId)?.base !== null) {
    return { ok: false, reason: '锁定了地址的位图不能移动，先解锁' };
  }

  const items = target.items.filter((id) => id !== bitmapId);
  const index = Math.max(0, Math.min(items.length, rawIndex > from.index && target.id === from.group.id ? rawIndex - 1 : rawIndex));

  // 跨栅栏检查：目标插入点不能越过任何锁定项
  const byId = bitmapById(doc);
  const barrier = (i: number) => {
    const id = items[i];
    return id ? byId.get(id)?.base !== null : false;
  };
  if (from.group.id === target.id) {
    const locked = lockedIndexes(doc, target, bitmapId);
    for (const b of locked) {
      const crossed = from.index < b && index >= b;
      const crossedBack = from.index > b && index <= b;
      if (crossed || crossedBack) {
        const anchor = byId.get(target.items[b]);
        return { ok: false, reason: `不能跨过锁定的「${anchor?.name ?? '位图'}」` };
      }
    }
  }
  void barrier;

  const next: Group = { ...target, items: [...items.slice(0, index), bitmapId, ...items.slice(index)] };
  const slots = layoutGroup(doc, next);
  for (const slot of slots) {
    if (!slot.conflict) continue;
    const name = slot.bitmap.name;
    return {
      ok: false,
      reason: `放不下：${name} 之前的这段只剩很少空间，${slot.conflict.replace(/^锁定地址/, '「' + name + '」的' + '锁定地址')}`,
    };
  }
  return { ok: true, groupId: target.id, index };
}

/* ============================ 校验 ============================ */

export type IssueLevel = 'error' | 'warn' | 'info';

export interface Issue {
  id: string;
  level: IssueLevel;
  title: string;
  detail?: string;
  fieldId?: string;
  bitmapId?: string;
}

export interface EnumEntry {
  name: string;
  value: bigint;
}

export interface ParsedEnums {
  entries: EnumEntry[];
  errors: string[];
}

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function parseEnums(text: string, width: number): ParsedEnums {
  const entries: EnumEntry[] = [];
  const errors: string[] = [];
  const seenNames = new Set<string>();
  const seenValues = new Set<string>();
  const lines = (text ?? '').split(/\r?\n/);
  lines.forEach((rawLine, index) => {
    const line = rawLine.split('#')[0].trim();
    if (!line) return;
    const at = line.indexOf('=');
    if (at < 0) {
      errors.push(`第 ${index + 1} 行缺少「=」`);
      return;
    }
    const name = line.slice(0, at).trim();
    const rawValue = line.slice(at + 1).trim();
    if (!NAME_RE.test(name)) {
      errors.push(`「${name || '空'}」不是合法标识符`);
      return;
    }
    const value = parseBigInt(rawValue);
    if (value === null || value < 0n) {
      errors.push(`「${name}」的取值「${rawValue}」无法解析`);
      return;
    }
    if (value > maskOf(width)) {
      errors.push(`「${name}」的取值超出 ${width} bit 范围`);
      return;
    }
    if (seenNames.has(name.toLowerCase())) {
      errors.push(`枚举名「${name}」重复`);
      return;
    }
    if (seenValues.has(value.toString())) {
      errors.push(`枚举值 ${value.toString()} 重复定义`);
      return;
    }
    seenNames.add(name.toLowerCase());
    seenValues.add(value.toString());
    entries.push({ name, value });
  });
  return { entries, errors };
}

export function enumNameOf(f: Field, value: bigint): string | null {
  if (f.type !== 'enum' || !f.enums.trim()) return null;
  const { entries } = parseEnums(f.enums, f.width);
  const hit = entries.find((e) => e.value === value);
  return hit ? hit.name : null;
}

export function validate(b: Bitmap): Issue[] {
  const issues: Issue[] = [];
  const total = totalBits(b);
  const names = new Map<string, Field>();

  for (const f of b.fields) {
    if (f.startBit < 0) {
      issues.push({ id: `bounds:${f.id}`, level: 'error', title: `字段「${f.name}」起始位为负`, fieldId: f.id });
    }
    if (f.startBit + f.width > total) {
      issues.push({
        id: `bounds:${f.id}`,
        level: 'error',
        title: `字段「${f.name}」超出容量`,
        detail: `占用 bit ${f.startBit + f.width - 1}:${f.startBit}，而总容量只有 ${total} bit`,
        fieldId: f.id,
      });
    }
    if (f.width > 0 && !endsInRow(b, f.startBit, f.width)) {
      issues.push({
        id: `crossrow:${f.id}`,
        level: 'error',
        title: `字段「${f.name}」跨越行边界`,
        detail: `单个字段不能跨越两行（当前每行 ${b.bitsPerRow} 位），请调整位置或拆分为两个字段`,
        fieldId: f.id,
      });
    }
    const lower = f.name.trim().toLowerCase();
    if (!NAME_RE.test(f.name.trim())) {
      issues.push({
        id: `name:${f.id}`,
        level: 'warn',
        title: `字段名「${f.name}」不是合法标识符`,
        detail: '建议使用 C 语言标识符，便于直接生成头文件',
        fieldId: f.id,
      });
    } else if (names.has(lower)) {
      issues.push({
        id: `dupname:${f.id}`,
        level: 'error',
        title: `字段名「${f.name}」重复`,
        fieldId: f.id,
      });
    } else {
      names.set(lower, f);
    }
    const reset = parseBigInt(f.reset || '0x0');
    if (reset === null) {
      issues.push({ id: `reset:${f.id}`, level: 'error', title: `字段「${f.name}」的复位值无法解析`, detail: f.reset, fieldId: f.id });
    } else if (reset < 0n || reset > maskOf(f.width)) {
      issues.push({
        id: `reset:${f.id}`,
        level: 'error',
        title: `字段「${f.name}」的复位值超出 ${f.width} bit`,
        detail: f.reset,
        fieldId: f.id,
      });
    }
    if (f.type === 'enum') {
      const { errors } = parseEnums(f.enums, f.width);
      for (const err of errors) {
        issues.push({ id: `enum:${f.id}:${err}`, level: 'warn', title: `枚举定义有误：${err}`, fieldId: f.id });
      }
    }
  }

  // 重叠检测
  const sorted = sortFields(b.fields);
  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j += 1) {
      const c = sorted[j];
      if (c.startBit >= a.startBit + a.width) break;
      const lo = Math.max(a.startBit, c.startBit);
      const hi = Math.min(a.startBit + a.width, c.startBit + c.width) - 1;
      issues.push({
        id: `overlap:${a.id}:${c.id}`,
        level: 'error',
        title: `「${a.name}」与「${c.name}」在 bit ${hi === lo ? lo : `${hi}:${lo}`} 重叠`,
        fieldId: c.id,
      });
    }
  }

  const used = usedBits(b);
  if (used < total) {
    const gaps = freeRanges(b)
      .map((r) => (r.width === 1 ? `bit ${r.start}` : `bit ${r.start + r.width - 1}:${r.start}`))
      .join('、');
    issues.push({
      id: 'coverage',
      level: 'info',
      title: `还有 ${total - used} bit 未定义`,
      detail: gaps,
    });
  }

  return issues;
}

/* ============================ 工厂 ============================ */

export function uniqueFieldName(b: Bitmap, base: string, exceptId?: string): string {
  const taken = new Set(
    b.fields.filter((f) => f.id !== exceptId).map((f) => f.name.trim().toLowerCase()),
  );
  const clean = base.trim() || 'FIELD';
  if (!taken.has(clean.toLowerCase())) return clean;
  let i = 2;
  while (taken.has(`${clean}_${i}`.toLowerCase())) i += 1;
  return `${clean}_${i}`;
}

export function defaultNameFor(type: FieldType, startBit: number): string {
  if (type === 'reserved') return `RSVD_${startBit}`;
  return `FIELD_${startBit}`;
}

export interface FieldInit {
  name?: string;
  startBit: number;
  width: number;
  type?: FieldType;
  access?: AccessType;
  reset?: string;
  desc?: string;
  enums?: string;
}

export function createField(b: Bitmap, init: FieldInit): Field {
  const type = init.type ?? 'flag';
  return {
    id: newId(),
    name: init.name ?? uniqueFieldName(b, defaultNameFor(type, init.startBit)),
    startBit: init.startBit,
    width: init.width,
    type,
    access: init.access ?? 'RW',
    reset: init.reset ?? '0x0',
    desc: init.desc ?? '',
    enums: init.enums ?? '',
  };
}

export function createBitmap(init: Partial<Bitmap> = {}): Bitmap {
  return {
    id: init.id ?? newId(),
    name: init.name ?? '新建位图',
    desc: init.desc ?? '',
    base: init.base ?? null,
    bitsPerRow: init.bitsPerRow ?? 32,
    rows: init.rows ?? 4,
    bitOrder: init.bitOrder ?? 'msb',
    value: init.value ?? '0x0',
    fields: init.fields ?? [],
  };
}

export function createGroup(init: Partial<Group> = {}): Group {
  return {
    id: init.id ?? newId(),
    name: init.name ?? '新建文件夹',
    base: init.base ?? '0x40000000',
    items: init.items ?? [],
  };
}

/** 模板名 → 文件夹名，例如 UART_CTRL → UART */
export function groupNameFor(t: TemplateDef): string {
  return t.name.split('_')[0] || t.name;
}

export function valueFromResets(b: Bitmap): string {
  let value = 0n;
  for (const f of b.fields) {
    const reset = parseBigInt(f.reset || '0x0');
    if (reset === null || reset < 0n) continue;
    value = insertField(value, f.startBit, f.width, reset);
  }
  return toHex(value, totalBits(b));
}

/* ============================ 模板 ============================ */

export interface TemplateDef {
  key: string;
  name: string;
  desc: string;
  base: string;
  bitsPerRow: Bitmap['bitsPerRow'];
  rows: number;
  fields: FieldInit[];
  sample?: string;
}

export const TEMPLATES: TemplateDef[] = [
  {
    key: 'uart',
    name: 'UART_CTRL',
    desc: '串口控制寄存器：使能、工作模式、校验、停止位、波特率分频。',
    base: '0x40011000',
    bitsPerRow: 32,
    rows: 1,
    fields: [
      { name: 'ENABLE', startBit: 0, width: 1, type: 'flag', desc: '模块使能', reset: '0x1' },
      {
        name: 'MODE',
        startBit: 1,
        width: 3,
        type: 'enum',
        desc: '工作模式',
        enums: 'IDLE=0\nTX_ONLY=1\nRX_ONLY=2\nLOOPBACK=3',
      },
      { name: 'PARITY', startBit: 4, width: 1, type: 'flag', desc: '校验使能' },
      { name: 'STOP', startBit: 5, width: 2, type: 'uint', desc: '停止位长度：0=1bit，1=2bit', reset: '0x1' },
      { name: 'RSVD', startBit: 7, width: 9, type: 'reserved', desc: '保留' },
      { name: 'BAUD_DIV', startBit: 16, width: 16, type: 'uint', desc: '波特率分频系数', reset: '0x0010' },
    ],
    sample: '0x00100013',
  },
  {
    key: 'gpio',
    name: 'GPIO_CFG',
    desc: 'GPIO 配置寄存器：4 路引脚模式 + 输出掩码。',
    base: '0x40020000',
    bitsPerRow: 32,
    rows: 1,
    fields: [
      { name: 'PIN0_MODE', startBit: 0, width: 2, type: 'enum', enums: 'INPUT=0\nOUTPUT=1\nAF=2\nANALOG=3', desc: '引脚 0 模式' },
      { name: 'PIN1_MODE', startBit: 2, width: 2, type: 'enum', enums: 'INPUT=0\nOUTPUT=1\nAF=2\nANALOG=3', desc: '引脚 1 模式', reset: '0x1' },
      { name: 'PIN2_MODE', startBit: 4, width: 2, type: 'enum', enums: 'INPUT=0\nOUTPUT=1\nAF=2\nANALOG=3', desc: '引脚 2 模式', reset: '0x1' },
      { name: 'PIN3_MODE', startBit: 6, width: 2, type: 'enum', enums: 'INPUT=0\nOUTPUT=1\nAF=2\nANALOG=3', desc: '引脚 3 模式' },
      { name: 'RSVD', startBit: 8, width: 8, type: 'reserved' },
      { name: 'PIN_MASK', startBit: 16, width: 16, type: 'uint', desc: '输出引脚掩码', reset: '0xFFFF' },
    ],
  },
  {
    key: 'dma',
    name: 'DMA_CH',
    desc: 'DMA 通道寄存器：方向、位宽、优先级、源/目的地址与长度。',
    base: '0x40026000',
    bitsPerRow: 32,
    rows: 2,
    fields: [
      { name: 'EN', startBit: 0, width: 1, type: 'flag', desc: '通道使能', reset: '0x0' },
      { name: 'DIR', startBit: 1, width: 1, type: 'flag', desc: '0=外设→内存，1=内存→外设' },
      { name: 'WIDTH', startBit: 2, width: 2, type: 'enum', enums: 'BYTE=0\nHALF=1\nWORD=2', desc: '传输位宽', reset: '0x2' },
      { name: 'PRIO', startBit: 4, width: 2, type: 'uint', desc: '优先级 0~3' },
      { name: 'RSVD', startBit: 6, width: 10, type: 'reserved' },
      { name: 'SRC_ADDR', startBit: 16, width: 16, type: 'uint', desc: '源地址低 16 位' },
      { name: 'LEN', startBit: 32, width: 16, type: 'uint', desc: '传输字节数', reset: '0x0400' },
      { name: 'DST_ADDR', startBit: 48, width: 16, type: 'uint', desc: '目的地址低 16 位' },
    ],
    sample: '0x0400000A',
  },
  {
    key: 'timer',
    name: 'TIMER_CTRL',
    desc: '定时器控制寄存器：计数使能、计数方向、预分频。',
    base: '0x40000000',
    bitsPerRow: 32,
    rows: 1,
    fields: [
      { name: 'CNT_EN', startBit: 0, width: 1, type: 'flag', desc: '计数使能' },
      { name: 'MODE', startBit: 1, width: 2, type: 'enum', enums: 'UP=0\nDOWN=1\nCENTER=2', desc: '计数方向' },
      { name: 'RSVD', startBit: 3, width: 5, type: 'reserved' },
      { name: 'PRESCALER', startBit: 8, width: 16, type: 'uint', desc: '预分频系数', reset: '0x0001' },
      { name: 'IRQ_EN', startBit: 24, width: 1, type: 'flag', desc: '溢出中断使能' },
      { name: 'RSVD_25', startBit: 25, width: 7, type: 'reserved' },
    ],
    sample: '0x00000101',
  },
];

export function bitmapFromTemplate(t: TemplateDef): Bitmap {
  const b = createBitmap({
    name: t.name,
    desc: t.desc,
    base: null,
    bitsPerRow: t.bitsPerRow,
    rows: t.rows,
    bitOrder: 'msb',
  });
  b.fields = t.fields.map((f) => createField(b, f));
  b.fields = sortFields(b.fields);
  b.value = t.sample ?? valueFromResets(b);
  return b;
}

export function seedDoc(): Doc {
  const bitmaps = [bitmapFromTemplate(TEMPLATES[0]), bitmapFromTemplate(TEMPLATES[1])];
  const groups: Group[] = [
    createGroup({ name: groupNameFor(TEMPLATES[0]), base: TEMPLATES[0].base, items: [bitmaps[0].id] }),
    createGroup({ name: groupNameFor(TEMPLATES[1]), base: TEMPLATES[1].base, items: [bitmaps[1].id] }),
  ];
  return { schemaVersion: SCHEMA_VERSION, activeId: bitmaps[0].id, groups, bitmaps };
}

/* ============================ 序列化 ============================ */

export interface DocFile {
  app: 'bitmap-studio';
  schemaVersion: number;
  activeId: string;
  groups: Group[];
  bitmaps: Bitmap[];
}

export type ParseDocResult = { ok: true; doc: Doc } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** 本地存档与分享链接共用的一种形状 */
export function serializeDoc(doc: Doc): DocFile {
  return {
    app: 'bitmap-studio',
    schemaVersion: SCHEMA_VERSION,
    activeId: doc.activeId ?? doc.groups[0]?.items[0] ?? doc.bitmaps[0]?.id ?? '',
    groups: doc.groups,
    bitmaps: doc.bitmaps,
  };
}

/** 导出：只给 id 子集时，顺手裁掉空文件夹 */
export function exportPayload(doc: Doc, only?: string[]): DocFile & { exportedAt: string } {
  const ids = only ? new Set(only) : null;
  const bitmaps = (ids ? doc.bitmaps.filter((b) => ids.has(b.id)) : doc.bitmaps).map((b) => ({
    ...b,
    fields: sortFields(b.fields),
  }));
  const groups = doc.groups
    .map((g) => ({ ...g, items: ids ? g.items.filter((id) => ids.has(id)) : g.items }))
    .filter((g) => g.items.length > 0);
  return {
    app: 'bitmap-studio',
    schemaVersion: SCHEMA_VERSION,
    activeId: bitmaps[0]?.id ?? '',
    exportedAt: new Date().toISOString(),
    groups,
    bitmaps,
  };
}

function parseField(raw: unknown): Field | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const startBit = Number(raw.startBit);
  const width = Number(raw.width);
  if (!name || !Number.isInteger(startBit) || !Number.isInteger(width)) return null;
  if (startBit < 0 || width < 1) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    name,
    startBit,
    width,
    type: FIELD_TYPES.includes(raw.type as FieldType) ? (raw.type as FieldType) : 'flag',
    access: ACCESS_LIST.includes(raw.access as AccessType) ? (raw.access as AccessType) : 'RW',
    reset: typeof raw.reset === 'string' && raw.reset ? raw.reset : '0x0',
    desc: typeof raw.desc === 'string' ? raw.desc : '',
    enums: typeof raw.enums === 'string' ? raw.enums : '',
  };
}

function parseBitmap(raw: unknown): Bitmap | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || !Array.isArray(raw.fields)) return null;
  const bpr = Number(raw.bitsPerRow);
  const rows = Number(raw.rows);
  let base: string | null = null;
  if (typeof raw.base === 'string' && raw.base.trim()) {
    const parsed = parseBigInt(raw.base);
    if (parsed === null || parsed < 0n) return null;
    base = formatAddr(parsed);
  }
  const b = createBitmap({
    id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
    name,
    desc: typeof raw.desc === 'string' ? raw.desc : '',
    base,
    bitsPerRow: bpr === 8 || bpr === 16 || bpr === 64 ? (bpr as 8 | 16 | 64) : 32,
    rows: Number.isInteger(rows) ? Math.min(16, Math.max(1, rows)) : 1,
    bitOrder: (raw.bitOrder === 'lsb' ? 'lsb' : 'msb') as BitOrder,
    value: typeof raw.value === 'string' && raw.value ? raw.value : '0x0',
  });
  const fields: Field[] = [];
  for (const item of raw.fields) {
    const f = parseField(item);
    if (!f) return null;
    fields.push(f);
  }
  b.fields = sortFields(fields);
  return b;
}

function parseGroup(raw: unknown): Group | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  const base = parseBigInt(typeof raw.base === 'string' ? raw.base : '');
  return createGroup({
    id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
    name,
    base: base !== null && base >= 0n ? formatAddr(base) : '0x40000000',
    items: Array.isArray(raw.items) ? raw.items.filter((id): id is string => typeof id === 'string') : [],
  });
}

/** v3 文档：没有文件夹，所有地址按锁定收进一个默认文件夹，不偷偷改地址 */
function docFromV3(bitmaps: Bitmap[], activeId: string): Doc {
  const bases = bitmaps
    .map((b) => (b.base === null ? null : parseBigInt(b.base)))
    .filter((v): v is bigint => v !== null && v >= 0n);
  const base = bases.length > 0 ? formatAddr(bases.reduce((a, b) => (a < b ? a : b))) : '0x40000000';
  const group = createGroup({ name: '寄存器', base, items: bitmaps.map((b) => b.id) });
  return { schemaVersion: SCHEMA_VERSION, activeId, groups: [group], bitmaps };
}

/** 只接受本工具导出的文档；v3/v4 会自动升级成 v5，其它一律给出可读的错误 */
export function parseDoc(input: unknown): ParseDocResult {
  if (!isRecord(input)) return { ok: false, error: '内容不是一个 JSON 对象' };
  if (input.app !== 'bitmap-studio') return { ok: false, error: '不是 BitMap Studio 导出的文档（缺少 app 字段）' };
  const version = Number(input.schemaVersion);
  if (version !== 3 && version !== 4 && version !== SCHEMA_VERSION) {
    return { ok: false, error: `schemaVersion 是 ${String(input.schemaVersion)}，当前只支持 3、4 和 ${SCHEMA_VERSION}` };
  }
  if (!Array.isArray(input.bitmaps) || input.bitmaps.length === 0) {
    return { ok: false, error: '文档里没有任何位图' };
  }
  const bitmaps: Bitmap[] = [];
  for (let i = 0; i < input.bitmaps.length; i += 1) {
    const b = parseBitmap(input.bitmaps[i]);
    if (!b) return { ok: false, error: `第 ${i + 1} 个位图的数据不完整` };
    bitmaps.push(b);
  }
  const pickActive = (doc: Doc): string =>
    typeof input.activeId === 'string' && bitmaps.some((b) => b.id === input.activeId)
      ? input.activeId
      : doc.groups[0]?.items[0] ?? bitmaps[0].id;

  if (version === 3) {
    const doc = docFromV3(bitmaps, (input.activeId as string) ?? '');
    doc.activeId = pickActive(doc);
    return { ok: true, doc };
  }

  if (!Array.isArray(input.groups) || input.groups.length === 0) {
    return { ok: false, error: '文档里没有任何文件夹' };
  }
  const groups: Group[] = [];
  for (let i = 0; i < input.groups.length; i += 1) {
    const g = parseGroup(input.groups[i]);
    if (!g) return { ok: false, error: `第 ${i + 1} 个文件夹的数据不完整` };
    groups.push(g);
  }
  const known = new Set(bitmaps.map((b) => b.id));
  const seen = new Set<string>();
  for (const g of groups) {
    g.items = g.items.filter((id) => {
      if (!known.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  const orphans = bitmaps.filter((b) => !seen.has(b.id)).map((b) => b.id);
  if (orphans.length > 0) groups[0].items.push(...orphans);
  const doc: Doc = { schemaVersion: SCHEMA_VERSION, activeId: '', groups, bitmaps };
  doc.activeId = pickActive(doc);
  return { ok: true, doc };
}

/* ============================ 地址校验 ============================ */

export function addressIssues(doc: Doc): Issue[] {
  const out: Issue[] = [];
  for (const slot of layoutAll(doc)) {
    if (!slot.conflict) continue;
    const group = doc.groups.find((g) => g.id === slot.groupId);
    out.push({
      id: `addr:${slot.bitmap.id}`,
      level: 'error',
      title: `「${slot.bitmap.name}」${slot.conflict}`,
      detail: group ? `文件夹「${group.name}」基址 ${group.base}` : undefined,
      bitmapId: slot.bitmap.id,
    });
  }
  return out;
}
