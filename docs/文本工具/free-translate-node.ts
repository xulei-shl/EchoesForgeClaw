/**
 * 免费翻译引擎核心实现（Node.js / TypeScript，零第三方依赖）
 *
 * 摘录并简化自 ext/subcast-core/src/translate.rs 与 translate_bilibili.rs
 * 已去掉冷却、批处理拆分、自动降级等周边逻辑，只保留三个引擎的调用核心。
 *
 * 实测（2026-12-20，直连可用）：google-gtx ✅ / google2 ✅ / microsoft ✅
 * 运行环境：Node >= 18（内置 fetch 与 AbortSignal.timeout）；TS 用 ts-node 或先编译。
 *
 * 注意：这些是各厂商面向客户端/网页的免费非官方端点，无 SLA 保证，
 *       随时可能限流或变更；请勿用于高并发/商用关键路径。
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) SubCast/0.1";

/** 从 translate.rs 的 GOOGLE2_KEY_ENC ^ "sip-wt-lib-v1" 解出的明文，实测可用 */
const GOOGLE2_KEY = "AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520";

const ENDPOINTS = {
  googleGtx: "https://translate.googleapis.com/translate_a/single",
  google2: "https://translate-pa.googleapis.com/v1/translateHtml",
  microsoft: "https://edge.microsoft.com/translate/translatetext",
} as const;

export type Engine = "google" | "google2" | "microsoft";

export interface TranslateResult {
  text: string;
  detectedLang: string;
}

/** 首次冷连接可能偏慢（实测有过 6s），给足 12s，避免误判失败 */
function signal(ms = 12000): AbortSignal {
  return AbortSignal.timeout(ms);
}

/** Edge 翻译接口用 zh-Hans / zh-Hant，需要单独映射 */
function mapMicrosoftLang(tl: string): string {
  const t = tl.trim();
  if (t === "zh-CN" || t === "zh" || t === "zh-Hans") return "zh-Hans";
  if (t === "zh-TW" || t === "zh-Hant") return "zh-Hant";
  return t;
}

/* -------------------------------------------------------------------------- */
/* 1. Google 直连（client=gtx）—— 单条                                       */
/*    对应 Rust: google_direct() / parse_google_gtx()                          */
/* -------------------------------------------------------------------------- */
export async function googleGtx(text: string, tl = "zh-CN"): Promise<TranslateResult> {
  const url = new URL(ENDPOINTS.googleGtx);
  url.search = new URLSearchParams({ client: "gtx", sl: "auto", dt: "t", tl }).toString();

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ q: text }),
    signal: signal(),
  });
  if (!res.ok) throw new Error(`google-gtx HTTP ${res.status}`);

  const data: any[] = await res.json();
  // 返回形如 [[["译文片段1","原文1",...],["译文片段2",...]], null, "en", ...]
  const translated = (data[0] ?? []).map((seg) => seg[0] ?? "").join("");
  const detectedLang: string = data[2] ?? "";
  if (!translated) throw new Error("google-gtx 空译文");
  return { text: translated, detectedLang };
}

/* -------------------------------------------------------------------------- */
/* 2. Google2（translateHtml + 内嵌 key）—— 原生批量                         */
/*    对应 Rust: google2_batch()                                               */
/* -------------------------------------------------------------------------- */
export async function google2(texts: string[], tl = "zh-CN"): Promise<TranslateResult[]> {
  // protobuf 风格数组：[[[文本...], 源语言, 目标语言], "wt_lib"]
  const body = [[texts, "auto", tl], "wt_lib"];

  const res = await fetch(ENDPOINTS.google2, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/json+protobuf",
      "X-Goog-API-Key": GOOGLE2_KEY,
    },
    body: JSON.stringify(body),
    signal: signal(),
  });
  if (!res.ok) throw new Error(`google2 HTTP ${res.status}`);

  const data: any[] = await res.json();
  const translated = data[0] as string[];
  const langs = data[1] as string[] | undefined;
  if (!Array.isArray(translated) || translated.length !== texts.length) {
    throw new Error("google2 译文数量不匹配");
  }
  return translated.map((t, i) => ({
    text: t.trim(),
    detectedLang: langs?.[i] ?? "",
  }));
}

/* -------------------------------------------------------------------------- */
/* 3. Microsoft Edge（edge.microsoft.com）—— 原生批量                        */
/*    对应 Rust: microsoft_batch() / map_microsoft_lang()                      */
/* -------------------------------------------------------------------------- */
export async function microsoftEdge(
  texts: string[],
  tl = "zh-CN",
): Promise<TranslateResult[]> {
  const url = new URL(ENDPOINTS.microsoft);
  url.search = new URLSearchParams({
    from: "",
    to: mapMicrosoftLang(tl),
    isEnterpriseClient: "false",
  }).toString();

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(texts), // body 直接是字符串数组
    signal: signal(),
  });
  if (!res.ok) throw new Error(`microsoft HTTP ${res.status}`);

  const arr: any[] = await res.json();
  if (!Array.isArray(arr) || arr.length !== texts.length) {
    throw new Error("microsoft 译文数量不匹配");
  }
  return arr.map((item) => ({
    text: (item.translations ?? [])
      .map((t: any) => t.text ?? "")
      .join(" ")
      .trim(),
    detectedLang: item.detectedLanguage?.language ?? "",
  }));
}

/* -------------------------------------------------------------------------- */
/* 统一入口                                                                    */
/* -------------------------------------------------------------------------- */

/** 单条翻译。gtx 只支持单条，故 google 直接走 gtx；另两个批量接口退化为单元素。 */
export async function translateOne(
  text: string,
  engine: Engine = "google",
  tl = "zh-CN",
): Promise<TranslateResult> {
  switch (engine) {
    case "google":
      return googleGtx(text, tl);
    case "google2":
      return (await google2([text], tl))[0];
    case "microsoft":
      return (await microsoftEdge([text], tl))[0];
  }
}

/** 批量翻译。google2 / microsoft 为原生批量；gtx 用并发单条模拟。 */
export async function translateBatch(
  texts: string[],
  engine: Engine = "google",
  tl = "zh-CN",
): Promise<TranslateResult[]> {
  switch (engine) {
    case "google":
      return Promise.all(texts.map((t) => googleGtx(t, tl)));
    case "google2":
      return google2(texts, tl);
    case "microsoft":
      return microsoftEdge(texts, tl);
  }
}

/* -------------------------------------------------------------------------- */
/* 调用示例                                                                    */
/* -------------------------------------------------------------------------- */
// const r = await translateOne("Hello world", "google");
// console.log(r.text, r.detectedLang);
//
// const rows = await translateBatch(["Hello", "Good morning"], "microsoft");
// console.log(rows.map((x) => x.text));
