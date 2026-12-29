import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { Screen } from '../components/layout/screen.tsx';
import { AppointmentField } from '../components/leads/appointment-field.tsx';
import { ErrorState } from '../components/states/error-state.tsx';
import { LoadingState } from '../components/states/loading-state.tsx';
import { Notice } from '../components/states/notice.tsx';
import { Button } from '../components/ui/button.tsx';
import { Text } from '../components/ui/text.tsx';
import { TextField, type TextFieldProps } from '../components/ui/text-field.tsx';
import { useToast } from '../components/ui/toast.tsx';
import type { StaffLeadRow, UpdateLeadRequest } from '../contracts/leads.ts';
import { ApiError, isSessionOver } from '../lib/api/error.ts';
import { saveErrorMessage } from '../lib/api/error-message.ts';
import { appointmentStore } from '../lib/data/appointment-store.ts';
import { contactStore } from '../lib/data/contact-store.ts';
import { inboxStore } from '../lib/data/inbox-store.ts';
import { leadStore } from '../lib/data/lead-store.ts';
import { taskStore } from '../lib/data/task-store.ts';
import { useResource } from '../lib/data/use-resource.ts';
import { dayIn } from '../lib/format/day-range.ts';
import { t } from '../lib/i18n/index.ts';
import {
  answerLost,
  type EditField,
  type EditForm,
  fieldErrors,
  fieldsToSave,
  formOf,
  LIMITS,
  showsSent,
  TEXT_FIELDS,
  type TextFieldName,
  updateOf,
} from '../lib/leads/edit.ts';
import { leadGone } from '../lib/leads/lead-gone.ts';
import { leadSaved } from '../lib/leads/lead-saved.ts';
import { onceAtATime } from '../lib/nav/once.ts';
import { RequireLead } from '../lib/nav/require-lead.tsx';
import { useLeaveGuard } from '../lib/nav/use-leave-guard.ts';
import { useLeaveInFront } from '../lib/nav/use-leave-in-front.ts';
import { useStillOpen } from '../lib/nav/use-still-open.ts';
import { useOffline } from '../lib/net/use-offline.ts';
import { useProject } from '../lib/session/project-context.tsx';
import { useSession } from '../lib/session/session-context.tsx';

// Edit a lead (M24 S8), staff only: the web's seven fields in its order, limits and words. A pushed screen, not a sheet.
// Fresh values are read each time it opens. Only what changed is sent, and nothing is ever sent again by itself.
function EditLead() {
  const { id, projectId } = useLocalSearchParams<{ id: string; projectId: string }>();
  const toast = useToast();
  const goBack = useLeaveInFront('/leads');
  const { api } = useSession();
  const project = useProject();
  // The appointment is shown and typed in the zone of the lead's client project: no form before it is known.
  const zone =
    project.status === 'ready'
      ? project.options.find((o) => o.id === projectId)?.timezone
      : undefined;
  const detail = useResource(`edit|${id}|${projectId}`, async () => ({
    epoch: leadStore.epoch(),
    data: await api.lead(id, projectId),
  }));

  const gone =
    detail.status === 'error' &&
    detail.error instanceof ApiError &&
    detail.error.code === 'NOT_FOUND';
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it is found to be gone
  useEffect(() => {
    if (!gone) return;
    toast(t('leads.toast.gone'), 'error');
    leadGone(id, leadStore.epoch());
    goBack();
  }, [gone]);

  const lead =
    detail.status === 'ready' && detail.data.data.view === 'staff' ? detail.data.data.lead : null;
  if (lead && zone) return <Form id={id} projectId={projectId} lead={lead} zone={zone} />;
  return (
    <Screen edges={['bottom']}>
      {detail.status === 'error' && !gone ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : project.status === 'error' ? (
        <ErrorState error={project.error} onRetry={project.reload} />
      ) : (
        <LoadingState rows={4} />
      )}
    </Screen>
  );
}

type Errors = Partial<Record<EditField, string>>;

const KEYBOARD: Partial<Record<TextFieldName, Partial<TextFieldProps>>> = {
  name: { autoCapitalize: 'words' },
  phone: { keyboardType: 'phone-pad', ltr: true },
  email: { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, ltr: true },
};

function Form({
  id,
  projectId,
  lead,
  zone,
}: {
  id: string;
  projectId: string;
  lead: StaffLeadRow;
  zone: string;
}) {
  const router = useRouter();
  const { api } = useSession();
  const toast = useToast();
  const offline = useOffline();
  const stillOpen = useStillOpen();
  const goBack = useLeaveInFront('/leads');
  const [start] = useState(() => formOf(lead, zone));
  const [form, setForm] = useState<EditForm>(start);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unsure, setUnsure] = useState<readonly EditField[]>([]);
  const [once] = useState(onceAtATime);
  const saved = useRef(false); // nothing is sent again while the screen slides away
  const dirty = fieldsToSave(start, form, unsure).length > 0;
  const leave = useLeaveGuard(dirty);
  const inputs = useRef<Partial<Record<TextFieldName, { focus: () => void } | null>>>({});

  // After a refused save, the first field with an error gets the cursor, which also brings it into view. Only then: an
  // error cleared by typing must not move the cursor to the next one.
  const refused = useRef(false);
  useEffect(() => {
    if (busy || !refused.current) return;
    refused.current = false;
    const first = TEXT_FIELDS.find((f) => errors[f]);
    if (first) inputs.current[first]?.focus();
  }, [errors, busy]);
  // Nothing may write into this form after the screen is gone.
  useEffect(() => () => appointmentStore.clear(), []);

  const set = (patch: Partial<EditForm>, field: EditField) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const pick = (part: 'day' | 'time') => {
    appointmentStore.set({
      projectId,
      part,
      value: part === 'day' ? form.day || dayIn(zone, new Date()) : form.time || '09:00',
      onPick: (value) => set({ [part]: value }, 'appointment'),
    });
    router.push('/appointment-pick');
  };

  const close = () => {
    if (!stillOpen()) return;
    leave();
    goBack();
  };

  /** Saved, as the api said or as the lead shows when it is read again. */
  const done = (message: string, next: StaffLeadRow, epoch: number) => {
    saved.current = true;
    // After a change of client project or a sign-out nothing of before is said.
    if (epoch === leadStore.epoch()) toast(message);
    leadSaved(api, id, projectId, next, epoch);
    close();
  };
  const gone = (epoch: number) => {
    saved.current = true;
    if (epoch === leadStore.epoch()) toast(t('leads.toast.gone'), 'error');
    leadGone(id, epoch);
    close();
  };
  const tell = (message: string) => {
    if (stillOpen()) setNotice(message);
    else Alert.alert(t('leads.edit.title'), message);
  };

  /** The answer was lost: read the lead again, and close only if it shows what was typed. Never send again. */
  const lookAgain = async (body: UpdateLeadRequest, error: unknown, epoch: number) => {
    try {
      const now = await api.lead(id, projectId);
      if (now.view === 'staff' && showsSent(body, now.lead, zone))
        return done(t('leads.toast.edited'), now.lead, epoch);
      if (epoch === leadStore.epoch()) leadStore.set(id, now);
    } catch (again) {
      if (isSessionOver(again)) return;
      if (again instanceof ApiError && again.code === 'NOT_FOUND') return gone(epoch);
    }
    // Not seen as saved, yet it may still land, or be stored in a form that was not recognised: what was sent stays
    // saveable, also with the old text typed back.
    setUnsure(Object.keys(body).filter((key) => key !== 'projectId') as EditField[]);
    // It may still be saved: the lists ask again when they are next shown.
    contactStore.bump();
    inboxStore.bump();
    leadStore.touch();
    taskStore.touch();
    tell(saveErrorMessage(error, t('common.saveFailed')));
  };

  const save = async () => {
    if (saved.current) return;
    const body = updateOf(projectId, start, form, unsure);
    if (!body) {
      setErrors({ appointment: t('leads.edit.errors.appointment_invalid') });
      return;
    }
    setBusy(true);
    setNotice(null);
    setErrors({});
    const epoch = leadStore.epoch();
    try {
      const res = await api.updateLead(id, body);
      done(t(res.changed ? 'leads.toast.edited' : 'leads.toast.editedNone'), res.lead, epoch);
    } catch (e) {
      if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell the next person
      const fields = fieldErrors(e);
      if (e instanceof ApiError && e.code === 'NOT_FOUND') gone(epoch);
      else if (answerLost(e)) await lookAgain(body, e, epoch);
      else if (fields && stillOpen()) {
        const words: Errors = {};
        for (const field of TEXT_FIELDS) {
          const code = fields[field];
          if (code) words[field] = t(`leads.edit.errors.${code}`);
        }
        refused.current = true;
        setErrors(words);
      } else {
        const code = fields && Object.values(fields)[0];
        tell(code ? t(`leads.edit.errors.${code}`) : saveErrorMessage(e, t('common.saveFailed')));
      }
    }
    if (stillOpen()) setBusy(false);
  };

  const field = (name: TextFieldName) => (
    <TextField
      key={name}
      ref={(node) => {
        inputs.current[name] = node;
      }}
      label={t(`leads.edit.${name}`)}
      value={form[name]}
      onChangeText={(value) => set({ [name]: value }, name)}
      error={errors[name]}
      maxLength={LIMITS[name]}
      editable={!busy}
      autoComplete="off"
      {...KEYBOARD[name]}
    />
  );

  return (
    <Screen
      edges={['bottom']}
      footer={
        dirty ? (
          <>
            {offline ? <Notice icon="offline" text={t('common.offlineSave')} /> : null}
            {notice ? <Notice icon="alert" text={notice} /> : null}
            <Button
              variant="primary"
              label={t(busy ? 'leads.edit.saving' : 'leads.edit.save')}
              loading={busy}
              disabled={offline}
              onPress={() => void once(save)}
            />
          </>
        ) : undefined
      }
    >
      <Text tone="muted">{t('leads.edit.sharedHint')}</Text>
      {TEXT_FIELDS.map(field)}
      <AppointmentField
        day={form.day}
        time={form.time}
        zone={zone}
        error={errors.appointment ?? null}
        disabled={busy}
        onPick={pick}
        onClear={() => set({ day: '', time: '' }, 'appointment')}
      />
    </Screen>
  );
}

export default function LeadEditRoute() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  return (
    <RequireLead action="lead.update" projectId={projectId}>
      <EditLead />
    </RequireLead>
  );
}
