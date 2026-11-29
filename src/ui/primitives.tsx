import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

/* ================================ 图标 ================================ */

const PATHS: Record<string, React.ReactNode> = {
  plus: <><path d="M8 3v10M3 8h10" /></>,
  undo: <><path d="M4 9V5H8" /><path d="M4 5.5C5 3.4 6.8 2.5 9 2.5A5.5 5.5 0 1 1 4.4 11" /></>,
  redo: <><path d="M12 9V5H8" /><path d="M12 5.5C11 3.4 9.2 2.5 7 2.5A5.5 5.5 0 1 0 11.6 11" /></>,
  download: <><path d="M8 2.5v7.5M5 7.5 8 10.5l3-3" /><path d="M2.5 12.5h11" /></>,
  upload: <><path d="M8 10.5V3M5 5.5 8 2.5l3 3" /><path d="M2.5 12.5h11" /></>,
  help: <><circle cx="8" cy="8" r="5.8" /><path d="M6.6 6.2a1.5 1.5 0 1 1 2.1 1.4c-.5.3-.7.6-.7 1.2" /><circle cx="8" cy="11.3" r=".7" fill="currentColor" stroke="none" /></>,
  close: <><path d="M4 4l8 8M12 4l-8 8" /></>,
  chevron: <><path d="M5.5 6.5 8 9l2.5-2.5" /></>,
  'chevron-right': <><path d="M6 4l4 4-4 4" /></>,
  'collapse-all': <><path d="M4.5 9.5 8 6l3.5 3.5" /><path d="M4.5 13 8 9.5l3.5 3.5" /></>,
  'expand-all': <><path d="M4.5 6.5 8 10l3.5-3.5" /><path d="M4.5 3 8 6.5 11.5 3" /></>,
  trash: <><path d="M3 5h10M6.5 5V3.5h3V5M4.5 5l.6 8h5.8l.6-8" /></>,
  copy: <><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" /></>,
  link: <><path d="M6.4 9.6a2.6 2.6 0 0 1 0-3.7l1.8-1.8a2.6 2.6 0 0 1 3.7 3.7l-.9.9" /><path d="M9.6 6.4a2.6 2.6 0 0 1 0 3.7l-1.8 1.8a2.6 2.6 0 0 1-3.7-3.7l.9-.9" /></>,
  search: <><circle cx="7.2" cy="7.2" r="4.3" /><path d="M10.5 10.5 13.5 13.5" /></>,
  check: <><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></>,
  alert: <><path d="M8 2.8 14 12.6H2L8 2.8Z" /><path d="M8 6.4v3.1" /><circle cx="8" cy="11.4" r=".65" fill="currentColor" stroke="none" /></>,
  info: <><circle cx="8" cy="8" r="5.8" /><path d="M8 7.2v4" /><circle cx="8" cy="5.1" r=".7" fill="currentColor" stroke="none" /></>,
  'zoom-in': <><circle cx="7.2" cy="7.2" r="4.3" /><path d="M10.5 10.5 13.5 13.5M5.3 7.2h3.8M7.2 5.3v3.8" /></>,
  'zoom-out': <><circle cx="7.2" cy="7.2" r="4.3" /><path d="M10.5 10.5 13.5 13.5M5.3 7.2h3.8" /></>,
  fit: <><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></>,
  grid: <><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><path d="M2.5 6.2h11M2.5 9.9h11M6.2 2.5v11M9.9 2.5v11" /></>,
  file: <><path d="M9 2.5H4.5A1.5 1.5 0 0 0 3 4v8a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 12V6.5L9 2.5Z" /><path d="M9 2.5V6.5H13" /></>,
  edit: <><path d="m3 13 .8-3.2 6-6a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3l-6 6L3 13Z" /><path d="m9.4 4.6 2 2" /></>,
  layers: <><path d="m8 2.5 5.5 3L8 8.5 2.5 5.5 8 2.5Z" /><path d="m2.5 8.6 5.5 3 5.5-3" /><path d="m2.5 11.6 5.5 3 5.5-3" /></>,
  bolt: <><path d="M9 2 4.5 9h3l-.5 5 4.5-7h-3l.5-5Z" /></>,
  wand: <><path d="M3.2 12.8 9.6 6.4" /><path d="M8.4 3.4 10.6 5.6" /><path d="M12.4 2.2v2.6M13.7 3.5h-2.6" /></>,
  lock: <><rect x="3.5" y="7" width="9" height="6.5" rx="1.4" /><path d="M5.8 7V5.2a2.2 2.2 0 0 1 4.4 0V7" /></>,
  unlock: <><rect x="3.5" y="7" width="9" height="6.5" rx="1.4" /><path d="M5.8 7V5.2a2.2 2.2 0 0 1 4.2-.8" /></>,
  folder: <><path d="M2.5 4.6h4l1.2 1.6h5.8v6.2a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1Z" /></>,
  grip: <><circle cx="6" cy="4.5" r=".9" /><circle cx="10" cy="4.5" r=".9" /><circle cx="6" cy="8" r=".9" /><circle cx="10" cy="8" r=".9" /><circle cx="6" cy="11.5" r=".9" /><circle cx="10" cy="11.5" r=".9" /></>,
  eye: <><path d="M1.8 8S4 4 8 4s6.2 4 6.2 4-2.2 4-6.2 4S1.8 8 1.8 8Z" /><circle cx="8" cy="8" r="1.8" /></>,
  more: <><circle cx="3.2" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="12.8" cy="8" r="1" fill="currentColor" stroke="none" /></>,
};

export function Icon({ name, size = 16, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg
      className={`icon ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name] ?? null}
    </svg>
  );
}

/* ================================ 按钮 ================================ */

type ButtonVariant = 'primary' | 'default' | 'ghost' | 'danger';

export function Button({
  children,
  variant = 'default',
  size = 'md',
  icon,
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: string;
}) {
  return (
    <button type="button" className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {icon ? <Icon name={icon} size={size === 'sm' ? 14 : 15} /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  active,
  size = 'md',
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: string;
  label: string;
  active?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <button
      type="button"
      className={`iconbtn iconbtn-${size} ${active ? 'is-active' : ''} ${className}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 14 : 16} />
    </button>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'accent' | 'danger' | 'warn' | 'ok'; children: React.ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

/* ============================== 分段控件 ============================== */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string; title?: string }>;
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}) {
  return (
    <div className={`segmented segmented-${size}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={`segmented-item ${o.value === value ? 'is-on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ================================ 输入 ================================ */

interface BaseInputProps {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  mono?: boolean;
  disabled?: boolean;
  maxLength?: number;
  /** 返回错误文案；空字符串表示合法 */
  validate?: (v: string) => string;
}

function useDraft(value: string, onCommit: (v: string) => void) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  const commit = useCallback(() => {
    setEditing(false);
    if (draft !== value) onCommit(draft);
  }, [draft, value, onCommit]);

  const cancel = useCallback(() => {
    setEditing(false);
    setDraft(value);
  }, [value]);

  return { draft, setDraft, editing, setEditing, commit, cancel, ref };
}

export function TextInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  mono,
  disabled,
  maxLength,
  validate,
  autoFocus,
  onEnter,
  selectOnFocus,
}: BaseInputProps & { autoFocus?: boolean; onEnter?: () => void; selectOnFocus?: boolean }) {
  const { draft, setDraft, setEditing, commit, cancel, ref } = useDraft(value, onCommit);
  const error = validate ? validate(draft) : '';
  return (
    <input
      ref={ref}
      className={`input ${mono ? 'is-mono' : ''} ${error ? 'is-invalid' : ''}`}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-invalid={!!error}
      title={error || undefined}
      disabled={disabled}
      maxLength={maxLength}
      autoFocus={autoFocus}
      spellCheck={false}
      onFocus={(e) => {
        setEditing(true);
        if (selectOnFocus) e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          (e.currentTarget as HTMLInputElement).blur();
          onEnter?.();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancel();
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function NumberInput({
  value,
  onCommit,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  suffix,
  ariaLabel,
  disabled,
  width,
}: {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  suffix?: string;
  ariaLabel?: string;
  disabled?: boolean;
  width?: number;
}) {
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);
  const parsed = Number.parseInt(draft.replace(/[^\d-]/g, ''), 10);
  const invalid = Number.isNaN(parsed) || parsed < min || parsed > max;

  const commit = () => {
    setEditing(false);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    if (clamped !== value) onCommit(clamped);
    setDraft(String(clamped));
  };

  return (
    <div className={`numbox ${invalid ? 'is-invalid' : ''}`} style={width ? { width } : undefined}>
      <input
        className="input is-mono"
        value={draft}
        inputMode="numeric"
        aria-label={ariaLabel}
        aria-invalid={invalid}
        disabled={disabled}
        onFocus={() => setEditing(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(String(value));
            setEditing(false);
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const step = e.shiftKey ? 8 : 1;
            const next = Math.max(min, Math.min(max, (Number.isNaN(parsed) ? value : parsed) + (e.key === 'ArrowUp' ? step : -step)));
            setDraft(String(next));
            if (next !== value) onCommit(next);
          }
        }}
      />
      {suffix ? <span className="numbox-suffix">{suffix}</span> : null}
    </div>
  );
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="selectwrap">
      <select
        className="select"
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={14} className="select-arrow" />
    </div>
  );
}

export function FieldRow({
  label,
  children,
  hint,
  error,
  htmlFor,
}: {
  label: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
  error?: string;
  htmlFor?: string;
}) {
  return (
    <div className={`frow ${error ? 'has-error' : ''}`}>
      <label className="frow-label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="frow-control">
        {children}
        {error ? <p className="frow-error">{error}</p> : hint ? <p className="frow-hint">{hint}</p> : null}
      </div>
    </div>
  );
}

/* ================================ 弹层 ================================ */

export function Modal({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  width = 560,
  icon,
}: {
  open: boolean;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  width?: number;
  icon?: string;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && ref.current) {
        const nodes = ref.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const t = window.setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>('[data-autofocus]');
      (el ?? ref.current)?.focus();
    }, 30);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      window.clearTimeout(t);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ width }}
        ref={ref}
        tabIndex={-1}
      >
        <header className="modal-head">
          <div className="modal-titlewrap">
            {icon ? <span className="modal-icon"><Icon name={icon} size={16} /></span> : null}
            <div>
              <h2 className="modal-title" id={titleId}>
                {title}
              </h2>
              {description ? <p className="modal-desc">{description}</p> : null}
            </div>
          </div>
          <IconButton icon="close" label="关闭" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface MenuItemDef {
  key: string;
  label: string;
  kbd?: string;
  danger?: boolean;
  disabled?: boolean;
  icon?: string;
  onSelect?: () => void;
  divider?: boolean;
}

export function Menu({
  at,
  items,
  onClose,
  minWidth = 196,
}: {
  at: { x: number; y: number };
  items: MenuItemDef[];
  onClose: () => void;
  minWidth?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ x: at.x, y: at.y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let x = at.x;
    let y = at.y;
    if (x + rect.width > window.innerWidth - 8) x = Math.max(8, at.x - rect.width);
    if (y + rect.height > window.innerHeight - 8) y = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({ x, y });
  }, [at.x, at.y]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="menu"
      ref={ref}
      style={{ left: pos.x, top: pos.y, minWidth }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) =>
        item.divider ? (
          <div className="menu-divider" key={item.key} />
        ) : (
          <button
            type="button"
            key={item.key}
            role="menuitem"
            className={`menu-item ${item.danger ? 'is-danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect?.();
            }}
          >
            <span className="menu-icon">{item.icon ? <Icon name={item.icon} size={14} /> : null}</span>
            <span className="menu-label">{item.label}</span>
            {item.kbd ? <span className="menu-kbd">{item.kbd}</span> : null}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

/* ================================ 其他 ================================ */

export function EmptyState({
  icon = 'layers',
  title,
  desc,
  action,
}: {
  icon?: string;
  title: string;
  desc?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={22} />
      </div>
      <p className="empty-title">{title}</p>
      {desc ? <p className="empty-desc">{desc}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}
