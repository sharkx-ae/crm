import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { NotFoundScreen } from '../components/layout/not-found.tsx';
import { SheetContent } from '../components/layout/sheet.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { TextField } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { notesStore } from '../lib/data/lead-store.ts';
import { t } from '../lib/i18n/index.ts';
import { alertGone } from '../lib/nav/alert-gone.ts';
import { saveThen } from '../lib/nav/save-then.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { RequireSession } from '../lib/session/require-session.tsx';
import { useMe, useSession } from '../lib/session/session-context.tsx';

// Staff only. The note's text goes to the api and nowhere else: never to a log, an audit row or the device.
function NoteSheet() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const router = useRouter();
  const stillOpen = useStillOpen();
  const { api } = useSession();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    await saveThen({
      save: async () => {
        await api.addNote(id, { projectId, text: text.trim() });
        notesStore.bump();
        toast(t('leads.note.saved'));
      },
      stillOpen,
      leave: () => router.back(),
      failed: t('leads.note.failed'),
      inSheet: setError,
      gone: alertGone(t('states.error.title')),
      end: () => setBusy(false),
    });
  };

  return (
    <SheetContent
      title={t('leads.note.title')}
      footer={
        <Button
          variant="primary"
          label={busy ? t('leads.note.saving') : t('leads.note.save')}
          loading={busy}
          disabled={text.trim().length === 0}
          onPress={save}
        />
      }
    >
      <TextField
        label={t('leads.note.title')}
        placeholder={t('leads.note.placeholder')}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={4000}
        autoFocus
      />
      {error ? <Notice icon="alert" text={error} /> : null}
    </SheetContent>
  );
}

// Notes are staff only (`chat.note`): a client user who opens this by a link finds nothing.
function StaffOnly() {
  const staff = useMe().role !== 'client';
  return staff ? <NoteSheet /> : <NotFoundScreen />;
}

export default function LeadNote() {
  return (
    <RequireSession>
      <StaffOnly />
    </RequireSession>
  );
}
