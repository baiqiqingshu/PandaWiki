import NoData from '@/assets/images/nodata.png';
import {
  deleteApiV1KnowledgeBaseUserDelete,
  getApiV1KnowledgeBaseUserList,
  patchApiV1KnowledgeBaseUserUpdate,
} from '@/request/KnowledgeBase';
import {
  deleteApiProV1TokenDelete,
  getApiProV1TokenList,
  patchApiProV1TokenUpdate,
  postApiProV1TokenCreate,
} from '@/request/pro/ApiToken';
import {
  GithubComChaitinPandaWikiProApiTokenV1APITokenListItem,
  GithubComChaitinPandaWikiProApiTokenV1CreateAPITokenReq,
} from '@/request/pro/types';
import {
  ConstsUserKBPermission,
  V1KBUserListItemResp,
  V1KBUserUpdateReq,
} from '@/request/types';
import { useAppSelector } from '@/store';
import { setRefreshAdminRequest } from '@/store/slices/config';
import { copyText } from '@/utils';
import { Ellipsis, message, Modal } from '@ctzhian/ui';
import { IconIcon_tool_close, IconTianjiachengyuan } from '@panda-wiki/icons';
import InfoIcon from '@mui/icons-material/Info';
import {
  Box,
  Button,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useDispatch } from 'react-redux';
import AddRole from './AddRole';
import { Form, FormItem, SettingCardItem } from './Common';
import { PROFESSION_VERSION_PERMISSION } from '@/constant/version';

type ApiTokenPermission =
  GithubComChaitinPandaWikiProApiTokenV1CreateAPITokenReq['permission'];

const ApiToken = ({ kb_id }: { kb_id: string }) => {
  const [addOpen, setAddOpen] = useState(false);
  const [secret, setSecret] = useState('');
  const [apiTokenList, setApiTokenList] = useState<
    GithubComChaitinPandaWikiProApiTokenV1APITokenListItem[]
  >([]);
  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
  } = useForm({
    defaultValues: {
      name: '',
      perm: ConstsUserKBPermission.UserKBPermissionDocManage,
    },
  });

  const onDeleteApiToken = (id: string, name: string) => {
    Modal.confirm({
      title: '撤销 API Token',
      content: (
        <>
          确定撤销{' '}
          <Box component='span' sx={{ fontWeight: 700, color: 'text.primary' }}>
            {name}
          </Box>{' '}
          这个 API Token 吗？
        </>
      ),
      okButtonProps: {
        color: 'error',
      },
      onOk: () => {
        return deleteApiProV1TokenDelete({
          id,
          kb_id,
        }).then(() => {
          message.success('撤销成功');
          getApiTokenList();
        });
      },
    });
  };

  const onUpdateApiToken = (id: string, permission: ApiTokenPermission) => {
    patchApiProV1TokenUpdate({
      id,
      kb_id,
      permission,
    }).then(() => {
      message.success('更新成功');
      getApiTokenList();
    });
  };

  const onConfirmAdd = handleSubmit(async data => {
    const result = await postApiProV1TokenCreate({
      kb_id,
      name: data.name.trim(),
      permission: data.perm as ApiTokenPermission,
    });
    setAddOpen(false);
    if (
      result &&
      typeof result === 'object' &&
      'token' in result &&
      typeof result.token === 'string' &&
      result.token
    ) {
      setSecret(result.token);
    } else {
      message.error('未获取到令牌，请撤销后重新创建');
    }
    getApiTokenList();
  });

  const getApiTokenList = () => {
    getApiProV1TokenList({
      kb_id,
    }).then(res => {
      setApiTokenList(res || []);
    });
  };

  useEffect(() => {
    getApiTokenList();
  }, [kb_id]);

  useEffect(() => {
    if (!addOpen) reset();
  }, [addOpen]);

  return (
    <SettingCardItem
      title='API Token'
      extra={
        <Stack direction={'row'} alignItems={'center'}>
          <Button
            color='primary'
            size='small'
            onClick={() => setAddOpen(true)}
            sx={{ textTransform: 'none' }}
          >
            创建 API Token
          </Button>
        </Stack>
      }
    >
      <Box
        sx={{
          borderRadius: '10px',
          border: '1px solid',
          borderColor: 'divider',
          overflow: 'auto',
          maxHeight: 300,
        }}
      >
        {apiTokenList.map(it => (
          <Stack
            key={it.id}
            direction={'row'}
            alignItems={'center'}
            gap={3}
            justifyContent={'space-between'}
            sx={{
              px: 2,
              py: 1,
              borderBottom: '1px solid',
              borderColor: 'divider',
              '&:last-of-type': {
                borderBottom: 'none',
              },
            }}
          >
            <Stack
              direction={'row'}
              alignItems={'center'}
              gap={2}
              sx={{ flex: 1, minWidth: 0 }}
            >
              <Ellipsis sx={{ fontSize: 14 }}>{it.name}</Ellipsis>
            </Stack>
            <Box sx={{ color: 'text.secondary', fontSize: 12 }}>
              {it.created_at && new Date(it.created_at).toLocaleString()}
            </Box>

            <Stack direction={'row'} alignItems={'center'}>
              <Select
                size='small'
                sx={{ width: 120 }}
                value={it.permission}
                onChange={e =>
                  onUpdateApiToken(it.id!, e.target.value as ApiTokenPermission)
                }
              >
                <MenuItem
                  value={ConstsUserKBPermission.UserKBPermissionFullControl}
                >
                  完全控制
                </MenuItem>
                <MenuItem
                  value={ConstsUserKBPermission.UserKBPermissionDocManage}
                >
                  文档管理
                </MenuItem>
                <MenuItem
                  disabled
                  value={ConstsUserKBPermission.UserKBPermissionDataOperate}
                >
                  数据运营（历史权限）
                </MenuItem>
              </Select>
            </Stack>

            <Button
              color='error'
              onClick={() => onDeleteApiToken(it.id!, it.name!)}
            >
              撤销
            </Button>
          </Stack>
        ))}

        {apiTokenList.length === 0 && (
          <Stack
            alignItems={'center'}
            sx={{ my: 2, fontSize: 14, color: 'text.tertiary' }}
          >
            <img src={NoData} width={104} />
            <Box>暂无数据</Box>
          </Stack>
        )}
      </Box>
      <Modal
        open={!!secret}
        title='API Token 已创建'
        onCancel={() => setSecret('')}
        onOk={() => setSecret('')}
        okText='我已保存'
      >
        <Stack gap={2}>
          <Box>令牌仅展示一次，请立即复制并妥善保存。</Box>
          <Box component='code' sx={{ overflowWrap: 'anywhere' }}>
            {secret}
          </Box>
          <Button onClick={() => copyText(secret)}>复制令牌</Button>
        </Stack>
      </Modal>
      <Modal
        open={addOpen}
        onCancel={() => !isSubmitting && setAddOpen(false)}
        title='创建 API Token'
        okButtonProps={{ disabled: isSubmitting }}
        onOk={onConfirmAdd}
      >
        <Form vertical>
          <FormItem label='API Token 备注' required>
            <Controller
              control={control}
              name='name'
              rules={{
                required: 'API Token 备注不能为空',
                validate: value => !!value.trim() || 'API Token 备注不能为空',
                maxLength: { value: 100, message: '备注不能超过 100 个字符' },
              }}
              render={({ field }) => (
                <TextField
                  {...field}
                  fullWidth
                  placeholder='请输入'
                  helperText={errors.name?.message}
                  error={!!errors.name}
                />
              )}
            />
          </FormItem>
          <FormItem label='权限'>
            <Controller
              control={control}
              name='perm'
              render={({ field }) => {
                return (
                  <Select
                    {...field}
                    sx={{ height: 52 }}
                    fullWidth
                    onChange={e =>
                      field.onChange(
                        e.target.value as V1KBUserUpdateReq['perm'],
                      )
                    }
                  >
                    <MenuItem
                      value={ConstsUserKBPermission.UserKBPermissionFullControl}
                    >
                      完全控制
                    </MenuItem>

                    <MenuItem
                      value={ConstsUserKBPermission.UserKBPermissionDocManage}
                    >
                      文档管理
                    </MenuItem>
                  </Select>
                );
              }}
            ></Controller>
          </FormItem>
        </Form>
      </Modal>
    </SettingCardItem>
  );
};

const CardKB = () => {
  const { kb_id, license, user, kbDetail } = useAppSelector(
    state => state.config,
  );
  const dispatch = useDispatch();

  const [addOpen, setAddOpen] = useState(false);
  const [adminList, setAdminList] = useState<V1KBUserListItemResp[]>([]);

  const getUserList = () => {
    getApiV1KnowledgeBaseUserList({
      kb_id,
    }).then(res => {
      setAdminList(res || []);
    });
  };

  const isPro = useMemo(() => {
    return PROFESSION_VERSION_PERMISSION.includes(license.edition!);
  }, [license.edition]);

  useEffect(() => {
    if (!kb_id) return;
    getUserList();
  }, [kb_id]);

  useEffect(() => {
    dispatch(setRefreshAdminRequest(getUserList));
  }, []);

  const onDeleteUser = (id: string) => {
    Modal.confirm({
      title: '删除管理员',
      content: '确定删除该管理员吗？',
      okButtonProps: {
        color: 'error',
      },
      onOk: () => {
        deleteApiV1KnowledgeBaseUserDelete({
          kb_id,
          user_id: id,
        }).then(() => {
          getUserList();
          message.success('删除成功');
        });
      },
    });
  };

  const onUpdateUserPermission = (
    id: string,
    perm: V1KBUserUpdateReq['perm'],
  ) => {
    patchApiV1KnowledgeBaseUserUpdate({
      kb_id,
      user_id: id,
      perm,
    }).then(() => {
      getUserList();
      message.success('更新成功');
    });
  };

  return (
    <Box
      sx={{
        width: 1000,
        margin: 'auto',
        pb: 4,
      }}
    >
      <SettingCardItem
        title='Wiki 站管理员'
        extra={
          <Button
            size='small'
            startIcon={<IconTianjiachengyuan />}
            onClick={() => setAddOpen(true)}
            sx={{ color: 'primary.main' }}
          >
            添加 Wiki 站管理员
          </Button>
        }
      >
        <Box
          sx={{
            borderRadius: '10px',
            border: '1px solid',
            borderColor: 'divider',
            overflow: 'auto',
            maxHeight: 300,
          }}
        >
          {adminList.map((it, idx) => (
            <Stack
              key={idx}
              direction={'row'}
              alignItems={'center'}
              gap={8}
              justifyContent={'space-between'}
              sx={{
                px: 2,
                py: 1,
                borderBottom: '1px solid',
                borderColor: 'divider',
                '&:last-of-type': {
                  borderBottom: 'none',
                },
              }}
            >
              <Stack
                direction={'row'}
                alignItems={'center'}
                gap={2}
                sx={{ flex: 1, minWidth: 0 }}
              >
                {/* <Avatar sx={{ width: 20, height: 20 }} /> */}
                <Ellipsis sx={{ fontSize: 14 }}>{it.account}</Ellipsis>
              </Stack>

              <Stack direction={'row'} alignItems={'center'}>
                <Select
                  size='small'
                  sx={{ width: 180 }}
                  value={it.perms}
                  disabled={!isPro || it.role === 'admin'}
                  onChange={e =>
                    onUpdateUserPermission(
                      it.id!,
                      e.target.value as V1KBUserUpdateReq['perm'],
                    )
                  }
                >
                  <MenuItem
                    value={ConstsUserKBPermission.UserKBPermissionFullControl}
                  >
                    完全控制
                  </MenuItem>
                  <MenuItem
                    value={ConstsUserKBPermission.UserKBPermissionDocManage}
                  >
                    文档管理
                  </MenuItem>
                  <MenuItem
                    disabled
                    value={ConstsUserKBPermission.UserKBPermissionDataOperate}
                  >
                    数据运营（历史权限）
                  </MenuItem>
                </Select>

                <Tooltip
                  title={
                    it.role === 'admin'
                      ? '超级管理员不可被修改权限'
                      : '专业版可用'
                  }
                  placement='top'
                  arrow
                >
                  <InfoIcon
                    sx={{
                      color: 'text.secondary',
                      fontSize: 14,
                      ml: 1,
                      visibility:
                        !isPro || it.role === 'admin' ? 'visible' : 'hidden',
                    }}
                  />
                </Tooltip>
              </Stack>

              <Tooltip
                title={it.role === 'admin' ? '超级管理员不可被删除' : ''}
                placement='top'
                arrow
              >
                <IconIcon_tool_close
                  sx={{
                    fontSize: 16,
                    cursor: it.role === 'admin' ? 'not-allowed' : 'pointer',
                    color: it.role === 'admin' ? 'text.disabled' : 'error.main',
                  }}
                  onClick={() => {
                    if (it.role === 'admin') return;
                    onDeleteUser(it.id!);
                  }}
                />
              </Tooltip>
            </Stack>
          ))}
        </Box>
      </SettingCardItem>

      {kb_id &&
        (user.role === 'admin' ||
          kbDetail?.perm ===
            ConstsUserKBPermission.UserKBPermissionFullControl) && (
          <ApiToken key={kb_id} kb_id={kb_id} />
        )}

      <AddRole
        open={addOpen}
        selectedIds={adminList.map(it => it.id!)}
        onCancel={() => setAddOpen(false)}
        onOk={() => {
          getUserList();
          setAddOpen(false);
        }}
      />
    </Box>
  );
};

export default CardKB;
