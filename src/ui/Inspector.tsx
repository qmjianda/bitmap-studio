import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccessType, Bitmap, Field, FieldType, Group } from '../model/types';
import { ACCESS_LIST, ACCESS_META, BITS_PER_ROW_OPTIONS, FIELD_TYPES, TYPE_META } from '../model/types';
import {
  align4,
  endsInRow,
  exportPayload,
  fieldRect,
  formatAddr,
  freeRanges,
  groupOf,
  layoutGroup,
  parseEnums,
  rowOfBit,
  slotOf,
  spanBytes,
  totalBits,
  usedBits,
} from '../model/doc';
import { extractField, formatValue, parseBigInt, toHexWidth } from '../model/bits';
import { canPlace, makeNotice, useEditor } from '../store/editor';
import { useView } from './view';
import {
  Badge,
  Button,
  FieldRow,
  Icon,
  NumberInput,
  Segmented,
  Select,
  TextInput,
} from './primitives';

export function Inspector() {
  const { state, dispatch, bitmap, selected, group } = useEditor();
  const locked = state.readOnly;
  const { focusNameSignal, format } = useView();
  const [focusTick, setFocusTick] = useState(0);
  const lastFocus = useRef(0);

  useEffect(() => {
    if (focusNameSignal !== lastFocus.current) {
      lastFocus.current = focusNameSignal;
      setFocusTick((n) => n + 1);
    }
  }, [focusNameSignal]);

  if (!bitmap) {
    return (
      <aside className="inspector">
        <div className="insp-head">属性</div>
        <div className="insp-body">
          <p className="insp-empty">选择或新建一个位图后，这里显示它的属性。</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`inspector${locked ? ' is-locked' : ''}`}>
      <div className="insp-head">
        <nav className="crumbs" aria-label="当前位置">
          {group ? (
            <>
              <button
                type="button"
                className={'crumb' + (selected.length === 0 && state.groupId ? ' is-current' : '')}
                onClick={() => dispatch({ t: 'group/select', id: group.id })}
                title={`文件夹 ${group.name} 的地址分配`}
              >
                {group.name}
              </button>
              <span className="crumb-sep">›</span>
            </>
          ) : null}
          <button
            type="button"
            className={'crumb' + (selected.length === 0 && !state.groupId ? ' is-current' : '')}
            onClick={() => dispatch({ t: 'bitmap/activate', id: bitmap.id })}
            title={`${bitmap.name} 的寄存器属性`}
          >
            {bitmap.name}
          </button>
          {selected.length ? (
            <>
              <span className="crumb-sep">›</span>
              <span className="crumb is-current" title="当前选中的字段">
                {selected.length === 1 ? selected[0].name : `${selected.length} 个字段`}
              </span>
            </>
          ) : null}
        </nav>
        {locked ? <Badge tone="neutral">只读</Badge> : null}
      </div>
      <div className="insp-body">
        {selected.length === 0 && state.groupId && group ? (
          <GroupProps group={group} />
        ) : selected.length === 0 ? (
          <BitmapProps bitmap={bitmap} />
        ) : selected.length === 1 ? (
          <FieldProps field={selected[0]} bitmap={bitmap} focusTick={focusTick} />
        ) : (
          <MultiProps fields={selected} count={selected.length} />
        )}
      </div>
      {selected.length === 1 ? (
        <div className="insp-foot">
          <span className="mono dim">
            {formatValue(
              extractField(parseBigInt(bitmap.value) ?? 0n, selected[0].startBit, selected[0].width),
              selected[0].width,
              format,
            )}
          </span>
          <span className="dim">当前值</span>
        </div>
      ) : null}
    </aside>
  );
}

/* ------------------------------- 文件夹属性 ------------------------------- */

function GroupProps({ group }: { group: Group }) {
  const { state, dispatch } = useEditor();
  const slots = useMemo(() => layoutGroup(state.doc, group), [state.doc, group]);
  const base = parseBigInt(group.base);
  const bytes = slots.reduce((n, s) => n + s.span, 0);
  const last = slots[slots.length - 1];
  const broken = slots.filter((s) => s.conflict);
  const used = slots.length;
  const hints: string[] = [];
  if (base === null) hints.push('基址需要是合法地址，否则从 0x00000000 开始排。');
  if (!used) hints.push('空文件夹不占地址。把位图拖进来，就会从基址往下排。');
  else hints.push(`结束于 ${formatAddr(last.end)}，共 ${bytes} B。`);

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>文件夹</h3>
        <FieldRow label="名称">
          <TextInput
            value={group.name}
            selectOnFocus
            onCommit={(v) =>
              v.trim() &&
              dispatch({ t: 'group/update', id: group.id, patch: { name: v.trim() }, label: '重命名文件夹' })
            }
          />
        </FieldRow>
        <FieldRow
          label="基址"
          hint="文件夹里第一个位图的地址，后面的按顺序往下排"
          error={broken[0]?.conflict}
        >
          <TextInput
            mono
            value={group.base}
            validate={(v) => (parseBigInt(v) === null ? '需要合法的地址' : '')}
            onCommit={(v) => {
              const n = parseBigInt(v);
              if (n !== null)
                dispatch({ t: 'group/update', id: group.id, patch: { base: formatAddr(align4(n)) }, label: '修改文件夹基址' });
            }}
          />
        </FieldRow>
        <p className="insp-hint">{hints.join(' ')}</p>
      </section>

      <section className="insp-section">
        <h3>地址分配</h3>
        <div className="insp-stats">
          <span>{used} 个位图</span>
          <span>{bytes} B</span>
          <span>{base === null ? '未设置基址' : formatAddr(base)} 起</span>
        </div>
        {used ? (
          <ul className="addr-list">
            {slots.map((s) => (
              <li key={s.bitmap.id}>
                <button
                  type="button"
                  className={'addr-row' + (s.conflict ? ' is-bad' : '')}
                  onClick={() => dispatch({ t: 'bitmap/activate', id: s.bitmap.id })}
                  title={s.conflict ?? `${formatAddr(s.start)} – ${formatAddr(s.end - 1n)}`}
                >
                  <span className="mono addr-pos">{formatAddr(s.start)}</span>
                  <span className="addr-name">{s.bitmap.name}</span>
                  <span className="dim mono">{s.span} B</span>
                  {s.locked ? <Icon name="lock" size={12} /> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="insp-empty">还没有位图</p>
        )}
      </section>

      <div className="insp-btnrow">
        <Button
          size="sm"
          icon="trash"
          onClick={() => dispatch({ t: 'delete/ask', pending: { kind: 'group', id: group.id, label: group.name } })}
        >
          删除文件夹
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------- 位图属性 -------------------------------- */

function BitmapProps({ bitmap }: { bitmap: Bitmap }) {
  const { state, dispatch, issues } = useEditor();
  const total = totalBits(bitmap);
  const used = usedBits(bitmap);
  const free = freeRanges(bitmap);
  const widest = free.slice().sort((a, b) => b.width - a.width)[0];

  const patch = (p: Partial<Bitmap>, label: string) => dispatch({ t: 'bitmap/update', patch: p, label });

  /** 调整布局（每行位数 / 行数）：若已有字段被挤出边界则提示可撤销 */
  const patchLayout = (p: Partial<Bitmap>, label: string) => {
    patch(p, label);
    const next: Bitmap = { ...bitmap, ...p };
    const limit = next.rows * next.bitsPerRow;
    const broken = bitmap.fields.filter(
      (f) => f.startBit + f.width > limit || !endsInRow(next, f.startBit, f.width),
    ).length;
    if (broken > 0) {
      dispatch({
        t: 'notice',
        notice: makeNotice(
          `${broken} 个字段在当前布局下越界或被行边界截断`,
          'error',
          '撤销',
          () => dispatch({ t: 'undo' }),
        ),
      });
    }
  };

  const slot = slotOf(state.doc, bitmap.id);
  const home = groupOf(state.doc, bitmap.id);
  const addrSpan = spanBytes(bitmap);
  const isLocked = bitmap.base !== null;
  const autoAddr = slot ? formatAddr(slot.start) : '—';
  const addrHint = slot
    ? `${formatAddr(slot.start)} – ${formatAddr(slot.end - 1n)} · ${addrSpan} B（${bitmap.rows} 行 × ${bitmap.bitsPerRow} 位）`
    : '十六进制，如 0x40011000';
  const addrIssue = issues.find((i) => i.bitmapId === bitmap.id && i.level === 'error');
  const addrClash = addrIssue ? addrIssue.title : undefined;

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>基本信息</h3>
        <FieldRow label="名称">
          <TextInput value={bitmap.name} onCommit={(v) => v.trim() && patch({ name: v.trim() }, '重命名位图')} selectOnFocus />
        </FieldRow>
        <FieldRow label="文件夹" hint={home ? `第 ${(slot?.index ?? 0) + 1} 个` : undefined}>
          <div className="base-row">
            <span className="dim">{home ? home.name : '—'}</span>
            {isLocked ? (
              <Button
                size="sm"
                icon="lock"
                onClick={() => dispatch({ t: 'bitmap/lock', id: bitmap.id, base: null })}
                title="解锁，让地址重新跟着文件夹顺序走"
              >
                解锁
              </Button>
            ) : null}
          </div>
        </FieldRow>
        <FieldRow label="基址" hint={isLocked ? '锁定：位置固定，后面的位图从它后面继续排' : '自动：由文件夹基址 + 顺序算出来'} error={addrClash}>
          <div className="base-row">
            {isLocked ? (
              <TextInput
                mono
                value={bitmap.base ?? ''}
                validate={(v) => (parseBigInt(v) === null ? '需要合法的地址' : '')}
                onCommit={(v) => {
                  const n = parseBigInt(v);
                  if (n !== null) dispatch({ t: 'bitmap/lock', id: bitmap.id, base: formatAddr(align4(n)) });
                }}
              />
            ) : (
              <span className="base-auto mono">{autoAddr}</span>
            )}
            <Button
              size="sm"
              icon="lock"
              onClick={() => {
                if (!slot) return;
                dispatch({ t: 'bitmap/lock', id: bitmap.id, base: isLocked ? formatAddr(align4(slot.start)) : formatAddr(slot.start) });
              }}
              title={isLocked ? '重新锁定到当前位置' : '把这个位图钉在当前地址，后面的位图从它后面排'}
            >
              {isLocked ? '重锁' : '锁定'}
            </Button>
          </div>
        </FieldRow>
        <p className="insp-hint">{addrHint}</p>
        <FieldRow label="描述">
          <textarea
            className="input textarea"
            value={bitmap.desc}
            rows={2}
            placeholder="这块寄存器的用途…"
            onChange={(e) => patch({ desc: e.target.value }, '编辑描述')}
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>布局</h3>
        <FieldRow label="每行位数" hint="32 位 = 一个 DW，64 位 = 一个 QWORD">
          <Segmented
            value={String(bitmap.bitsPerRow)}
            options={BITS_PER_ROW_OPTIONS.map((n) => ({ value: String(n), label: `${n}` }))}
            onChange={(v) => patchLayout({ bitsPerRow: Number(v) as Bitmap['bitsPerRow'] }, '调整每行位数')}
          />
        </FieldRow>
        <FieldRow label="行数" hint={`共 ${total} 位`}>
          <NumberInput
            value={bitmap.rows}
            min={1}
            max={64}
            width={88}
            onCommit={(v) => patchLayout({ rows: v }, '调整行数')}
          />
        </FieldRow>
        <FieldRow label="位序" hint={bitmap.bitOrder === 'msb' ? '表格左高右低，与手册一致' : '表格左低右高'}>
          <Segmented
            value={bitmap.bitOrder}
            options={[
              { value: 'msb', label: 'MSB 左' },
              { value: 'lsb', label: 'LSB 左' },
            ]}
            onChange={(v) => patch({ bitOrder: v as Bitmap['bitOrder'] }, '切换位序')}
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>使用情况</h3>
        <div className="insp-stats">
          <span>
            <b>{bitmap.fields.length}</b> 字段
          </span>
          <span>
            <b>{used}</b> / {total} 位
          </span>
          <span>
            <b>{free.length}</b> 段空闲
          </span>
        </div>
        <div className={`usage ${used > total ? 'is-over' : ''}`}>
          <div
            className="usage-bar"
            style={{ width: `${total ? Math.min(100, (used / total) * 100) : 0}%` }}
          />
        </div>
        {used > total ? (
          <p className="insp-hint insp-err">
            有 {used - total} 位超出当前布局（{bitmap.rows} 行 × {bitmap.bitsPerRow} 位），调整字段位置或撤销布局改动。
          </p>
        ) : widest ? (
          <p className="insp-hint">
            最大空闲区间：bit {widest.start + widest.width - 1}:{widest.start}，共 {widest.width} 位
          </p>
        ) : (
          <p className="insp-hint">所有位都已定义。</p>
        )}
      </section>

      <section className="insp-section">
        <h3>位图操作</h3>
        <div className="insp-btnrow">
          <Button
            size="sm"
            icon="copy"
            onClick={() => dispatch({ t: 'bitmap/duplicate', id: bitmap.id })}
          >
            复制
          </Button>
          <Button
            size="sm"
            icon="download"
            onClick={() => {
              const blob = new Blob([JSON.stringify(exportPayload(state.doc, [bitmap.id]), null, 2)], {
                type: 'application/json',
              });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `${bitmap.name}.json`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            导出
          </Button>
          <Button
            size="sm"
            variant="danger"
            icon="trash"
            onClick={() => dispatch({ t: 'delete/ask', pending: { kind: 'bitmap', id: bitmap.id, label: bitmap.name } })}
          >
            删除
          </Button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------- 字段属性 -------------------------------- */

function FieldProps({ field, bitmap, focusTick }: { field: Field; bitmap: Bitmap; focusTick: number }) {
  const { dispatch } = useEditor();
  const [geomErr, setGeomErr] = useState('');
  const [enumDraft, setEnumDraft] = useState(field.enums);
  const [descDraft, setDescDraft] = useState(field.desc);

  useEffect(() => setEnumDraft(field.enums), [field.id, field.enums]);
  useEffect(() => setDescDraft(field.desc), [field.id, field.desc]);

  const rect = fieldRect(bitmap, field);
  const row = rowOfBit(bitmap, field.startBit);
  const bpr = bitmap.bitsPerRow;
  const rowStart = row * bpr;
  const parsed = useMemo(() => parseEnums(field.enums, field.width), [field.enums, field.width]);
  const value = parseBigInt(bitmap.value) ?? 0n;
  const cur = extractField(value, field.startBit, field.width);

  const patch = (p: Partial<Field>, label: string) =>
    dispatch({ t: 'field/update', id: field.id, patch: p, label });

  const applyGeometry = (startBit: number, width: number) => {
    const w = Math.max(1, Math.min(width, bpr));
    const r = Math.floor(startBit / bpr);
    if (startBit < 0) return;
    if (r !== row) {
      setGeomErr('字段必须留在同一行内');
      return;
    }
    if (startBit + w > rowStart + bpr) {
      setGeomErr('字段超出了本行范围');
      return;
    }
    if (!canPlace(bitmap, startBit, w) && !(startBit === field.startBit && w === field.width)) {
      setGeomErr('与该行已有字段重叠');
      return;
    }
    setGeomErr('');
    dispatch({ t: 'field/geometry', changes: [{ id: field.id, startBit, width: w }] });
  };

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>
          <span className={`type-dot ft-${field.type}`} />
          字段
          <span className="insp-range mono">
            {field.width > 1 ? `[${field.startBit + field.width - 1}:${field.startBit}]` : `[${field.startBit}]`}
          </span>
        </h3>
        <FieldRow label="名称">
          <TextInput
            key={`name-${focusTick}`}
            autoFocus={focusTick > 0}
            value={field.name}
            selectOnFocus
            validate={(v) => (v.trim() ? '' : '名称不能为空')}
            onCommit={(v) => v.trim() && patch({ name: v.trim() }, '重命名字段')}
          />
        </FieldRow>
        <FieldRow label="类型" hint={TYPE_META[field.type].hint}>
          <Select<FieldType>
            value={field.type}
            options={FIELD_TYPES.map((t) => ({ value: t, label: TYPE_META[t].label }))}
            onChange={(t) => patch({ type: t }, '修改类型')}
            ariaLabel="字段类型"
          />
        </FieldRow>
        <FieldRow label="访问" hint={ACCESS_META[field.access].hint}>
          <Select<AccessType>
            value={field.access}
            options={ACCESS_LIST.map((a) => ({ value: a, label: ACCESS_META[a].label }))}
            onChange={(a) => patch({ access: a }, '修改访问属性')}
            ariaLabel="访问属性"
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>位置</h3>
        <div className="insp-grid2">
          <FieldRow label="起始位" error={geomErr}>
            <NumberInput
              value={field.startBit}
              min={rowStart}
              max={rowStart + bpr - 1}
              width={84}
              onCommit={(v) => applyGeometry(v, field.width)}
            />
          </FieldRow>
          <FieldRow label="位宽">
            <NumberInput
              value={field.width}
              min={1}
              max={bpr}
              width={84}
              onCommit={(v) => applyGeometry(field.startBit, v)}
            />
          </FieldRow>
        </div>
        <p className="insp-hint">
          {bitmap.bitsPerRow === 64 ? 'QWORD' : 'DW'}{row} · 第 {rect.col + 1}–{rect.col + rect.span} 列
          {geomErr ? <span className="insp-err"> · {geomErr}</span> : null}
        </p>
      </section>

      <section className="insp-section">
        <h3>复位值</h3>
        <FieldRow
          label="复位值"
          hint={`期望 ${field.width} 位十六进制`}
        >
          <TextInput
            mono
            value={field.reset}
            validate={(v) => {
              const n = parseBigInt(v);
              if (n === null || n < 0n) return '无效数值';
              if (n > (1n << BigInt(field.width)) - 1n) return '超出位宽';
              return '';
            }}
            onCommit={(v) => {
              const n = parseBigInt(v);
              if (n !== null && n >= 0n && n <= (1n << BigInt(field.width)) - 1n) {
                patch({ reset: toHexWidth(n, field.width) }, '修改复位值');
              }
            }}
          />
        </FieldRow>
        <p className="insp-hint">
          当前值 <b className="mono">{toHexWidth(cur, field.width)}</b>
          {cur !== (parseBigInt(field.reset) ?? 0n) ? <span className="diff-tag"> ≠ 复位</span> : null}
        </p>
      </section>

      {field.type === 'enum' ? (
        <section className="insp-section">
          <h3>枚举</h3>
          <textarea
            className="input textarea is-mono"
            rows={5}
            spellCheck={false}
            value={enumDraft}
            placeholder={'IDLE=0\nRUN=1'}
            onChange={(e) => setEnumDraft(e.target.value)}
            onBlur={() => {
              if (enumDraft !== field.enums) patch({ enums: enumDraft }, '编辑枚举');
            }}
          />
          <p className="insp-hint">
            {parsed.entries.length} 条有效
            {parsed.errors.length ? (
              <span className="insp-err"> · {parsed.errors.length} 条有误：{parsed.errors[0]}</span>
            ) : null}
          </p>
        </section>
      ) : null}

      <section className="insp-section">
        <h3>描述</h3>
        <textarea
          className="input textarea"
          rows={3}
          value={descDraft}
          placeholder="该字段的含义、约束…"
          onChange={(e) => setDescDraft(e.target.value)}
          onBlur={() => {
            if (descDraft !== field.desc) patch({ desc: descDraft }, '编辑描述');
          }}
        />
        {field.access !== 'RW' ? (
          <p className="insp-hint">{ACCESS_META[field.access].hint}</p>
        ) : null}
      </section>

      <section className="insp-section">
        <div className="insp-btnrow">
          <Button size="sm" icon="copy" onClick={() => dispatch({ t: 'field/duplicate', ids: [field.id] })}>
            复制字段
          </Button>
          <Button size="sm" icon="edit" onClick={() => dispatch({ t: 'field/update', id: field.id, patch: { type: field.type === 'reserved' ? 'uint' : 'reserved' } })}>
            {field.type === 'reserved' ? '设为普通字段' : '标记为保留'}
          </Button>
          <Button size="sm" variant="danger" icon="trash" onClick={() => dispatch({ t: 'delete/ask', pending: { kind: 'fields', ids: [field.id], label: field.name } })}>
            删除
          </Button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------- 多选属性 -------------------------------- */

function MultiProps({ fields, count }: { fields: Field[]; count: number }) {
  const { dispatch } = useEditor();
  const types = new Set(fields.map((f) => f.type));
  const accesses = new Set(fields.map((f) => f.access));

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>批量编辑</h3>
        <p className="insp-hint">已选 {count} 个字段，修改会应用到全部选中项。</p>
        <FieldRow label="类型">
          <Select<FieldType | ''>
            value={types.size === 1 ? [...types][0] : ''}
            options={[
              { value: '', label: '（多个类型）' },
              ...FIELD_TYPES.map((t) => ({ value: t, label: TYPE_META[t].label })),
            ]}
            onChange={(t) => {
              if (!t) return;
              for (const f of fields) dispatch({ t: 'field/update', id: f.id, patch: { type: t }, label: '批量修改类型' });
            }}
            ariaLabel="批量类型"
          />
        </FieldRow>
        <FieldRow label="访问">
          <Select<AccessType | ''>
            value={accesses.size === 1 ? [...accesses][0] : ''}
            options={[
              { value: '', label: '（多个属性）' },
              ...ACCESS_LIST.map((a) => ({ value: a, label: ACCESS_META[a].label })),
            ]}
            onChange={(a) => {
              if (!a) return;
              for (const f of fields) dispatch({ t: 'field/update', id: f.id, patch: { access: a }, label: '批量修改访问' });
            }}
            ariaLabel="批量访问属性"
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>位置</h3>
        <div className="insp-grid2">
          <Button
            size="sm"
            onClick={() => {
              const sorted = [...fields].sort((a, b) => a.startBit - b.startBit);
              let cursor = sorted[0]?.startBit ?? 0;
              for (const f of sorted) {
                dispatch({ t: 'field/geometry', changes: [{ id: f.id, startBit: cursor, width: f.width }] });
                cursor += f.width;
              }
            }}
          >
            紧凑排列
          </Button>
          <Button size="sm" onClick={() => dispatch({ t: 'field/duplicate', ids: fields.map((f) => f.id) })}>
            全部复制
          </Button>
        </div>
      </section>

      <section className="insp-section">
        <div className="insp-btnrow">
          <Button size="sm" variant="danger" icon="trash" onClick={() => dispatch({ t: 'delete/ask', pending: { kind: 'fields', ids: fields.map((f) => f.id), label: `${fields.length} 个字段` } })}>
            删除全部
          </Button>
        </div>
      </section>
    </div>
  );
}
