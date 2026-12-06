export interface Voice {
  name: string;
  locale: string;
  gender: string;
  friendlyName: string;
}

export type Engine = 'edge' | 'offline';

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
  blob: Blob;
}

export type SpeedOption = { label: string; value: number };
