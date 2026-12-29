import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Button } from '../components/ui/button.tsx';
import { Chip } from '../components/ui/chip.tsx';
import { OptionRow } from '../components/ui/option-row.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextLink } from '../components/ui/text-link.tsx';
import type { LeadStatus } from '../contracts/common.ts';
import { CONTACT_SORTS } from '../lib/contacts/view.ts';
import {
  contactStore,
  NO_CONTACT_FILTERS,
  useContactFilters,
  useContactTotal,
} from '../lib/data/contact-store.ts';
import { t } from '../lib/i18n/index.ts';
import { RequireRoute } from '../lib/nav/require-route.tsx';
import { space } from '../theme/theme.ts';

const STATUSES: LeadStatus[] = ['new', 'mql', 'sql', 'not_qualified'];

// Filter and sort (M15 S2). A choice applies at once and the list behind follows, as in the Leads filters; the one
// primary button closes the sheet and says how many contacts there are.
function ContactFilterSheet() {
  const router = useRouter();
  const { status, sort } = useContactFilters();
  const total = useContactTotal();
  const dirty = status !== null || sort !== NO_CONTACT_FILTERS.sort;
  return (
    <SheetContent
      title={t('contacts.filter.title')}
      action={
        dirty ? (
          <TextLink
            label={t('contacts.filter.clear')}
            onPress={() => contactStore.setFilters({ status: null, sort: NO_CONTACT_FILTERS.sort })}
          />
        ) : undefined
      }
      footer={
        <Button
          variant="primary"
          label={
            total === null
              ? t('contacts.filter.show')
              : t(total === 1 ? 'contacts.filter.showOne' : 'contacts.filter.showMany', {
                  n: total,
                })
          }
          onPress={() => router.back()}
        />
      }
    >
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('contacts.filter.status')}
        </Text>
        <View style={styles.wrap}>
          <Chip
            label={t('contacts.filter.allStatuses')}
            selected={status === null}
            onPress={() => contactStore.setFilters({ status: null })}
          />
          {STATUSES.map((s) => (
            <Chip
              key={s}
              label={t(`leads.status.${s}`)}
              selected={status === s}
              onPress={() => contactStore.setFilters({ status: s })}
            />
          ))}
        </View>
      </View>
      <View style={styles.group}>
        <Text variant="label" tone="muted">
          {t('contacts.filter.sort')}
        </Text>
        {CONTACT_SORTS.map((s) => (
          <OptionRow
            key={s}
            title={t(`contacts.filter.sorts.${s}`)}
            hint={t(`contacts.filter.sorts.${s}Hint`)}
            selected={sort === s}
            onPress={() => contactStore.setFilters({ sort: s })}
          />
        ))}
      </View>
    </SheetContent>
  );
}

export default function ContactFilter() {
  return (
    <RequireRoute path="/contacts">
      <ContactFilterSheet />
    </RequireRoute>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
