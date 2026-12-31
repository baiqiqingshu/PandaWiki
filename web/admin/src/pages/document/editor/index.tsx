import { ITreeItem } from '@/api';
import { getApiV1AppDetail } from '@/request';
import { getApiV1KnowledgeBaseList } from '@/request/KnowledgeBase';
import { getApiV1NodeListGroupNav, putApiV1NodeDetail } from '@/request/Node';
import {
  GithubComChaitinPandaWikiApiNodeV1NodeListGroupNavResp,
  V1NodeDetailResp,
} from '@/request/types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  setKbDetail,
  setKbId,
  setKbList,
  setNavId,
} from '@/store/slices/config';
import { convertToTree } from '@/utils/drag';
import { message } from '@ctzhian/ui';
import { Box, Button, Drawer, Stack, useMediaQuery } from '@mui/material';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Catalog from './Catalog';

export interface WrapContext {
  catalogOpen: boolean;
  setCatalogOpen: (open: boolean) => void;
  nodeDetail: V1NodeDetailResp | null;
  setNodeDetail: (detail: V1NodeDetailResp) => void;
  onSave: (content: string, contentType?: 'html' | 'md') => Promise<void>;
  navigateAfterSave: (path: string, targetNavId?: string) => Promise<void>;
  dirtyRef: React.MutableRefObject<boolean>;
  docWidth: string;
  catalogData: ITreeItem[];
  groups: GithubComChaitinPandaWikiApiNodeV1NodeListGroupNavResp[];
  nav_id: string;
  refreshCatalog: () => Promise<
    GithubComChaitinPandaWikiApiNodeV1NodeListGroupNavResp[]
  >;
  saveCurrentDocRef: React.MutableRefObject<(() => Promise<void>) | null>;
}

const DocEditor = () => {
  const catalogWidth = 292;
  const isWideScreen = useMediaQuery('(min-width:1400px)');
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { kb_id = '' } = useAppSelector(state => state.config);
  const { pathname, key: locationKey } = useLocation();
  const routeKey = `${kb_id}:${pathname}`;
  const [nodeDetail, updateNodeDetail] = useState<V1NodeDetailResp>({});
  const [catalogOpen, setCatalogOpen] = useState(isWideScreen);
  const [groups, setGroups] = useState<
    GithubComChaitinPandaWikiApiNodeV1NodeListGroupNavResp[]
  >([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const nav_id = useAppSelector(state => state.config.nav_id) || '';

  const [docWidth, setDocWidth] = useState<string>('full');
  const saveCurrentDocRef = useRef<(() => Promise<void>) | null>(null);
  const dirtyRef = useRef(false);
  const leavingRef = useRef(false);
  const catalogRequest = useRef(0);
  // 同一路由组件会被复用，旧页面的异步回调不能覆盖新文档或触发跳转。
  const session = useMemo(() => ({ active: false }), [routeKey]);
  useLayoutEffect(() => {
    session.active = true;
    updateNodeDetail({});
    return () => {
      session.active = false;
      dirtyRef.current = false;
      saveCurrentDocRef.current = null;
      leavingRef.current = false;
    };
  }, [session]);

  const setNodeDetail = useCallback(
    (detail: V1NodeDetailResp) => {
      if (session.active) updateNodeDetail(detail);
    },
    [session],
  );

  const navigateAfterSave = useCallback(
    async (path: string | number, targetNavId?: string) => {
      if (!session.active || leavingRef.current) return;
      leavingRef.current = true;
      try {
        if (dirtyRef.current) {
          if (!saveCurrentDocRef.current) {
            message.error('编辑器尚未就绪，请稍后重试');
            return;
          }
          await saveCurrentDocRef.current();
          // 等待编辑器提交保存后的 edit 状态，期间的新输入仍应阻止离开。
          if (dirtyRef.current) {
            await new Promise<void>(resolve =>
              requestAnimationFrame(() => resolve()),
            );
          }
          if (!session.active) return;
          if (dirtyRef.current) {
            message.warning('文档仍有未保存的修改，请再次保存');
            return;
          }
        }
        if (targetNavId) dispatch(setNavId(targetNavId));
        if (path === '/' && kb_id) dispatch(setKbId(kb_id));
        if (typeof path === 'number') navigate(path);
        else navigate(path);
      } catch (error) {
        console.error('保存文档失败，已取消跳转', error);
      } finally {
        if (session.active) leavingRef.current = false;
      }
    },
    [session, dispatch, kb_id, navigate],
  );

  // BrowserRouter 不支持 useBlocker。先恢复当前历史项，保存成功后再重放前进/后退。
  useLayoutEffect(() => {
    const index = window.history.state?.idx;
    if (typeof index !== 'number') return;
    let pendingDelta = 0;
    const handlePop = (event: PopStateEvent) => {
      const nextIndex = event.state?.idx;
      if (typeof nextIndex !== 'number') return;
      if (pendingDelta && nextIndex === index) {
        event.stopImmediatePropagation();
        const delta = pendingDelta;
        pendingDelta = 0;
        void navigateAfterSave(delta);
        return;
      }
      if ((!dirtyRef.current && !pendingDelta) || index === nextIndex) return;
      event.stopImmediatePropagation();
      pendingDelta = nextIndex - index;
      window.history.go(-pendingDelta);
    };
    window.addEventListener('popstate', handlePop, true);
    return () => window.removeEventListener('popstate', handlePop, true);
  }, [locationKey, navigateAfterSave]);

  const backToDocuments = () => navigateAfterSave('/');

  const catalogData = useMemo(() => {
    const curGroup = groups.find(g => g.nav_id === nav_id);
    const nodeList = curGroup?.list ?? [];
    return convertToTree(nodeList);
  }, [groups, nav_id]);

  const refreshCatalog = useCallback(async () => {
    if (!kb_id) return [];
    const request = ++catalogRequest.current;
    setCatalogLoading(true);
    try {
      const res = await getApiV1NodeListGroupNav({ kb_id });
      if (request !== catalogRequest.current) return [];
      const list = res || [];
      setGroups(list);
      if (list.length > 0) {
        const storedNavId = localStorage.getItem(`nav_id_${kb_id}`);
        const validInList =
          storedNavId && list.some(g => g.nav_id === storedNavId);
        const idToUse = validInList ? storedNavId! : list[0].nav_id || '';
        dispatch(setNavId(idToUse));
      }
      return list;
    } catch {
      if (request === catalogRequest.current) message.error('目录加载失败');
      return [];
    } finally {
      if (request === catalogRequest.current) setCatalogLoading(false);
    }
  }, [dispatch, kb_id]);

  const onSave: WrapContext['onSave'] = async (content, contentType) => {
    try {
      if (!session.active || !kb_id || !nodeDetail.id)
        throw new Error('文档信息不完整');
      await putApiV1NodeDetail({
        kb_id,
        id: nodeDetail.id,
        ...(nodeDetail.nav_id && { nav_id: nodeDetail.nav_id }),
        content,
        ...(contentType && { content_type: contentType }),
        name: nodeDetail.name || '',
      });
      if (session.active) message.success('保存成功');
    } catch (error) {
      message.error('保存失败，请重试');
      throw error;
    }
  };

  useEffect(() => {
    setCatalogOpen(isWideScreen);
  }, [isWideScreen]);

  useEffect(() => {
    let active = true;
    if (!kb_id) {
      getApiV1KnowledgeBaseList()
        .then(list => {
          if (!active || !list.length) return;
          const storedId = localStorage.getItem('kb_id');
          const kb = list.find(item => item.id === storedId) || list[0];
          dispatch(setKbList(list));
          dispatch(setKbId(kb.id || ''));
          dispatch(setKbDetail(kb));
        })
        .catch(() => {
          if (active) message.error('知识库加载失败');
        });
    } else {
      getApiV1AppDetail({ kb_id, type: '1' })
        .then(res => {
          if (active)
            setDocWidth(res.settings?.theme_and_style?.doc_width || 'full');
        })
        .catch(() => {
          if (active) setDocWidth('full');
        });
      void refreshCatalog();
    }
    return () => {
      active = false;
      catalogRequest.current++;
    };
  }, [dispatch, kb_id, refreshCatalog]);

  useEffect(() => {
    if (nodeDetail.nav_id && groups.some(g => g.nav_id === nodeDetail.nav_id)) {
      dispatch(setNavId(nodeDetail.nav_id));
    }
  }, [nodeDetail.nav_id, groups, dispatch]);

  return (
    <Stack
      direction='row'
      sx={{ color: 'text.primary', bgcolor: 'background.default' }}
    >
      <Drawer
        variant='persistent'
        anchor='left'
        open={catalogOpen}
        sx={{
          width: catalogOpen ? catalogWidth : 0,
          flexShrink: 0,
          transition: 'width 0.3s ease-in-out',
          '.MuiPaper-root': {
            width: catalogWidth,
            boxShadow: 'none !important',
            boxSizing: 'border-box',
          },
        }}
      >
        <Catalog
          curNode={nodeDetail}
          setCatalogOpen={setCatalogOpen}
          catalogData={catalogData}
          groups={groups}
          nav_id={nav_id}
          loading={catalogLoading}
          onRefresh={refreshCatalog}
          navigateAfterSave={navigateAfterSave}
          onBack={backToDocuments}
        />
      </Drawer>
      <Box sx={{ flexGrow: 1, minWidth: 0, '--editor-back-width': '148px' }}>
        <Button
          size='small'
          variant='outlined'
          onClick={backToDocuments}
          sx={{
            position: 'fixed',
            top: 12,
            height: 32,
            width: 'calc(var(--editor-back-width) - 16px)',
            left: (catalogOpen ? catalogWidth : 0) + 8,
            transition: 'left 0.3s ease-in-out',
            zIndex: 11,
            whiteSpace: 'nowrap',
            bgcolor: 'background.default',
          }}
        >
          ← 返回文档管理
        </Button>
        <Outlet
          key={routeKey}
          context={{
            catalogOpen,
            setCatalogOpen,
            nodeDetail,
            setNodeDetail,
            onSave,
            navigateAfterSave,
            dirtyRef,
            docWidth,
            catalogData,
            groups,
            nav_id,
            refreshCatalog,
            saveCurrentDocRef,
          }}
        />
      </Box>
    </Stack>
  );
};

export default DocEditor;
