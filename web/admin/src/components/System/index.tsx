import { useAppSelector } from '@/store';
import { Modal } from '@ctzhian/ui';
import { IconAChilunshezhisheding } from '@panda-wiki/icons';
import { Box, Button } from '@mui/material';
import { useEffect, useState } from 'react';

import Member from './component/Member';
const System = () => {
  const { user, isCreateWikiModalOpen } = useAppSelector(state => state.config);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (isCreateWikiModalOpen) {
      setOpen(false);
    }
  }, [isCreateWikiModalOpen]);

  return (
    <>
      <Box sx={{ position: 'relative' }}>
        {user.role === 'admin' && (
          <Button
            size='small'
            variant='outlined'
            startIcon={<IconAChilunshezhisheding />}
            onClick={() => setOpen(true)}
          >
            用户管理
          </Button>
        )}
      </Box>
      <Modal
        title='用户管理'
        width={1100}
        open={open}
        disableEnforceFocus={true}
        footer={null}
        onCancel={() => setOpen(false)}
      >
        {open && <Member />}
      </Modal>
    </>
  );
};
export default System;
