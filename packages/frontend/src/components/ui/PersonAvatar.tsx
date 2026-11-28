import { Avatar } from 'antd';
import { avatarColor } from '@/lib/colors';
import { initials } from '@/lib/format';

interface Props {
  name: string;
  /** @deprecated colour is derived from the name so it matches everywhere (login, header, graphs) */
  seed?: string;
  src?: string | null;
  size?: number;
  dimmed?: boolean;
}

export function PersonAvatar({ name, src, size = 32, dimmed }: Props) {
  return (
    <Avatar
      size={size}
      src={src || undefined}
      style={{
        background: avatarColor(name),
        color: '#fff',
        fontWeight: 600,
        fontSize: Math.max(10, Math.round(size * 0.38)),
        letterSpacing: 0.2,
        flexShrink: 0,
        opacity: dimmed ? 0.55 : 1,
        filter: dimmed ? 'grayscale(.6)' : undefined,
      }}
    >
      {initials(name)}
    </Avatar>
  );
}
