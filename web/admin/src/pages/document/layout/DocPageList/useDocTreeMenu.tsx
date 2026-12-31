import {
  TreeMenuItem,
  TreeMenuOptions,
} from '@/components/Drag/DragTree/TreeMenu';
import { useCallback } from 'react';
import type { DocTreeMenuHandlers } from './types';

export function useDocTreeMenu(
  handlers: DocTreeMenuHandlers,
): (opra: TreeMenuOptions) => TreeMenuItem[] {
  const {
    handleImport,
    handleDelete,
    handlePublish,
    handleProperties,
    handleFrontDoc,
  } = handlers;

  return useCallback(
    (opra: TreeMenuOptions): TreeMenuItem[] => {
      const { item, createItem, renameItem, isEditing } = opra;
      const menuItems: TreeMenuItem[] = [];

      if (item.type === 1) {
        menuItems.push(
          {
            label: '创建富文本文档',
            key: 'html',
            onClick: () => createItem(2, 'html'),
          },
          {
            label: '创建 Markdown',
            key: 'md',
            onClick: () => createItem(2, 'md'),
          },
          { label: '创建文件夹', key: 'folder', onClick: () => createItem(1) },
          {
            label: '导入本地文件',
            key: 'next-line',
            onClick: () => handleImport(item.id),
          },
        );
      }

      if (item.type === 2) {
        if (item.status === 1 || item.status === 0) {
          menuItems.push({
            label: item.status === 1 ? '发布更新' : '发布文档',
            key: 'update_publish',
            onClick: () => handlePublish(item),
          });
        }
        menuItems.push(
          {
            label: '文档属性',
            key: 'properties',
            onClick: () => handleProperties(item),
          },
          {
            label: '前台查看',
            key: 'front_doc',
            onClick: () => handleFrontDoc(item.id),
          },
        );
      }

      if (!isEditing) {
        menuItems.push({ label: '重命名', key: 'rename', onClick: renameItem });
      }
      menuItems.push({
        label: '删除',
        color: 'error',
        key: 'delete',
        onClick: () => handleDelete(item),
      });

      return menuItems;
    },
    [
      handleImport,
      handleDelete,
      handlePublish,
      handleProperties,
      handleFrontDoc,
    ],
  );
}
