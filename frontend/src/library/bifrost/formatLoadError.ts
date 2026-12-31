/**
 * 把接口错误整理为简短可读的提示：剥掉上游返回的原始 JSON 负载，
 * 避免整段技术细节撑破移动端错误条；没有可用信息时回退到默认文案。
 */
export function formatLoadError(e: unknown, fallback: string): string {
  const raw =
    e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string'
      ? (e as { message: string }).message
      : '';
  const text = raw.trim();
  if (!text) return fallback;
  const httpMatch = text.match(/^Bifrost API 返回 HTTP (\d{3})/);
  if (httpMatch) return `Bifrost 服务暂不可用（HTTP ${httpMatch[1]}），请稍后重试`;
  const jsonAt = Math.min(
    ...[text.indexOf('{'), text.indexOf('[')].filter((i) => i >= 0)
  );
  const brief = (jsonAt > 0 ? text.slice(0, jsonAt) : text).replace(/[\s:：]+$/, '');
  if (!brief || brief.includes('{') || brief.includes('[')) return fallback;
  return brief.length > 80 ? `${brief.slice(0, 80)}…` : brief;
}
