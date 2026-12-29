import Svg, { Path } from 'react-native-svg';
import type { WaMessageStatus } from '../../contracts/whatsapp.ts';
import { useTheme } from '../../theme/theme-context.tsx';

import { iconRules } from '../../theme/tokens.generated.ts';
import { Icon } from '../ui/icon.tsx';

// The delivery mark beside a sent message's time (M10 S3), the same marks as web/src/components/inbox/message-status.tsx:
// clock = sending, one tick = sent, two ticks = delivered, two ticks in the accent colour = read, a warning in danger =
// not sent. The word stays in the message's spoken label, so the mark is never the only carrier of the state.
function Ticks({ double, color }: { double: boolean; color: string }) {
  return (
    <Svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={iconRules.stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {double ? (
        <>
          <Path d="m2 12.5 4.5 4.5L15 7.5" />
          <Path d="m9.5 15.5 1.5 1.5L21 7.5" />
        </>
      ) : (
        <Path d="m5 12.5 4.5 4.5L19 7.5" />
      )}
    </Svg>
  );
}

export function MessageStatus({ status }: { status: WaMessageStatus }) {
  const { colors } = useTheme();
  if (status === 'pending') return <Icon name="clock" size={16} color={colors.inkMuted} />;
  if (status === 'failed') return <Icon name="alert" size={16} color={colors.danger} />;
  if (status === 'read') return <Ticks double color={colors.accent} />;
  return <Ticks double={status === 'delivered'} color={colors.inkMuted} />;
}
