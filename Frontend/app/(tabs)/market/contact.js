import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Paperclip, X } from 'lucide-react-native';
import { useThemeColors, spacing, borderRadius, typography, buttonLabelAlignment } from '../../../src/theme/theme';

import api from '../../../src/services/api';

export default function ContactSellerScreen() {
  const { listingId, listingTitle, farmerName } = useLocalSearchParams();
  const router = useRouter();
  const hasListing = typeof listingId === 'string' && Boolean(listingId.trim());
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (hasListing) router.replace({ pathname: '/market/[listingId]', params: { listingId } });
    else router.replace('/market');
  };
  const themeColors = useThemeColors();
  const styles = createStyles(themeColors);
  const [sending, setSending] = useState(false);
  const [subject, setSubject] = useState(`Inquiry about ${listingTitle || 'your listing'}`);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [attachment, setAttachment] = useState(null);

  const handlePickImage = async () => {
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setAttachment(result.assets[0]);
      }
    } catch {
      setError('The image could not be attached.');
    }
  };

  const handleSendEmail = async () => {
    setError('');
    setSuccessMsg('');
    if (!subject.trim() || !message.trim()) {
      setError('Enter a subject and message.');
      return;
    }

    try {
      setSending(true);
      const result = await api.post('/api/email/send', {
          listingId,
          attachments: attachment ? [{ filename: attachment.fileName || 'attachment.jpg', content: attachment.base64, encoding: 'base64' }] : undefined,
          subject: subject.trim(),
          text: message.trim(),
        });
      if (!result?.success) throw new Error('The server could not confirm delivery.');
      setSuccessMsg('Your message was sent.');
      setMessage('');
      setAttachment(null);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Your message could not be sent.');
    } finally {
      setSending(false);
    }
  };

  if (!hasListing) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorEmoji}>😕</Text>
        <Text style={styles.errorText}>Listing information is missing.</Text>
        <Pressable style={styles.errorBackBtn} onPress={goBack}>
          <Text style={styles.errorBackBtnText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
        <Pressable onPress={goBack} style={styles.backBtn}>
          <Text style={styles.backText}>← Back to Listing</Text>
        </Pressable>

        <Text style={styles.title}>Contact Seller</Text>
        <Text style={styles.subtitle}>
          Send a message to {farmerName || 'the seller'}.
        </Text>

        {error ? <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text> : null}
        {successMsg ? (
          <View style={styles.successBanner}>
            <Text style={styles.successBannerText} accessibilityLiveRegion="polite">{successMsg}</Text>
          </View>
        ) : null}

        <View style={styles.formGroup}>
          <Text style={styles.label}>Subject</Text>
          <TextInput
            style={styles.input}
            value={subject}
            onChangeText={setSubject}
            placeholder="Enter subject"
            placeholderTextColor={themeColors.textMuted}
          />
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Message</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            value={message}
            onChangeText={setMessage}
            placeholder="Type your message here..."
            placeholderTextColor={themeColors.textMuted}
            multiline
            numberOfLines={6}
            textAlignVertical="top"
          />
        </View>

        {attachment ? (
          <View style={styles.attachmentPreview}>
            <View style={styles.attachmentInfo}>
              <Paperclip size={16} color={themeColors.primary} />
              <Text style={styles.attachmentText} numberOfLines={1}>
                {attachment.fileName || 'Image attached'}
              </Text>
            </View>
            <Pressable onPress={() => setAttachment(null)} style={styles.removeAttachmentBtn}>
              <X size={16} color="#dc3545" />
            </Pressable>
          </View>
        ) : (
          <Pressable style={styles.attachBtn} onPress={handlePickImage}>
            <Paperclip size={20} color={themeColors.primary} />
            <Text style={styles.attachBtnText}>Attach Image</Text>
          </Pressable>
        )}

        <Pressable 
          style={({ pressed }) => [styles.submitBtn, (pressed || sending) && styles.pressed]}
          onPress={handleSendEmail}
          disabled={sending}
        >
          {sending ? (
            <ActivityIndicator color={themeColors.background} size="small" />
          ) : (
            <Text style={styles.submitBtnText}>Send Message</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingTop: 60,
    width: '100%',
    maxWidth: 880,
    alignSelf: 'center',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  errorEmoji: {
    fontSize: 64,
    marginBottom: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  errorBackBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
  },
  errorBackBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '600',
    color: colors.background,
  },
  backBtn: {
    marginBottom: spacing.md,
  },
  backText: {
    color: colors.primary,
    ...typography.body,
    fontWeight: '600',
  },
  title: {
    ...typography.h1,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: spacing.xl,
  },
  formGroup: {
    marginBottom: spacing.lg,
  },
  label: {
    ...typography.label,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    color: colors.text,
    fontSize: 18,
  },
  textArea: {
    minHeight: 150,
  },
  submitBtn: {
    backgroundColor: colors.action,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  pressed: {
    opacity: 0.8,
  },
  submitBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    fontWeight: '700',
    color: colors.actionText,
  },
  successBanner: {
    backgroundColor: 'rgba(76, 175, 80, 0.1)',
    borderColor: '#4CAF50',
    borderWidth: 1,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.lg,
  },
  successBannerText: {
    ...typography.body,
    color: '#4CAF50',
    textAlign: 'center',
    fontWeight: '600',
  },
  attachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  attachBtnText: {
    ...buttonLabelAlignment,
    ...typography.body,
    color: colors.primary,
    marginLeft: spacing.xs,
    fontWeight: '500',
  },
  attachmentPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  attachmentInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  attachmentText: {
    ...typography.body,
    color: colors.text,
    marginLeft: spacing.sm,
    flex: 1,
  },
  removeAttachmentBtn: {
    padding: spacing.xs,
  },
});
