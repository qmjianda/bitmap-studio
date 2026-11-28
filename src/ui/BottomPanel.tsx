import { useMemo, useState } from 'react';
import type { Field } from '../model/types';
import { TYPE_META } from '../model/types';
import { enumNameOf, totalBits } from '../model/doc';
import {
  describeFieldValue,
  extractField,
  formatValue,
  parseBigInt,
  toHexWidth,
} from '../model/bits';
import { useEditor } from '../store/editor';
import { useView } from './view';
import { Badge, Button, EmptyState, Icon } from './primitives';

type Tab = 'fields' | 'decode' | 'issues';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'fields', label: '字段表' },
  { id: 'decode', label: '值解码' },
  { id: 'issues', label: '检查' },
];

export function BottomPanel() {
  const { bitmap, issues } = useEditor();
  const [tab, setTab] = useState<Tab>('fields');

  const errorCount = issues.filter((i) => i.level === 'error').length;
  const warnCount = issues.filter((i) => i.level === 'warn').length;
  const infoCount = issues.filter((i) => i.level === 'info').length;

  return (
    <div className="bp">
      <div className="bp-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`bp-tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'fields' && bitmap ? <span className="bp-count">{bitmap.fields.length}</span> : null}
            {t.id === 'issues' && errorCount + warnCount + infoCount > 0 ? (
              <span className={`bp-count ${errorCount ? 'is-danger' : warnCount ? 'is-warn' : ''}`}>
                {errorCount + warnCount + infoCount}
              </span>
            ) : null}
          </button>
        ))}
        <span className="bp-spring" />
        <span className="bp-summary">
          {errorCount > 0 ? (
            <Badge tone="danger">{errorCount} 个错误</Badge>
          ) : issues.length === 0 ? (
            <Badge tone="ok">校验通过</Badge>
          ) : (
            <Badge tone="warn">{warnCount + infoCount} 条提示</Badge>
          )}
        </span>
      </div>

      <div className="bp-body">
        {!bitmap ? (
          <EmptyState icon="grid" title="没有打开的位图" desc="从左侧选择一个位图。" />
        ) : tab === 'fields' ? (
          <FieldsTable />
        ) : tab === 'decode' ? (
          <DecodeTable />
        ) : (
          <IssuesList />
        )}
      </div>
    </div>
  );
}

/* --------------------------------- 字段表 --------------------------------- */

function FieldsTable() {
  const { state, dispatch, bitmap, issuesByField } = useEditor();
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);

  const rows = useMemo(
    () => (bitmap ? [...bitmap.fields].sort((a, b) => b.startBit - a.startBit) : []),
    [bitmap],
  );

  if (!bitmap) return null;

  const commitName = (f: Field) => {
    if (!editing) return;
    const next = editing.value.trim();
    setEditing(null);
    if (!next || next === f.name) return;
    dispatch({ t: 'field/update', id: f.id, patch: { name: next }, label: '重命名字段' });
  };

  return (
    <div className="tablewrap">
      <table className="ftable">
        <colgroup>
          <col style={{ width: '22%' }} />
          <col style={{ width: 92 }} />
          <col style={{ width: 48 }} />
          <col style={{ width: 88 }} />
          <col style={{ width: 64 }} />
          <col style={{ width: 84 }} />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>名称</th>
            <th className="num">位段</th>
            <th className="num">宽</th>
            <th>类型</th>
            <th>访问</th>
            <th className="num">复位值</th>
            <th>描述</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const selected = state.selIds.includes(f.id);
            const errs = (issuesByField.get(f.id) ?? []).filter((i) => i.level === 'error');
            return (
              <tr
                key={f.id}
                className={`${selected ? 'is-selected' : ''} ${state.primaryId === f.id ? 'is-primary' : ''} ${errs.length ? 'has-error' : ''}`}
                onClick={() => dispatch({ t: 'select', ids: [f.id], primary: f.id })}
                onDoubleClick={() => setEditing({ id: f.id, value: f.name })}
              >
                <td className="cell-name">
                  {editing?.id === f.id ? (
                    <input
                      className="inline-input"
                      value={editing.value}
                      autoFocus
                      onChange={(e) => setEditing({ id: f.id, value: e.target.value })}
                      onBlur={() => commitName(f)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitName(f);
                        if (e.key === 'Escape') setEditing(null);
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <>
                      <span className={`type-dot ft-${f.type}`} />
                      <span className="cell-name-text">{f.name}</span>
                      {errs.length ? <Icon name="alert" size={12} className="cell-err" /> : null}
                    </>
                  )}
                </td>
                <td className="num mono">{f.width > 1 ? `${f.startBit + f.width - 1}:${f.startBit}` : f.startBit}</td>
                <td className="num">{f.width}</td>
                <td>
                  <span className={`type-tag ft-${f.type}`}>{TYPE_META[f.type].code}</span>
                </td>
                <td className="mono">{f.access}</td>
                <td className="num mono">{f.reset}</td>
                <td className="cell-desc" title={f.desc}>
                  {f.desc || <span className="dim">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 ? (
        <EmptyState
          icon="plus"
          title="还没有字段"
          desc="在网格上拖出一段位，或按 Enter 新建 1 bit 字段。"
        />
      ) : null}
    </div>
  );
}

/* --------------------------------- 值解码 --------------------------------- */

function DecodeTable() {
  const { state, dispatch, bitmap } = useEditor();
  const { format } = useView();
  if (!bitmap) return null;

  const total = totalBits(bitmap);
  const value = parseBigInt(bitmap.value) ?? 0n;
  const rows = [...bitmap.fields].sort((a, b) => b.startBit - a.startBit);

  return (
    <div className="decode">
      <div className="decode-head">
        <div className="decode-meta">
          <span>
            <i>HEX</i> <b className="mono">{toHexWidth(value, total)}</b>
          </span>
          <span>
            <i>DEC</i> <b className="mono">{value.toString(10)}</b>
          </span>
          <span>
            <i>BIN</i> <b className="mono decode-bin">{value.toString(2).padStart(total, '0')}</b>
          </span>
        </div>
        <span className="decode-spring" />
        <span className="decode-ro mono">只读</span>
        <Button size="sm" icon="search" onClick={() => window.dispatchEvent(new Event('bs:parse'))} title="粘贴任意寄存器值来解析 (Ctrl+K)">
          解析其他值
        </Button>
      </div>

      <div className="bitstrip" role="group" aria-label="位翻转（点击翻转某一位）">
        {Array.from({ length: total }, (_, i) => total - 1 - i).map((bit) => {
          const on = ((value >> BigInt(bit)) & 1n) === 1n;
          const owner = bitmap.fields.find((f) => bit >= f.startBit && bit < f.startBit + f.width);
          const label = String(bit);
          return (
            <button
              key={bit}
              type="button"
              className={`bit-chip${on ? ' is-on' : ''}${owner ? ` ft-${owner.type}` : ''}`}
              title={`${on ? '1' : '0'} · bit ${bit}${owner ? ` · ${owner.name}` : ' · 未分配'}`}
              onClick={() => {
                const next = value ^ (1n << BigInt(bit));
                dispatch({ t: 'value/set', value: `0x${next.toString(16).toUpperCase()}` });
              }}
            >
              <span className="bit-chip-v">{on ? 1 : 0}</span>
              <span className="bit-chip-n">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="tablewrap">
        <table className="ftable">
          <colgroup>
            <col style={{ width: '24%' }} />
            <col style={{ width: 92 }} />
            <col style={{ width: 96 }} />
            <col style={{ width: 96 }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>字段</th>
              <th className="num">位段</th>
              <th className="num">原始值</th>
              <th className="num">解析</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => {
              const raw = extractField(value, f.startBit, f.width);
              const en = f.type === 'enum' ? enumNameOf(f, raw) : null;
              const reset = parseBigInt(f.reset) ?? 0n;
              const diff = raw !== (reset & ((1n << BigInt(f.width)) - 1n));
              const show = formatValue(raw, f.width, format);
              return (
                <tr
                  key={f.id}
                  className={state.primaryId === f.id ? 'is-primary' : ''}
                  onClick={() => dispatch({ t: 'select', ids: [f.id], primary: f.id })}
                >
                  <td className="cell-name">
                    <span className={`type-dot ft-${f.type}`} />
                    <span className="cell-name-text">{f.name}</span>
                  </td>
                  <td className="num mono">{f.width > 1 ? `${f.startBit + f.width - 1}:${f.startBit}` : f.startBit}</td>
                  <td className="num mono">{toHexWidth(raw, f.width)}</td>
                  <td className="num mono">
                    {show}
                    {en ? <span className="enum-name">{en}</span> : null}
                  </td>
                  <td className="cell-desc">
                    {f.type === 'int' ? `有符号 ${describeFieldValue(raw, f.type, f.width)}` : null}
                    {diff ? <span className="diff-tag">≠ 复位</span> : <span className="dim">= 复位</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <EmptyState icon="grid" title="没有可解码的字段" /> : null}
      </div>
    </div>
  );
}

/* --------------------------------- 检查 ---------------------------------- */

function IssuesList() {
  const { dispatch, issues } = useEditor();

  const sorted = useMemo(() => {
    const rank = { error: 0, warn: 1, info: 2 } as const;
    return [...issues].sort((a, b) => rank[a.level] - rank[b.level]);
  }, [issues]);

  if (!sorted.length) {
    return (
      <EmptyState
        icon="check"
        title="检查通过"
        desc="没有重叠、越界或命名问题，这份位图可以直接交付。"
      />
    );
  }

  return (
    <ul className="issues">
      {sorted.map((it) => (
        <li
          key={it.id}
          className={`issue is-${it.level} ${it.fieldId ? 'is-clickable' : ''}`}
          onClick={() => {
            if (it.fieldId) dispatch({ t: 'select', ids: [it.fieldId], primary: it.fieldId });
          }}
        >
          <span className={`issue-icon is-${it.level}`}>
            <Icon name={it.level === 'error' ? 'alert' : it.level === 'warn' ? 'alert' : 'info'} size={14} />
          </span>
          <div className="issue-main">
            <div className="issue-title">{it.title}</div>
            {it.detail ? <div className="issue-detail">{it.detail}</div> : null}
          </div>
          {it.fieldId ? <span className="issue-jump">定位 →</span> : null}
        </li>
      ))}
    </ul>
  );
}
