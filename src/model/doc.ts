import type { AccessType, Bitmap, BitOrder, Doc, Field, FieldType } from './types';
import { ACCESS_LIST, FIELD_TYPES } from './types';
import { insertField, maskOf, parseBigInt, toHex } from './bits';

export const SCHEMA_VERSION = 3;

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

/** 一行占几个字节：8 位一行就是 1 字节，32 位一行就是 4 字节 */
export const rowBytes = (b: Bitmap): number => Math.max(1, Math.round(b.bitsPerRow / 8));

/** 整个位图占用的地址跨度（字节）= 行数 × 每行字节数 */
export const spanBytes = (b: Bitmap): number => Math.max(1, b.rows) * rowBytes(b);

/** 地址统一按 0x + 大写、至少 8 位显示 */
export function formatAddr(v: bigint): string {
  const hex = v.toString(16).toUpperCase();
  return '0x' + hex.padStart(Math.max(8, hex.length), '0');
}

export type AddrRange = { id: string; name: string; start: bigint; end: bigint };

/** 现有位图各自占用的地址区间（end 不含），按起始地址升序 */
export function addrRanges(all: Bitmap[], exceptId?: string): AddrRange[] {
  const out: AddrRange[] = [];
  for (const b of all) {
    if (b.id === exceptId) continue;
    const start = parseBigInt(b.base);
    if (start === null || start < 0n) continue;
    out.push({ id: b.id, name: b.name, start, end: start + BigInt(spanBytes(b)) });
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

/** b 的地址区间和谁撞了（不含自己） */
export function overlappingBitmaps(b: Bitmap, all: Bitmap[]): AddrRange[] {
  const start = parseBigInt(b.base);
  if (start === null || start < 0n) return [];
  const end = start + BigInt(spanBytes(b));
  return addrRanges(all, b.id).filter((r) => r.start < end && start < r.end);
}

/**
 * 推算下一个空闲基址：从已有位图的最末端往上找，按 4 字节对齐，
 * 遇到空洞就填、填不下就继续往后推。文档为空时给一个常见的片上外设起始地址。
 */
export function nextFreeBase(
  all: Bitmap[],
  span: number,
  opts: { exceptId?: string; floor?: bigint } = {},
): string {
  const align = 4n;
  const size = BigInt(Math.max(1, span));
  const ranges = addrRanges(all, opts.exceptId);
  let start = opts.floor ?? (ranges.length > 0 ? ranges[0].start : 0x40000000n);
  for (const r of ranges) {
    if (r.end > start) start = r.end;
  }
  start = ((start + align - 1n) / align) * align;
  for (let moved = true; moved; ) {
    moved = false;
    for (const r of ranges) {
      if (r.start < start + size && start < r.end) {
        start = ((r.end + align - 1n) / align) * align;
        moved = true;
      }
    }
  }
  return formatAddr(start);
}

/* ============================ 校验 ============================ */

export type IssueLevel = 'error' | 'warn' | 'info';

export interface Issue {
  id: string;
  level: IssueLevel;
  title: string;
  detail?: string;
  fieldId?: string;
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
        title: `字段「${f.name}」跨越 DW 边界`,
        detail: `单个字段不能跨越两个寄存器，请拆分为两个字段或调整位置`,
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
    base: init.base ?? '0x40000000',
    bitsPerRow: init.bitsPerRow ?? 32,
    rows: init.rows ?? 4,
    bitOrder: init.bitOrder ?? 'msb',
    value: init.value ?? '0x0',
    fields: init.fields ?? [],
  };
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
    base: t.base,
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
  return { schemaVersion: SCHEMA_VERSION, activeId: bitmaps[0].id, bitmaps };
}

/* ============================ 序列化 ============================ */

export interface DocFile {
  app: 'bitmap-studio';
  schemaVersion: number;
  activeId: string;
  bitmaps: Bitmap[];
}

/** 本地存档与分享链接共用的一种形状 */
export function serializeDoc(doc: Doc): DocFile {
  return {
    app: 'bitmap-studio',
    schemaVersion: SCHEMA_VERSION,
    activeId: doc.activeId ?? doc.bitmaps[0]?.id ?? '',
    bitmaps: doc.bitmaps,
  };
}

export function exportPayload(bitmaps: Bitmap[]): DocFile & { exportedAt: string } {
  return {
    app: 'bitmap-studio',
    schemaVersion: SCHEMA_VERSION,
    activeId: bitmaps[0]?.id ?? '',
    exportedAt: new Date().toISOString(),
    bitmaps: bitmaps.map((b) => ({ ...b, fields: sortFields(b.fields) })),
  };
}

export type ParseDocResult = { ok: true; doc: Doc } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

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
  const b = createBitmap({
    id: typeof raw.id === 'string' && raw.id ? raw.id : undefined,
    name,
    desc: typeof raw.desc === 'string' ? raw.desc : '',
    base: typeof raw.base === 'string' && raw.base ? raw.base : '0x0',
    bitsPerRow: bpr === 8 || bpr === 16 ? (bpr as 8 | 16) : 32,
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

/** 只接受本工具导出的 schema v3 文档；其它一律给出可读的错误 */
export function parseDoc(input: unknown): ParseDocResult {
  if (!isRecord(input)) return { ok: false, error: '内容不是一个 JSON 对象' };
  if (input.app !== 'bitmap-studio') return { ok: false, error: '不是 BitMap Studio 导出的文档（缺少 app 字段）' };
  if (input.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, error: `schemaVersion 是 ${String(input.schemaVersion)}，当前只支持 ${SCHEMA_VERSION}` };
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
  const activeId =
    typeof input.activeId === 'string' && bitmaps.some((b) => b.id === input.activeId)
      ? input.activeId
      : bitmaps[0].id;
  return { ok: true, doc: { schemaVersion: SCHEMA_VERSION, activeId, bitmaps } };
}
