import { publicPages } from '../src/utils/publicSeo.mjs';
import React, { useState, useMemo } from 'react';
import { KeyboardAvoidingView,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Send, CheckCircle2, ArrowRight } from 'lucide-react-native';
import { PublicIntro } from '../src/components/public/PublicIntro';
import { PublicHeader } from '../src/components/public/PublicHeader';
import { PublicFooter } from '../src/components/public/PublicFooter';
import { PressableScale } from '../src/components/PressableScale';
import { sendContactMessage } from '../src/services/contactMessages';
import { useThemeColors, buttonLabelAlignment } from '../src/theme/theme';

const FACILITY_TYPES = [
  'General question',
  'Shopping and orders',
  'Device help',
  'Commercial Polyhouse',
  'Indoor Vertical Farm',
  'Urban Balcony / Micro',
  'Research & University',
  'Produce Procurement',
];

export default function ContactScreen() {
  const router = useRouter();
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => createStyles(themeColors, width), [themeColors, width]);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [facilityType, setFacilityType] = useState('General question');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [formError, setFormError] = useState('');

  const handleSubmit = async () => {
    setSuccessMessage('');
    setFormError('');
    if (!name.trim() || !email.trim() || !message.trim()) {
      setFormError('Enter your name, email address, and message.');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setFormError('Enter a valid email address.');
      return;
    }

    setIsSending(true);
    try {
      await sendContactMessage({
          subject: `[HyGrow Contact] ${facilityType} Inquiry from ${name}`,
          text: `From: ${name} (${email})\nPhone: ${phone || 'Not provided'}\nFacility / Interest: ${facilityType}\n\nMessage:\n${message}`,
          replyTo: email,
        });

      setSuccessMessage('Your message was sent.');
      setName('');
      setEmail('');
      setPhone('');
      setMessage('');
    } catch (err) {
      setFormError(err.message || 'Your message could not be sent. Check your connection and try again.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ headerShown: false, title: publicPages['/contact'].title }} />
      <PublicHeader activeRoute="contact" />

      <ScrollView testID="public-page-content" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.mainGrid}>
          <View style={styles.intro}>
            <PublicIntro title="Get in" accent="touch." subtitle="Ask about a growing station, get help with your account or tell us about an order." />
            {width >= 800 && <PressableScale accessibilityRole="button" onPress={() => router.push('/faq')} style={styles.help}>
              <Text style={styles.helpText}>Browse common questions</Text><ArrowRight color={themeColors.accent} size={17} />
            </PressableScale>}
          </View>
          <View style={styles.formColumn}>
            <View style={styles.formCard} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
              {Boolean(formError) && <Text accessibilityRole="alert" style={[styles.successText, { color: themeColors.danger }]}>{formError}</Text>}
              {Boolean(successMessage) && (
                <View style={styles.successContainer}>
                  <CheckCircle2 size={16} color={themeColors.accent} />
                  <Text style={styles.successText} accessibilityLiveRegion="polite">{successMessage}</Text>
                </View>
              )}

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Full name *</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel="Full name" autoComplete="name" placeholder="Your name…"
                  placeholderTextColor={themeColors.textMuted}
                  value={name}
                  onChangeText={setName}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Email *</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel="Email address" autoComplete="email" placeholder="you@example.com"
                  placeholderTextColor={themeColors.textMuted}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Phone (optional)</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel="Phone" autoComplete="tel" placeholder="Your phone number…"
                  placeholderTextColor={themeColors.textMuted}
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>What do you need help with?</Text>
                <View style={styles.facilityPillsRow}>
                  {FACILITY_TYPES.map((type) => {
                    const isSelected = facilityType === type;
                    return (
                      <PressableScale
                        key={type} accessibilityRole="button" accessibilityState={{ selected:isSelected }} aria-pressed={isSelected}
                        onPress={() => setFacilityType(type)}
                        style={[styles.facilityPill, isSelected && styles.facilityPillActive]}
                        activeScale={0.96}
                      >
                        <Text
                          style={[
                            styles.facilityPillText,
                            isSelected && styles.facilityPillTextActive,
                          ]}
                        >
                          {type}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.inputLabel}>Message *</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  accessibilityLabel="Message" placeholder="How can we help? Avoid sharing passwords or payment details."
                  placeholderTextColor={themeColors.textMuted}
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />
              </View>

              <PressableScale
                accessibilityRole="button" style={styles.submitBtn}
                onPress={handleSubmit}
                disabled={isSending}
                activeScale={0.97}
              >
                {isSending ? (
                  <ActivityIndicator color={themeColors.actionText} />
                ) : (
                  <View style={styles.submitBtnInner}>
                    <Text style={styles.submitBtnText}>Send message</Text>
                    <Send size={15} color={themeColors.actionText} />
                  </View>
                )}
              </PressableScale>
            </View>
          </View>
        </View>

        <PublicFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (themeColors, width = 360) => {
  const isMobile = width < 768;
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: themeColors.background,
  },
  scrollContent: {
    flexGrow: 1,
  },
  mainGrid:{ width:'90%', maxWidth:1180, alignSelf:'center', flexDirection:width < 800 ? 'column':'row', alignItems:'flex-start', gap:width < 800 ? 0 : 56, paddingTop:width < 800 ? 0 : 36 },
  intro:width < 800 ? { width:'100%' } : { flex:1 },
  formColumn:width < 800 ? { width:'100%' } : { flex:1.4 },
  help:{ flexDirection:'row', alignItems:'center', gap:10, minHeight:44 },
  helpText:{ color:themeColors.accent, fontSize:16, fontWeight:'700' },
  formCard: {
    backgroundColor: themeColors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: themeColors.border,
    padding: isMobile ? 20 : 32,
  },
  successContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: themeColors.activeTint,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: themeColors.border,
    marginBottom: 20,
  },
  successText: {
    color: themeColors.accent,
    fontSize: 14,
    fontWeight: '600',
    flexShrink:1, marginBottom:10,
  },
  formGroup: {
    marginBottom: 18,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: themeColors.primaryLight,
    marginBottom: 8,
  },
  input: {
    minHeight: 48,
    backgroundColor: themeColors.surfaceMuted,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: themeColors.text,
    fontSize: 16,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  textArea: {
    minHeight: 110,
  },
  facilityPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  facilityPill: {
    minHeight:44, justifyContent:'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  facilityPillActive: {
    backgroundColor: themeColors.activeTint,
    borderColor: themeColors.borderActive,
  },
  facilityPillText: {
    fontSize: 14,
    color: themeColors.textSecondary,
    fontWeight: '600',
  },
  facilityPillTextActive: {
    color: themeColors.accent,
    fontWeight: '700',
  },
  submitBtn: {
    backgroundColor: themeColors.action,
    borderRadius: 10,
    minHeight: 48,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  submitBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  submitBtnText: {
    ...buttonLabelAlignment,
    fontSize: 16,
    fontWeight: '800',
    color: themeColors.actionText,
  },
  });
};

