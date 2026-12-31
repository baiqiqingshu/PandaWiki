import { ITreeItem } from '@/api';
import { type DragTreeHandle } from '@/components/Drag/DragTree';
import { DomainNodeListItemResp } from '@/request/types';
import { useAppSelector } from '@/store';
import { collapseAllFolders, convertToTree } from '@/utils/drag';
import { message } from '@ctzhian/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import DocListModals from './DocListModals';
import DocPageListContent from './DocPageListContent';
import { importLocalFile, localFileAccept } from './importLocalFile';
import type { DocPageListContainerProps } from './types';
import { useDocTreeMenu } from './useDocTreeMenu';
import {
  collectOpenFolderIds,
  expandAncestorsToTarget,
  findItemInTree,
  removeDeep,
  reopenFolders,
} from './utils';

const DocPageListContainer = ({
  groups,
  nav_id,
  search,
  refresh,
  wikiUrl,
  loading = false,
  onPublishOpen,
  registerTreeDragHandlers,
}: DocPageListContainerProps) => {
  const { kb_id } = useAppSelector(state => state.config);
  const dragTreeRef = useRef<DragTreeHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importParentRef = useRef<string | undefined>(undefined);
  const [importing, setImporting] = useState(false);

  const [supportSelect, setBatchOpen] = useState(false);
  const [list, setList] = useState<DomainNodeListItemResp[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [data, setData] = useState<ITreeItem[]>([]);
  const [opraData, setOpraData] = useState<DomainNodeListItemResp[]>([]);
  const [statusOpen, setStatusOpen] = useState<'delete' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [isBatch, setIsBatch] = useState(false);

  const getOperationData = useCallback(
    (item: ITreeItem): DomainNodeListItemResp[] => {
      const fromList = list.filter(it => it.id === item.id);
      if (fromList.length > 0) return fromList;
      const fromTree = findItemInTree(data, item.id);
      return fromTree ? [fromTree] : [];
    },
    [list, data],
  );

  const handleDelete = useCallback(
    (item: ITreeItem) => {
      setDeleteOpen(true);
      setOpraData(getOperationData(item));
    },
    [getOperationData],
  );

  const handlePublish = useCallback(
    (item: ITreeItem) => onPublishOpen([item.id]),
    [onPublishOpen],
  );

  const handleProperties = useCallback(
    (item: ITreeItem) => {
      setPropertiesOpen(true);
      setOpraData(getOperationData(item));
      setIsBatch(false);
    },
    [getOperationData],
  );

  const handleFrontDoc = useCallback(
    (id: string) => {
      const currentNode = list.find(item => item.id === id);
      if (currentNode?.status !== 2 && !currentNode?.publisher_id) {
        message.warning('当前文档未发布，无法查看前台文档');
        return;
      }
      window.open(`${wikiUrl}/node/${id}`, '_blank');
    },
    [list, wikiUrl],
  );

  const handleImport = useCallback((parentId?: string) => {
    importParentRef.current = parentId;
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || importing) return;
    if (!kb_id) {
      message.error('请先选择知识库');
      return;
    }
    const parentId = importParentRef.current;
    setImporting(true);
    try {
      await importLocalFile(file, kb_id, nav_id || '', parentId);
      if (parentId) {
        setData(prev => expandAncestorsToTarget(prev, parentId));
      }
      message.success('导入成功');
      refresh();
    } catch (error) {
      message.error(error instanceof Error ? error.message : '文件导入失败');
    } finally {
      setImporting(false);
    }
  };

  const menu = useDocTreeMenu({
    handleImport,
    handleDelete,
    handlePublish,
    handleProperties,
    handleFrontDoc,
  });

  const updateLocalData = useCallback((newData: ITreeItem[]) => {
    setData([...newData]);
  }, []);

  useEffect(() => {
    if (groups.length === 0) {
      setList([]);
      setData([]);
      setSelected([]);
      setOpraData([]);
      setBatchOpen(false);
      return;
    }
    const curGroup = groups.find(g => g.nav_id === nav_id) || groups[0];
    const nodeList = curGroup?.list || [];
    setList(nodeList);
    const openIds = collectOpenFolderIds(data);
    const collapsedAll = collapseAllFolders(convertToTree(nodeList), true);
    const next = openIds.size
      ? reopenFolders(collapsedAll, openIds)
      : collapsedAll;
    setData(next);
    // 切换目录时清空全选数据
    setSelected([]);
    setOpraData([]);
    setBatchOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav_id, groups]);

  const createLocal = useCallback(
    (node: {
      id: string;
      name: string;
      type: 1 | 2;
      emoji?: string;
      content_type?: string;
    }) => {
      setData(prev => [
        ...prev,
        {
          id: node.id,
          name: node.name,
          level: 0,
          order: prev.length ? (prev[prev.length - 1].order ?? 0) + 1 : 0,
          emoji: node.emoji,
          content_type: node.content_type,
          parentId: undefined,
          children: node.type === 1 ? [] : undefined,
          type: node.type,
          status: 1,
        } as ITreeItem,
      ]);
    },
    [],
  );

  const scrollTo = useCallback((id: string) => {
    setTimeout(() => dragTreeRef.current?.scrollToItem(id), 120);
  }, []);

  const setOpraDataFromSelected = useCallback(() => {
    setOpraData(list.filter(item => selected.includes(item.id!)));
  }, [list, selected]);

  return (
    <>
      <input
        hidden
        type='file'
        ref={fileInputRef}
        accept={localFileAccept}
        disabled={importing}
        onChange={handleFileChange}
      />
      <DocPageListContent
        data={data}
        list={list}
        search={search}
        loading={loading || importing}
        onImport={() => handleImport()}
        selected={selected}
        supportSelect={supportSelect}
        menu={menu}
        updateLocalData={updateLocalData}
        onSelectChange={setSelected}
        onBatchOpen={() => setBatchOpen(true)}
        onMoveOpen={() => {
          setMoveOpen(true);
          setOpraDataFromSelected();
        }}
        onDeleteOpen={() => {
          setDeleteOpen(true);
          setOpraDataFromSelected();
        }}
        onPropertiesOpen={() => {
          setPropertiesOpen(true);
          setIsBatch(true);
          setOpraDataFromSelected();
        }}
        onBatchClose={() => {
          setSelected([]);
          setBatchOpen(false);
        }}
        setOpraData={setOpraData}
        dragTreeRef={dragTreeRef}
        refresh={refresh}
        createLocal={createLocal}
        scrollTo={scrollTo}
        registerTreeDragHandlers={registerTreeDragHandlers}
      />
      <DocListModals
        kb_id={kb_id}
        deleteOpen={deleteOpen}
        opraData={opraData}
        data={data}
        list={list}
        dragTreeRef={dragTreeRef}
        statusOpen={statusOpen}
        moveOpen={moveOpen}
        propertiesOpen={propertiesOpen}
        isBatch={isBatch}
        refresh={refresh}
        setData={setData}
        onCloseDelete={() => {
          setDeleteOpen(false);
          setOpraData([]);
          setSelected([]);
          setBatchOpen(false);
        }}
        onCloseStatus={() => {
          setStatusOpen(null);
          setOpraData([]);
        }}
        onCloseMove={() => {
          setMoveOpen(false);
          setOpraData([]);
        }}
        onCloseProperties={() => {
          setPropertiesOpen(false);
          setOpraData([]);
        }}
        onOkProperties={() => {
          refresh();
          setPropertiesOpen(false);
          setOpraData([]);
        }}
        removeDeep={removeDeep}
      />
    </>
  );
};

export default DocPageListContainer;
