import type { DomainKnowledgeBaseDetail } from '@/request/types';

const isLoopback = (host: string) =>
  /^(localhost\.?|127\..*|\[::1\])$/i.test(host);

export const getWikiUrl = (
  access: DomainKnowledgeBaseDetail['access_settings'],
) => {
  if (!access) return '';
  const normalize = (value: string) => {
    if (!/^https?:\/\//i.test(value) || /[?#\\]/.test(value)) return '';
    try {
      const url = new URL(value);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.hostname.includes('*') ||
        ['0.0.0.0', '[::]'].includes(url.hostname) ||
        (isLoopback(url.hostname) && !isLoopback(window.location.hostname))
      )
        return '';
      return url.href.replace(/\/+$/, '');
    } catch {
      return '';
    }
  };

  // 反代的外部端口不能从管理端地址或内部监听端口推断。
  if (access.base_url?.trim()) return normalize(access.base_url.trim());
  for (const [protocol, ports, standard] of [
    ['https', access.ssl_ports, 443],
    ['http', access.ports, 80],
  ] as const) {
    const port = ports?.includes(standard)
      ? standard
      : ports?.find(p => Number.isInteger(p) && p > 0 && p <= 65535);
    if (!port) continue;
    for (const host of access.hosts || []) {
      if (!host || /[*/?#@\\]/.test(host)) continue;
      const url = normalize(`${protocol}://${host}:${port}`);
      if (url) return url;
    }
  }
  return '';
};
