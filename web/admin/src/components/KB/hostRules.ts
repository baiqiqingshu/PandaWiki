export const hostRules = {
  required: '请输入阅读站点的域名或 IP',
  pattern: {
    value:
      /^(localhost|([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\])$/i,
    message: '请输入明确的域名、IP 或 localhost，不含协议、端口或通配符',
  },
  validate: (value: string) => {
    try {
      const host = new URL(`http://${value}`).hostname;
      if (host === '0.0.0.0' || host === '[::]') return '不支持通配地址';
      return host === value.toLowerCase() || `请使用 ${host}`;
    } catch {
      return '请输入有效的域名或 IP';
    }
  },
};
