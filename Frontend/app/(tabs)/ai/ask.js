import { captureAuthSession, fetchWithAuth } from '../../../src/services/authHeaders';
import { createChatSession, chatRequestHistory } from '../../../src/utils/chatSession';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TextInput, 
  TouchableOpacity, 
  FlatList, 
  KeyboardAvoidingView, 
  Platform,
  Animated,
  Easing,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, ArrowUp, Sparkles } from 'lucide-react-native';
import Markdown from 'react-native-markdown-display';
import { useReducedMotion } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeColors, spacing, borderRadius, typography } from '../../../src/theme/theme';
import useAppStore from '../../../src/store/useAppStore';

const starterQuestions = [
  { label: 'Check pH', question: 'How often should I check the pH in my hydroponic system?' },
  { label: 'Plan nutrients', question: 'How should I plan nutrients for my crop?' },
  { label: 'Check wilting', question: 'What should I check first if my plants are wilting?' },
];

function TypingDots({ color, styles }) {
  const reducedMotion = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reducedMotion) return;
    const wave = Animated.loop(Animated.timing(progress, {
      toValue: 1,
      duration: 1200,
      easing: Easing.linear,
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    }));
    wave.start();
    return () => wave.stop();
  }, [progress, reducedMotion]);

  return <View role="status" accessibilityLabel="HyGrow is typing" accessibilityLiveRegion="polite"
    testID="ask-hygrow-typing" style={[styles.messageContent, styles.aiMessageContent, styles.typingBubble]}>
    {[0, 0.14, 0.28].map(delay => <Animated.View key={delay} style={[styles.typingDot, {
      backgroundColor: color,
      opacity: reducedMotion ? 0.65 : progress.interpolate({
        inputRange: [0, 0.08 + delay, 0.24 + delay, 0.4 + delay, 1],
        outputRange: [0.35, 0.35, 1, 0.35, 0.35],
      }),
    }]} />)}
  </View>;
}

export default function AskAIScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const { compose } = useLocalSearchParams();
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 768;
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);
  const user = useAppStore((state) => state.user);
  
  const initialMessages = useMemo(() => [
    { id: 'welcome', role: 'assistant', text: 'Hello! I am HyGrow AI. Ask me about hydroponics and crop care. I do not have access to live sensors or weather.' }
  ], []);
  const [{ messages, ready }, setChat] = useState({ messages: initialMessages, ready: false });
  const [inputText, setInputText] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(null);
  const keyboardFrameRef = useRef(null);
  const flatListRef = useRef(null);
  const inputRef = useRef(null);
  const openedComposer = useRef(false);
  const pendingRequest = useRef(null);
  const session = useMemo(() => createChatSession(AsyncStorage, setChat, initialMessages), [initialMessages]);

  useEffect(() => {
    setInputText('');
    setIsLoading(false);
    session.switchUser(user?.id || null);
    return () => {
      pendingRequest.current?.abort();
      pendingRequest.current = null;
      session.switchUser(null);
    };
  }, [session, user?.id]);

  useEffect(() => {
    if (!focused || compose !== '1' || !ready || openedComposer.current
      || (Platform.OS === 'ios' && keyboardOffset === null)) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      openedComposer.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [compose, focused, keyboardOffset, ready]);

  function measureKeyboardFrame() {
    // The app header sits outside this route. iOS keyboard coordinates are in the window.
    keyboardFrameRef.current?.measureInWindow((_x, y) => setKeyboardOffset(y));
  }

  const sendDisabled = !ready || !inputText.trim() || isLoading;
  const conversation = useMemo(() => messages.filter(message => message.id !== 'welcome'), [messages]);

  const handleSend = async () => {
    const isCurrent = captureAuthSession(user?.id);
    if (!inputText.trim() || inputText.trim().length > 4000 || pendingRequest.current || !ready || !isCurrent()) return;
    const request = session.token();
    const userMessage = { id: `${Date.now()}-user`, role: 'user', text: inputText.trim() };
    if (!session.append(request, userMessage)) return;
    const controller = new AbortController();
    pendingRequest.current = controller;
    const deadline = setTimeout(() => controller.abort(), 40_000);
    setInputText('');
    Keyboard.dismiss();
    setIsLoading(true);
    try {
      const history = chatRequestHistory(messages);
      const response = await fetchWithAuth('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ message: userMessage.text, history }),
      });
      if (!response.ok) throw new Error('Chat request failed.');
      const result = await response.json();
      if (!result?.success || typeof result.reply !== 'string' || !result.reply.trim()) throw new Error('Chat reply is unavailable.');
      if (isCurrent()) session.append(request, {
        id: `${Date.now()}-assistant`, role: 'assistant', text: result.reply
      });
    } catch {
      if (isCurrent()) session.append(request, {
        id: `${Date.now()}-error`, role: 'assistant', text: 'The assistant is unavailable. Please try again later.'
      });
    } finally {
      clearTimeout(deadline);
      if (pendingRequest.current === controller) {
        pendingRequest.current = null;
        if (request === session.token()) setIsLoading(false);
      }
    }
  };

  const renderMessage = ({ item }) => {
    const isUser = item.role === 'user';
    
    if (isUser) {
      return (
        <View style={[styles.messageBubble, styles.userBubble]}>
          <View style={[styles.messageContent, styles.userMessageContent]}>
            <Text style={styles.userMessageText}>{item.text}</Text>
          </View>
        </View>
      );
    }

    return (
      <View style={[styles.messageBubble, styles.aiBubble]}>
        <View style={[styles.messageContent, styles.aiMessageContent]}>
          <Markdown 
            style={markdownStyles(themeColors)}
            mergeStyle={true}
          >
            {item.text}
          </Markdown>
        </View>
      </View>
    );
  };

  return (
    <View ref={keyboardFrameRef} collapsable={false} style={styles.container} testID="ask-hygrow-keyboard-frame"
      onLayout={Platform.OS === 'ios' ? measureKeyboardFrame : undefined}>
      <KeyboardAvoidingView style={styles.container} enabled={focused && Platform.OS === 'ios'}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={keyboardOffset ?? 0}>
        {!desktop && <View style={styles.headerRow} testID="ask-hygrow-mobile-header">
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to AI Tools"
            onPress={() => router.dismissTo('/ai')} style={styles.iconButton}>
            <ArrowLeft color={themeColors.primary} size={21} />
          </TouchableOpacity>
          <Text role="heading" aria-level={1} style={styles.headerTitle}>Ask HyGrow</Text>
        </View>}

        <FlatList
          ref={flatListRef}
          data={conversation}
          keyExtractor={item => item.id}
          renderItem={renderMessage}
          style={styles.chatList}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chatContainer}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
          onLayout={() => flatListRef.current?.scrollToEnd({ animated: true })}
          ListHeaderComponent={desktop ? <Text role="heading" aria-level={1} style={styles.desktopTitle}>Ask HyGrow</Text> : undefined}
          ListEmptyComponent={<View style={styles.starter}>
            <View style={styles.starterIcon}><Sparkles color={themeColors.primary} size={20} /></View>
            <Text style={styles.starterTitle}>What are you growing?</Text>
            <Text style={styles.starterCopy}>Ask about hydroponics and crop care. HyGrow can’t see your live readings or weather.</Text>
            {ready && !composerFocused && !inputText.trim() && <View style={styles.starterQuestions}>
              {starterQuestions.map(({ label, question }) => <TouchableOpacity key={label} accessibilityRole="button"
                style={styles.prompt} onPress={() => { setInputText(question); inputRef.current?.focus(); }}>
                <Text style={styles.promptText}>{label}</Text>
              </TouchableOpacity>)}
            </View>}
          </View>}
          ListFooterComponent={isLoading ? <View style={styles.typingIndicatorContainer}>
            <TypingDots color={themeColors.primary} styles={styles} />
          </View> : null}
        />

        <View style={styles.inputContainer}>
          <View style={[styles.inputWrapper, composerFocused && styles.inputWrapperFocused]} testID="ask-hygrow-input-wrapper">
            <TextInput
              ref={inputRef}
              testID="ask-hygrow-composer"
              accessibilityLabel="Your growing question"
              style={styles.textInput}
              placeholder={user ? 'Ask a growing question…' : 'Sign in to ask a question'}
              placeholderTextColor={themeColors.textMuted}
              value={inputText}
              onChangeText={setInputText}
              onFocus={() => setComposerFocused(true)}
              onBlur={() => setComposerFocused(false)}
              multiline
              rows={Platform.OS === 'web' ? 1 : undefined}
              editable={ready}
              maxLength={1000}
              blurOnSubmit={false}
              onSubmitEditing={handleSend}
              onKeyPress={(e) => {
                if (Platform.OS === 'web' && e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Send question"
              style={[styles.sendButton, sendDisabled && styles.sendButtonDisabled]}
              onPress={handleSend}
              disabled={sendDisabled}
            >
              <ArrowUp color={sendDisabled ? themeColors.textMuted : themeColors.adapt('#0D1C14', '#FFFFFF')} size={20} />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const markdownCodeBlock = (theme) => ({
  fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  backgroundColor: theme.surfaceLight,
  borderColor: theme.border,
  borderWidth: 1,
  padding: spacing.md,
  borderRadius: 8,
  marginBottom: spacing.sm,
  color: theme.text,
});

const markdownStyles = (theme) => ({
  body: {
    ...typography.body,
    color: theme.text,
    lineHeight: 24,
  },
  paragraph: {
    marginTop: 0,
    marginBottom: spacing.sm,
  },
  heading1: {
    ...typography.h3,
    color: theme.text,
    marginBottom: spacing.xs,
  },
  heading2: {
    ...typography.h4,
    color: theme.text,
    marginBottom: spacing.xs,
  },
  heading3: {
    ...typography.h4,
    color: theme.text,
    marginBottom: spacing.xs,
  },
  strong: {
    fontWeight: '700',
    color: theme.text,
  },
  em: {
    fontStyle: 'italic',
  },
  blockquote: {
    backgroundColor: theme.background,
    borderLeftWidth: 4,
    borderLeftColor: theme.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
    borderRadius: 4,
  },
  code_inline: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    backgroundColor: theme.background,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    color: theme.primary,
  },
  code_block: markdownCodeBlock(theme),
  fence: markdownCodeBlock(theme),
  list_item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  bullet_list_icon: {
    marginRight: 8,
    marginTop: 4,
    fontSize: 18,
    color: theme.primary,
  },
  ordered_list_icon: {
    marginRight: 8,
    marginTop: 0,
    fontSize: 18,
    fontWeight: '600',
    color: theme.primary,
  }
});

const createStyles = (theme) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  headerRow: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    minHeight: 54,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.h3,
    color: theme.text,
    flexShrink: 1,
  },
  desktopTitle: { ...typography.h2, color: theme.text, marginBottom: spacing.md },
  chatList: { flex: 1, minHeight: 0 },
  chatContainer: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    padding: spacing.md,
    paddingBottom: spacing.lg,
  },
  starter: {
    alignItems: 'flex-start',
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  starterIcon: {
    width: 36,
    height: 36,
    backgroundColor: theme.activeTint,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starterTitle: { ...typography.h2, color: theme.text },
  starterCopy: { ...typography.body, color: theme.textSecondary, maxWidth: 440 },
  starterQuestions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  prompt: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    borderRadius: borderRadius.full,
  },
  promptText: { ...typography.bodySmall, color: theme.primary, fontWeight: '600', textAlign: 'center' },
  messageBubble: {
    flexDirection: 'row',
    marginBottom: spacing.md,
    maxWidth: '100%',
    alignItems: 'flex-end',
  },
  userBubble: {
    justifyContent: 'flex-end',
  },
  aiBubble: {
    justifyContent: 'flex-start',
  },
  messageContent: {
    maxWidth: '90%',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: borderRadius.lg,
  },
  userMessageContent: {
    borderBottomRightRadius: 4,
    backgroundColor: theme.activeTint,
  },
  aiMessageContent: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderBottomLeftRadius: 4,
  },
  userMessageText: {
    ...typography.body,
    color: theme.text,
    lineHeight: 22,
  },
  typingIndicatorContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: spacing.lg,
  },
  typingBubble: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typingDot: { width: 6, height: 6, borderRadius: 3 },
  inputContainer: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.card,
    borderRadius: borderRadius.lg,
    paddingHorizontal: 4,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: theme.borderStrong,
  },
  inputWrapperFocused: { borderColor: theme.primary },
  textInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 100,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: theme.text,
    ...typography.body,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  sendButton: {
    width: 44,
    height: 44,
    flexShrink: 0,
    borderRadius: borderRadius.md,
    backgroundColor: theme.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: spacing.xs,
  },
  sendButtonDisabled: {
    backgroundColor: theme.background,
    borderWidth: 1,
    borderColor: theme.border,
    elevation: 0,
    shadowOpacity: 0,
  }
});
