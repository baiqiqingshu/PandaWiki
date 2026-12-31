import { putApiV1App } from '@/request/App';
import {
  ConstsCopySetting,
  ConstsWatermarkSetting,
  DomainAppDetailResp,
  DomainKnowledgeBaseDetail,
} from '@/request/types';
import { useAppSelector } from '@/store';
import { message } from '@ctzhian/ui';
import { BUSINESS_VERSION_PERMISSION } from '@/constant/version';
import {
  Box,
  FormControlLabel,
  Radio,
  RadioGroup,
  TextField,
  styled,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { FormItem, SettingCardItem } from './Common';

const StyledRadioLabel = styled('div')(({ theme }) => ({
  width: 100,
}));

const WatermarkForm = ({
  data,
  refresh,
}: {
  data?: DomainAppDetailResp;
  refresh: () => void;
}) => {
  const { kb_id } = useAppSelector(state => state.config);
  const [watermarkIsEdit, setWatermarkIsEdit] = useState(false);
  const { control, handleSubmit, setValue, watch } = useForm({
    defaultValues: {
      watermark_setting: data?.settings?.watermark_setting ?? null,
      watermark_content: data?.settings?.watermark_content ?? '',
    },
  });

  const watermarkSetting = watch('watermark_setting');

  const handleSaveWatermark = handleSubmit(values => {
    if (!data?.id || values.watermark_setting === null) return;
    putApiV1App(
      { id: data.id },
      {
        kb_id,
        settings: {
          ...data?.settings,
          watermark_setting: values.watermark_setting,
          watermark_content: values.watermark_content,
        },
      },
    ).then(() => {
      message.success('保存成功');
      setWatermarkIsEdit(false);
      refresh();
    });
  });

  useEffect(() => {
    if (!data) return;
    setValue('watermark_setting', data.settings?.watermark_setting ?? null);
    setValue('watermark_content', data.settings?.watermark_content ?? '');
  }, [data]);

  return (
    <SettingCardItem
      title='水印'
      isEdit={watermarkIsEdit}
      onSubmit={handleSaveWatermark}
      permission={BUSINESS_VERSION_PERMISSION}
    >
      <FormItem label='水印开关'>
        <Controller
          control={control}
          name='watermark_setting'
          render={({ field }) => (
            <RadioGroup
              row
              {...field}
              onChange={e => {
                setWatermarkIsEdit(true);
                field.onChange(e.target.value);
              }}
            >
              <FormControlLabel
                value={ConstsWatermarkSetting.WatermarkVisible}
                control={<Radio size='small' />}
                label={<StyledRadioLabel>显性水印</StyledRadioLabel>}
              />
              <FormControlLabel
                value={ConstsWatermarkSetting.WatermarkHidden}
                control={<Radio size='small' />}
                label={<StyledRadioLabel>隐形水印</StyledRadioLabel>}
              />

              <FormControlLabel
                value={ConstsWatermarkSetting.WatermarkDisabled}
                control={<Radio size='small' />}
                label={<StyledRadioLabel>禁用</StyledRadioLabel>}
              />
            </RadioGroup>
          )}
        />
      </FormItem>
      {watermarkSetting !== ConstsWatermarkSetting.WatermarkDisabled && (
        <FormItem label='水印内容' sx={{ alignItems: 'flex-start' }}>
          <Controller
            control={control}
            name='watermark_content'
            render={({ field }) => (
              <TextField
                fullWidth
                {...field}
                placeholder='请输入水印内容, 支持多行输入'
                multiline
                minRows={2}
                onChange={e => {
                  setWatermarkIsEdit(true);
                  field.onChange(e.target.value);
                }}
              />
            )}
          />
        </FormItem>
      )}
    </SettingCardItem>
  );
};

const CopyForm = ({
  data,
  refresh,
}: {
  data?: DomainAppDetailResp;
  refresh: () => void;
}) => {
  const { kb_id } = useAppSelector(state => state.config);
  const [isEdit, setIsEdit] = useState(false);
  const { control, handleSubmit, setValue } = useForm({
    defaultValues: {
      copy_setting: data?.settings?.copy_setting ?? null,
    },
  });

  const handleSaveWatermark = handleSubmit(values => {
    if (!data?.id || values.copy_setting === null) return;
    putApiV1App(
      { id: data.id },
      {
        kb_id,
        settings: {
          ...data?.settings,
          copy_setting: values.copy_setting,
        },
      },
    ).then(() => {
      refresh();
      message.success('保存成功');
      setIsEdit(false);
    });
  });

  useEffect(() => {
    if (!data) return;
    setValue('copy_setting', data.settings?.copy_setting ?? null);
  }, [data]);

  return (
    <SettingCardItem
      title='内容复制'
      isEdit={isEdit}
      onSubmit={handleSaveWatermark}
    >
      <FormItem label='限制复制' permission={BUSINESS_VERSION_PERMISSION}>
        <Controller
          control={control}
          name='copy_setting'
          render={({ field }) => (
            <RadioGroup
              row
              {...field}
              onChange={e => {
                setIsEdit(true);
                field.onChange(e.target.value);
              }}
            >
              <FormControlLabel
                value={ConstsCopySetting.CopySettingNone}
                control={<Radio size='small' />}
                label={<StyledRadioLabel>不做限制</StyledRadioLabel>}
              />
              <FormControlLabel
                value={ConstsCopySetting.CopySettingAppend}
                control={<Radio size='small' />}
                label={<StyledRadioLabel>增加内容尾巴</StyledRadioLabel>}
              />

              <FormControlLabel
                value={ConstsCopySetting.CopySettingDisabled}
                control={<Radio size='small' />}
                label={<StyledRadioLabel>禁止复制内容</StyledRadioLabel>}
              />
            </RadioGroup>
          )}
        />
      </FormItem>
    </SettingCardItem>
  );
};

const CardSecurity = ({
  data,
  kb,
  refresh,
}: {
  data?: DomainAppDetailResp;
  kb: DomainKnowledgeBaseDetail;
  refresh: () => void;
}) => {
  return (
    <Box
      sx={{
        width: 1000,
        margin: 'auto',
        pb: 4,
      }}
    >
      <WatermarkForm data={data} refresh={refresh} />
      <CopyForm data={data} refresh={refresh} />
    </Box>
  );
};

export default CardSecurity;
