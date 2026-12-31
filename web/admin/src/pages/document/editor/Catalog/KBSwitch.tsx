import { useAppSelector } from '@/store';
import { Ellipsis } from '@ctzhian/ui';
import { Stack } from '@mui/material';
import { useMemo } from 'react';
import { IconZuzhi } from '@panda-wiki/icons';

const KBSwitch = ({ onBack }: { onBack: () => void }) => {
  const { kbList, kb_id } = useAppSelector(state => state.config);

  const currentKb = useMemo(() => {
    return kbList?.find(item => item.id === kb_id);
  }, [kbList, kb_id]);

  return (
    <Stack direction='row' alignItems='center' gap={1} sx={{ flex: 1 }}>
      <Stack
        component='button'
        type='button'
        aria-label='返回文档管理'
        title='返回文档管理'
        alignItems='center'
        justifyContent={'center'}
        sx={{
          cursor: 'pointer',
          flexShrink: 0,
          bgcolor: 'background.paper',
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: '10px',
          width: 36,
          height: 36,
        }}
        onClick={onBack}
      >
        <IconZuzhi type='icon-zuzhi' sx={{ color: 'text.primary' }} />
      </Stack>
      <Ellipsis sx={{ flex: 1, width: 0, overflow: 'hidden' }}>
        {currentKb?.name}
      </Ellipsis>
    </Stack>
  );
};

export default KBSwitch;
