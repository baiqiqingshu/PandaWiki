import { useAppDispatch, useAppSelector } from '@/store';
import {
  setIsCreateWikiModalOpen,
  setIsRefreshDocList,
  setKbC,
} from '@/store/slices/config';
import { Modal } from '@ctzhian/ui';
import { useEffect, useRef, useState } from 'react';
import Step2Config from './steps/Step2Config';

const CreateWikiModal = () => {
  const { kb_c, kbList, user } = useAppSelector(state => state.config);
  const dispatch = useAppDispatch();
  const open = user.role === 'admin' && (kb_c || kbList?.length === 0);
  const [loading, setLoading] = useState(false);
  const config = useRef<{ onSubmit: () => Promise<unknown> }>(null);

  useEffect(() => {
    dispatch(setIsCreateWikiModalOpen(open));
    return () => {
      dispatch(setIsCreateWikiModalOpen(false));
    };
  }, [dispatch, open]);

  const onCancel = () => {
    dispatch(setKbC(false));
  };

  const create = async () => {
    if (!config.current || loading) return;
    setLoading(true);
    try {
      await config.current.onSubmit();
      onCancel();
      dispatch(setIsRefreshDocList(true));
    } catch {
      // 表单校验和请求拦截器负责提示，保留当前输入。
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      title='创建手册站点'
      width={880}
      closable={!!kbList?.length && !loading}
      keyboard={!!kbList?.length && !loading}
      showCancel={false}
      okText='创建'
      okButtonProps={{ loading }}
      onOk={create}
    >
      {open && <Step2Config ref={config} />}
    </Modal>
  );
};

export default CreateWikiModal;
