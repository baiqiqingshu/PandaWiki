export function logout() {
  const base = window.__BASENAME__ || '';
  localStorage.removeItem('panda_wiki_token');

  // 跳转登录页后继续清理文件 Cookie，不让网络故障阻塞本地退出。
  void fetch(`${base}/api/v1/file/session`, {
    method: 'DELETE',
    credentials: 'same-origin',
    keepalive: true,
  }).catch(error => console.warn('清理文件会话失败', error));
  window.location.replace(`${base}/login`);
}
