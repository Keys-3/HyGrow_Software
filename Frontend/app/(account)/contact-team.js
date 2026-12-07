import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CircleHelp, FileText, Mail, Send, UsersRound } from 'lucide-react-native';
import { BrandIcon } from '../../src/components/BrandIcon';
import { SettingsCard, SettingsPage } from '../../src/components/SettingsLayout';
import { sendContactMessage } from '../../src/services/contactMessages';
import useAppStore from '../../src/store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../../src/theme/theme';

const tabs = [
  { id: 'team', label: 'Our Team', shortLabel: 'Team', icon: UsersRound },
  { id: 'contact', label: 'Contact Us', shortLabel: 'Contact', icon: Mail },
  { id: 'faq', label: 'FAQ', icon: CircleHelp },
  { id: 'legal', label: 'Legal', icon: FileText },
];
const team = [
  { name: 'Prithvi Singh', initials: 'PS', role: 'Software Developer' },
  { name: 'Vaibhav Sharma', initials: 'VS', role: 'Hardware Developer' },
  { name: 'Samarth Sharma', initials: 'SS', role: 'AI Developer' },
  { name: 'Ekta Jain', initials: 'EJ', role: 'Team Lead' },
];
const questions = [
  { title: 'How does HyGrow use sensor data?', text: 'HyGrow reads data from your IoT sensors to provide real-time updates and AI-driven insights on your crops.' },
  { title: 'Can I sell my produce on HyGrow?', text: 'Yes. Farmers can list produce in the Market, where customers can buy it directly.' },
  { title: 'How do I change my farm details?', text: 'Open Settings, choose View account, then select Edit profile to update your farm name, location, and other details.' },
];
const terms = [
  { title: 'Introduction', text: 'Welcome to HyGrow. By accessing our app, you agree to these Terms and Conditions. Please read them carefully.' },
  { title: 'Use of Service', text: 'You must use this app responsibly and in accordance with all local laws. Any misuse may result in account termination.' },
  { title: 'Data Privacy', text: 'Your sensor and personal data are stored securely. We do not sell your data to third parties. By using the app, you consent to our data processing practices necessary for providing our services.' },
  { title: 'Market Transactions', text: 'HyGrow acts as a platform connecting farmers and customers. We are not responsible for the quality, safety, or legality of the items advertised.' },
  { title: 'Limitation of Liability', text: 'In no event shall HyGrow or its team be liable for any indirect, incidental, or consequential damages arising out of your use of the app.' },
];
const emptyForm = { name: '', email: '', subject: '', message: '' };

export default function ContactTeamScreen() {
  const { intent } = useLocalSearchParams();
  const user = useAppStore(state => state.user);
  const deletionRequest = intent === 'account-deletion';
  const draft = deletionRequest && user?.id ? {
    name: user.name || '',
    email: user.email || '',
    subject: 'Request to delete my HyGrow account',
    message: `Hello HyGrow team,\n\nPlease delete my HyGrow account and associated personal data. My account ID is ${user.id}.\n\nPlease let me know if you need anything else to verify my request. Thank you.`,
  } : emptyForm;
  return <ContactTeamForm key={deletionRequest ? `deletion:${user?.id ?? ''}` : 'support'} draft={draft} deletionRequest={deletionRequest} />;
}

function ContactTeamForm({ draft, deletionRequest }) {
  const router = useRouter();
  const theme = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 600 * Math.max(1, fontScale);
  const styles = useMemo(() => createStyles(theme, compact), [theme, compact]);
  const [activeTab, setActiveTab] = useState(deletionRequest ? 'contact' : 'team');
  const [form, setForm] = useState(draft);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState(null);
  const sendingRef = useRef(false);
  const tabRefs = useRef({});

  function navigateTabs(event, index) {
    const last = tabs.length - 1;
    const destinations = { ArrowLeft: index === 0 ? last : index - 1, ArrowRight: index === last ? 0 : index + 1, Home: 0, End: last };
    const nextIndex = destinations[event.nativeEvent.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  async function send() {
    if (sendingRef.current) return;
    const { name, email, subject, message } = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]));
    if (!name || !email || !subject || !message) {
      setStatus({ error: true, text: 'Fill in all fields before sending.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus({ error: true, text: 'Enter a valid email address.' });
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setStatus(null);
    try {
      await sendContactMessage({ subject, text: `From: ${name} (${email})\n\nMessage:\n${message}`, replyTo: email });
      setForm(emptyForm);
      setStatus({ error: false, text: 'Your message was sent to the HyGrow team.' });
    } catch (error) {
      setStatus({ error: true, text: error.message || 'Could not send your message. Please try again.' });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  function field(key, label, options = {}) {
    const sharedRow = !compact && (key === 'name' || key === 'email');
    return <View style={[styles.inputGroup, sharedRow && styles.sharedField]}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput accessibilityLabel={label} aria-required={true} editable={!sending}
        value={form[key]} onChangeText={value => setForm(previous => ({ ...previous, [key]: value }))}
        style={[styles.input, options.multiline && styles.textArea]} {...options} />
    </View>;
  }

  function textSections(items, numbered = false) {
    return items.map(({ title, text }, index) => <View key={title} style={[styles.textSection, index > 0 && styles.separated]}>
      <Text role="heading" aria-level={3} style={styles.sectionTitle}>{numbered ? `${index + 1}. ${title}` : title}</Text>
      <Text style={styles.body}>{text}</Text>
    </View>);
  }

  return <SettingsPage title="Support & Info" backLabel="Back" keyboardAware testID="support-page"
    onBack={() => router.canGoBack() ? router.back() : router.replace('/settings')}
    contentContainerStyle={styles.page} actions={<BrandIcon size={compact ? 40 : 52} />}>
    <View accessibilityRole="tablist" accessibilityLabel="Support sections" style={styles.tabs}>
      {tabs.map(({ id, label, shortLabel, icon: Icon }, index) => {
        const selected = activeTab === id;
        return <Pressable key={id} ref={element => { tabRefs.current[id] = element; }} nativeID={`support-tab-${id}`}
          accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }} aria-controls="support-panel"
          onPress={() => setActiveTab(id)}
          {...(Platform.OS === 'web' && { tabIndex: selected ? 0 : -1, onKeyDown: event => navigateTabs(event, index) })}
          style={({ pressed }) => [styles.tab, selected && styles.selectedTab, pressed && styles.pressed]}>
          {!compact && <Icon size={17} color={selected ? theme.primary : theme.textSecondary} />}
          <Text style={[styles.tabLabel, selected && styles.selectedLabel]}>{compact ? shortLabel ?? label : label}</Text>
        </Pressable>;
      })}
    </View>

    <View role="tabpanel" nativeID="support-panel" aria-labelledby={`support-tab-${activeTab}`} style={styles.panel}>
      {activeTab === 'team' && <>
        <Text role="heading" aria-level={2} style={styles.heading}>Meet the creators</Text>
        <View style={styles.teamGrid}>
          {team.map(member => <SettingsCard key={member.name} style={styles.member}>
            <View accessible={false} aria-hidden style={styles.avatar}><Text style={styles.initials}>{member.initials}</Text></View>
            <View style={styles.memberCopy}>
              <Text role="heading" aria-level={3} style={styles.memberName}>{member.name}</Text>
              <Text style={styles.role}>{member.role}</Text>
            </View>
          </SettingsCard>)}
        </View>
      </>}

      {activeTab === 'contact' && <>
        <View style={styles.intro}>
          <Text role="heading" aria-level={2} style={styles.heading}>Contact the team</Text>
          <Text style={styles.body}>{deletionRequest ? 'Review your account deletion request before sending it to the team.'
            : 'Tell us how we can help. We’ll reply to the email address you provide.'}</Text>
        </View>
        <SettingsCard style={styles.form}>
          <View style={styles.fieldsRow}>
            {field('name', 'Name', { autoComplete: 'name', maxLength: 120 })}
            {field('email', 'Email', { autoComplete: 'email', keyboardType: 'email-address', autoCapitalize: 'none', maxLength: 254 })}
          </View>
          {field('subject', 'Subject', { maxLength: 200 })}
          {field('message', 'Message', { multiline: true, maxLength: 9500 })}
          {status && <Text role={status.error ? 'alert' : 'status'} accessibilityLiveRegion="polite"
            style={[styles.status, status.error && styles.error]}>{status.text}</Text>}
          <Pressable accessibilityRole="button" disabled={sending} onPress={send}
            style={({ pressed }) => [styles.submit, pressed && styles.pressed, sending && styles.pressed]}>
            {sending ? <ActivityIndicator color={styles.submitLabel.color} /> : <Send size={16} color={styles.submitLabel.color} />}
            <Text style={styles.submitLabel}>{sending ? 'Sending…' : 'Send message'}</Text>
          </Pressable>
        </SettingsCard>
      </>}

      {activeTab === 'faq' && <>
        <Text role="heading" aria-level={2} style={styles.heading}>Frequently asked questions</Text>
        <SettingsCard>{textSections(questions)}</SettingsCard>
      </>}

      {activeTab === 'legal' && <>
        <Text role="heading" aria-level={2} style={styles.heading}>Terms and conditions</Text>
        <SettingsCard>
          {textSections(terms, true)}
          <View style={[styles.textSection, styles.separated]}>
            <Pressable accessibilityRole="button" onPress={() => setActiveTab('contact')} style={styles.termsLink}>
              <Mail size={17} color={theme.accent} />
              <Text style={styles.selectedLabel}>Contact us about these terms</Text>
            </Pressable>
          </View>
        </SettingsCard>
      </>}
    </View>
  </SettingsPage>;
}

const createStyles = (theme, compact) => StyleSheet.create({
  page: { maxWidth: 960, paddingTop: compact ? spacing.md : spacing.xl },
  tabs: { flexDirection: 'row', gap: spacing.xs, padding: spacing.xs, backgroundColor: theme.surface,
    borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.lg },
  tab: { flex: 1, minHeight: 44, minWidth: 0, paddingVertical: spacing.sm, alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: spacing.sm, borderRadius: borderRadius.md },
  selectedTab: { backgroundColor: theme.activeTint },
  tabLabel: { ...typography.bodySmall, color: theme.textSecondary, fontWeight: '600', textAlign: 'center' },
  selectedLabel: { ...typography.bodySmall, color: theme.accent, fontWeight: '700' },
  panel: { marginTop: compact ? spacing.lg : spacing.xl, gap: spacing.md },
  intro: { gap: spacing.xs },
  heading: { ...typography.h2, color: theme.text },
  teamGrid: { flexDirection: compact ? 'column' : 'row', flexWrap: compact ? 'nowrap' : 'wrap', gap: spacing.md },
  member: { flexBasis: compact ? 'auto' : '46%', flexGrow: compact ? 0 : 1, flexDirection: 'row', alignItems: 'center',
    gap: spacing.md, padding: compact ? spacing.md : spacing.lg, minHeight: compact ? 82 : 112 },
  avatar: { width: compact ? 48 : 56, height: compact ? 48 : 56, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.activeTint, borderRadius: borderRadius.lg },
  initials: { ...typography.h3, color: theme.accent },
  memberCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  memberName: { ...typography.h3, color: theme.text },
  role: { ...typography.bodySmall, color: theme.textSecondary },
  form: { padding: compact ? spacing.md : spacing.lg, gap: spacing.md },
  fieldsRow: { flexDirection: compact ? 'column' : 'row', gap: spacing.md },
  inputGroup: { minWidth: 0, gap: spacing.sm },
  sharedField: { flex: 1 },
  inputLabel: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
  input: { ...typography.body, color: theme.text, fontSize: 16, minHeight: 48, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    backgroundColor: theme.surfaceLight, borderColor: theme.borderStrong, borderWidth: 1, borderRadius: borderRadius.md },
  textArea: { minHeight: 132, textAlignVertical: 'top', paddingTop: 12 },
  status: { ...typography.bodySmall, color: theme.text },
  error: { color: theme.danger },
  submit: { alignSelf: compact ? 'stretch' : 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.lg, backgroundColor: theme.primary, borderRadius: borderRadius.md },
  submitLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.adapt('#151515', '#FFFFFF') },
  pressed: { opacity: 0.72 },
  textSection: { padding: compact ? spacing.md : spacing.lg, gap: spacing.sm },
  separated: { borderTopWidth: 1, borderTopColor: theme.border },
  sectionTitle: { ...typography.h3, color: theme.text },
  body: { ...typography.body, color: theme.textSecondary, lineHeight: 24 },
  termsLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, alignSelf: 'flex-start' },
});
