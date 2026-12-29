import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { numberFilter, useChosenNumber, useNumbers } from '../lib/data/number-filter.ts';
import { t } from '../lib/i18n/index.ts';
import { dotTone, numberName, showsPhoneUnderName } from '../lib/inbox/numbers.ts';
import { useClose } from '../lib/nav/use-close.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { type Colors, space } from '../theme/theme.ts';
import { useTheme } from '../theme/theme-context.tsx';

const tones = (colors: Colors) => ({
  blue: colors.yan.blue,
  rose: colors.accent,
  danger: colors.danger,
  faint: colors.inkFaint,
});

// The WhatsApp numbers of the client project (M10 S2): "All numbers" first, then each number with its phone number and
// its connection in words (the dot never carries the meaning alone), and its unread chats at the end. Disconnected
// numbers stay in the list: their old chats can still be read. The choice lives in memory only.
function NumbersSheet() {
  const { colors } = useTheme();
  const close = useClose();
  const numbers = useNumbers();
  const chosen = useChosenNumber();
  const pick = (id: string | null) => {
    numberFilter.choose(id);
    close();
  };
  return (
    <SheetContent title={t('inbox.numbers.title')}>
      <OptionRow
        title={t('inbox.numbers.all')}
        hint={t('inbox.numbers.allHint', { n: numbers.length })}
        selected={chosen === null}
        onPress={() => pick(null)}
      />
      {numbers.map((n) => {
        const state = t(`inbox.numbers.health.${n.health}`);
        const hint = [showsPhoneUnderName(n) ? n.phoneE164 : null, state]
          .filter(Boolean)
          .join(' · ');
        return (
          <OptionRow
            key={n.id}
            title={numberName(n)}
            hint={
              n.unreadChats > 0
                ? `${hint} · ${t('inbox.numbers.unread', { n: n.unreadChats })}`
                : hint
            }
            selected={chosen === n.id}
            onPress={() => pick(n.id)}
            leading={
              <View style={[styles.dot, { backgroundColor: tones(colors)[dotTone(n.health)] }]} />
            }
          />
        );
      })}
      {numbers.length === 0 ? <Text tone="muted">{t('inbox.numbers.none')}</Text> : null}
    </SheetContent>
  );
}

export default function InboxNumbers() {
  return (
    <RequireSession>
      <NumbersSheet />
    </RequireSession>
  );
}

const styles = StyleSheet.create({
  dot: { width: 12, height: 12, borderRadius: 6, marginEnd: space[1] },
});
