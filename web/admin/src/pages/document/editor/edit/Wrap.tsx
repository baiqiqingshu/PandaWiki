import { uploadFile } from '@/api';
import Emoji from '@/components/Emoji';
import { BUSINESS_VERSION_PERMISSION } from '@/constant/version';
import { putApiV1NodeDetail } from '@/request';
import { V1NodeDetailResp } from '@/request/types';
import { useAppSelector } from '@/store';
import { completeIncompleteLinks } from '@/utils';
import {
  MarkdownEditorRef,
  TocList,
  useTiptap,
  UseTiptapReturn,
} from '@ctzhian/tiptap';
import { message } from '@ctzhian/ui';
import { Box, Button, Stack, TextField, Tooltip } from '@mui/material';
import { IconAShijian2, IconTianjiawendang, IconZiti } from '@panda-wiki/icons';
import IconPageview1 from '@panda-wiki/icons/IconPageview1';
import dayjs from 'dayjs';
import { debounce } from 'lodash-es';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useOutletContext } from 'react-router-dom';
import { WrapContext } from '..';
import DocReferenceModal from './DocReferenceModal';
import FullTextEditor from './FullTextEditor';
import Header from './Header';
import MarkdownSource from './MarkdownSource';
import Toc from './Toc';
import Toolbar from './Toolbar';

interface WrapProps {
  detail: V1NodeDetailResp;
}

type Body = { content: string; type: 'html' | 'md' };

type AceContainer = HTMLElement & {
  env?: {
    editor?: {
      getValue: () => string;
      on: (event: 'change', listener: () => void) => void;
      off: (event: 'change', listener: () => void) => void;
    };
  };
};

const countCharacters = (editor: UseTiptapReturn['editor']) => {
  const storage = editor.storage as typeof editor.storage & {
    characterCount: { characters: () => number };
  };
  return storage.characterCount.characters();
};

const getNodeIdFromDocRefHref = (href: string) => {
  const trimmedHref = href.trim();
  if (!trimmedHref) return null;

  const matchNodePath = (pathname: string) => {
    const basename = window.__BASENAME__?.replace(/\/$/, '') || '';
    const normalizedPathname =
      basename && (pathname === basename || pathname.startsWith(`${basename}/`))
        ? pathname.slice(basename.length) || '/'
        : pathname;
    const nodePathMatch = normalizedPathname.match(
      /^\/(?:node|doc\/editor)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i,
    );
    return nodePathMatch?.[1] || null;
  };

  try {
    return matchNodePath(new URL(trimmedHref, window.location.origin).pathname);
  } catch {
    return null;
  }
};

const Wrap = ({ detail: defaultDetail }: WrapProps) => {
  const { license, kb_id } = useAppSelector(state => state.config);

  const {
    catalogOpen,
    setCatalogOpen,
    nodeDetail,
    setNodeDetail,
    onSave,
    navigateAfterSave,
    dirtyRef,
    saveCurrentDocRef,
  } = useOutletContext<WrapContext>();

  const storageTocOpen = localStorage.getItem('toc-open');

  const markdownEditorRef = useRef<MarkdownEditorRef>(null);
  const sourceContainer = useRef<HTMLDivElement>(null);
  const listeningToAce = useRef(false);
  const previewRef = useRef<UseTiptapReturn['editor'] | null>(null);
  const [sourceHeadings, setSourceHeadings] = useState<TocList>([]);

  const [source, setSource] = useState<string | null>(null);
  const sourceMode = source !== null;
  const saved = useRef<Body>({
    type: defaultDetail.meta?.content_type === 'md' ? 'md' : 'html',
    content: defaultDetail.content ?? '',
  });
  // 只切换视图时沿用原始字节，不把 Tiptap 规范化的输出当作用户修改。
  const draft = useRef(saved.current);
  const richBase = useRef({ html: '', body: saved.current });
  const sourceBase = useRef({ markdown: '', body: saved.current });
  const richTouched = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  const mounted = useRef(false);
  const uploads = useRef(0);
  const detailRef = useRef(defaultDetail);
  useLayoutEffect(() => {
    if (nodeDetail) detailRef.current = nodeDetail;
  }, [nodeDetail]);

  const [title, setTitle] = useState(nodeDetail?.name || defaultDetail.name);
  const [summary, setSummary] = useState(
    nodeDetail?.meta?.summary || defaultDetail.meta?.summary || '',
  );
  const [characterCount, setCharacterCount] = useState(0);
  const [headings, setHeadings] = useState<TocList>([]);
  const [fixedToc, setFixedToc] = useState(!!storageTocOpen);
  const [docReferenceOpen, setDocReferenceOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const pendingMeta = useRef<
    Pick<V1NodeDetailResp, 'name'> & {
      summary?: string;
      emoji?: string;
    }
  >({});

  const syncDirty = useCallback(
    (finishing = false) => {
      const dirty =
        (!finishing && !!saving.current) ||
        uploads.current > 0 ||
        Object.keys(pendingMeta.current).length > 0 ||
        draft.current.type !== saved.current.type ||
        draft.current.content !== saved.current.content;
      dirtyRef.current = dirty;
      setIsEditing(dirty);
      return dirty;
    },
    [dirtyRef],
  );

  const isBusiness = useMemo(() => {
    return BUSINESS_VERSION_PERMISSION.includes(license.edition!);
  }, [license]);

  const updateDetail = useCallback(
    (value: V1NodeDetailResp) => {
      detailRef.current = {
        ...detailRef.current,
        updated_at: dayjs().format('YYYY-MM-DD HH:mm:ss'),
        status: 1,
        ...value,
      };
      setNodeDetail(detailRef.current);
    },
    [setNodeDetail],
  );

  const metaRequest = useRef<Promise<void> | null>(null);
  const saveMeta = useCallback(async () => {
    while (metaRequest.current) await metaRequest.current;
    const fields = pendingMeta.current;
    if (!mounted.current || !Object.keys(fields).length) return;
    metaRequest.current = putApiV1NodeDetail({
      id: defaultDetail.id!,
      kb_id: defaultDetail.kb_id!,
      ...(defaultDetail.nav_id && { nav_id: defaultDetail.nav_id }),
      ...fields,
    })
      .then(() => {
        if (!mounted.current) return;
        if (pendingMeta.current === fields) pendingMeta.current = {};
        syncDirty();
      })
      .catch(error => {
        message.error('文档信息保存失败，请重试');
        throw error;
      })
      .finally(() => {
        metaRequest.current = null;
      });
    await metaRequest.current;
  }, [defaultDetail, syncDirty]);

  const debounceMeta = useMemo(
    () =>
      debounce(() => {
        if (!saving.current) void saveMeta().catch(console.error);
      }, 500),
    [saveMeta],
  );

  const editMeta = (fields: typeof pendingMeta.current) => {
    pendingMeta.current = { ...pendingMeta.current, ...fields };
    syncDirty();
    debounceMeta();
  };

  const handleUpload = async (
    file: File,
    onProgress?: (progress: { progress: number }) => void,
    abortSignal?: AbortSignal,
  ) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('kb_id', defaultDetail.kb_id || kb_id);
    uploads.current++;
    syncDirty();
    try {
      const { key } = await uploadFile(formData, {
        onUploadProgress: ({ progress }) => {
          onProgress?.({ progress: progress / 100 });
        },
        abortSignal,
      });
      return '/static-file/' + key;
    } finally {
      uploads.current--;
      if (mounted.current) syncDirty();
    }
  };

  const handleTocUpdate = (toc: TocList) => {
    setHeadings(toc);
  };

  const handleError = (error: Error) => {
    if (error.message) {
      message.error(error.message);
    }
  };

  const handleUpdate = ({ editor }: { editor: UseTiptapReturn['editor'] }) => {
    if (previewRef.current || !mounted.current) return;
    setCharacterCount(countCharacters(editor));
    const html = editor.getHTML();
    if (!richTouched.current) {
      richBase.current.html = html;
      return;
    }
    draft.current =
      html === richBase.current.html
        ? richBase.current.body
        : { type: 'html', content: html };
    syncDirty();
  };

  const editorRef = useTiptap({
    editable: true,
    contentType:
      defaultDetail.meta?.content_type === 'md' ? 'markdown' : 'html',
    immediatelyRender: true,
    content: defaultDetail.content ?? '',
    baseUrl: window.__BASENAME__ || '',
    exclude: ['invisibleCharacters', 'youtube', 'mention', 'aiWriting'],
    onCreate: ({ editor: tiptapEditor }) => {
      richBase.current.html = tiptapEditor.getHTML();
      setCharacterCount(countCharacters(tiptapEditor));
    },
    onError: handleError,
    onUpload: handleUpload,
    onUpdate: handleUpdate,
    onTocUpdate: handleTocUpdate,
  });

  const exportFile = (value: string, type: string) => {
    if (!value) return;
    const completed = completeIncompleteLinks(value);
    let content = completed;
    let mimeType = `text/${type}`;
    if (type === 'html') {
      mimeType = 'text/html;charset=utf-8';
      const safeTitle = (nodeDetail?.name || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      content = `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8" />\n<title>${safeTitle}</title>\n</head>\n<body>\n${completed}\n</body>\n</html>`;
    } else if (type === 'md') {
      mimeType = 'text/markdown;charset=utf-8';
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${nodeDetail?.name}.${type}`;
    a.click();
    URL.revokeObjectURL(url);
    message.success('导出成功');
  };

  const handleExport = useCallback(
    async (type: string) => {
      if (type === 'html') {
        const value = previewRef.current?.getHTML() ?? editorRef.getHTML();
        exportFile(value, type);
      } else if (type === 'md') {
        if (draft.current.type === 'md') {
          exportFile(draft.current.content, type);
        } else if (editorRef) {
          const value = editorRef.getMarkdown() || '';
          exportFile(value, type);
        }
      }
    },
    [editorRef, nodeDetail?.name],
  );

  const switchMode = () => {
    if (uploads.current || saving.current) {
      message.warning('请等待上传或保存完成后再切换');
      return;
    }
    const body = draft.current;
    try {
      if (!sourceMode) {
        if (
          body.type === 'html' &&
          !window.confirm(
            '生成 Markdown 源码可能丢失图片布局、表格样式等富文本格式。仅查看不会改写文档，是否继续？',
          )
        )
          return;
        const markdown =
          body.type === 'md' ? body.content : editorRef.getMarkdown();
        sourceBase.current = { markdown, body };
        setSource(markdown);
      } else {
        if (body !== sourceBase.current.body) {
          richTouched.current = false;
          editorRef.setContent(body.content, 'markdown');
          richBase.current = { html: editorRef.getHTML(), body };
          setCharacterCount(countCharacters(editorRef.editor));
        }
        setSource(null);
      }
    } catch (error) {
      console.error(error);
      message.error('格式转换失败，已保留当前内容');
    }
  };

  const changeSource = useCallback(
    (value: string) => {
      if (!mounted.current) return;
      const base = sourceBase.current;
      draft.current =
        value.replace(/\r\n?/g, '\n') === base.markdown.replace(/\r\n?/g, '\n')
          ? base.body
          : { type: 'md', content: value };
      setSource(value);
      syncDirty();
    },
    [syncDirty],
  );

  useLayoutEffect(() => {
    if (!sourceMode) return;
    // EditorMarkdown 用 setTimeout 转发 onAceChange。直接订阅已挂载的
    // Ace 实例，同步更新正文和 dirtyRef，避免立即保存、切换或跳转读到旧值。
    const ace = sourceContainer.current?.querySelector<AceContainer>(
      '#project-doc-editor',
    )?.env?.editor;
    if (!ace) return;
    const onChange = () => changeSource(ace.getValue());
    listeningToAce.current = true;
    ace.on('change', onChange);
    return () => {
      ace.off('change', onChange);
      listeningToAce.current = false;
    };
  }, [sourceMode, changeSource]);

  const saveDocument = useCallback(async () => {
    if (uploads.current) {
      message.warning('文件正在上传，请等待上传完成后再保存');
      throw new Error('文件正在上传');
    }
    if (saving.current) return saving.current;
    const body = draft.current;
    if (body.type !== saved.current.type) {
      const warning =
        body.type === 'html'
          ? '所见即所得编辑将把 Markdown 原文转换为 HTML，以保留图片和表格等富文本样式。原始 Markdown 语法可能丢失，确认保存？'
          : '将转换为 Markdown 保存，图片布局、表格样式等富文本格式可能丢失，确认保存？';
      if (!window.confirm(warning)) throw new Error('已取消格式转换');
    }
    debounceMeta.cancel();
    saving.current = (async () => {
      await saveMeta();
      if (!mounted.current) throw new Error('文档已关闭');
      if (Object.keys(pendingMeta.current).length || uploads.current) {
        message.warning('文档仍在编辑或上传中，请稍后再次保存');
        throw new Error('存在未保存的修改');
      }
      if (
        body.type !== saved.current.type ||
        body.content !== saved.current.content
      ) {
        await onSave(body.content, body.type);
        if (!mounted.current) throw new Error('文档已关闭');
        saved.current = body;
        updateDetail({
          content: body.content,
          meta: { ...detailRef.current.meta, content_type: body.type },
        });
      }
      if (syncDirty(true)) {
        message.warning('保存期间有新的修改，请再次保存');
        throw new Error('存在未保存的修改');
      }
    })().finally(() => {
      saving.current = null;
      if (mounted.current) syncDirty();
    });
    return saving.current;
  }, [debounceMeta, onSave, saveMeta, syncDirty, updateDetail]);

  const handleGlobalKeydown = useCallback(
    (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        void saveDocument().catch(console.error);
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'b') {
        event.preventDefault();
        setCatalogOpen(!catalogOpen);
      }
    },
    [saveDocument, catalogOpen, setCatalogOpen],
  );

  const renderEditorTitleEmojiSummary = () => {
    return (
      <>
        <Stack
          direction={'row'}
          alignItems={'center'}
          gap={1}
          sx={{ mb: 2, position: 'relative' }}
        >
          <Emoji
            type={2}
            sx={{ flexShrink: 0, width: 36, height: 36 }}
            iconSx={{ fontSize: 28 }}
            value={nodeDetail?.meta?.emoji}
            onChange={value => {
              updateDetail({ meta: { ...nodeDetail?.meta, emoji: value } });
              editMeta({ emoji: value });
            }}
          />
          <TextField
            sx={{ flex: 1 }}
            value={title}
            slotProps={{
              input: {
                sx: {
                  fontSize: 28,
                  fontWeight: 'bold',
                  bgcolor: 'background.default',
                  '& input': {
                    p: 0,
                    lineHeight: '36px',
                    height: '36px',
                  },
                  '& fieldset': {
                    border: 'none !important',
                  },
                },
              },
            }}
            onChange={e => {
              setTitle(e.target.value);
              updateDetail({
                name: e.target.value,
              });
              editMeta({ name: e.target.value });
            }}
          />
        </Stack>
        <Stack direction={'row'} alignItems={'center'} gap={2} sx={{ mb: 4 }}>
          {nodeDetail?.editor_account && (
            <Tooltip
              arrow
              title={
                nodeDetail?.creator_account || nodeDetail?.publisher_account ? (
                  <Stack>
                    {nodeDetail?.creator_account && (
                      <Box>创建：{nodeDetail?.creator_account}</Box>
                    )}
                    {nodeDetail?.publisher_account && (
                      <Box>上次发布：{nodeDetail?.publisher_account}</Box>
                    )}
                  </Stack>
                ) : null
              }
            >
              <Stack
                direction={'row'}
                alignItems={'center'}
                gap={0.5}
                sx={{
                  cursor: 'pointer',
                  fontSize: 12,
                  color: 'text.tertiary',
                }}
              >
                <IconTianjiawendang sx={{ fontSize: 9 }} />
                {nodeDetail?.editor_account} 编辑
              </Stack>
            </Tooltip>
          )}
          <Tooltip arrow title={isBusiness ? '查看历史版本' : ''}>
            <Stack
              direction={'row'}
              alignItems={'center'}
              gap={0.5}
              sx={{
                fontSize: 12,
                color: 'text.tertiary',
                cursor: isBusiness ? 'pointer' : 'text',
                ':hover': {
                  color: isBusiness ? 'primary.main' : 'text.tertiary',
                },
              }}
              onClick={() => {
                if (isBusiness) {
                  void navigateAfterSave(
                    `/doc/editor/history/${defaultDetail.id}`,
                  );
                }
              }}
            >
              <IconAShijian2 sx={{ fontSize: 12 }} />
              {dayjs(defaultDetail.created_at).format(
                'YYYY-MM-DD HH:mm:ss',
              )}{' '}
              创建
            </Stack>
          </Tooltip>
          <Stack
            direction={'row'}
            alignItems={'center'}
            gap={0.5}
            sx={{ fontSize: 12, color: 'text.tertiary' }}
          >
            <IconZiti sx={{ fontSize: 12 }} />
            {sourceMode ? source.length : characterCount} 字
          </Stack>
          <Stack
            direction={'row'}
            alignItems={'center'}
            gap={0.5}
            sx={{ fontSize: 12, color: 'text.tertiary' }}
          >
            <IconPageview1 sx={{ fontSize: 12 }} />
            浏览量 {nodeDetail?.pv}
          </Stack>
        </Stack>
        <Box
          sx={{
            mb: 6,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: '10px',
            bgcolor: 'background.paper2',
            p: 2,
            position: 'relative',
            '.MuiInputBase-root': {
              p: 0,
            },
          }}
        >
          <TextField
            value={summary}
            multiline
            fullWidth
            placeholder='暂无摘要，可在此处输入摘要'
            slotProps={{
              input: {
                sx: {
                  bgcolor: 'background.paper2',
                  fontSize: 14,
                  lineHeight: '28px',
                  letterSpacing: '1px',
                  fontWeight: 'normal',
                  color: 'text.secondary',
                  '& fieldset': {
                    border: 'none !important',
                  },
                },
              },
            }}
            onChange={e => {
              setSummary(e.target.value);
              updateDetail({
                meta: { ...nodeDetail?.meta, summary: e.target.value },
              });
              editMeta({ summary: e.target.value });
            }}
          />
        </Box>
      </>
    );
  };

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      debounceMeta.cancel();
    };
  }, [debounceMeta]);

  useLayoutEffect(() => {
    saveCurrentDocRef.current = saveDocument;
    return () => {
      saveCurrentDocRef.current = null;
    };
  }, [saveCurrentDocRef, saveDocument]);

  useEffect(() => {
    document.addEventListener('keydown', handleGlobalKeydown);
    return () => {
      document.removeEventListener('keydown', handleGlobalKeydown);
    };
  }, [handleGlobalKeydown]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      // 隐藏标签页时不能代替用户确认格式转换。
      if (
        document.hidden &&
        dirtyRef.current &&
        !uploads.current &&
        draft.current.type === saved.current.type
      ) {
        void saveDocument().catch(console.error);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [dirtyRef, saveDocument]);

  // 拦截编辑器中文档引用链接的点击，将 /node/{id} 重定向到 /doc/editor/{id}
  useEffect(() => {
    const handleDocRefClick = (e: MouseEvent) => {
      if (e.button !== 0) return;

      const target =
        e.target instanceof Element
          ? e.target
          : e.target instanceof Node
            ? e.target.parentElement
            : null;
      if (!target) return;

      const editorContainer = target.closest('.tiptap.ProseMirror');
      if (!editorContainer) return;

      const anchor = target.closest('a');
      if (!anchor) return;

      const href = anchor.getAttribute('href');
      if (!href) return;

      // 匹配 /node/{uuid} 格式的路径
      const nodeId = getNodeIdFromDocRefHref(href);
      if (nodeId) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        void navigateAfterSave(`/doc/editor/${nodeId}`);
      }
    };

    window.addEventListener('click', handleDocRefClick, true);
    document.addEventListener('click', handleDocRefClick, true);
    return () => {
      window.removeEventListener('click', handleDocRefClick, true);
      document.removeEventListener('click', handleDocRefClick, true);
    };
  }, [navigateAfterSave]);

  const markRichInteraction = () => {
    richTouched.current = true;
  };

  return (
    <>
      <Box
        sx={{
          position: 'fixed',
          top: 0,
          left: catalogOpen ? 292 : 0,
          right: 0,
          zIndex: 10,
          bgcolor: 'background.default',
          transition: 'left 0.3s ease-in-out',
        }}
      >
        <Header
          edit={isEditing}
          detail={nodeDetail!}
          updateDetail={updateDetail}
          handleSave={saveDocument}
          handleExport={handleExport}
        />
        <Stack direction='row' alignItems='center' sx={{ height: 46, px: 1 }}>
          <Button
            variant='contained'
            onClick={switchMode}
            sx={{ flexShrink: 0 }}
          >
            {sourceMode ? '返回所见即所得' : 'Markdown 源码'}
          </Button>
          {sourceMode ? (
            <Box sx={{ ml: 2, color: 'text.secondary', fontSize: 13 }}>
              修改源码后将以 Markdown 格式保存
            </Box>
          ) : (
            <Toolbar
              editorRef={editorRef}
              onInteraction={markRichInteraction}
              handleDocReference={() => setDocReferenceOpen(true)}
            />
          )}
        </Stack>
      </Box>
      <Box
        sx={{ ...(fixedToc && { display: 'flex' }) }}
        onKeyDown={event => {
          if ((event.ctrlKey || event.metaKey) && event.key === 's') {
            return;
          }
          if (
            sourceMode &&
            (event.ctrlKey || event.metaKey) &&
            event.key === 'b'
          ) {
            return;
          }
          event.stopPropagation();
        }}
      >
        {sourceMode ? (
          <Box
            ref={sourceContainer}
            sx={{
              mt: '102px',
              px: 10,
              pt: 4,
              pb: 3,
              flex: 1,
            }}
          >
            <Box>{renderEditorTitleEmojiSummary()}</Box>
            <MarkdownSource
              editorRef={markdownEditorRef}
              previewRef={previewRef}
              value={source}
              onUpload={handleUpload}
              onChange={value => {
                if (!listeningToAce.current) changeSource(value);
              }}
              onTocUpdate={setSourceHeadings}
            />
          </Box>
        ) : (
          <FullTextEditor
            editor={editorRef.editor}
            onInteraction={markRichInteraction}
            fixed={fixedToc}
            header={renderEditorTitleEmojiSummary()}
          />
        )}
      </Box>
      <Toc
        headings={sourceMode ? sourceHeadings : headings}
        fixed={fixedToc}
        isMarkdown={sourceMode}
        setFixed={setFixedToc}
        scrollToHeading={
          sourceMode
            ? headingText =>
                markdownEditorRef.current?.scrollToHeading(headingText)
            : undefined
        }
      />
      <DocReferenceModal
        open={docReferenceOpen}
        onClose={() => setDocReferenceOpen(false)}
        onInsert={(nodeId, title, headingText) => {
          if (editorRef.editor) {
            const hash = headingText
              ? `#${encodeURIComponent(headingText)}`
              : '';
            const headingAttr = headingText
              ? ` data-doc-heading="${headingText.replace(/"/g, '&quot;')}"`
              : '';
            editorRef.editor
              .chain()
              .focus()
              .insertContent(
                `<a href="/node/${nodeId}${hash}" data-doc-ref="true"${headingAttr} target="_self" title="${title}">${title}</a>`,
              )
              .run();
          }
          setDocReferenceOpen(false);
        }}
      />
    </>
  );
};

export default Wrap;
