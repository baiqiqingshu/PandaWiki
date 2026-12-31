import Card from '@/components/Card';
import { useURLSearchParams } from '@/hooks';
import { getApiV1AppDetail } from '@/request/App';
import { getApiV1KnowledgeBaseDetail } from '@/request/KnowledgeBase';
import { DomainAppDetailResp } from '@/request/types';
import { useAppDispatch, useAppSelector } from '@/store';
import { setKbDetail } from '@/store/slices/config';
import { Box, Button, Tab, Tabs } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import CardKB from './component/CardKB';
import Widget from './component/CardRobot/WebComponent';
import CardSecurity from './component/CardSecurity';
import CardWeb from './component/CardWeb';

const SettingTabs: { label: string; id: string }[] = [
  { label: '门户网站', id: 'portal-website' },
  { label: '网页挂件', id: 'widget' },
  { label: '安全设置', id: 'security' },
  { label: '访问控制', id: 'backend-info' },
];

const Setting = () => {
  const { kb_id, kbDetail: kb } = useAppSelector(state => state.config);
  const dispatch = useAppDispatch();
  const [searchParams, setSearchParams] = useURLSearchParams();
  const activeTab =
    SettingTabs.find(tab => tab.id === searchParams.get('tab'))?.id ??
    'portal-website';
  const refreshRequest = useRef<AbortController | null>(null);
  const [info, setInfo] = useState<DomainAppDetailResp>();

  const getInfo = async () => {
    const res = await getApiV1AppDetail({ kb_id: kb_id!, type: '1' });
    setInfo(res);
  };

  const getKb = () => {
    if (!kb_id) return;
    refreshRequest.current?.abort();
    const controller = new AbortController();
    refreshRequest.current = controller;
    getApiV1KnowledgeBaseDetail({ id: kb_id }, { signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted && res?.id === kb_id) {
          dispatch(setKbDetail(res));
        }
      })
      .catch(() => {
        // 请求拦截器已提示错误，保留上次成功读取的配置。
      });
  };

  const setActiveTab = (tab: string) => {
    setSearchParams({ tab });
  };

  // 首次读取由 Header 统一发起，设置保存后再刷新。
  useEffect(() => () => refreshRequest.current?.abort(), [kb_id]);

  useEffect(() => {
    if (kb_id && activeTab === 'security') getInfo();
  }, [kb_id, activeTab]);

  if (!kb_id || kb.id !== kb_id) {
    return (
      <Button onClick={getKb} disabled={!kb_id}>
        重新读取知识库配置
      </Button>
    );
  }

  return (
    <Box
      sx={{
        position: 'relative',
      }}
    >
      <Card sx={{ mb: 2, display: 'flex', justifyContent: 'center' }}>
        <Tabs
          value={activeTab}
          onChange={(event, newValue) => setActiveTab(newValue as string)}
          aria-label='setting tabs'
        >
          {SettingTabs.map(tab => (
            <Tab key={tab.id} label={tab.label} value={tab.id} />
          ))}
        </Tabs>
      </Card>
      <Card
        sx={{
          height: 'calc(100vh - 148px)',
          overflow: 'auto',
        }}
      >
        {activeTab === 'backend-info' && <CardKB />}
        {activeTab === 'security' && (
          <CardSecurity data={info} kb={kb} refresh={getInfo} />
        )}
        {activeTab === 'widget' && <Widget key={kb.id} kb={kb} />}
        {activeTab === 'portal-website' && <CardWeb kb={kb} refresh={getKb} />}
      </Card>
    </Box>
  );
};
export default Setting;
