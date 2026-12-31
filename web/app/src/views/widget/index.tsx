'use client';
import { useStore } from '@/provider';
import {
  alpha,
  Box,
  Button,
  lighten,
  Stack,
  styled,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import { IconJinsousuo, IconMulu, IconZhinengwenda } from '@panda-wiki/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import AiQaContent from './AiQaContent';
import SearchDocContent from '@/components/QaModal/SearchDocContent';
import WidgetCatalog from './WidgetCatalog';

const StyledTabs = styled(Tabs)(({ theme }) => ({
  minHeight: 'auto',
  position: 'relative',
  borderRadius: '10px',
  padding: theme.spacing(0.5),
  border: `1px solid ${alpha(theme.palette.text.primary, 0.1)}`,
  '& .MuiTabs-indicator': {
    height: '100%',
    borderRadius: '8px',
    backgroundColor: theme.palette.primary.main,
    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
    zIndex: 0,
  },
  '& .MuiTabs-flexContainer': {
    gap: theme.spacing(0.5),
    position: 'relative',
    zIndex: 1,
  },
}));

// 样式化的 Tab 组件 - 白色背景，圆角，深灰色文字
const StyledTab = styled(Tab)(({ theme }) => ({
  minHeight: 'auto',
  padding: theme.spacing(0.75, 2),
  borderRadius: '6px',
  backgroundColor: 'transparent',
  fontSize: 12,
  fontWeight: 400,
  textTransform: 'none',
  transition: 'color 0.3s ease-in-out',
  position: 'relative',
  zIndex: 1,
  lineHeight: 1,
  '&:hover': {
    color: theme.palette.text.primary,
  },
  '&.Mui-selected': {
    color: theme.palette.primary.contrastText,
    fontWeight: 500,
  },
}));

const SEARCH_TAB_CACHE_KEY = 'panda_wiki_search_tab';

const Widget = () => {
  const { widget, mobile } = useStore();

  const defaultSearchMode = useMemo(() => {
    const mode = widget?.settings?.widget_bot_settings?.search_mode;
    return mode === 'qa' || mode === 'all' ? mode : 'doc';
  }, [widget]);

  const [selectedTab, setSelectedTab] = useState<'qa' | 'doc' | 'catalog'>(
    defaultSearchMode === 'qa' ? 'qa' : 'doc',
  );
  const settings = widget?.settings?.widget_bot_settings;
  const catalogVisible = !!settings && settings.catalog_visible !== false;
  const searchMode =
    selectedTab === 'catalog' && !catalogVisible
      ? defaultSearchMode === 'qa'
        ? 'qa'
        : 'doc'
      : defaultSearchMode === 'doc' && selectedTab === 'qa'
        ? 'doc'
        : selectedTab;
  const defaultTab = widget?.settings?.widget_bot_settings?.default_search_tab;
  useEffect(() => {
    if (defaultSearchMode !== 'all') return;
    // 在水合后恢复旧缓存，不覆盖站点配置或主动改写宿主的缓存。
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      let tab = defaultTab;
      try {
        const cached = localStorage.getItem(SEARCH_TAB_CACHE_KEY);
        if (cached === 'qa' || cached === 'doc') tab = cached;
      } catch {}
      setSelectedTab(tab === 'qa' ? 'qa' : 'doc');
    });
    return () => {
      cancelled = true;
    };
  }, [defaultSearchMode, defaultTab]);
  const inputRef = useRef<HTMLInputElement>(null);
  const aiQaInputRef = useRef<HTMLInputElement>(null);

  const placeholder = useMemo(() => {
    return widget?.settings?.widget_bot_settings?.placeholder || '搜索...';
  }, [widget]);

  const hotSearch = useMemo(() => {
    return widget?.settings?.widget_bot_settings?.recommend_questions || [];
  }, [widget]);

  // modal打开时自动聚焦
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchMode === 'qa') {
        aiQaInputRef.current?.querySelector('textarea')?.focus();
      } else {
        inputRef.current?.querySelector('input')?.focus();
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [searchMode]);

  return (
    <Box
      sx={theme => ({
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        maxWidth: '100vw',
        height: '100vh',
        backgroundColor: lighten(theme.palette.background.default, 0.05),
        borderRadius: '10px',
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.12)',
        overflow: 'hidden',
        outline: 'none',
        pb: 2,
      })}
      onClick={e => e.stopPropagation()}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          pt: 2,
          pb: 2.5,
        }}
      >
        {defaultSearchMode !== 'doc' || catalogVisible ? (
          <StyledTabs
            value={searchMode}
            onChange={(_, value) => {
              setSelectedTab(value as 'qa' | 'doc' | 'catalog');
              if (
                defaultSearchMode === 'all' &&
                (value === 'qa' || value === 'doc')
              ) {
                try {
                  localStorage.setItem(SEARCH_TAB_CACHE_KEY, value as string);
                } catch {}
              }
            }}
            variant='scrollable'
            scrollButtons={false}
          >
            {(defaultSearchMode === 'all' || defaultSearchMode === 'qa') && (
              <StyledTab
                label={
                  <Stack direction='row' gap={0.5} alignItems='center'>
                    <IconZhinengwenda sx={{ fontSize: 16 }} />
                    {!mobile && <span>智能问答</span>}
                  </Stack>
                }
                value='qa'
              />
            )}
            <StyledTab
              label={
                <Stack direction='row' gap={0.5} alignItems='center'>
                  <IconJinsousuo sx={{ fontSize: 16 }} />
                  {!mobile && <span>搜索文档</span>}
                </Stack>
              }
              value='doc'
            />
            {catalogVisible && (
              <StyledTab
                label={
                  <Stack direction='row' gap={0.5} alignItems='center'>
                    <IconMulu sx={{ fontSize: 16 }} />
                    {!mobile && <span>文档目录</span>}
                  </Stack>
                }
                value='catalog'
              />
            )}
          </StyledTabs>
        ) : (
          <Box></Box>
        )}
        <Button
          variant='outlined'
          color='primary'
          size='small'
          sx={theme => ({
            minWidth: 'auto',
            px: 1,
            py: '1px',
            fontSize: 12,
            fontWeight: 500,
            textTransform: 'none',
            color: 'text.secondary',
            borderColor: alpha(theme.palette.text.primary, 0.1),
          })}
        >
          Esc
        </Button>
      </Box>
      <Box
        sx={{
          px: 3,
          flex: 1,
          display: searchMode === 'qa' ? 'flex' : 'none',
          flexDirection: 'column',
        }}
      >
        {searchMode === 'qa' && (
          <AiQaContent
            hotSearch={hotSearch}
            placeholder={placeholder}
            inputRef={aiQaInputRef}
          />
        )}
      </Box>
      <Box
        sx={{
          px: 3,
          flex: 1,
          display: searchMode === 'doc' ? 'flex' : 'none',
          minHeight: 0,
          flexDirection: 'column',
        }}
      >
        <SearchDocContent inputRef={inputRef} placeholder={placeholder} />
      </Box>
      {catalogVisible && (
        <Box
          sx={{
            px: 3,
            flex: 1,
            overflow: 'hidden',
            display: searchMode === 'catalog' ? 'flex' : 'none',
            flexDirection: 'column',
          }}
        >
          <WidgetCatalog />
        </Box>
      )}
      {!widget?.settings?.widget_bot_settings?.copyright_hide_enabled &&
        widget?.settings?.widget_bot_settings?.copyright_info && (
          <Box
            sx={{
              px: 3,
              pt: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Typography
              variant='caption'
              sx={{
                color: 'text.disabled',
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
              }}
            >
              <Box>{widget.settings.widget_bot_settings.copyright_info}</Box>
            </Typography>
          </Box>
        )}
    </Box>
  );
};

export default Widget;
