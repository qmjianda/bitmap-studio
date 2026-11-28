import type { Bitmap, Field, Format } from './types';
import { describeFieldValue, extractField, formatValue, maskOf, parseBigInt, toHexWidth } from './bits';
import { enumNameOf, occupancyMask, totalBits } from './doc';

/** 一个字段在某次解码里的全部读数 */
export interface DecodedField {
  field: Field;
  /** 字段原始值（无符号） */
  raw: bigint;
  /** 定宽十六进制，如 0x0010 */
  hex: string;
  /** 按当前显示格式渲染的读数 */
  text: string;
  /** int 类型的有符号读数 */
  signed: string | null;
  /** 枚举命中值；未命中时为 null */
  enumLabel: string | null;
  /** 与复位值是否一致 */
  isReset: boolean;
  reserved: boolean;
}

const resetOf = (field: Field): bigint => {
  const parsed = parseBigInt(field.reset ?? '');
  if (parsed === null || parsed < 0n) return 0n;
  return parsed & maskOf(field.width);
};

/** 字段按位序从高到低（与画布、字段表一致） */
export const fieldsHighFirst = (bitmap: Bitmap): Field[] =>
  [...bitmap.fields].sort((a, b) => b.startBit - a.startBit);

/** 按位序从高到低解码所有字段 */
export function decodeFields(bitmap: Bitmap, value: bigint, format: Format): DecodedField[] {
  return fieldsHighFirst(bitmap).map((field) => {
    const raw = extractField(value, field.startBit, field.width);
    return {
      field,
      raw,
      hex: toHexWidth(raw, field.width),
      text: formatValue(raw, field.width, format),
      signed: field.type === 'int' ? describeFieldValue(raw, field.type, field.width) : null,
      enumLabel: field.type === 'enum' ? enumNameOf(field, raw) : null,
      isReset: raw === resetOf(field),
      reserved: field.type === 'reserved',
    };
  });
}

export interface BitUsage {
  total: number;
  /** 普通字段占用的位数（不含 reserved） */
  used: number;
  /** reserved 字段占用的位数 */
  reservedBits: number;
  /** 完全没定义的位数 */
  unassignedBits: number;
  /** 本次取值里，未定义位上为 1 的掩码 */
  unassignedOn: bigint;
}

/** 统计位占用，并算出「未定义位里哪些是 1」 */
export function bitUsage(bitmap: Bitmap, value: bigint): BitUsage {
  const total = totalBits(bitmap);
  const mask = occupancyMask(bitmap) & maskOf(total);

  let reservedMask = 0n;
  for (const f of bitmap.fields) {
    if (f.type !== 'reserved') continue;
    reservedMask |= maskOf(f.width) << BigInt(f.startBit);
  }
  reservedMask &= maskOf(total);

  const usedMask = mask ^ (mask & reservedMask);
  return {
    total,
    used: countBits(usedMask),
    reservedBits: countBits(mask & reservedMask),
    unassignedBits: total - countBits(mask),
    unassignedOn: value & ~mask & maskOf(total),
  };
}

function countBits(v: bigint): number {
  let n = 0;
  let x = v;
  while (x > 0n) {
    if ((x & 1n) === 1n) n += 1;
    x >>= 1n;
  }
  return n;
}
