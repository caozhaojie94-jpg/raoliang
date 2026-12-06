import { useEffect, useMemo, useRef, useState } from 'react';
import type { Voice } from '../lib/types';
import { genderLabel, voiceDisplayName } from '../lib/format';
import { ChevronIcon, SearchIcon } from './Icons';

interface VoicePickerProps {
  voices: Voice[];
  value: string;
  onChange: (name: string) => void;
  loading: boolean;
}

const ZH_ORDER = ['zh-CN', 'zh-TW', 'zh-HK'];

function sortVoices(a: Voice, b: Voice): number {
  const ai = ZH_ORDER.indexOf(a.locale);
  const bi = ZH_ORDER.indexOf(b.locale);
  if (ai !== bi) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  return a.locale.localeCompare(b.locale) || a.name.localeCompare(b.name);
}

export function VoicePicker({ voices, value, onChange, loading }: VoicePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selected = voices.find((voice) => voice.name === value);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const match = (voice: Voice) =>
      !term ||
      voice.name.toLowerCase().includes(term) ||
      voice.friendlyName.toLowerCase().includes(term) ||
      voice.locale.toLowerCase().includes(term);

    const filtered = voices.filter(match).sort(sortVoices);
    const zh = filtered.filter((voice) => voice.locale.startsWith('zh'));
    const other = filtered.filter((voice) => !voice.locale.startsWith('zh'));
    return [
      { title: '中文', items: zh },
      { title: '其他语言', items: other },
    ].filter((group) => group.items.length > 0);
  }, [voices, query]);

  const currentLabel = selected
    ? `${voiceDisplayName(selected.friendlyName, selected.name)} · ${genderLabel(selected.gender)}`
    : loading
      ? '正在加载音色…'
      : value.split('-')[2] ?? value;

  return (
    <div className="picker" ref={rootRef}>
      <button
        type="button"
        className="picker__button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="picker__value">{currentLabel}</span>
        <ChevronIcon className="picker__chevron" />
      </button>

      {open && (
        <div className="picker__panel">
          <div className="picker__search">
            <SearchIcon className="picker__search-icon" />
            <input
              autoFocus
              value={query}
              placeholder="搜索音色，如 晓晓、zh-CN"
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button type="button" className="picker__clear" onClick={() => setQuery('')}>
                清除
              </button>
            )}
          </div>

          <div className="picker__list" role="listbox" aria-label="音色">
            {groups.map((group) => (
              <div key={group.title} className="picker__group">
                <p className="picker__group-title">{group.title}</p>
                {group.items.map((voice) => (
                  <button
                    key={voice.name}
                    type="button"
                    role="option"
                    aria-selected={voice.name === value}
                    className="picker__option"
                    data-active={voice.name === value}
                    onClick={() => {
                      onChange(voice.name);
                      setOpen(false);
                      setQuery('');
                    }}
                  >
                    <span className="picker__option-name">{voiceDisplayName(voice.friendlyName, voice.name)}</span>
                    <span className="picker__option-meta">
                      {genderLabel(voice.gender)} · {voice.locale}
                    </span>
                  </button>
                ))}
              </div>
            ))}
            {!groups.length && <p className="picker__empty">没有匹配的音色</p>}
          </div>
        </div>
      )}
    </div>
  );
}
