import type { Cue } from './types';

/** Desktop (Electron) bridge exposed by electron/preload.cjs. Absent in a plain browser. */
export interface SubtitleState {
  enabled: boolean;
  locked?: boolean;
  fontSize?: number;
}

export interface SubtitleClipPayload {
  clipId: string | null;
  cues: Cue[];
  durationMs: number;
}

export interface SubtitleTimePayload {
  timeMs: number;
  playing: boolean;
  loop: boolean;
  durationMs: number;
}

export interface DesktopBridge {
  isDesktop?: boolean;
  getSubtitleState?: () => Promise<SubtitleState>;
  toggleSubtitle?: () => Promise<SubtitleState>;
  unlockSubtitle?: () => Promise<SubtitleState>;
  sendSubtitleClip?: (payload: SubtitleClipPayload) => void;
  sendSubtitleTime?: (payload: SubtitleTimePayload) => void;
  onSubtitleState?: (handler: (state: SubtitleState) => void) => () => void;
}

export function getDesktop(): DesktopBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { desktop?: DesktopBridge }).desktop;
}
