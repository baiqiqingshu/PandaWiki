'use client';

import { useBasePath } from '@/hooks';
import { useStore } from '@/provider';
import { postShareV1ChatSearch } from '@/request/ShareChatSearch';
import type { DomainNodeContentChunkSSE } from '@/request/types';
import { getImagePath } from '@/utils/getImagePath';
import { encodeHit, parseHit, type SearchHit } from '@/utils/searchHit';
import { solveCaptcha } from '@/utils/solveCaptcha';
import { message } from '@ctzhian/ui';
import {
  Box,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

type Result = DomainNodeContentChunkSSE & { hits?: SearchHit[] };
type Row = { result: Result; hit?: SearchHit };

function rowsFor(result: Result): Row[] {
  const hits = result.hits?.filter(hit => parseHit(encodeHit(hit)));
  return hits?.length
    ? hits.map(hit => ({ result, hit }))
    : [{ result, hit: undefined }];
}

function highlight(text: string, term: string) {
  if (!term) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text
    .split(new RegExp(`(${escaped})`, 'giu'))
    .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

interface Props {
  inputRef: RefObject<HTMLInputElement | null>;
  placeholder: string;
  initialValue?: string;
}

export default function SearchDocContent({
  inputRef,
  placeholder,
  initialValue = '',
}: Props) {
  const { kbDetail } = useStore();
  const basePath = useBasePath();
  const [input, setInput] = useState(initialValue);
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const search = useCallback(
    async (value: string) => {
      if (!value.trim()) return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const { signal } = controller;
      setLoading(true);
      setRows([]);
      setTerm('');
      try {
        const token = await solveCaptcha(`${basePath}/share/v1/captcha/`);
        if (signal.aborted) return;
        const response = await postShareV1ChatSearch(
          { message: value, captcha_token: token },
          { signal, isAlert: false },
        );
        if (signal.aborted) return;
        setRows((response.node_result || []).flatMap(rowsFor));
        setTerm(value.trim().replace(/\s+/gu, ' '));
      } catch {
        if (!signal.aborted) message.error('搜索失败，请重试');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [basePath],
  );

  useEffect(() => {
    if (initialValue) void search(initialValue);
    return () => pending.current?.abort();
  }, [initialValue, search]);

  return (
    <Stack gap={2} sx={{ minHeight: 0 }}>
      <Stack
        direction='row'
        alignItems='center'
        justifyContent='center'
        gap={1}
      >
        <Box
          component='img'
          src={getImagePath(
            kbDetail?.settings?.icon || '/favicon.png',
            basePath,
          )}
          alt=''
          sx={{ width: 40, height: 40, objectFit: 'contain' }}
        />
        <Typography variant='h6'>
          {kbDetail?.settings?.title || '内网手册'}
        </Typography>
      </Stack>
      <Stack
        component='form'
        direction='row'
        gap={1}
        onSubmit={e => {
          e.preventDefault();
          if (!loading) void search(input);
        }}
      >
        <TextField
          ref={inputRef}
          fullWidth
          size='small'
          autoFocus
          placeholder={placeholder}
          value={input}
          onChange={e => setInput(e.target.value)}
        />
        <Button
          type='submit'
          variant='contained'
          disabled={loading || !input.trim()}
        >
          {loading ? <CircularProgress size={18} /> : '搜索'}
        </Button>
      </Stack>
      {term && (
        <Typography role='status' variant='body2' color='text.secondary'>
          {rows.length ? `共找到 ${rows.length} 个结果` : '暂无相关结果'}
        </Typography>
      )}
      <Box sx={{ overflowY: 'auto', minHeight: 0 }}>
        {rows.map(({ result, hit }, i) => (
          <Box
            component='a'
            key={`${result.node_id}-${i}`}
            href={`${basePath}/node/${result.node_id}${hit ? `?hit=${encodeHit(hit)}` : ''}`}
            target='_blank'
            rel='noopener noreferrer'
            sx={{
              display: 'block',
              p: 1.5,
              color: 'text.primary',
              textDecoration: 'none',
              overflowWrap: 'anywhere',
              borderTop: 1,
              borderColor: 'divider',
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <Typography variant='caption' color='text.secondary'>
              {result.node_path_names?.join(' > ')}
            </Typography>
            <Typography fontWeight={600}>
              {result.emoji} {highlight(result.name || '', term)}
            </Typography>
            <Typography variant='body2' color='text.secondary'>
              {highlight(
                hit?.snippet ||
                  result.summary?.replace(/<\/?mark>/gi, '') ||
                  '暂无摘要',
                term,
              )}
            </Typography>
          </Box>
        ))}
      </Box>
    </Stack>
  );
}
