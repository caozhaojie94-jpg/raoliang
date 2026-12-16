export interface Voice {
  name: string;
  locale: string;
  gender: string;
  friendlyName: string;
}

export type Engine = 'edge' | 'offline';

/** One subtitle line; start/end are milliseconds from the beginning of the audio. */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

export interface Clip {
  id: string;
  /** Cache key: hash of text + voice + rate, so repeated requests reuse audio. */
  key: string;
  text: string;
  voice: string;
  rate: number;
  createdAt: number;
  size: number;
  duration: number;
  mime: string;
  engine: Engine;
  /** Subtitle timeline captured at synthesis time (absent on older clips). */
  cues?: Cue[];
  blob: Blob;
}

export type SpeedOption = { label: string; value: number };
