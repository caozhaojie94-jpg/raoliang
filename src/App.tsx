import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Engine, Voice } from './lib/types';
import { cacheKey, fetchEngines, fetchVoices, renderLyricMp3, renderSubtitleVideo, synthesize } from './lib/api';
import { clipCues } from './lib/cues';
import { getDesktop } from './lib/desktop';
import {
  clearClips,
  deleteClip,
  findByKey,
  listClips,
  putClip,
  requestPersistentStorage,
} from './lib/db';
import { formatTotalDuration, genderLabel, voiceDisplayName } from './lib/format';
import { APP_NAME, APP_TAGLINE } from './lib/brand';
import { applyTheme, readTheme, THEME_OPTIONS, type ThemeMode } from './lib/theme';
import { HistoryList } from './components/HistoryList';
import { Player } from './components/Player';
import { Segmented } from './components/Segmented';
import { VoicePicker } from './components/VoicePicker';
import { CloseIcon, SparkIcon, WaveIcon } from './components/Icons';

const MAX_CHARS = 20000;
const DEFAULT_VOICE = 'zh-CN-XiaoxiaoNeural';
const OFFLINE_VOICE = 'zh-CN-huihui';
const SPEEDS = [
  { label: '0.5×', value: -50 },
  { label: '0.75×', value: -25 },
  { label: '1×', value: 0 },
  { label: '1.25×', value: 25 },
  { label: '1.5×', value: 50 },
];
const STORAGE_KEYS = { voice: 'tts.voice', rate: 'tts.rate', loop: 'tts.loop', engine: 'tts.engine' };

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

function readStored<T>(key: string, fallback: T, parse: (raw: string) => T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : parse(raw);
  } catch {
    return fallback;
  }
}

export default function App() {
  const [text, setText] = useState('');
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [engine, setEngine] = useState<Engine>(() => readStored(STORAGE_KEYS.engine, 'edge' as Engine, (raw) => (raw === 'offline' ? 'offline' : 'edge')));
  const [offlineReady, setOfflineReady] = useState(false);
  const [subtitleEnabled, setSubtitleEnabled] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoBusyId, setVideoBusyId] = useState<string | null>(null);
  const [voice, setVoice] = useState(() => readStored(STORAGE_KEYS.voice, DEFAULT_VOICE, String));
  const [rate, setRate] = useState(() => readStored(STORAGE_KEYS.rate, 0, (raw) => Number(raw) || 0));
  const [loop, setLoop] = useState(() => readStored(STORAGE_KEYS.loop, true, (raw) => raw !== 'false'));

  const [voices, setVoices] = useState<Voice[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(true);
  const [clips, setClips] = useState<Clip[]>([]);
  const [current, setCurrent] = useState<Clip | null>(null);
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const currentRef = useRef<Clip | null>(null);
  const autoPlayRef = useRef(false);
  const urlRef = useRef<string | null>(null);
  const urlClipIdRef = useRef<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  currentRef.current = current;

  const notify = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ id: Date.now(), text: message, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  /* ---------- prefetched data ---------- */

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    void fetchEngines().then((info) => {
      setOfflineReady(info.offline);
      setVideoReady(Boolean(info.video));
    });
  }, []);

  /* ---------- desktop subtitle window ---------- */

  useEffect(() => {
    const desktop = getDesktop();
    if (!desktop?.getSubtitleState) return;
    let cancelled = false;
    void desktop.getSubtitleState().then((state) => {
      if (!cancelled) setSubtitleEnabled(Boolean(state?.enabled));
    });
    const off = desktop.onSubtitleState?.((state) => setSubtitleEnabled(Boolean(state?.enabled)));
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);

  const toggleSubtitle = useCallback(async () => {
    const desktop = getDesktop();
    if (!desktop?.toggleSubtitle) return;
    try {
      const state = await desktop.toggleSubtitle();
      setSubtitleEnabled(Boolean(state?.enabled));
    } catch {
      notify('桌面字幕切换失败', 'error');
    }
  }, [notify]);

  const unlockSubtitle = useCallback(async () => {
    const desktop = getDesktop();
    if (!desktop?.unlockSubtitle) return;
    try {
      await desktop.unlockSubtitle();
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const desktop = getDesktop();
    if (!desktop?.sendSubtitleClip || !subtitleEnabled) return;
    desktop.sendSubtitleClip({
      clipId: current?.id ?? null,
      cues: clipCues(current),
      durationMs: Math.round((duration || current?.duration || 0) * 1000),
    });
  }, [subtitleEnabled, current, duration]);

  useEffect(() => {
    const desktop = getDesktop();
    if (!desktop?.sendSubtitleTime || !subtitleEnabled) return;
    desktop.sendSubtitleTime({
      timeMs: Math.round(time * 1000),
      playing,
      loop,
      durationMs: Math.round((duration || current?.duration || 0) * 1000),
    });
  }, [subtitleEnabled, time, playing, loop, duration, current]);

  useEffect(() => {
    let cancelled = false;
    setVoicesLoading(true);
    void (async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const list = await fetchVoices(engine);
          if (cancelled) return;
          setVoices(list);
          setVoicesLoading(false);
          if (list.length && !list.some((item) => item.name === voice)) {
            setVoice(list[0].name);
          }
          return;
        } catch {
          if (attempt === 2 && !cancelled) {
            setVoicesLoading(false);
            notify(engine === 'offline' ? '离线音色加载失败' : '音色列表加载失败，先用默认音色吧', 'error');
          } else {
            await new Promise((resolve) => setTimeout(resolve, 700));
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [engine, notify]);

  useEffect(() => {
    void (async () => {
      try {
        setClips(await listClips());
      } catch {
        notify('读取本地历史失败，可能是浏览器禁用了存储', 'error');
      }
      void requestPersistentStorage();
    })();
  }, [notify]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.voice, voice);
      localStorage.setItem(STORAGE_KEYS.rate, String(rate));
      localStorage.setItem(STORAGE_KEYS.loop, String(loop));
      localStorage.setItem(STORAGE_KEYS.engine, engine);
    } catch {
      /* private mode */
    }
  }, [voice, rate, loop, engine]);

  /* ---------- audio plumbing ---------- */

  useEffect(() => {
    if (!current) {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
      urlClipIdRef.current = null;
      setSrcUrl(null);
      return;
    }
    if (urlClipIdRef.current === current.id) return;
    const url = URL.createObjectURL(current.blob);
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = url;
    urlClipIdRef.current = current.id;
    setSrcUrl(url);
  }, [current]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!srcUrl) {
      audio.removeAttribute('src');
      audio.load();
      setPlaying(false);
      setTime(0);
      setDuration(0);
      return;
    }
    audio.src = srcUrl;
    audio.load();
    setTime(0);
    setDuration(currentRef.current?.duration ?? 0);
    if (autoPlayRef.current) {
      autoPlayRef.current = false;
      void audio.play().catch(() => notify('浏览器拦下了自动播放，点一下播放键即可', 'error'));
    }
  }, [srcUrl, notify]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.loop = loop;
  }, [loop, srcUrl]);

  const playClip = useCallback((clip: Clip) => {
    if (currentRef.current?.id === clip.id) {
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused) void audio.play();
      else audio.pause();
      return;
    }
    autoPlayRef.current = true;
    setCurrent(clip);
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentRef.current) return;
    if (audio.paused) void audio.play();
    else audio.pause();
  }, []);

  const seek = useCallback((next: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(next, audio.duration || next));
    setTime(audio.currentTime);
  }, []);

  const saveDuration = useCallback(async (clip: Clip, measured: number) => {
    if (!Number.isFinite(measured) || measured <= 0) return;
    if (Math.abs((clip.duration ?? 0) - measured) < 0.4) return;
    const updated: Clip = { ...clip, duration: measured };
    try {
      await putClip(updated);
    } catch {
      return;
    }
    setClips((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setCurrent((prev) => (prev?.id === updated.id ? updated : prev));
  }, []);

  /* ---------- actions ---------- */

  const handleGenerate = useCallback(async () => {
    const content = text.trim();
    if (!content) {
      notify('先粘贴或输入一段文字', 'error');
      textareaRef.current?.focus();
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const key = await cacheKey(content, voice, rate, engine);
      const cached = await findByKey(key);
      if (cached) {
        playClip(cached);
        notify('这段文本之前生成过，直接复用本地音频');
        return;
      }
      const synth = await synthesize(content, voice, rate, engine);
      const blob = synth.blob;
      const clip: Clip = {
        id: crypto.randomUUID(),
        key,
        text: content,
        voice,
        rate,
        createdAt: Date.now(),
        size: blob.size,
        duration: synth.durationMs ? synth.durationMs / 1000 : 0,
        mime: blob.type || (engine === 'offline' ? 'audio/wav' : 'audio/mpeg'),
        engine,
        cues: synth.cues.length ? synth.cues : undefined,
        blob,
      };
      await putClip(clip);
      setClips((prev) => [clip, ...prev]);
      playClip(clip);
    } catch (error) {
      notify(error instanceof Error ? error.message : '合成失败，请稍后重试', 'error');
    } finally {
      setBusy(false);
    }
  }, [text, voice, rate, engine, busy, playClip, notify]);

  const voiceLabel = useCallback(
    (name: string) => {
      const found = voices.find((item) => item.name === name);
      if (found) {
        return `${voiceDisplayName(found.friendlyName, found.name)}（${genderLabel(found.gender)}）`;
      }
      return name.split('-')[2]?.replace('Neural', '') ?? name;
    },
    [voices],
  );

  /** Download a single MP3 with title, cover and synced lyrics embedded. */
  const download = useCallback(
    async (clip: Clip) => {
      if (downloadingId) return;
      setDownloadingId(clip.id);
      notify('正在生成带歌词的 MP3…');
      try {
        const file = await renderLyricMp3(clip);
        const url = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        const safeName =
          clip.text
            .slice(0, 24)
            .replace(/[\\/:*?"<>|\s]+/g, '_')
            .replace(/[。，、！？；：.,!?;:]+$/g, '')
            .replace(/_+$/g, '') || '绕梁语音';
        anchor.href = url;
        anchor.download = `${safeName}.mp3`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        notify(`已下载 ${safeName}.mp3 · 用音乐播放器打开即可看到同步歌词`);
      } catch (error) {
        notify(error instanceof Error ? error.message : '下载失败，请稍后重试', 'error');
      } finally {
        setDownloadingId(null);
      }
    },
    [downloadingId, notify],
  );

  /** Export a portrait MP4 with burned-in subtitles (plays anywhere, incl. WeChat). */
  const exportVideo = useCallback(
    async (clip: Clip) => {
      if (videoBusyId) return;
      setVideoBusyId(clip.id);
      notify('正在生成带字幕的视频，请稍候…');
      try {
        const video = await renderSubtitleVideo(clip);
        const url = URL.createObjectURL(video);
        const anchor = document.createElement('a');
        const safeName =
          clip.text
            .slice(0, 24)
            .replace(/[\\/:*?"<>|\s]+/g, '_')
            .replace(/[。，、！？；：.,!?;:]+$/g, '')
            .replace(/_+$/g, '') || '字幕视频';
        anchor.href = url;
        anchor.download = `${safeName}-字幕视频.mp4`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        notify(`字幕视频已生成（${(video.size / 1024 / 1024).toFixed(2)} MB），微信/相册里点开就能看到字幕`);
      } catch (error) {
        notify(error instanceof Error ? error.message : '视频生成失败', 'error');
      } finally {
        setVideoBusyId(null);
      }
    },
    [videoBusyId, notify],
  );

  const handleDelete = useCallback(
    async (clip: Clip) => {
      try {
        await deleteClip(clip.id);
      } catch {
        notify('删除失败，请重试', 'error');
        return;
      }
      setClips((prev) => prev.filter((item) => item.id !== clip.id));
      if (currentRef.current?.id === clip.id) setCurrent(null);
    },
    [notify],
  );

  const handleClear = useCallback(async () => {
    try {
      await clearClips();
      setClips([]);
      setCurrent(null);
      notify('历史音频已清空');
    } catch {
      notify('清空失败，请重试', 'error');
    }
  }, [notify]);

  const reuseText = useCallback(() => {
    if (!currentRef.current) return;
    setText(currentRef.current.text);
    textareaRef.current?.focus();
    textareaRef.current?.setSelectionRange(0, 0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const switchEngine = (next: Engine) => {
    if (next === engine) return;
    setEngine(next);
    setVoice(next === 'offline' ? OFFLINE_VOICE : DEFAULT_VOICE);
  };

  const charCount = text.length;
  const overLimit = charCount > MAX_CHARS;
  const totalDuration = useMemo(
    () => clips.reduce((sum, clip) => sum + (clip.duration || 0), 0),
    [clips],
  );

  return (
    <div className="app">
      <div className="ambient" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <header className="topbar">
        <div className="brand">
          <span className="app-icon" aria-hidden="true">
            <WaveIcon size={20} />
          </span>
          <div className="brand__text">
            <h1>{APP_NAME}</h1>
            <p>{APP_TAGLINE}</p>
          </div>
        </div>
        <div className="topbar__right">
          {offlineReady && (
            <div className="theme-switch">
              <Segmented
                options={[
                  { label: '在线', value: 'edge' as Engine },
                  { label: '离线', value: 'offline' as Engine },
                ]}
                value={engine}
                onChange={switchEngine}
                label="合成引擎"
              />
            </div>
          )}
          <div className="theme-switch">
            <Segmented options={THEME_OPTIONS} value={theme} onChange={setTheme} label="外观" />
          </div>
          <span className="chip">
            {engine === 'offline' ? <WaveIcon size={13} /> : <SparkIcon size={13} />}
            {engine === 'offline' ? '本地合成 · 断网可用' : 'Edge TTS · 免费额度'}
          </span>
        </div>
      </header>

      <main className="layout">
        <section className="card composer" aria-label="文本编辑">
          <header className="card__head">
            <h2>文本</h2>
            <span className="counter" data-over={overLimit}>
              {charCount.toLocaleString()} / {MAX_CHARS.toLocaleString()}
            </span>
          </header>

          <div className="composer__area">
            <textarea
              ref={textareaRef}
              className="editor"
              value={text}
              maxLength={MAX_CHARS}
              placeholder={'把要朗读的文字粘贴到这里……\n\n支持长文本，会按句子自动分段合成；生成一次后可以无限循环播放，也可以随时从历史里找回。'}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void handleGenerate();
                }
              }}
              spellCheck={false}
            />
            {text && (
              <button type="button" className="editor__clear" onClick={() => setText('')} aria-label="清空文本">
                <CloseIcon size={14} />
              </button>
            )}
          </div>

          <div className="composer__controls">
            <div className="field">
              <span className="field__label">音色</span>
              <VoicePicker voices={voices} value={voice} onChange={setVoice} loading={voicesLoading} />
            </div>
            <div className="field">
              <span className="field__label">语速</span>
              <Segmented options={SPEEDS} value={rate} onChange={setRate} label="语速" />
            </div>
          </div>

          <button type="button" className="primary-button" disabled={busy || overLimit || !text.trim()} onClick={() => void handleGenerate()}>
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                正在合成…
              </>
            ) : (
              <>
                <SparkIcon size={17} />
                生成语音并播放
              </>
            )}
          </button>

          <p className="hint">
            快捷键 Ctrl + Enter · 相同文本与音色会复用本地缓存，不重复请求
            {clips.length > 0 && totalDuration > 0
              ? ` · 历史总时长 ${formatTotalDuration(totalDuration)}`
              : ''}
          </p>
        </section>

        <div className="side">
          <Player
            clip={current}
            voiceLabel={current ? voiceLabel(current.voice) : ''}
            playing={playing}
            time={time}
            duration={duration}
            loop={loop}
            onToggle={togglePlay}
            onSeek={seek}
            onLoopChange={setLoop}
            onDownload={() => current && void download(current)}
            onReuseText={reuseText}
            subtitleAvailable={Boolean(getDesktop()?.toggleSubtitle)}
            subtitleEnabled={subtitleEnabled}
            onSubtitleToggle={() => void toggleSubtitle()}
            onSubtitleUnlock={() => void unlockSubtitle()}
            downloading={Boolean(downloadingId && current && downloadingId === current.id)}
          />

          <HistoryList
            clips={clips}
            currentId={current?.id ?? null}
            playing={playing}
            voiceLabel={voiceLabel}
            onPlay={playClip}
            onDownload={download}
            onDelete={(clip) => void handleDelete(clip)}
            onClear={() => void handleClear()}
            onVideo={(clip) => void exportVideo(clip)}
            videoReady={videoReady}
            videoBusyId={videoBusyId}
          />
        </div>
      </main>

      <audio
        ref={audioRef}
        loop={loop}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          const measured = event.currentTarget.duration;
          if (!Number.isFinite(measured)) return;
          setDuration(measured);
          const clip = currentRef.current;
          if (clip) void saveDuration(clip, measured);
        }}
        onEnded={() => setPlaying(false)}
        onError={() => {
          if (!srcUrl) return;
          notify('音频播放失败，试试重新生成', 'error');
        }}
      />

      <div className="toast-layer" aria-live="polite">
        {toast && (
          <div key={toast.id} className="toast" data-tone={toast.tone}>
            {toast.text}
          </div>
        )}
      </div>
    </div>
  );
}
