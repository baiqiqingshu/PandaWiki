import { blockChecksum } from '@/utils/blockChecksum';
import type { SearchHit } from '@/utils/searchHit';

const selector = 'p,h1,h2,h3,h4,h5,h6,li,pre,td,th,blockquote,summary';

export function locateHits(
  title: HTMLElement,
  body: HTMLElement,
  hit: SearchHit,
  releaseId?: string,
) {
  const leaves = Array.from(
    body.querySelectorAll<HTMLElement>(selector),
  ).filter(el => !el.querySelector(selector));
  const blocks = [title, ...leaves].map((element, i) => ({
    element,
    block: i - 1,
    text: (element.textContent || '').replace(/\s+/gu, ' ').trim(),
  }));
  let target = blocks[hit.block + 1];
  // 同版本可区分完全相同的两段；跨版本只接受同类中唯一的完整块。
  if (
    (releaseId && releaseId !== hit.release_id) ||
    !target ||
    blockChecksum(target.text) !== hit.checksum
  ) {
    const candidates = blocks.filter(
      ({ block, text }) =>
        (block === -1) === (hit.block === -1) &&
        blockChecksum(text) === hit.checksum,
    );
    if (candidates.length !== 1) return;
    target = candidates[0];
  }
  const points = Array.from(target.text);
  if (hit.end > points.length) return;
  const term = points.slice(hit.start, hit.end).join('');
  // 仅从当前可读正文恢复搜索词，不依赖缓存、旧摘要或地址中的明文。
  const pattern = new RegExp(
    term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    'giu',
  );
  const matches: { element: HTMLElement; hit: SearchHit }[] = [];
  let index = -1;
  for (const { block, element, text } of blocks) {
    let checksum = '';
    let offset = 0;
    let start = 0;
    for (const match of text.matchAll(pattern)) {
      start += Array.from(text.slice(offset, match.index)).length;
      const end = start + hit.end - hit.start;
      offset = match.index;
      checksum ||= blockChecksum(text);
      if (element === target.element && start === hit.start)
        index = matches.length;
      matches.push({
        element,
        hit: {
          block,
          start,
          end,
          checksum,
          release_id: releaseId || hit.release_id,
        },
      });
    }
  }
  if (index >= 0) return { matches, index };
}

// DOM Range 使用文本节点内的 UTF-16 偏移，后端使用规范化后的码点。
export function hitRange(element: HTMLElement, hit: SearchHit) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let count = 0;
  let space = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let offset = 0;
    for (const char of node.textContent || '') {
      const blank = /\s/u.test(char);
      if (!blank || (count > 0 && !space)) {
        if (count === hit.start) range.setStart(node, offset);
        if (++count === hit.end) {
          range.setEnd(node, offset + char.length);
          return range;
        }
      }
      space = blank;
      offset += char.length;
    }
  }
}
