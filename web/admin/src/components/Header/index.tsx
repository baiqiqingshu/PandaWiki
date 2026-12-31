import { getApiV1KnowledgeBaseDetail } from '@/request/KnowledgeBase';
import { useAppSelector, useAppDispatch } from '@/store';
import { setKbDetail } from '@/store/slices/config';
import { logout } from '@/utils/logout';
import { getWikiUrl } from '@/utils/wikiUrl';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import { Button, IconButton, Stack, Tooltip } from '@mui/material';
import { message, Modal } from '@ctzhian/ui';
import { useEffect, useState } from 'react';
import System from '../System';
import Bread from './Bread';
import { IconDengchu } from '@panda-wiki/icons';

const Header = () => {
  const { kb_id, kbDetail } = useAppSelector(state => state.config);
  const dispatch = useAppDispatch();
  const wikiUrl =
    kbDetail.id === kb_id ? getWikiUrl(kbDetail.access_settings) : '';
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  useEffect(() => {
    if (!kb_id) return;
    const controller = new AbortController();
    getApiV1KnowledgeBaseDetail({ id: kb_id }, { signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted && res?.id === kb_id) {
          dispatch(setKbDetail(res));
        }
      })
      .catch(() => {
        // 请求拦截器已提示错误，取消的请求不更新当前知识库。
      });
    return () => controller.abort();
  }, [kb_id, dispatch]);

  return (
    <Stack
      direction={'row'}
      alignItems={'center'}
      justifyContent={'space-between'}
      sx={{
        minWidth: '900px',
        position: 'fixed',
        pl: '170px',
        py: 2,
        pr: 2,
        zIndex: 998,
        width: '100%',
        bgcolor: 'background.paper2',
      }}
    >
      <Bread />
      <Stack direction={'row'} alignItems={'center'} gap={2}>
        <Button
          size='small'
          variant='contained'
          color='dark'
          onClick={() => {
            if (wikiUrl) {
              window.open(wikiUrl, '_blank', 'noopener,noreferrer');
            } else {
              message.error(
                '请在门户网站 / 网站基本信息中配置阅读站网址绝对路径前缀',
              );
            }
          }}
        >
          访问 Wiki 网站
        </Button>
        <System />
        <Tooltip arrow title='退出登录'>
          <IconButton
            size='small'
            sx={{
              bgcolor: 'background.paper',
              width: '24px',
              height: '24px',
              '&:hover': {
                color: 'primary.main',
              },
            }}
            onClick={() => {
              setLogoutConfirmOpen(true);
            }}
          >
            <IconDengchu sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      </Stack>
      <Modal
        open={logoutConfirmOpen}
        onCancel={() => setLogoutConfirmOpen(false)}
        onOk={logout}
        cancelButtonProps={{
          variant: 'outlined',
          sx: { '&:hover': { borderColor: 'grey.300' } },
        }}
        okButtonProps={{
          variant: 'contained',
          sx: {
            bgcolor: 'primary.main',
            '&:hover': { bgcolor: 'primary.dark' },
          },
        }}
        title={
          <Stack direction='column' gap={3}>
            <Stack direction='row' alignItems='center' gap={1}>
              <ErrorOutlineIcon sx={{ color: 'error.main', fontSize: 24 }} />
              <span style={{ fontWeight: 'bold' }}>确定要退出当前账号？</span>
            </Stack>
          </Stack>
        }
        transitionDuration={300}
      />
    </Stack>
  );
};

export default Header;
