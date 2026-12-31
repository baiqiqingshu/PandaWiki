import Card from '@/components/Card';
import { useURLSearchParams } from '@/hooks';
import { getApiV1AppDetail } from '@/request/App';
import { getApiV1KnowledgeBaseDetail } from '@/request/KnowledgeBase';
import {
  DomainAppDetailResp,
  DomainKnowledgeBaseDetail,
} from '@/request/types';
import { useAppSelector } from '@/store';
import { Box, Tab, Tabs } from '@mui/material';
import { useEffect, useState } from 'react';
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
  const { kb_id } = useAppSelector(state => state.config);
  const [searchParams, setSearchParams] = useURLSearchParams();
  const activeTab =
    SettingTabs.find(tab => tab.id === searchParams.get('tab'))?.id ??
    'portal-website';
  const [kb, setKb] = useState<DomainKnowledgeBaseDetail | null>(null);
  const [info, setInfo] = useState<DomainAppDetailResp>();

  const getInfo = async () => {
    const res = await getApiV1AppDetail({ kb_id: kb_id!, type: '1' });
    setInfo(res);
  };

  const getKb = () => {
    if (!kb_id) return;
    getApiV1KnowledgeBaseDetail({ id: kb_id }).then(res => setKb(res));
    getInfo();
  };

  const setActiveTab = (tab: string) => {
    setSearchParams({ tab });
  };

  useEffect(() => {
    if (kb_id) getKb();
  }, [kb_id]);

  if (!kb) return <></>;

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
        {activeTab === 'widget' && <Widget kb={kb} />}
        {activeTab === 'portal-website' && <CardWeb kb={kb} refresh={getKb} />}
      </Card>
    </Box>
  );
};
export default Setting;
