import type { FieldType, Format } from './types';

/* ============================================================
 * 位运算内核 —— 全部使用 BigInt，支持任意位宽（>53bit 也不丢精度）
 * ============================================================ */

export const maskOf = (width: number): bigint =>
  width <= 0 ? 0n : (1n << BigInt(width)) - 1n;

/** 从寄存器值中取出字段值 */
export const extractField = (value: bigint, start: number, width: number): bigint =>
  (value >> BigInt(start)) & maskOf(width);

/** 把一个字段值写回寄存器值，只影响该字段覆盖的位 */
export function insertField(value: bigint, start: number, width: number, fieldValue: bigint): bigint {
  const mask = maskOf(width) << BigInt(start);
  return (value & ~mask) | ((fieldValue & maskOf(width)) << BigInt(start));
}

/** 补码符号扩展 */
export function toSigned(value: bigint, width: number): bigint {
  if (width <= 0) return 0n;
  const signBit = 1n << BigInt(width - 1);
  const mask = maskOf(width);
  return (value & signBit) !== 0n ? value | ~mask : value;
}

/**
 * 解析用户输入：支持 0x / 0b / 0o / 十进制、下划线与空格分隔、正负号。
 * 无法解析时返回 null（由调用方决定提示方式）。
 */
export function parseBigInt(raw: string): bigint | null {
  let s = (raw ?? '').trim().replace(/[\s_]/g, '');
  if (!s) return null;
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (s.startsWith('0x') || s.startsWith('0X')) {
    if (!/^0[xX][0-9a-fA-F]+$/.test(s)) return null;
  } else if (s.startsWith('0b') || s.startsWith('0B')) {
    if (!/^0[bB][01]+$/.test(s)) return null;
  } else if (s.startsWith('0o') || s.startsWith('0O')) {
    if (!/^0[oO][0-7]+$/.test(s)) return null;
  } else if (!/^\d+$/.test(s)) {
    return null;
  }
  const v = BigInt(s);
  return negative ? -v : v;
}

export const hexDigitsFor = (totalBits: number): number => Math.max(1, Math.ceil(totalBits / 4));

/** 规范化成定宽 hex 字符串，如 0x00021005 */
export function toHex(value: bigint, totalBits: number): string {
  const v = value < 0n ? 0n : value;
  return '0x' + v.toString(16).toUpperCase().padStart(hexDigitsFor(totalBits), '0');
}

/** 按字段位宽输出，用于复位值等短字段 */
export function toHexWidth(value: bigint, width: number): string {
  return '0x' + (value < 0n ? 0n : value).toString(16).toUpperCase().padStart(Math.max(1, Math.ceil(width / 4)), '0');
}

/** 把 hex 字符串里的高位分组，便于阅读：0x0002 1005 */
export function groupHex(hex: string): string {
  const body = hex.replace(/^0x/, '');
  if (body.length <= 8) return '0x' + body;
  return '0x' + body.replace(/(.{8})(?=.)/g, '$1 ');
}

export function formatValue(value: bigint, width: number, format: Format): string {
  switch (format) {
    case 'hex':
      return toHexWidth(value, width);
    case 'bin':
      return '0b' + value.toString(2).padStart(width, '0');
    default:
      return value.toString(10);
  }
}

export function describeFieldValue(v: bigint, type: FieldType, width: number): string {
  if (type === 'int') return toSigned(v, width).toString(10);
  if (type === 'flag') return v === 0n ? '0' : '1';
  return v.toString(10);
}
