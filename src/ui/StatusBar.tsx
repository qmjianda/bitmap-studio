import { formatAddr, totalBits, usedBits } from '../model/doc';
import { useEditor } from '../store/editor';
import { IconButton } from './primitives';
import { useView } from './view';

function clock(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function StatusBar({ onHelp }: { onHelp: () => void }) {
  const { state, bitmap, issues, slot, group } = useEditor();
  const { zoom } = useView();

  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.filter((i) => i.level === 'warn').length;
  const total = bitmap ? totalBits(bitmap) : 0;
  const used = bitmap ? usedBits(bitmap) : 0;
  const free = total - used;

  const tone = errors ? 'is-error' : warns ? 'is-warn' : 'is-ok';
  const toneText = errors ? `${errors} 处冲突` : warns ? `${warns} 条提醒` : '校验通过';

  return (
    <footer className="statusbar">
      <span className={`sb-status ${tone}`} title="位图校验结果">
        <span className="sb-dot" />
        {toneText}
      </span>

      {bitmap ? (
        <>
          <span className="sb-sep" />
          <span className="sb-item" title={group ? `文件夹：${group.name}` : undefined}>
            <b className="mono">{slot ? formatAddr(slot.start) : '—'}</b>
          </span>
          <span className="sb-item">
            字段 <b>{bitmap.fields.length}</b>
          </span>
          <span className="sb-item">
            已用 <b>{used}</b>/{total} 位
          </span>
          {used > total ? (
            <span className="sb-item is-error-text">超出 {used - total} 位</span>
          ) : (
            <span className="sb-item">空闲 {free} 位</span>
          )}
        </>
      ) : (
        <span className="sb-item">没有打开的位图</span>
      )}

      <span className="sb-spring" />

      <span className="sb-item sb-dim">缩放 {Math.round(zoom * 100)}%</span>
      <span className="sb-sep" />
      <span className="sb-item sb-dim">
        {state.readOnly ? (
          '只读预览 · 未写入本地'
        ) : state.saving ? (
          '保存中…'
        ) : state.savedAt ? (
          <>已自动保存 {clock(state.savedAt)}</>
        ) : (
          '未保存'
        )}
      </span>
      <span className="sb-sep" />
      <span className="sb-item sb-dim" title="文档格式版本">
        schema v4
      </span>
      <IconButton icon="help" label="快捷键与帮助（F1）" size="sm" onClick={onHelp} />
    </footer>
  );
}
