import TreeMenu, { TreeMenuItem } from '@/components/Drag/DragTree/TreeMenu';
import { Box, Button } from '@mui/material';
import { useState } from 'react';
import DocAddByCustomText from './DocAddByCustomText';

interface InputContentProps {
  onImport: () => void;
  refresh?: () => void;
  disabled?: boolean;
  context?: React.ReactElement<{ onClick?: any; 'aria-describedby'?: any }>;
  createLocal?: (node: {
    id: string;
    name: string;
    type: 1 | 2;
    emoji?: string;
    parentId?: string | null;
    content_type?: string;
  }) => void;
  scrollTo?: (id: string) => void;
}

const AddDocBtn = ({
  onImport,
  refresh,
  disabled = false,
  context,
  createLocal,
  scrollTo,
}: InputContentProps) => {
  const [customDocOpen, setCustomDocOpen] = useState(false);
  const [kind, setKind] = useState<'folder' | 'html' | 'md'>('html');

  const menuItems: TreeMenuItem[] = [
    {
      key: 'html',
      label: '创建富文本文档',
      onClick: () => {
        setKind('html');
        setCustomDocOpen(true);
      },
    },
    {
      key: 'md',
      label: '创建 Markdown',
      onClick: () => {
        setKind('md');
        setCustomDocOpen(true);
      },
    },
    {
      key: 'next-line',
      label: '创建文件夹',
      onClick: () => {
        setKind('folder');
        setCustomDocOpen(true);
      },
    },
    { key: 'import', label: '导入本地文件', onClick: onImport },
  ];

  return (
    <Box>
      <TreeMenu
        menu={menuItems}
        context={
          context || (
            <Button variant='contained' disabled={disabled}>
              创建文档
            </Button>
          )
        }
      />
      <DocAddByCustomText
        type={kind === 'folder' ? 1 : 2}
        initialContentType={kind === 'md' ? 'md' : 'html'}
        open={customDocOpen}
        refresh={refresh}
        onCreated={node => {
          createLocal?.(node);
          scrollTo?.(node.id);
        }}
        onClose={() => setCustomDocOpen(false)}
      />
    </Box>
  );
};

export default AddDocBtn;
