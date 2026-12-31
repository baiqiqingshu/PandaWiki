import { Avatar as MuiAvatar, SxProps } from '@mui/material';
import { ReactNode } from 'react';

interface AvatarProps {
  src?: string;
  className?: string;
  sx?: SxProps;
  errorIcon?: ReactNode;
  errorImg?: ReactNode;
}

const Avatar = (props: AvatarProps) => {
  return (
    <MuiAvatar
      sx={{
        img: { objectFit: 'contain' },
        bgcolor: 'transparent',
        color: 'text.primary',
        ...props.sx,
      }}
      src={props.src}
      variant='square'
    >
      {props.errorIcon || props.errorImg || '册'}
    </MuiAvatar>
  );
};

export default Avatar;
