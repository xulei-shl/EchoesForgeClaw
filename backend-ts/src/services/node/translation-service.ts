import { fetchWithProxy } from '../platform/http-proxy.js';

/** 本地地址不经过代理，避免代理不可达时挂死或干扰本地服务 */
function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '0.0.0.0' || u.hostname === '::1';
  } catch {
    return false;
  }
}

export class TranslationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranslationError';
  }
}

const TRANSLATION_TIMEOUT_MS = 15_000;

const TRANSLATION_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

/** Google 免费接口用 zh-CN / zh-TW，需要单独映射 */
const GOOGLE_LAN_MAP: Record<string, string> = {
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  auto: 'auto',
};

/** Edge 翻译接口用 zh-Hans / zh-Hant，auto 传空串 */
function mapMicrosoftLang(lang: string, isSource: boolean): string {
  const t = lang.trim();
  if (isSource && (t === '' || t === 'auto')) return '';
  if (t === 'zh-CN' || t === 'zh' || t === 'zh-Hans') return 'zh-Hans';
  if (t === 'zh-TW' || t === 'zh-Hant') return 'zh-Hant';
  return t;
}

/** 带超时的统一请求封装 */
async function requestWithTimeout(
  url: string,
  init: RequestInit,
  proxy: string | undefined,
  label: string,
): Promise<Response> {
  const effectiveProxy = proxy && !isLocalUrl(url) ? proxy : '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSLATION_TIMEOUT_MS);
  try {
    const res = await fetchWithProxy(url, { ...init, signal: controller.signal }, effectiveProxy);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const detail = body ? `: ${body.replace(/\s+/g, ' ').slice(0, 200)}` : '';
      throw new TranslationError(`${label} HTTP ${res.status}${detail}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/* -------------------------------------------------------------------------- */
/* Google 直连（client=gtx）                                                   */
/* -------------------------------------------------------------------------- */
async function translateGoogleGtx(
  text: string,
  from: string,
  to: string,
  proxy?: string,
): Promise<string> {
  const sl = GOOGLE_LAN_MAP[from] ?? from;
  const tl = GOOGLE_LAN_MAP[to] ?? to;
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.search = new URLSearchParams({ client: 'gtx', sl, dt: 't', tl }).toString();

  const res = await requestWithTimeout(
    url.toString(),
    {
      method: 'POST',
      headers: {
        'User-Agent': TRANSLATION_USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ q: text }).toString(),
    },
    proxy,
    'Google 翻译',
  );

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new TranslationError('Google 翻译: unexpected response format');
  }
  // 响应形如 [[["译文片段1","原文1",...],["译文片段2",...]], null, "en", ...]
  const segments = Array.isArray(data) ? data[0] : undefined;
  if (!Array.isArray(segments)) {
    throw new TranslationError('Google 翻译: unexpected response format');
  }
  const output = segments
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('');
  if (!output) {
    throw new TranslationError('Google 翻译: empty translation');
  }
  return output;
}

/* -------------------------------------------------------------------------- */
/* Google2（translateHtml + 内嵌 key）                                         */
/* -------------------------------------------------------------------------- */
const GOOGLE2_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';

async function translateGoogle2(
  text: string,
  from: string,
  to: string,
  proxy?: string,
): Promise<string> {
  const sl = GOOGLE_LAN_MAP[from] ?? (from.trim() || 'auto');
  const tl = GOOGLE_LAN_MAP[to] ?? to;
  // protobuf 风格数组：[[[文本...], 源语言, 目标语言], "wt_lib"]
  const body = [[[text], sl, tl], 'wt_lib'];

  const res = await requestWithTimeout(
    'https://translate-pa.googleapis.com/v1/translateHtml',
    {
      method: 'POST',
      headers: {
        'User-Agent': TRANSLATION_USER_AGENT,
        'Content-Type': 'application/json+protobuf',
        'X-Goog-API-Key': GOOGLE2_KEY,
      },
      body: JSON.stringify(body),
    },
    proxy,
    'Google 2',
  );

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new TranslationError('Google 2: unexpected response format');
  }
  const translated = Array.isArray(data) ? data[0] : undefined;
  if (!Array.isArray(translated) || typeof translated[0] !== 'string') {
    throw new TranslationError('Google 2: unexpected response format');
  }
  const output = translated[0].trim();
  if (!output) {
    throw new TranslationError('Google 2: empty translation');
  }
  return output;
}

/* -------------------------------------------------------------------------- */
/* Microsoft Edge（edge.microsoft.com）                                        */
/* -------------------------------------------------------------------------- */
async function translateMicrosoft(
  text: string,
  from: string,
  to: string,
  proxy?: string,
): Promise<string> {
  const url = new URL('https://edge.microsoft.com/translate/translatetext');
  url.search = new URLSearchParams({
    from: mapMicrosoftLang(from, true),
    to: mapMicrosoftLang(to, false),
    isEnterpriseClient: 'false',
  }).toString();

  const res = await requestWithTimeout(
    url.toString(),
    {
      method: 'POST',
      headers: {
        'User-Agent': TRANSLATION_USER_AGENT,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([text]),
    },
    proxy,
    'Edge 翻译',
  );

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new TranslationError('Edge 翻译: unexpected response format');
  }
  const item = Array.isArray(data) ? data[0] : undefined;
  const translations = item && typeof item === 'object'
    ? (item as { translations?: unknown }).translations
    : undefined;
  if (!Array.isArray(translations)) {
    throw new TranslationError('Edge 翻译: unexpected response format');
  }
  const output = translations
    .map((t) => (t && typeof t === 'object' && typeof (t as { text?: unknown }).text === 'string' ? (t as { text: string }).text : ''))
    .join('')
    .trim();
  if (!output) {
    throw new TranslationError('Edge 翻译: empty translation');
  }
  return output;
}

/* -------------------------------------------------------------------------- */
/* 哔哩翻译（Index-Translate，OpenAI 兼容接口）                                 */
/* -------------------------------------------------------------------------- */
const BILIBILI_LAN_MAP: Record<string, string> = {
  'zh-hans': '中文',
  'zh-hant': '中文',
  zh: '中文',
  en: '英语',
  ja: '日语',
  ko: '韩语',
  fr: '法语',
  es: '西班牙语',
  pt: '葡萄牙语',
  de: '德语',
  it: '意大利语',
  ru: '俄语',
  ar: '阿拉伯语',
  tr: '土耳其语',
  nl: '荷兰语',
  pl: '波兰语',
  sv: '瑞典语',
  da: '丹麦语',
  fi: '芬兰语',
  cs: '捷克语',
  ro: '罗马尼亚语',
  hu: '匈牙利语',
  el: '希腊语',
  id: '印尼语',
  vi: '越南语',
  th: '泰语',
  uk: '乌克兰语',
  bg: '保加利亚语',
  et: '爱沙尼亚语',
  lt: '立陶宛语',
  lv: '拉脱维亚语',
  sl: '斯洛文尼亚语',
  sk: '斯洛伐克语',
  hr: '克罗地亚语',
  nb: '挪威语',
  no: '挪威语',
};

function stripThink(text: string): string {
  if (text.includes('</think>')) {
    text = text.split('</think>', 2)[1] ?? '';
  }
  return text.replace(/^<think>/, '').trim();
}

export interface BilibiliTranslateConfig {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  proxy?: string;
}

async function translateBilibili(
  text: string,
  from: string,
  to: string,
  config?: BilibiliTranslateConfig,
): Promise<string> {
  const baseUrl = (config?.baseUrl?.trim() || 'https://index-translate.bilibili.com/v1').replace(/\/+$/, '');
  const model = config?.model?.trim() || 'Index-Translate-35B-A3B';
  const apiKey = config?.apiKey?.trim() || '';
  const proxy = config?.proxy?.trim() || '';

  const tgtName = BILIBILI_LAN_MAP[to.toLowerCase()] ?? to;
  const hasSource = from && from.toLowerCase() !== 'auto';
  const srcName = hasSource ? (BILIBILI_LAN_MAP[from.toLowerCase()] ?? from) : '';

  const prompt = srcName
    ? `请将以下${srcName}文本翻译为${tgtName}，直接输出翻译结果，不要进行任何解释。\n\n${text.trim()}`
    : `请将以下文本翻译为${tgtName}，直接输出翻译结果，不要进行任何解释。\n\n${text.trim()}`;

  const url = `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Index-Translate-Client/1.0',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const payload = {
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.0,
    max_tokens: 2048,
    stream: false,
    chat_template_kwargs: { enable_thinking: false },
  };

  const res = await requestWithTimeout(
    url,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    proxy,
    '哔哩翻译',
  );

  let data: Record<string, unknown>;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new TranslationError('哔哩翻译: unexpected response format');
  }
  const choices = data.choices as Array<{ message?: { content?: string } }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new TranslationError(`哔哩翻译响应格式错误: ${JSON.stringify(data).slice(0, 200)}`);
  }

  const output = stripThink(content);
  if (!output) {
    throw new TranslationError('哔哩翻译结果为空');
  }
  return output;
}

/* -------------------------------------------------------------------------- */
/* 统一入口                                                                    */
/* -------------------------------------------------------------------------- */
export type TranslationSource = 'bilibili' | 'google' | 'google2' | 'microsoft' | 'random';

const SINGLE_SOURCES: Exclude<TranslationSource, 'random'>[] = ['bilibili', 'google', 'google2', 'microsoft'];

export interface TranslationOptions {
  text: string;
  from: string;
  to: string;
  source?: TranslationSource | string;
  bilibiliBaseUrl?: string;
  bilibiliApiKey?: string;
  bilibiliModel?: string;
  /** 全局兜底代理 URL */
  proxy?: string;
  /** 各翻译源独立代理配置（如 bilibili: 'http://...', google: 'http://...'） */
  proxies?: Partial<Record<Exclude<TranslationSource, 'random'>, string>>;
}

export async function translateText(opts: TranslationOptions): Promise<{ output: string; source: string }> {
  const {
    text,
    from,
    to,
    bilibiliBaseUrl,
    bilibiliApiKey,
    bilibiliModel,
    proxy,
    proxies,
  } = opts;
  if (!text.trim()) return { output: '', source: 'none' };

  const runSource = async (
    src: Exclude<TranslationSource, 'random'>,
  ): Promise<{ output: string; source: string }> => {
    const p = proxies?.[src] ?? proxy ?? '';
    if (src === 'bilibili') {
      const output = await translateBilibili(text, from, to, {
        baseUrl: bilibiliBaseUrl,
        apiKey: bilibiliApiKey,
        model: bilibiliModel,
        proxy: p,
      });
      return { output, source: 'bilibili' };
    }
    if (src === 'google') {
      return { output: await translateGoogleGtx(text, from, to, p), source: 'google' };
    }
    if (src === 'google2') {
      return { output: await translateGoogle2(text, from, to, p), source: 'google2' };
    }
    return { output: await translateMicrosoft(text, from, to, p), source: 'microsoft' };
  };

  if (opts.source !== 'random') {
    const src = SINGLE_SOURCES.includes(opts.source as Exclude<TranslationSource, 'random'>)
      ? (opts.source as Exclude<TranslationSource, 'random'>)
      : 'bilibili';
    return runSource(src);
  }

  const shuffled = [...SINGLE_SOURCES].sort(() => Math.random() - 0.5);
  const errors: string[] = [];
  for (const src of shuffled) {
    try {
      return await runSource(src);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new TranslationError(`全部翻译源均失败：${errors.join('；')}`);
}

export const COMMON_LANGUAGES = [
  { value: 'auto', label: '自动检测' },
  { value: 'zh-Hans', label: '简体中文' },
  { value: 'zh-Hant', label: '繁体中文' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' },
  { value: 'fr', label: '法语' },
  { value: 'es', label: '西班牙语' },
  { value: 'pt', label: '葡萄牙语' },
  { value: 'de', label: '德语' },
  { value: 'it', label: '意大利语' },
  { value: 'ru', label: '俄语' },
  { value: 'ar', label: '阿拉伯语' },
  { value: 'tr', label: '土耳其语' },
  { value: 'nl', label: '荷兰语' },
  { value: 'pl', label: '波兰语' },
  { value: 'sv', label: '瑞典语' },
  { value: 'da', label: '丹麦语' },
  { value: 'fi', label: '芬兰语' },
  { value: 'cs', label: '捷克语' },
  { value: 'ro', label: '罗马尼亚语' },
  { value: 'hu', label: '匈牙利语' },
  { value: 'el', label: '希腊语' },
  { value: 'id', label: '印尼语' },
  { value: 'vi', label: '越南语' },
  { value: 'th', label: '泰语' },
  { value: 'uk', label: '乌克兰语' },
  { value: 'bg', label: '保加利亚语' },
  { value: 'et', label: '爱沙尼亚语' },
  { value: 'lt', label: '立陶宛语' },
  { value: 'lv', label: '拉脱维亚语' },
  { value: 'sl', label: '斯洛文尼亚语' },
  { value: 'sk', label: '斯洛伐克语' },
  { value: 'hr', label: '克罗地亚语' },
  { value: 'nb', label: '挪威语' },
  { value: 'no', label: '挪威语' },
];
