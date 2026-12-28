import { useEffect, useId, useRef, useState } from 'react';
import { normalize } from '../lib/rules';
import type { PlaylistInfo } from '../lib/types';
import { t } from '../lib/i18n';

export interface ComboState {
  open: boolean;
  /** What was typed since the list opened; until then every option shows. */
  query: string | null;
  active: string | null;
}

export const CLOSED: ComboState = { open: false, query: null, active: null };

export const matching = (options: PlaylistInfo[], query: string | null) =>
  query ? options.filter((o) => normalize(o.name).includes(normalize(query))) : options;

/** The highlighted option: the one moved to, else the chosen one, else the first that can be picked. */
export function activeId(state: ComboState, options: PlaylistInfo[], value: string, disabled: string[]) {
  const ids = matching(options, state.query).map((o) => o.id).filter((id) => !disabled.includes(id));
  return [state.active, state.query ? null : value].find((id) => id && ids.includes(id)) ?? ids[0] ?? null;
}

/** What a key does; nothing for the keys left to the text field. */
export function comboKey(key: string, state: ComboState, options: PlaylistInfo[], value: string, disabled: string[]): { state: ComboState; pick?: string } | undefined {
  const active = activeId(state, options, value, disabled);
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (!state.open) return { state: { ...CLOSED, open: true } };
    const ids = matching(options, state.query).map((o) => o.id).filter((id) => !disabled.includes(id));
    const next = ids.indexOf(active!) + (key === 'ArrowDown' ? 1 : -1);
    return { state: { ...state, active: ids[next] ?? active } };
  }
  // Never submits the form around it.
  if (key === 'Enter') return !state.open ? { state: { ...CLOSED, open: true } } : active ? { state: CLOSED, pick: active } : { state };
  if (key === 'Escape' && state.open) return { state: CLOSED };
}

interface Props {
  label: string;
  value: string;
  options: PlaylistInfo[];
  /** Options shown but not pickable. */
  disabled: string[];
  onChange(id: string): void;
}

export function PlaylistCombobox({ label, value, options, disabled, onChange }: Props) {
  const [state, setState] = useState(CLOSED);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.id === value);
  const shown = matching(options, state.query);
  const active = state.open ? activeId(state, options, value, disabled) : null;
  const optionId = (option: string) => `${id}-${option}`;
  const open = () => setState((s) => (s.open ? s : { ...CLOSED, open: true }));
  const pick = (option: string) => {
    setState(CLOSED);
    if (option !== value) onChange(option);
  };

  useEffect(() => {
    if (active) list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Selected, so that typing replaces the name.
  useEffect(() => {
    if (state.open && state.query === null) input.current?.select();
  }, [state.open, state.query, value]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <label htmlFor={id}>{label}</label>
      <div className="relative">
        <input
          ref={input}
          id={id}
          className="field w-full pr-9 text-neutral-200"
          role="combobox"
          aria-expanded={state.open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={active ? optionId(active) : undefined}
          aria-invalid={!selected}
          autoComplete="off"
          spellCheck={false}
          placeholder={selected && state.query === null ? undefined : t.builder.chooseList}
          title={selected?.name}
          value={state.query ?? (selected ? `${selected.name} (${selected.total})` : '')}
          onChange={(e) => setState({ open: true, query: e.target.value, active: null })}
          onFocus={open}
          onClick={open}
          onBlur={() => setState(CLOSED)}
          onKeyDown={(e) => {
            const next = comboKey(e.key, state, options, value, disabled);
            if (!next) return;
            e.preventDefault();
            setState(next.state);
            if (next.pick) pick(next.pick);
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={t.builder.showLists}
          className="absolute inset-y-0 right-0 w-9 cursor-pointer text-neutral-400 hover:text-neutral-200"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (state.open) return setState(CLOSED);
            input.current?.focus();
            open();
          }}
        >
          ▾
        </button>
        <div
          className="absolute inset-x-0 top-full z-20 mt-1 rounded-md border border-line bg-panel text-sm text-neutral-200 shadow-2xl"
          hidden={!state.open}
          // Keeps the focus in the field while clicking or scrolling the list.
          onMouseDown={(e) => e.preventDefault()}
        >
          <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="max-h-60 overflow-y-auto p-1 empty:hidden">
            {shown.map((o) => {
              const off = disabled.includes(o.id);
              return (
                <li
                  key={o.id}
                  id={optionId(o.id)}
                  role="option"
                  data-value={o.id}
                  data-active={o.id === active || undefined}
                  aria-selected={o.id === value}
                  aria-disabled={off || undefined}
                  className={`flex items-center justify-between gap-3 rounded px-2.5 py-1.5 max-lg:min-h-11 ${off ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'} ${o.id === active ? 'bg-raised' : ''} ${o.id === value ? 'text-accent' : ''}`}
                  onMouseMove={() => !off && o.id !== active && setState((s) => ({ ...s, active: o.id }))}
                  onClick={() => !off && pick(o.id)}
                >
                  <span className="min-w-0 break-words">{o.name}</span>
                  <span className="text-xs text-neutral-500">({o.total})</span>
                </li>
              );
            })}
          </ul>
          {shown.length === 0 && (
            <div role="status" className="px-3 py-2 text-neutral-400">
              {t.builder.noMatches}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
