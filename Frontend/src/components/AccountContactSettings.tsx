import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import type { User } from '../store/slices/authSlice';
import {
  changeCoolifyEmail, changeCoolifyPhone, coolifyPhoneVerification, getCoolifyToken, isCoolifySessionOffline, restoreCoolifyAccount,
  sendCoolifyEmailVerification, verifyCoolifyGoogleAccount, verifyCoolifyGoogleAccountOnMobile,
} from '../services/coolifyAccount';
import { coolifyGoogleMobileAvailable } from '../services/coolifyGoogleMobile';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import CoolifyGoogleButton from './CoolifyGoogleButton';
import { GoogleMark } from './GoogleMark';
import { MobileNumberField, mobileNumberParts } from './MobileNumberField';
import { PressableScale } from './PressableScale';
import { SettingsRow } from './SettingsLayout';
import SurfaceDialog from './SurfaceDialog';

type Contact = 'email' | 'phone';
type Dialog = { contact: Contact; action: 'edit' | 'verify' };
type SmsContact = Awaited<ReturnType<typeof coolifyPhoneVerification>>;

export function AccountContactSettings({ user, editingProfile, rowStyle, onProfile }: {
  user: User;
  editingProfile: boolean;
  rowStyle?: StyleProp<ViewStyle>;
  onProfile: (profile: User) => void;
}) {
  const theme = useThemeColors();
  const [dialog, setDialog] = useState<Dialog>();
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState(() => mobileNumberParts(user));
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [complete, setComplete] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);
  const [smsContact, setSmsContact] = useState<SmsContact>();
  const [code, setCode] = useState('');
  const pending = useRef(false);
  const requiresGoogle = user.hasPassword === false && user.googleLinked === true;
  const phoneAddress = (user.phone ?? '').replace(/[\s()-]/g, '');
  const phoneVerified = smsContact?.address === phoneAddress && smsContact.verified;

  useEffect(() => {
    if (!user.phone || editingProfile) return;
    let active = true;
    coolifyPhoneVerification().then(contact => {
      if (active) setSmsContact(previous => previous?.verified && previous.address === phoneAddress ? previous : contact);
    }).catch(() => {});
    return () => { active = false; };
  }, [editingProfile, user.id, user.phone, phoneAddress]);

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFeedback('');
    try { await action(); }
    catch (error) { setFeedback(error instanceof Error ? error.message : 'Try again.'); }
    finally { pending.current = false; setBusy(false); }
  }

  function open(contact: Contact, action: Dialog['action']) {
    setEmail('');
    setPhone(mobileNumberParts(user));
    setPassword('');
    setCode('');
    setFeedback('');
    setComplete('');
    setVerificationSent(false);
    setDialog({ contact, action });
  }

  const close = () => {
    if (pending.current) return;
    setPassword('');
    setCode('');
    setDialog(undefined);
  };

  async function submit(googleProof?: { credential: string; nonce: string }) {
    await run(async () => {
      if (dialog?.action !== 'edit') return;
      if (dialog.contact === 'email' && !email.trim()) throw new Error('Enter your new email address.');
      if (dialog.contact === 'phone' && !user.phone && !phone.number.trim()) throw new Error('Enter a phone number.');
      if (!requiresGoogle && !password) throw new Error('Enter your current password.');
      const session = getCoolifyToken();
      if (requiresGoogle) {
        if (googleProof) await verifyCoolifyGoogleAccount(googleProof);
        else if (!await verifyCoolifyGoogleAccountOnMobile()) return;
      }
      if (!session || getCoolifyToken() !== session) throw new Error('Your sign-in session changed.');
      const proof = requiresGoogle ? undefined : password;
      if (dialog.contact === 'email') {
        await changeCoolifyEmail(email.trim(), proof);
        setComplete('Approve the change from both your current and new inboxes within 20 minutes.');
      } else {
        onProfile(await changeCoolifyPhone(phone.region, phone.number, proof));
        setComplete(phone.number.trim() ? 'Phone number saved.' : 'Phone number removed.');
      }
      setPassword('');
    });
  }

  async function checkEmail() {
    const profile = await restoreCoolifyAccount();
    if (profile?.id !== user.id) throw new Error('Your sign-in session changed.');
    if (isCoolifySessionOffline()) throw new Error('Reconnect to check your email verification.');
    onProfile(profile);
    if (profile.emailVerified) setComplete('Email verified.');
    else setFeedback('Open the verification link in your inbox to finish.');
  }

  const sendEmail = () => void run(async () => {
    if (await sendCoolifyEmailVerification()) await checkEmail();
    else setVerificationSent(true);
  });

  const verifyPhone = (enteredCode?: string) => void run(async () => {
    const contact = await coolifyPhoneVerification(true, enteredCode);
    setSmsContact(contact);
    if (contact.verified && contact.address === phoneAddress) setComplete('Phone number verified.');
    else setVerificationSent(true);
  });

  const input = [styles.input, { backgroundColor: theme.surface, borderColor: theme.borderStrong, color: theme.text }];
  const copy = [typography.bodySmall, { color: theme.textSecondary }];
  const button = (label: string, onPress: () => void, options: {
    primary?: boolean; google?: boolean; disabled?: boolean; accessibilityLabel?: string;
  } = {}) => <PressableScale accessibilityRole="button" accessibilityLabel={options.accessibilityLabel}
    disabled={busy || options.disabled} onPress={onPress} style={[styles.button, {
      borderColor: options.primary ? theme.action : theme.borderStrong,
      backgroundColor: options.primary ? theme.action : theme.surface,
      opacity: busy || options.disabled ? 0.55 : 1,
    }]}>
    {options.google && <GoogleMark />}
    <Text style={[styles.buttonText, { color: options.primary ? theme.actionText : theme.text }]}>{label}</Text>
  </PressableScale>;

  function row(contact: Contact, label: string, address: string | undefined, verified: boolean) {
    const changing = editingProfile || !address;
    const action = !address ? 'Add' : changing ? 'Change' : 'Verify';
    return <SettingsRow title={label} description={address || 'Not set'} style={rowStyle}>
      {changing || !verified
        ? button(action, () => open(contact, changing ? 'edit' : 'verify'), { accessibilityLabel: `${action} ${label.toLowerCase()}` })
        : <View style={styles.verified}>
          <CheckCircle2 size={15} color={theme.successDark} aria-hidden />
          <Text style={[styles.buttonText, { color: theme.successDark }]}>Verified</Text>
        </View>}
    </SettingsRow>;
  }

  const title = dialog && (dialog.action === 'verify' ? (dialog.contact === 'email' ? 'Verify email' : 'Verify phone number')
    : dialog.contact === 'email' ? 'Change sign-in email' : user.phone ? 'Change phone number' : 'Add phone number');

  return <>
    {row('email', 'Email', user.email, user.emailVerified === true)}
    {row('phone', 'Phone number', user.phone, phoneVerified)}
    {dialog && title && <SurfaceDialog title={title} testID="account-contact-dialog" onClose={close} keyboardAware>
      {complete ? <>
        <Text accessibilityLiveRegion="polite" style={copy}>{complete}</Text>
        <View style={styles.actions}>{button('Done', close, { primary: true })}</View>
      </> : dialog.action === 'edit' ? <>
        {dialog.contact === 'email' ? <>
          <Text style={copy}>Approve the change from both inboxes before signing in with your new email.</Text>
          <TextInput accessibilityLabel="New email address" placeholder="New email address" placeholderTextColor={theme.textMuted}
            keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} editable={!busy}
            value={email} onChangeText={setEmail} maxLength={254} style={input} />
        </> : <MobileNumberField region={phone.region} number={phone.number} disabled={busy}
          onRegion={region => setPhone(value => ({ ...value, region }))}
          onNumber={number => setPhone(value => ({ ...value, number }))} />}
        {!requiresGoogle && <TextInput accessibilityLabel="Current password" placeholder="Current password"
          placeholderTextColor={theme.textMuted} secureTextEntry autoComplete="current-password" editable={!busy}
          value={password} onChangeText={setPassword} maxLength={128} style={input} />}
        {requiresGoogle && <Text style={copy}>Confirm your Google account to save this change.</Text>}
        {requiresGoogle && Platform.OS === 'web' && !busy && <CoolifyGoogleButton
          onCredential={(credential: string, nonce: string) => submit({ credential, nonce })}
          onError={(error: Error) => setFeedback(error.message)} />}
        {requiresGoogle && Platform.OS !== 'web' && !coolifyGoogleMobileAvailable &&
          <Text style={copy}>Open HyGrow in your browser to verify with Google.</Text>}
        <View style={styles.actions}>
          {button('Cancel', close)}
          {!requiresGoogle && button(busy ? 'Please wait…' : dialog.contact === 'email' ? 'Send approval links' : 'Save number',
            () => { void submit(); }, { primary: true })}
          {requiresGoogle && coolifyGoogleMobileAvailable &&
            button(busy ? 'Please wait…' : 'Continue with Google', () => { void submit(); }, { google: true, primary: true })}
        </View>
      </> : dialog.contact === 'email' ? <>
        <Text accessibilityLiveRegion="polite" style={copy}>{verificationSent ? 'Open the link sent to ' : 'Send a verification link to '}{user.email}.</Text>
        <View style={styles.actions}>
          {button(verificationSent ? 'Resend link' : 'Send verification link', sendEmail, { primary: !verificationSent })}
          {verificationSent && button('Check verification', () => void run(checkEmail), { primary: true })}
        </View>
      </> : smsContact?.configured === false ? <>
        <Text style={copy}>SMS verification is currently unavailable.</Text>
        <View style={styles.actions}>{button('Done', close, { primary: true })}</View>
      </> : <>
        <Text accessibilityLiveRegion="polite" style={copy}>
          {verificationSent ? 'Enter the six-digit code sent to ' : 'Send a six-digit code to '}{user.phone}.
        </Text>
        {verificationSent && <TextInput accessibilityLabel="Verification code" placeholder="Six-digit code"
          placeholderTextColor={theme.textMuted} value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))}
          editable={!busy} keyboardType="number-pad" autoComplete="sms-otp" maxLength={6} style={input} />}
        <View style={styles.actions}>
          {button(verificationSent ? 'Resend code' : 'Send code', () => verifyPhone(), { primary: !verificationSent })}
          {verificationSent && button('Verify code', () => verifyPhone(code), { primary: true, disabled: !/^\d{6}$/.test(code) })}
        </View>
      </>}
      {feedback && <Text accessibilityRole="alert" style={[typography.bodySmall, { color: theme.danger }]}>{feedback}</Text>}
    </SurfaceDialog>}
  </>;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  input: { ...typography.body, minHeight: 48, borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', maxWidth: '100%',
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderWidth: 1, borderRadius: borderRadius.md, gap: spacing.xs },
  buttonText: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', flexShrink: 1 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
