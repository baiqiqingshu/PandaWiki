import EmptyState from '@/components/EmptyState';
import { Box, IconButton } from '@mui/material';
import { IconMuluzhankai } from '@panda-wiki/icons';
import { useOutletContext } from 'react-router-dom';
import type { WrapContext } from '..';

const Space = () => {
  const { catalogOpen, setCatalogOpen } = useOutletContext<WrapContext>();
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
      }}
    >
      {!catalogOpen && (
        <IconButton
          aria-label='展开目录'
          title='展开目录'
          onClick={() => setCatalogOpen(true)}
          sx={{ position: 'fixed', top: 8, left: 'var(--editor-back-width)' }}
        >
          <IconMuluzhankai />
        </IconButton>
      )}
      <EmptyState text='暂无数据' />
    </Box>
  );
};

export default Space;
