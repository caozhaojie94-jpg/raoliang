import { useEffect, useRef, useState } from 'react';
import type { Clip } from '../lib/types';
import { formatBytes, formatDate, formatDuration, rateLabel } from '../lib/format';
import { DownloadIcon, FileAudioIcon, LyricsIcon, PauseIcon, PlayIcon, SearchIcon, SubtitleIcon, TrashIcon } from './Icons';

interface HistoryListProps {
  clips: Clip[];
  currentId: string | null;
  playing: boolean;
  voiceLabel: (name: string) => string;
  onPlay: (clip: Clip) => void;
  onDownload: (clip: Clip) => void;
  onDelete: (clip: Clip) => void;
  onClear: () => void;
  onVideo: (clip: Clip) => void;
  videoReady: boolean;
  videoBusyId: string | null;
  onLyrics: (clip: Clip) => void;
  lyricsReady: boolean;
  lyricsBusyId: string | null;
}

export function HistoryList({
  clips,
  currentId,
  playing,
  voiceLabel,
  onPlay,
  onDownload,
  onDelete,
  onClear,
  onVideo,
  videoReady,
  videoBusyId,
  onLyrics,
  lyricsReady,
  lyricsBusyId,
}: HistoryListProps) {
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const totalSize = clips.reduce((sum, clip) => sum + clip.size, 0);
  const term = query.trim().toLowerCase();
  const visible = term
    ? clips.filter(
        (clip) =>
          clip.text.toLowerCase().includes(term) ||
          voiceLabel(clip.voice).toLowerCase().includes(term),
      )
    : clips;

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      timerRef.current = window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setConfirmClear(false);
    onClear();
  };

  return (
    <section className="card history" aria-label="历史音频">
      <header className="card__head">
        <h2>
          历史音频
          <span className="badge">{clips.length}</span>
        </h2>
        <button
          type="button"
          className="text-button"
          data-danger={confirmClear ? 'true' : undefined}
          disabled={!clips.length}
          onClick={handleClear}
        >
          {confirmClear ? '确认清空？' : '清空'}
        </button>
      </header>

      <div className="field-search">
        <SearchIcon className="field-search__icon" />
        <input
          value={query}
          placeholder="搜索文本或音色"
          onChange={(event) => setQuery(event.target.value)}
          aria-label="搜索历史音频"
        />
        {query && (
          <button type="button" className="field-search__clear" onClick={() => setQuery('')}>
            清除
          </button>
        )}
      </div>

      <div className="clips">
        {visible.map((clip) => {
          const active = clip.id === currentId;
          return (
            <div key={clip.id} className="clip" data-active={active}>
              <button
                type="button"
                className="clip__play"
                aria-label={active && playing ? '暂停' : '播放'}
                onClick={() => onPlay(clip)}
              >
                {active && playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
              </button>

              <button type="button" className="clip__main" onClick={() => onPlay(clip)}>
                <span className="clip__title">{clip.text.replace(/\s+/g, ' ').slice(0, 80) || '（空文本）'}</span>
                <span className="clip__meta">
                  {voiceLabel(clip.voice)} · {rateLabel(clip.rate)} · {formatDuration(clip.duration)} ·{' '}
                  {formatBytes(clip.size)} · {formatDate(clip.createdAt)}
                </span>
              </button>

              <div className="clip__actions">
                {lyricsReady && (
                  <button
                    type="button"
                    onClick={() => onLyrics(clip)}
                    disabled={Boolean(lyricsBusyId || videoBusyId)}
                    aria-label="导出歌词包"
                    title={lyricsBusyId === clip.id ? '正在生成歌词包…' : '导出歌词包：MP3 内嵌歌词 + LRC + SRT'}
                  >
                    <LyricsIcon size={17} />
                  </button>
                )}
                {videoReady && (
                  <button
                    type="button"
                    onClick={() => onVideo(clip)}
                    disabled={Boolean(videoBusyId || lyricsBusyId)}
                    aria-label="导出字幕视频"
                    title={videoBusyId === clip.id ? '正在生成字幕视频…' : '导出带字幕的 MP4 视频'}
                  >
                    <SubtitleIcon size={17} />
                  </button>
                )}
                <button type="button" onClick={() => onDownload(clip)} aria-label="下载" title="下载 MP3">
                  <DownloadIcon size={17} />
                </button>
                <button type="button" onClick={() => onDelete(clip)} aria-label="删除" title="删除">
                  <TrashIcon size={17} />
                </button>
              </div>
            </div>
          );
        })}

        {!visible.length && (
          <div className="clips__empty">
            <FileAudioIcon size={28} />
            <p>{clips.length ? '没有匹配的音频' : '生成的音频会保存在这里，关掉页面也不会丢'}</p>
          </div>
        )}
      </div>

      <footer className="history__foot">
        <span>共 {clips.length} 段</span>
        <span>{formatBytes(totalSize)}</span>
      </footer>
    </section>
  );
}
