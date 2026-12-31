'use client';

import { copyText } from '@/utils';
import { encodeHit, parseHit } from '@/utils/searchHit';
import { Button, Paper } from '@mui/material';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { hitRange, locateHits } from './hitRange';

type Position = NonNullable<ReturnType<typeof locateHits>>;
const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

function reveal(element: HTMLElement, range: Range) {
  for (let el: HTMLElement | null = element; el; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement) el.open = true;
    if (el.matches('[data-type="details"]:not(.is-open)')) {
      el.querySelector<HTMLButtonElement>(':scope > button')?.click();
    }
  }
  const selection = window.getSelection();
  if (typeof Highlight !== 'undefined' && CSS.highlights) {
    CSS.highlights.set('manual-hit', new Highlight(range));
  } else {
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  const container = document.getElementById('scroll-container');
  const center = () => {
    if (!range.getClientRects().length) return;
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const rect = range.getClientRects()[0];
    const viewport = container?.getBoundingClientRect();
    const middle = (viewport?.top ?? 0) + (viewport?.height ?? innerHeight) / 2;
    (container ?? window).scrollBy({
      top: rect.top + rect.height / 2 - middle,
    });
    // 超宽表格、代码块也需要在横向滚动容器内定位。
    for (
      let el: HTMLElement | null = element;
      el && el !== container;
      el = el.parentElement
    ) {
      if (
        el.scrollWidth <= el.clientWidth ||
        !/auto|scroll/.test(getComputedStyle(el).overflowX)
      )
        continue;
      const bounds = el.getBoundingClientRect();
      const first = range.getClientRects()[0];
      if (first.left < bounds.left || first.right > bounds.right) {
        el.scrollLeft += first.left - bounds.left - bounds.width / 2;
      }
    }
  };
  const observer = new ResizeObserver(center);
  const stop = () => {
    observer.disconnect();
    events.forEach(event => window.removeEventListener(event, stop, true));
  };
  events.forEach(event => window.addEventListener(event, stop, true));
  observer.observe(document.getElementById('doc-content') || element);
  observer.observe(element);
  center();
  return () => {
    stop();
    CSS.highlights?.delete('manual-hit');
    if (selection?.rangeCount && selection.getRangeAt(0) === range) {
      selection.removeAllRanges();
    }
  };
}

export default function SearchPosition({ releaseId }: { releaseId?: string }) {
  const raw = useSearchParams().get('hit');
  const [position, setPosition] = useState<Position | null>();
  const navigation = useRef<Position | null>(null);
  const active = position?.matches[position.index];

  useEffect(() => {
    const next = navigation.current;
    navigation.current = null;
    if (next) {
      const entry = next.matches[next.index];
      if (
        entry.element.isConnected &&
        encodeHit(entry.hit) === raw &&
        (!releaseId || entry.hit.release_id === releaseId)
      ) {
        setPosition(next);
        return;
      }
    }
    setPosition(undefined);
    if (raw === null) return;
    const hit = parseHit(raw);
    let timer: number;
    let attempts = 0;
    const cancel = () => {
      clearTimeout(timer);
      events.forEach(event => window.removeEventListener(event, cancel, true));
    };
    const resolve = () => {
      const title = document.getElementById('manual-title');
      const body = document.querySelector<HTMLElement>(
        '#doc-content .editor-container .ProseMirror',
      );
      const found =
        hit && title && body && locateHits(title, body, hit, releaseId);
      if (found) {
        cancel();
        setPosition(found);
      } else if (hit && ++attempts < 6) {
        timer = window.setTimeout(resolve, attempts * 100);
      } else {
        cancel();
        setPosition(null);
        window.dispatchEvent(new Event('manual-hit-missing'));
      }
    };
    // 等待父组件在 requestAnimationFrame 内完成 Tiptap setContent。
    timer = window.setTimeout(resolve, 80);
    events.forEach(event => window.addEventListener(event, cancel, true));
    return cancel;
  }, [raw, releaseId]);

  useEffect(() => {
    if (!active) return;
    const range = hitRange(active.element, active.hit);
    if (range) return reveal(active.element, range);
  }, [active]);

  if (position === undefined) return null;
  const move = (delta: number) => {
    if (!position) return;
    const index = position.index + delta;
    navigation.current = { ...position, index };
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.set('hit', encodeHit(position.matches[index].hit));
    window.history.replaceState(null, '', url);
  };
  return (
    <Paper
      elevation={5}
      role='status'
      sx={{
        position: 'fixed',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        whiteSpace: 'nowrap',
        fontSize: 13,
        p: 0.5,
        '& button': { minWidth: 0 },
      }}
    >
      {position && active ? (
        <>
          <style>{`
            ::highlight(manual-hit) {
              background-color: #ffdb63;
              color: #231b00;
            }
          `}</style>
          <Button
            size='small'
            disabled={!position.index}
            onClick={() => move(-1)}
          >
            上一处
          </Button>
          {position.index + 1}/{position.matches.length}
          <Button
            size='small'
            disabled={position.index === position.matches.length - 1}
            onClick={() => move(1)}
          >
            下一处
          </Button>
          <Button
            size='small'
            onClick={() =>
              copyText(
                `${location.origin}${location.pathname}?hit=${encodeHit(active.hit)}`,
              )
            }
          >
            复制定位链接
          </Button>
        </>
      ) : (
        '内容已更新或定位链接失效'
      )}
      <Button
        size='small'
        onClick={() => {
          setPosition(undefined);
          const url = new URL(location.href);
          url.searchParams.delete('hit');
          window.history.replaceState(null, '', url);
        }}
      >
        关闭
      </Button>
    </Paper>
  );
}
