'use client';

import { useStore } from '@/provider';
import { Button, Dialog, DialogContent } from '@mui/material';
import { useRef } from 'react';
import SearchDocContent from './SearchDocContent';

export default function QaModal() {
  const { qaModalOpen, setQaModalOpen, kbDetail, searchText, setSearchText } =
    useStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const close = () => {
    setQaModalOpen?.(false);
    setSearchText?.('');
  };
  return (
    <Dialog
      open={!!qaModalOpen}
      onClose={close}
      fullWidth
      maxWidth='md'
      aria-label='搜索文档'
    >
      <Button onClick={close} sx={{ alignSelf: 'flex-end' }}>
        关闭
      </Button>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', pt: 0 }}>
        <SearchDocContent
          key={searchText}
          initialValue={searchText}
          inputRef={inputRef}
          placeholder={
            kbDetail?.settings?.web_app_custom_style
              ?.header_search_placeholder || '搜索文档'
          }
        />
      </DialogContent>
    </Dialog>
  );
}
