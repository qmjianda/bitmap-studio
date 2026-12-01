/** 位域类型：语义决定配色与解码方式 */
export type FieldType = 'flag' | 'uint' | 'int' | 'enum' | 'reserved';

/** 读写语义（与芯片手册一致） */
export type AccessType = 'RW' | 'RO' | 'WO' | 'RC' | 'W1C';

export type BitOrder = 'lsb' | 'msb';

export interface Field {
  id: string;
  name: string;
  startBit: number;
  width: number;
  type: FieldType;
  access: AccessType;
  /** 复位值，规范化为 '0x…' */
  reset: string;
  desc: string;
  /** 枚举定义，多行 `NAME=value` */
  enums: string;
}

export interface Bitmap {
  id: string;
  name: string;
  desc: string;
  /** 锁定地址 '0x…'；null 表示跟着所在文件夹的顺序自动排 */
  base: string | null;
  bitsPerRow: 8 | 16 | 32 | 64;
  rows: number;
  bitOrder: BitOrder;
  /** 寄存器当前值，'0x…' 规范形式 */
  value: string;
  fields: Field[];
}

/** 文件夹 = 一段地址空间的起点 + 有序的位图列表；顺序即地址顺序 */
export interface Group {
  id: string;
  name: string;
  /** 文件夹基址，'0x…'，链的起点 */
  base: string;
  /** 位图 id，从上到下 */
  items: string[];
}

export interface Doc {
  schemaVersion: number;
  activeId: string | null;
  groups: Group[];
  bitmaps: Bitmap[];
}

export type Format = 'hex' | 'dec' | 'bin';

export interface TypeMeta {
  label: string;
  code: string;
  hint: string;
}

export const FIELD_TYPES: FieldType[] = ['flag', 'uint', 'int', 'enum', 'reserved'];

export const TYPE_META: Record<FieldType, TypeMeta> = {
  flag: { label: '标志位', code: 'FLAG', hint: '1 bit 布尔量' },
  uint: { label: '无符号整数', code: 'UINT', hint: '无符号数值字段' },
  int: { label: '有符号整数', code: 'INT', hint: '补码有符号数值' },
  enum: { label: '枚举', code: 'ENUM', hint: '按枚举表解释取值' },
  reserved: { label: '保留位', code: 'RSVD', hint: '写入无效，读回未定义' },
};

export const ACCESS_LIST: AccessType[] = ['RW', 'RO', 'WO', 'RC', 'W1C'];

export const ACCESS_META: Record<AccessType, { label: string; hint: string }> = {
  RW: { label: 'RW', hint: '可读可写' },
  RO: { label: 'RO', hint: '只读' },
  WO: { label: 'WO', hint: '只写' },
  RC: { label: 'RC', hint: '读取后清零' },
  W1C: { label: 'W1C', hint: '写 1 清零' },
};

export const BITS_PER_ROW_OPTIONS: Array<Bitmap['bitsPerRow']> = [8, 16, 32, 64];
