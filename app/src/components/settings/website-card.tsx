import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { clientsChanged, projectSettingsChanged } from '../../lib/data/signal.ts';
import { t } from '../../lib/i18n/index.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { useProject } from '../../lib/session/project-context.tsx';
import { useSession } from '../../lib/session/session-context.tsx';
import {
  websiteChanged,
  websiteMessage,
  websiteOk,
  websiteToSend,
} from '../../lib/settings/website.ts';
import { space } from '../../theme/theme.ts';
import { Card } from '../ui/card.tsx';
import { Text } from '../ui/text.tsx';
import { TextField } from '../ui/text-field.tsx';
import { useToast } from '../ui/toast.tsx';
import { SaveBar } from './save-bar.tsx';
import { useSettingSave } from './use-setting-save.ts';

/** The website above the hours, with its own Save (M17 S4): saving it never sends the hours. */
export function WebsiteCard({
  projectId,
  value,
  saved,
  onChange,
  onSaved,
  onMissing,
}: {
  projectId: string;
  value: string;
  saved: string | null;
  onChange: (value: string) => void;
  onSaved: (website: string | null) => void;
  onMissing: () => void;
}) {
  const { api } = useSession();
  const project = useProject();
  const toast = useToast();
  const stillOpen = useStillOpen();
  const { busy, notice, save } = useSettingSave(t('projectSettings.website.title'), onMissing);
  const [checked, setChecked] = useState(false);
  const dirty = websiteChanged(value, saved);

  const submit = () => {
    setChecked(true);
    if (!websiteOk(value)) return;
    const sent = websiteToSend(value);
    void save(async () => {
      const next = await api.updateWebsite({ projectId, website: sent });
      toast(t(`projectSettings.website.${websiteMessage(sent, next.hasFavicon)}`));
      // The icon is shown on the client project chip and in Client projects.
      projectSettingsChanged.bump();
      clientsChanged.bump();
      if (project.status === 'ready') project.reload();
      if (!stillOpen()) return;
      setChecked(false);
      onSaved(next.website);
    });
  };

  return (
    <Card style={styles.card}>
      <TextField
        label={t('projectSettings.website.title')}
        value={value}
        onChangeText={onChange}
        editable={!busy}
        placeholder={t('projectSettings.website.placeholder')}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={200}
        error={checked && !websiteOk(value) ? t('projectSettings.website.invalid') : null}
      />
      <Text tone="muted">{t('projectSettings.website.help')}</Text>
      <SaveBar
        secondary
        label={t('projectSettings.website.save')}
        dirty={dirty}
        busy={busy}
        notice={notice}
        onSave={submit}
        onDiscard={() => {
          setChecked(false);
          onChange(saved ?? '');
        }}
      />
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: space[3] } });
