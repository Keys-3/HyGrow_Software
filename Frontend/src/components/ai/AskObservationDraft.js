import { useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { captureAuthSession } from '../../services/authHeaders';
import { createDeviceCycleObservation } from '../../services/ownedDevices';
import { useDeviceDirectory } from '../../store/deviceDirectory';
import { borderRadius, spacing, typography, useThemeColors } from '../../theme/theme';
import { PressableScale } from '../PressableScale';

export function observationDraftText(question) {
  if (/^(?:log|record|save)(?: a| an| my)? (?:plant |crop )?(?:note|observation)[.?!]*$/i.test(question.trim())) return '';
  const match = question.match(/^\s*(?:log|record|save)(?: a| an| my)? (?:plant |crop )?(?:note|observation)\s*:\s*([\s\S]*)$/i);
  return match ? match[1].trim() : null;
}

export function AskObservationDraft({ uid, target, initialText, onClose, onSaved }) {
  const theme = useThemeColors();
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef(null);
  const sending = useRef(false);
  const styles = createStyles(theme);

  async function save() {
    const isCurrent = captureAuthSession(uid);
    const directory = useDeviceDirectory.getState();
    const device = directory.devices.find(item => item.deviceId === target.deviceId);
    if (!isCurrent() || sending.current || !text.trim()) return;
    if (directory.uid !== uid || directory.activeDeviceId !== target.deviceId || device?.activeCycleId !== target.cycleId) {
      setError('The selected crop changed. Close this draft and start again for the active crop.');
      return;
    }
    const request = attempt.current ?? { id: randomUUID(), notes: text.trim(), stage: '' };
    attempt.current = request;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await createDeviceCycleObservation(target.deviceId, target.cycleId, request);
      if (isCurrent()) onSaved(target);
    } catch (failure) {
      if (isCurrent()) setError(failure.status === 409 ? 'This crop is no longer active.' : 'Could not confirm the save. Retry to check this same note.');
    } finally {
      sending.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  return (
    <Modal transparent visible animationType="fade" onRequestClose={busy ? undefined : onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View accessibilityViewIsModal style={styles.card} testID="ask-observation-draft">
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <Text role="heading" aria-level={2} style={styles.title}>Review plant observation</Text>
            <Text style={styles.destination}>{target.label} · Plant Logs</Text>
            <TextInput accessibilityLabel="Observation notes" multiline editable={!busy && !attempt.current}
              maxLength={2000} value={text} onChangeText={setText} placeholder="What did you observe?"
              placeholderTextColor={theme.textSecondary} style={styles.input} />
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <PressableScale accessibilityRole="button" style={styles.button} disabled={busy} onPress={onClose}>
                <Text style={styles.cancel}>Cancel</Text>
              </PressableScale>
              <PressableScale accessibilityRole="button" style={[styles.button, styles.save, (busy || !text.trim()) && styles.disabled]}
                disabled={busy || !text.trim()} onPress={save}>
                <Text style={styles.saveText}>{busy ? 'Saving…' : attempt.current ? 'Retry save' : 'Save to Plant Logs'}</Text>
              </PressableScale>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = theme => StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.overlay, padding: spacing.md },
  card: { width: '100%', maxWidth: 500, maxHeight: '85%', backgroundColor: theme.surface,
    borderRadius: borderRadius.xl, borderWidth: 1, borderColor: theme.border },
  content: { gap: spacing.sm, padding: spacing.lg },
  title: { ...typography.h2, color: theme.text },
  destination: { ...typography.bodySmall, color: theme.textSecondary },
  input: { ...typography.body, color: theme.text, minHeight: 110, maxHeight: 220, textAlignVertical: 'top',
    borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.md, padding: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm },
  button: { minHeight: 44, paddingHorizontal: spacing.md, borderRadius: borderRadius.md,
    justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: theme.border },
  cancel: { ...typography.bodySmall, color: theme.text, fontWeight: '600' },
  save: { backgroundColor: theme.primary, borderColor: theme.primary },
  saveText: { ...typography.bodySmall, color: theme.adapt('#142218', '#FFFFFF'), fontWeight: '700' },
  disabled: { opacity: 0.55 },
  error: { ...typography.bodySmall, color: theme.danger },
});
