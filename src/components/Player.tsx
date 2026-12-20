import type { Clip } from '../lib/types';
import { formatDuration, rateLabel } from '../lib/format';
import { DownloadIcon, LoopIcon, PauseIcon, PlayIcon, SubtitleIcon } from './Icons';
import { Switch } from './Switch';

interface PlayerProps {
  clip: Clip | null;
  voiceLabel: string;
  playing: boolean;
  time: number;
  duration: number;
  loop: boolean;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onLoopChange: (loop: boolean) => void;
  onDownload: () => void;
  onReuseText: () => void;
  subtitleAvailable?: boolean;
  subtitleEnabled?: boolean;
  onSubtitleToggle?: () => void;
  onSubtitleUnlock?: () => void;
  downloading?: boolean;
}

const BAR_HEIGHTS = [38, 66, 100, 54, 78, 34, 58, 86, 46];

export function Player({
  clip,
  voiceLabel,
  playing,
  time,
  duration,
  loop,
  onToggle,
  onSeek,
  onLoopChange,
  onDownload,
  onReuseText,
  subtitleAvailable = false,
  subtitleEnabled = false,
  onSubtitleToggle,
  onSubtitleUnlock,
  downloading = false,
}: PlayerProps) {
  const total = duration || clip?.duration || 0;
  const percent = total > 0 ? Math.min(100, (time / total) * 100) : 0;

  if (!clip) {
    return (
      <section className="card player" aria-label="播放器">
        <div className="player__empty">
          <div className="art art--idle" aria-hidden="true">
            {BAR_HEIGHTS.map((height, index) => (
              <span key={index} style={{ height: `${height}%` }} />
            ))}
          </div>
          <h3>还没有音频</h3>
          <p>在左侧粘贴一段文字，生成后就能在这里循环播放。</p>
        </div>
      </section>
    );
  }

  return (
    <section className="card player" aria-label="播放器">
      <div className="player__top">
        <div className="art" data-playing={playing} aria-hidden="true">
          {BAR_HEIGHTS.map((height, index) => (
            <span key={index} style={{ height: `${height}%`, animationDelay: `${index * 90}ms` }} />
          ))}
        </div>
        <div className="player__meta">
          <p className="eyebrow" data-playing={playing}>
            {playing ? '正在播放' : '已暂停'}
          </p>
          <h3 className="player__title" title={clip.text}>
            {clip.text.replace(/\s+/g, ' ').slice(0, 60) || '（空文本）'}
          </h3>
          <p className="player__sub">
            {voiceLabel} · {rateLabel(clip.rate)} 语速
          </p>
        </div>
      </div>

      <div className="seek">
        <input
          type="range"
          min={0}
          max={total || 0.01}
          step={0.1}
          value={Math.min(time, total || 0.01)}
          style={{ ['--seek-percent' as string]: `${percent}%` }}
          onChange={(event) => onSeek(Number(event.target.value))}
          aria-label="播放进度"
        />
        <div className="seek__times">
          <span>{formatDuration(time)}</span>
          <span>{formatDuration(total)}</span>
        </div>
      </div>

      <div className="player__controls">
        <button
          type="button"
          className="icon-button"
          data-on={loop}
          aria-pressed={loop}
          aria-label="循环播放"
          title="循环播放"
          onClick={() => onLoopChange(!loop)}
        >
          <LoopIcon />
        </button>

        <button type="button" className="play-button" onClick={onToggle} aria-label={playing ? '暂停' : '播放'}>
          {playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
        </button>

        <button
          type="button"
          className="icon-button"
          onClick={onDownload}
          disabled={downloading}
          aria-label="下载带歌词的 MP3"
          title={downloading ? '正在生成带歌词的 MP3…' : '下载带歌词的 MP3（一个文件，音乐播放器里显示同步歌词）'}
        >
          <DownloadIcon />
        </button>

        {subtitleAvailable && (
          <button
            type="button"
            className="icon-button"
            data-on={subtitleEnabled}
            aria-pressed={subtitleEnabled}
            aria-label="桌面字幕"
            title={subtitleEnabled ? '桌面字幕：已开启（点击关闭）' : '桌面字幕：点击开启'}
            onClick={onSubtitleToggle}
          >
            <SubtitleIcon />
          </button>
        )}
      </div>

      <div className="player__foot">
        <div className="toggle-row">
          <Switch checked={loop} onChange={onLoopChange} label="循环播放" />
          <div className="toggle-row__text">
            <span>循环播放</span>
            <em>{loop ? '单曲无缝重播' : '播完自动停止'}</em>
          </div>
        </div>
        <div className="player__links">
          {subtitleEnabled && subtitleAvailable && (
            <button
              type="button"
              className="text-button"
              onClick={onSubtitleUnlock}
              title="解锁 10 秒：可拖动字幕窗，右键调字号；不操作会自动重新锁定"
            >
              解锁字幕窗
            </button>
          )}
          <button type="button" className="text-button" onClick={onReuseText}>
            编辑文本
          </button>
        </div>
      </div>
    </section>
  );
}
