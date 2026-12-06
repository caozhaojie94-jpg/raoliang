export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${rest.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = `${date.getHours().toString().padStart(2, '0')}:${date
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;
  if (sameDay) return `今天 ${time}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const day = `${date.getMonth() + 1}月${date.getDate()}日`;
  return sameYear ? `${day} ${time}` : `${date.getFullYear()}年${day}`;
}

export function rateLabel(rate: number): string {
  const multiplier = 1 + rate / 100;
  return `${Number.isInteger(multiplier) ? multiplier.toFixed(0) : multiplier.toFixed(2).replace(/0$/, '')}×`;
}

const VOICE_NAME_RE = /^Microsoft\s+(.+?)\s+(?:Online|Multilingual|Neural)/i;

const ZH_VOICE_NAMES: Record<string, string> = {
  Xiaoxiao: '晓晓',
  Xiaoyi: '晓伊',
  Yunjian: '云健',
  Yunxi: '云希',
  Yunxia: '云夏',
  Yunyang: '云扬',
  Xiaohan: '晓涵',
  Xiaomeng: '晓梦',
  Xiaomo: '晓墨',
  Xiaoqiu: '晓秋',
  Xiaorui: '晓睿',
  Xiaoshuang: '晓双',
  Xiaoxuan: '晓萱',
  Xiaoyan: '晓颜',
  Xiaoyou: '晓悠',
  Yunfeng: '云枫',
  Yunjie: '云杰',
  Yunhao: '云皓',
  Yunye: '云野',
  Yunze: '云泽',
  Xiaochen: '晓辰',
  Xiaobei: '晓北',
  Xiaoni: '晓妮',
  Xiaozhen: '晓臻',
  HiuMaan: '曉曼',
  HiuGaai: '曉佳',
  WanLung: '雲龍',
  HsiaoChen: '曉臻',
  HsiaoYu: '曉雨',
  YunJhe: '雲哲',
};

/** "Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)" -> "晓晓" */
export function voiceShortLabel(friendlyName: string, fallback: string): string {
  const match = VOICE_NAME_RE.exec(friendlyName);
  const raw = match?.[1] ?? fallback.split('-')[2]?.replace(/Neural$/, '') ?? fallback;
  return ZH_VOICE_NAMES[raw] ?? raw;
}

/** Friendly label for both Edge voices (Microsoft X Online ...) and local voices (慧慧 · 本地). */
export function voiceDisplayName(friendlyName: string, name: string): string {
  if (!friendlyName.startsWith('Microsoft')) {
    return friendlyName.split('·')[0]?.trim() || name;
  }
  return voiceShortLabel(friendlyName, name);
}

export function formatTotalDuration(seconds: number): string {
  if (!seconds) return '0 秒';
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
}

export function voiceLocaleLabel(locale: string): string {
  const map: Record<string, string> = {
    'zh-CN': '中文（简体）',
    'zh-TW': '中文（台湾）',
    'zh-HK': '中文（香港）',
    'en-US': '英语（美国）',
    'en-GB': '英语（英国）',
    'ja-JP': '日语',
    'ko-KR': '韩语',
    'fr-FR': '法语',
    'de-DE': '德语',
    'es-ES': '西班牙语',
    'ru-RU': '俄语',
    'it-IT': '意大利语',
    'pt-BR': '葡萄牙语（巴西）',
  };
  return map[locale] ?? locale;
}

export function genderLabel(gender: string): string {
  if (gender === 'Female') return '女';
  if (gender === 'Male') return '男';
  return '中性';
}
