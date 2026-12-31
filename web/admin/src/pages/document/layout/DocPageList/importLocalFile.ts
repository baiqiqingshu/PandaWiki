import { postApiV1Node } from '@/request/Node';
import { escape } from 'lodash-es';

export const localFileAccept = '.md,.markdown,.html,.htm,.txt';

// 在惰性模板中解析，只保留正文格式，不导入脚本、事件和嵌入页面。
function cleanHtml(source: string) {
  const template = document.createElement('template');
  template.innerHTML = source;
  const body = template.content;
  body
    .querySelectorAll('script,style,title,iframe,object,svg,math,template')
    .forEach(node => node.remove());
  const allowed =
    'p,div,span,br,hr,h1,h2,h3,h4,h5,h6,strong,b,em,i,u,s,del,mark,sub,sup,blockquote,pre,code,ul,ol,li,table,thead,tbody,tfoot,tr,th,td,a,img';
  body.querySelectorAll('*').forEach(node => {
    if (!node.matches(allowed)) {
      node.replaceWith(...Array.from(node.childNodes));
      return;
    }
    for (const attr of node.getAttributeNames()) {
      if (attr === 'title' || attr === 'alt') continue;
      const url = node.getAttribute(attr)?.trim() || '';
      if (
        node.matches('a') &&
        attr === 'href' &&
        /^(https?:|mailto:|#|\/)/i.test(url)
      ) {
        continue;
      }
      if (node.matches('img') && attr === 'src' && /^(https?:|\/)/i.test(url)) {
        continue;
      }
      node.removeAttribute(attr);
    }
  });
  return template.innerHTML;
}

export async function importLocalFile(
  file: File,
  kb_id: string,
  nav_id: string,
  parent_id?: string,
) {
  const ext = file.name.match(/\.[^.]+$/)?.[0].toLowerCase();
  if (!ext || !localFileAccept.split(',').includes(ext)) {
    throw new Error('仅支持 Markdown、HTML 和 TXT 文件');
  }
  const markdown = ext === '.md' || ext === '.markdown';
  const source = await file.text();
  let content = source;
  if (ext === '.txt') {
    content = `<p>${escape(source).replace(/\r\n?|\n/g, '<br>')}</p>`;
  } else if (!markdown) {
    content = cleanHtml(source);
  }

  return postApiV1Node({
    kb_id,
    nav_id,
    parent_id,
    type: 2,
    name: file.name.slice(0, -ext.length).trim() || file.name,
    content_type: markdown ? 'md' : 'html',
    content,
  });
}
