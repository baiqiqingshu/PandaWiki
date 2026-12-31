import { DomainRecommendNodeListResp } from '@/request/types';
import { Box, IconButton, Stack } from '@mui/material';
import { Ellipsis } from '@ctzhian/ui';
import {
  IconShanchu2,
  IconDrag,
  IconWenjianjia,
  IconWenjian,
} from '@panda-wiki/icons';
import { CSSProperties, forwardRef, HTMLAttributes } from 'react';

export type ItemProps = HTMLAttributes<HTMLDivElement> & {
  item: DomainRecommendNodeListResp;
  withOpacity?: boolean;
  isDragging?: boolean;
  dragHandleProps?: any;
  handleRemove?: (id: string) => void;
  refresh?: () => void;
};

const Item = forwardRef<HTMLDivElement, ItemProps>(
  (
    {
      item,
      withOpacity,
      isDragging,
      style,
      dragHandleProps,
      handleRemove,
      refresh,
      ...props
    },
    ref,
  ) => {
    const inlineStyles: CSSProperties = {
      opacity: withOpacity ? '0.5' : '1',
      borderRadius: '10px',
      cursor: isDragging ? 'grabbing' : 'grab',
      backgroundColor: '#ffffff',
      width: '100%',
      minWidth: '0px',
      ...style,
    };
    const recommend_nodes = [...(item.recommend_nodes || [])];

    return (
      <Box ref={ref} style={inlineStyles} {...props}>
        <Stack
          direction={'row'}
          gap={1}
          sx={{
            p: 1,
            height: '100%',
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: '10px',
          }}
        >
          <Box
            sx={{
              px: 2,
              py: 1,
              flexGrow: 1,
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: '10px',
            }}
          >
            <Stack direction={'row'} alignItems={'center'} gap={1}>
              {item.emoji ? (
                <Box sx={{ fontSize: 14, color: '#2f80f7', flexShrink: 0 }}>
                  {item.emoji}
                </Box>
              ) : item.type === 1 ? (
                <IconWenjianjia
                  sx={{ fontSize: 14, color: '#2f80f7', flexShrink: 0 }}
                />
              ) : (
                <IconWenjian
                  sx={{ fontSize: 14, color: '#2f80f7', flexShrink: 0 }}
                />
              )}
              <Ellipsis sx={{ flex: 1, width: 0, lineHeight: '32px' }}>
                {item.name}
              </Ellipsis>
            </Stack>
            {item.summary ? (
              <Box
                className='ellipsis-5'
                sx={{
                  fontSize: 14,
                  color: 'text.tertiary',
                  lineHeight: '21px',
                }}
              >
                {item.summary}
              </Box>
            ) : item.type === 2 ? (
              <Box
                sx={{ color: 'warning.main', fontSize: 12, lineHeight: '21px' }}
              >
                暂无摘要，可前往文档页编辑并发布
              </Box>
            ) : null}
            {recommend_nodes.length > 0 && (
              <Stack sx={{ fontSize: 14, color: 'text.tertiary', pl: '20px' }}>
                {recommend_nodes
                  ?.sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
                  .slice(0, 4)
                  .map(it => (
                    <Stack
                      direction={'row'}
                      alignItems={'center'}
                      gap={1}
                      key={it.id}
                    >
                      {it.emoji ? (
                        <Box
                          sx={{ fontSize: 14, color: '#2f80f7', flexShrink: 0 }}
                        >
                          {it.emoji}
                        </Box>
                      ) : it.type === 1 ? (
                        <IconWenjianjia
                          sx={{ fontSize: 14, color: '#2f80f7', flexShrink: 0 }}
                        />
                      ) : (
                        <IconWenjian
                          sx={{ fontSize: 14, color: '#2f80f7', flexShrink: 0 }}
                        />
                      )}

                      <Ellipsis sx={{ flex: 1, width: 0 }}>{it.name}</Ellipsis>
                    </Stack>
                  ))}
              </Stack>
            )}
          </Box>
          <Stack justifyContent={'space-between'} sx={{ flexShrink: 0 }}>
            <IconButton
              size='small'
              onClick={e => {
                e.stopPropagation();
                handleRemove?.(item.id!);
              }}
              sx={{
                color: 'text.tertiary',
                ':hover': { color: 'error.main' },
                width: '28px',
                height: '28px',
              }}
            >
              <IconShanchu2 sx={{ fontSize: '12px' }} />
            </IconButton>

            <IconButton
              size='small'
              sx={{
                cursor: 'grab',
                color: 'text.secondary',
                '&:hover': { color: 'primary.main' },
              }}
              {...dragHandleProps}
            >
              <IconDrag sx={{ fontSize: '18px' }} />
            </IconButton>
          </Stack>
        </Stack>
      </Box>
    );
  },
);

export default Item;
