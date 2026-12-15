import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { useWorkspaceDevices } from '../../../src/hooks/useWorkspaceDevices';
import React, { useCallback, useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Pressable,
  FlatList,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
  Keyboard,
  PanResponder,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, ArrowUp, ArrowUpRight, ClipboardList, MessageSquare, PanelLeft, PanelLeftClose, Plus, Pencil, Sparkles, Sprout, Trash2, X } from 'lucide-react-native';
import Markdown from 'react-native-markdown-display';
import { useReducedMotion } from 'react-native-reanimated';
import { useThemeColors, spacing, borderRadius, typography } from '../../../src/theme/theme';
import useAppStore from '../../../src/store/useAppStore';
import { useAskHyGrow } from '../../../src/hooks/useAskHyGrow';
import { AskObservationDraft, observationDraftText } from '../../../src/components/ai/AskObservationDraft';
import { AskFlowchart } from '../../../src/components/ai/AskFlowchart';
import SurfaceDialog from '../../../src/components/SurfaceDialog';
import CustomAlert from '../../../src/components/CustomAlert';

const markdownRules = {
  image: () => null,
  fence: node => node.sourceInfo?.trim().toLowerCase() === 'mermaid'
    ? <AskFlowchart key={node.key} source={node.content} /> : null,
  table: (node, children, _parents, styles) => {
    const columns = node.children?.[0]?.children?.[0]?.children?.length ?? 2;
    return <ScrollView key={node.key} horizontal testID="ask-hygrow-table"
      contentContainerStyle={{ flexGrow: 1 }} style={styles._VIEW_SAFE_tableScroll}>
      <View style={[styles._VIEW_SAFE_table, { minWidth: Math.max(184, columns * 92) }]}>{children}</View>
    </ScrollView>;
  },
};

const historyWidthKey = 'hygrow:ask-history-width';
const minHistoryWidth = 216;
const maxPreferredHistoryWidth = 440;
const historyWidthStep = 16;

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
  const { compose, conversation } = useLocalSearchParams();
  const { width, height, fontScale = 1 } = useWindowDimensions();
  const wideSidebar = width >= 1024 * Math.max(1, fontScale) && height <= width;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const showSidebar = wideSidebar && !sidebarCollapsed;
  const [preferredHistoryWidth, setPreferredHistoryWidth] = useState(null);
  const [resizingHistory, setResizingHistory] = useState(false);
  const historyLimit = Math.max(minHistoryWidth, Math.min(maxPreferredHistoryWidth, Math.floor(width * 0.36)));
  const historyWidth = Math.min(preferredHistoryWidth ?? (width >= 1280 ? 272 : 256), historyLimit);
  const liveHistoryWidth = useRef(historyWidth);
  liveHistoryWidth.current = historyWidth;
  const changedHistoryWidth = useRef(false);
  const historyDrag = useRef(null);
  const themeColors = useThemeColors();
  const compact = width < 600;
  const styles = useMemo(() => createStyles(themeColors, compact, showSidebar), [themeColors, compact, showSidebar]);
  const workspace = useAccountWorkspace();
  const actor = useAppStore(state => state.user?.id);
  const uid = workspace?.account.id ?? actor;
  const { directory } = useWorkspaceDevices(workspace, focused);
  const selectedDevice = workspace ? directory.devices.find(device => device.deviceId === directory.activeDeviceId) : undefined;
  const chat = useAskHyGrow(uid, workspace, selectedDevice);
  const [inputText, setInputText] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renaming, setRenaming] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const deletion = deleteTarget?.uid === uid ? deleteTarget : null;
  const [draft, setDraft] = useState(null);
  const [agentStatus, setAgentStatus] = useState(null);
  const [keyboardOffset, setKeyboardOffset] = useState(null);
  const keyboardFrameRef = useRef(null);
  const flatListRef = useRef(null);
  const followLatest = useRef(true);
  const lastScroll = useRef({ offset: 0, contentHeight: 0 });
  const inputRef = useRef(null);
  const openedComposer = useRef(false);
  const openedLink = useRef(null);
  const currentUid = useRef(uid);
  currentUid.current = uid;

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(historyWidthKey).then(saved => {
      const size = Number(saved);
      if (mounted && !changedHistoryWidth.current && size >= minHistoryWidth && size <= maxPreferredHistoryWidth) {
        setPreferredHistoryWidth(size);
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const updateHistoryWidth = useCallback((size, save = false) => {
    const next = Math.round(Math.max(minHistoryWidth, Math.min(historyLimit, size)));
    changedHistoryWidth.current = true;
    setPreferredHistoryWidth(next);
    if (save) void AsyncStorage.setItem(historyWidthKey, String(next)).catch(() => {});
  }, [historyLimit]);

  const resizeHistory = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      historyDrag.current = liveHistoryWidth.current;
      setResizingHistory(true);
    },
    onPanResponderMove: (_event, { dx }) => {
      if (historyDrag.current !== null) updateHistoryWidth(historyDrag.current + dx);
    },
    onPanResponderRelease: (_event, { dx }) => {
      if (historyDrag.current !== null && dx) updateHistoryWidth(historyDrag.current + dx, true);
      historyDrag.current = null;
      setResizingHistory(false);
    },
    onPanResponderTerminate: () => {
      if (historyDrag.current !== null) updateHistoryWidth(liveHistoryWidth.current, true);
      historyDrag.current = null;
      setResizingHistory(false);
    },
  }), [updateHistoryWidth]);

  useEffect(() => {
    setInputText('');
    setHistoryOpen(false);
    setDeleteTarget(null);
    setDraft(null);
    setAgentStatus(null);
    openedComposer.current = false;
  }, [uid]);

  useEffect(() => {
    if (!focused || compose !== '1' || !uid || openedComposer.current
      || (Platform.OS === 'ios' && keyboardOffset === null)) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      openedComposer.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [compose, focused, keyboardOffset, uid]);

  useEffect(() => {
    if (!focused || !uid || typeof conversation !== 'string' || chat.isBusy) return;
    const key = uid + ':' + conversation;
    if (openedLink.current === key) return;
    openedLink.current = key;
    void chat.open(conversation);
  }, [focused, uid, conversation, chat.isBusy, chat.open]);

  const lastMessageId = chat.messages.at(-1)?.id;
  const scrollToLatest = useCallback(() => {
    if (!followLatest.current) return;
    // Scroll to the rendered content edge. VirtualizedList estimates the heights of unmeasured replies.
    flatListRef.current?.getScrollResponder()?.scrollToEnd({ animated: false });
  }, []);

  useEffect(() => {
    followLatest.current = true;
    lastScroll.current = { offset: 0, contentHeight: 0 };
    const frame = requestAnimationFrame(scrollToLatest);
    return () => cancelAnimationFrame(frame);
  }, [lastMessageId, chat.sending, chat.thread?.notice, agentStatus?.text, scrollToLatest]);

  function measureKeyboardFrame() {
    // The app header sits outside this route. iOS keyboard coordinates are in the window.
    keyboardFrameRef.current?.measureInWindow((_x, y) => setKeyboardOffset(y));
  }

  const sendDisabled = !uid || !inputText.trim() || chat.isBusy || Boolean(chat.thread?.error);

  function draftObservation(text = '') {
    Keyboard.dismiss();
    if (!chat.observationTarget) {
      setAgentStatus({ text: 'Select a device with an active crop to record an observation.' });
      return;
    }
    setAgentStatus(null);
    setDraft({ uid, target: chat.observationTarget, text });
  }

  const submitQuestion = async question => {
    const notes = workspace ? null : observationDraftText(question);
    if (notes !== null) {
      draftObservation(notes);
      return;
    }
    Keyboard.dismiss();
    setInputText('');
    const sent = await chat.send(question);
    if (!sent && currentUid.current === uid) setInputText(previous => previous || question);
  };
  const handleSend = () => { if (!sendDisabled) void submitQuestion(inputText.trim()); };

  const newChat = () => {
    if (!chat.startNew()) return;
    setInputText('');
    setHistoryOpen(false);
    setAgentStatus(null);
  };

  const selectChat = id => {
    if (chat.isBusy) return;
    Keyboard.dismiss();
    setInputText('');
    setHistoryOpen(false);
    setAgentStatus(null);
    void chat.open(id);
  };

  function requestDelete(item) {
    if (chat.isBusy) return;
    Keyboard.dismiss();
    setDeleteTarget({ ...item, uid });
  }

  async function confirmRename() {
    if (renaming || !renameTarget?.title.trim()) return;
    setRenaming(true);
    try {
      if (await chat.rename(renameTarget.id, renameTarget.title.trim())) setRenameTarget(null);
    } catch {
      setRenameTarget(previous => ({ ...previous, error: 'Could not rename this conversation. Try again.' }));
    } finally {
      setRenaming(false);
    }
  }

  async function confirmDelete() {
    if (!deletion || chat.isBusy) return;
    const wasSelected = chat.selectedConversationId === deletion.id;
    try {
      if (!await chat.remove(deletion.id) || currentUid.current !== uid) return;
      setDeleteTarget(null);
      if (wasSelected) {
        setInputText('');
        setAgentStatus(null);
      }
    } catch (error) {
      if (currentUid.current !== uid) return;
      const message = error.status === 429 ? 'Try again in a minute.' : 'Please try again.';
      setDeleteTarget({ ...deletion, error: `Could not delete this conversation. ${message}` });
    }
  }

  const suggestions = (items, starter = false) => {
    const canLogObservation = starter && Boolean(chat.observationTarget);
    if (!items.length && !canLogObservation) return null;
    return <View style={[styles.starterQuestions, starter && styles.starterActions]}>
      {items.map(({ label, question }) => <TouchableOpacity key={question} accessibilityRole="button"
        style={[styles.prompt, starter && styles.starterAction]} onPress={() => { setInputText(question); inputRef.current?.focus(); }}>
        <Text style={styles.promptText}>{label}</Text>
        <ArrowUpRight size={16} color={themeColors.accent} />
      </TouchableOpacity>)}
      {canLogObservation && <TouchableOpacity accessibilityRole="button" disabled={chat.isBusy}
        style={[styles.prompt, styles.starterAction]} onPress={() => draftObservation()}>
        <Text style={styles.promptText}>Log an observation</Text>
        <ClipboardList size={16} color={themeColors.accent} />
      </TouchableOpacity>}
    </View>;
  };
  const latestQuestion = chat.messages.findLast(message => message.role === 'user')?.text;
  const followUps = chat.suggestions.filter(item => item.question !== latestQuestion).slice(0, 2);
  const sidebarExpanded = wideSidebar ? showSidebar : historyOpen;
  const SidebarIcon = sidebarExpanded ? PanelLeftClose : PanelLeft;

  const backToTools = () => {
    Keyboard.dismiss();
    setHistoryOpen(false);
    router.dismissTo('/ai');
  };

  const historyPanel = (
    <>
      <View style={styles.historyHeader}>
        <Text role="heading" aria-level={2} style={styles.historyTitle}>Conversations</Text>
        {!showSidebar && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close conversations"
          style={styles.iconButton} onPress={() => setHistoryOpen(false)}>
          <X color={themeColors.accent} size={20} />
        </TouchableOpacity>}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.historyList} testID="ask-hygrow-history">
        <View style={styles.historyActions}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="New chat"
            style={styles.historyNew} onPress={newChat} disabled={chat.isBusy}>
            <Plus color={themeColors.accent} size={20} />
            <Text style={styles.promptText}>New chat</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to AI Tools" onPress={backToTools}
            style={styles.historyBack}>
            <ArrowLeft size={18} color={themeColors.textSecondary} />
            <Text style={styles.backLabel}>Back to AI Tools</Text>
          </TouchableOpacity>
        </View>
        {chat.conversations.map(item => {
          const selected = chat.selectedConversationId === item.id;
          return <View key={item.id} style={[styles.historyCard, selected && styles.selectedHistory]}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected }} aria-current={selected ? 'true' : undefined}
              onPress={() => selectChat(item.id)} onLongPress={() => requestDelete(item)} disabled={chat.isBusy}
              {...(Platform.OS === 'web' && { onContextMenu: event => {
                event.preventDefault();
                requestDelete(item);
              } })}
              style={styles.historyCardLabel}>
              <MessageSquare size={16} color={themeColors.accent} />
              <Text numberOfLines={2} style={styles.historyLabel}>{item.title}</Text>
            </Pressable>
            {item.id !== 'saved-on-this-device' && <Pressable accessibilityRole="button" accessibilityLabel={`Rename ${item.title}`}
              disabled={chat.isBusy} style={styles.historyDelete} onPress={() => { setHistoryOpen(false); setRenameTarget(item); }}>
              <Pencil size={15} color={themeColors.accent} />
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${item.title}`}
              onPress={() => requestDelete(item)} disabled={chat.isBusy}
              style={({ pressed }) => [styles.historyDelete, pressed && styles.selectedHistory]}>
              <Trash2 size={15} color={themeColors.textMuted} />
            </Pressable>
          </View>;
        })}
        {chat.archiveError ? <TouchableOpacity accessibilityRole="button" onPress={chat.refresh} style={styles.historyRow}>
          <Text style={styles.promptText}>Retry loading conversations</Text>
        </TouchableOpacity> : !chat.conversations.length && <Text style={styles.historyEmpty}>Saved chats will appear here.</Text>}
      </ScrollView>
    </>
  );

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
        <View style={styles.assistantIcon} accessible={false}><Sparkles size={16} color={themeColors.accent} /></View>
        <View style={[styles.messageContent, styles.aiMessageContent, /(?:^|\n)\s*(?:\||```mermaid\b)/i.test(item.text) && styles.richMessage]}>
          <Text style={styles.assistantLabel}>HyGrow</Text>
          <Markdown
            style={markdownStyles(themeColors)}
            mergeStyle={true}
            rules={markdownRules}
            onLinkPress={() => false}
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
        <View style={styles.workspace} testID="ask-hygrow-workspace">
          {showSidebar && <>
            <View nativeID="ask-hygrow-history-rail" style={[styles.historyRail, { width: historyWidth }]}>{historyPanel}</View>
            <View {...resizeHistory.panHandlers} style={styles.historyGrip} testID="ask-hygrow-history-resize"
              accessibilityLabel="Resize conversations sidebar"
              {...(Platform.OS === 'web' ? {
                role: 'separator', tabIndex: 0, 'aria-controls': 'ask-hygrow-history-rail', 'aria-orientation': 'vertical',
                'aria-valuemin': minHistoryWidth, 'aria-valuemax': historyLimit, 'aria-valuenow': historyWidth,
                onKeyDown: event => {
                  const sizes = { ArrowLeft: historyWidth - historyWidthStep, ArrowRight: historyWidth + historyWidthStep,
                    Home: minHistoryWidth, End: historyLimit };
                  const next = sizes[event.nativeEvent.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  updateHistoryWidth(next, true);
                },
              } : {
                accessible: true, accessibilityRole: 'adjustable', accessibilityValue: { min: minHistoryWidth, max: historyLimit, now: historyWidth },
                accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
                onAccessibilityAction: event => updateHistoryWidth(historyWidth + (event.nativeEvent.actionName === 'increment' ? historyWidthStep : -historyWidthStep), true),
              })}>
              <View style={[styles.historyGripLine, resizingHistory && styles.historyGripActive]} />
            </View>
          </>}
          <View style={styles.conversationPanel}>
            <View
              style={styles.headerRow} testID={showSidebar ? 'ask-hygrow-header' : 'ask-hygrow-mobile-header'}>
              {!sidebarExpanded && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to AI Tools"
                onPress={backToTools} style={styles.iconButton}>
                <ArrowLeft color={themeColors.text} size={21} />
              </TouchableOpacity>}
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={sidebarExpanded ? 'Hide conversations' : 'Show conversations'}
                accessibilityState={{ expanded: sidebarExpanded }} testID="ask-conversations-toggle"
                onPress={() => {
                  Keyboard.dismiss();
                  if (wideSidebar) setSidebarCollapsed(value => !value);
                  else setHistoryOpen(value => !value);
                }} style={[styles.iconButton, styles.headerButton]}>
                <SidebarIcon color={themeColors.accent} size={21} />
              </TouchableOpacity>
              <View style={styles.headerCopy}>
                <Text role="heading" aria-level={1} style={styles.headerTitle}>Ask HyGrow</Text>
                {compact && chat.deviceName ? <Text numberOfLines={1} style={styles.headerDevice}>{chat.deviceName}</Text> : null}
              </View>
              {!compact && chat.deviceName && <View style={styles.deviceLabel}>
                <Sprout color={themeColors.accent} size={18} />
                <Text numberOfLines={1} style={styles.headerDevice}>{chat.deviceName}</Text>
              </View>}
            </View>

            <FlatList
              ref={flatListRef}
              testID="ask-hygrow-message-list"
              data={chat.messages}
              keyExtractor={item => item.id}
              renderItem={renderMessage}
              style={styles.chatList}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.chatContainer, chat.messages.length > 0 ? styles.activeChat : styles.emptyChat]}
              onContentSizeChange={scrollToLatest}
              onScroll={event => {
                const { contentSize, contentOffset, layoutMeasurement } = event.nativeEvent;
                const atBottom = contentSize.height - contentOffset.y - layoutMeasurement.height < 64;
                const scrolledUp = contentSize.height === lastScroll.current.contentHeight && contentOffset.y < lastScroll.current.offset;
                if (atBottom || scrolledUp) followLatest.current = atBottom;
                lastScroll.current = { offset: contentOffset.y, contentHeight: contentSize.height };
              }}
              scrollEventThrottle={32}
              ListEmptyComponent={chat.thread?.loading ? <Text role="status" style={styles.starterCopy}>Loading conversation…</Text>
                : chat.thread?.error ? <TouchableOpacity style={styles.prompt} onPress={() => chat.open(chat.thread.id)} accessibilityRole="button">
                  <Text style={styles.promptText}>Retry loading conversation</Text>
                </TouchableOpacity> : <View style={styles.starter}>
                <View style={styles.starterIcon}><Sparkles color={themeColors.accent} size={20} /></View>
                <Text style={styles.starterTitle}>What would you like to check?</Text>
                <Text style={styles.starterCopy}>{workspace ? 'Compare devices, search crop logs, or plan what to grow for this account.' : 'Compare your devices, search crop logs, plan what to grow, or ask for a settings or inventory change.'}</Text>
                {uid && !inputText.trim() && suggestions(chat.suggestions, true)}
              </View>}
              ListFooterComponent={chat.sending ? <View style={styles.typingIndicatorContainer}>
                <TypingDots color={themeColors.accent} styles={styles} />
              </View> : <View style={styles.chatFollowUps}>
                {chat.thread?.notice && <Text role="status" style={styles.notice}>{chat.thread.notice}</Text>}
                {agentStatus && <View style={styles.agentStatus}>
                  <Text role="status" style={styles.agentCopy}>{agentStatus.text}</Text>
                  {agentStatus.target && <TouchableOpacity accessibilityRole="button" style={styles.prompt}
                    onPress={() => router.push({ pathname: '/plant-log', params: { mode: 'paired',
                      deviceId: agentStatus.target.deviceId, cycleId: agentStatus.target.cycleId } })}>
                    <Text style={styles.promptText}>View Plant Logs</Text>
                    <ArrowUpRight size={16} color={themeColors.accent} />
                  </TouchableOpacity>}
                </View>}
                {chat.thread?.unfinished && !chat.isBusy && !inputText.trim() && <TouchableOpacity style={[styles.prompt, styles.retryPrompt]}
                  accessibilityRole="button" onPress={() => { void submitQuestion(chat.thread.unfinished); }}>
                  <Text style={styles.promptText}>Retry last question</Text>
                  <ArrowUpRight size={16} color={themeColors.accent} />
                </TouchableOpacity>}
                {latestQuestion && !chat.isBusy && !inputText.trim() ? suggestions(followUps) : null}
              </View>}
            />

            <View style={styles.inputContainer}>
              <View style={[styles.inputWrapper, composerFocused && styles.inputWrapperFocused]} testID="ask-hygrow-input-wrapper">
                <TextInput
                  ref={inputRef}
                  testID="ask-hygrow-composer"
                  accessibilityLabel="Your growing question"
                  style={styles.textInput}
                  placeholder={uid ? 'Ask a growing question…' : 'Sign in to ask a question'}
                  placeholderTextColor={themeColors.textMuted}
                  value={inputText}
                  onChangeText={setInputText}
                  onFocus={() => setComposerFocused(true)}
                  onBlur={() => setComposerFocused(false)}
                  multiline
                  rows={Platform.OS === 'web' ? 1 : undefined}
                  editable={Boolean(uid) && !chat.isBusy && !chat.thread?.error}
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
          </View>
        </View>
        <Modal visible={Boolean(deletion) || (historyOpen && !wideSidebar)} transparent animationType="fade" onRequestClose={() => {
          if (chat.isDeleting) return;
          if (deletion) setDeleteTarget(null);
          else setHistoryOpen(false);
        }}>
          {deletion ? <CustomAlert embedded visible title="Delete conversation?"
            message={deletion.error ?? `“${deletion.title}” and all its messages will be permanently deleted.`}
            buttons={[
              { text: 'Cancel', style: 'cancel', disabled: chat.isDeleting, onPress: () => setDeleteTarget(null) },
              { text: chat.isDeleting ? 'Deleting…' : 'Delete', style: 'destructive', disabled: chat.isDeleting, onPress: confirmDelete },
            ]} /> : <View style={styles.historyOverlay}>
            <TouchableOpacity accessible={false} onPress={() => setHistoryOpen(false)} style={StyleSheet.absoluteFill} />
            <View accessibilityViewIsModal style={styles.historySheet}>{historyPanel}</View>
          </View>}
        </Modal>
        {!!renameTarget && <SurfaceDialog title="Rename conversation" onClose={() => { if (!renaming) setRenameTarget(null); }}>
          <TextInput accessibilityLabel="Conversation title" style={styles.renameInput} maxLength={80} editable={!renaming}
            value={renameTarget.title} onChangeText={title => setRenameTarget(previous => ({ ...previous, title, error: null }))}
            onSubmitEditing={() => void confirmRename()} />
          {!!renameTarget.error && <Text accessibilityRole="alert" style={styles.historyLabel}>{renameTarget.error}</Text>}
          <TouchableOpacity accessibilityRole="button" disabled={renaming || !renameTarget.title.trim()}
            style={styles.backLink} onPress={confirmRename}><Text style={styles.promptText}>{renaming ? 'Saving…' : 'Save name'}</Text></TouchableOpacity>
        </SurfaceDialog>}
        {draft?.uid === uid && draft && <AskObservationDraft uid={uid} target={draft.target} initialText={draft.text}
          onClose={() => setDraft(null)} onSaved={target => {
            setDraft(null);
            setInputText('');
            setAgentStatus({ text: 'Observation saved to Plant Logs.', target });
          }} />}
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
    color: theme.accent,
  },
  code_block: markdownCodeBlock(theme),
  fence: markdownCodeBlock(theme),
  tableScroll: { alignSelf: 'stretch', marginVertical: spacing.sm },
  table: { flexGrow: 1, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md, overflow: 'hidden' },
  thead: { backgroundColor: theme.surfaceLight },
  tr: { borderBottomColor: theme.border, paddingHorizontal: spacing.xs },
  th: { flex: 1, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  td: { flex: 1, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  list_item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  bullet_list_icon: {
    marginRight: 8,
    marginTop: 4,
    fontSize: 18,
    color: theme.accent,
  },
  ordered_list_icon: {
    marginRight: 8,
    marginTop: 0,
    fontSize: 18,
    fontWeight: '600',
    color: theme.accent,
  }
});

const createStyles = (theme, compact, showSidebar) => StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 0,
  },
  workspace: {
    flex: 1,
    flexDirection: 'row',
    width: '100%',
    maxWidth: showSidebar ? undefined : 1280,
    alignSelf: 'center',
    minHeight: 0,
    paddingHorizontal: showSidebar ? spacing.md : compact ? spacing.sm : spacing.lg,
    paddingVertical: spacing.sm,
    gap: showSidebar ? 0 : spacing.md,
  },
  conversationPanel: { flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', borderRadius: borderRadius.xl,
    borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surfaceMuted },
  historyRail: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border,
    borderRadius: borderRadius.xl, overflow: 'hidden' },
  historyGrip: { width: 24, flexShrink: 0, borderRadius: borderRadius.sm, alignItems: 'center', justifyContent: 'center',
    ...(Platform.OS === 'web' && { cursor: 'col-resize', touchAction: 'none', userSelect: 'none' }) },
  historyGripLine: { width: 2, height: 48, borderRadius: borderRadius.full, backgroundColor: theme.borderStrong },
  historyGripActive: { backgroundColor: theme.primary },
  historyHeader: { flexDirection:'row', alignItems:'center', gap:spacing.sm, paddingHorizontal:spacing.md,
    paddingTop:showSidebar ? spacing.md : spacing.sm },
  historyTitle: { ...typography.h3, fontSize: 18, flex:1, color:theme.text },
  historyActions: { gap:spacing.xs, paddingHorizontal:spacing.sm, paddingBottom:spacing.sm,
    borderBottomWidth:1, borderBottomColor:theme.border },
  historyNew: { minWidth: 44, minHeight: 44, flexDirection: 'row', gap: spacing.xs, alignItems: 'center',
    justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  historyList: { padding: spacing.sm, gap: spacing.xs },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.sm, minHeight: 44, borderRadius: borderRadius.md },
  historyCard: { flexDirection: 'row', alignItems: 'center', borderRadius: borderRadius.md },
  historyCardLabel: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingVertical: spacing.sm, paddingLeft: spacing.sm, borderRadius: borderRadius.md, userSelect: 'none' },
  historyDelete: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
  selectedHistory: { backgroundColor: theme.activeTint },
  backLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start', minHeight: 44 },
  historyBack: { flexDirection:'row', alignItems:'center', justifyContent:'center', gap:spacing.sm, minHeight:44 },
  backLabel: { ...typography.bodySmall, fontSize: 14, color:theme.textSecondary, fontWeight:'600', flexShrink:1 },
  renameInput: { color: theme.text, backgroundColor: theme.surfaceLight, borderWidth: 1, borderColor: theme.border,
    borderRadius: borderRadius.md, paddingHorizontal: spacing.md, minHeight: 44 },
  historyLabel: { ...typography.bodySmall, fontSize: 14, color: theme.accent, flex: 1, minWidth: 0 },
  historyEmpty: { ...typography.bodySmall, fontSize: 14, padding: spacing.sm, color: theme.textSecondary },
  historyOverlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  historySheet: { backgroundColor: theme.surface, width: '100%', maxWidth: 520, maxHeight: '76%', minHeight: 178,
    borderTopLeftRadius: borderRadius.xl, borderTopRightRadius: borderRadius.xl, paddingBottom: spacing.lg },
  headerRow: {
    backgroundColor: theme.highlight,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: compact ? spacing.sm : spacing.md,
    paddingVertical: spacing.xs,
    minHeight: compact ? 52 : 60,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.h3,
    fontSize: compact ? 20 : 24,
    color: theme.text,
  },
  headerButton: { borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
  headerCopy: { flex: 1, minWidth: 0 },
  headerDevice: { ...typography.bodySmall, fontSize: 14, color: theme.textSecondary, flexShrink: 1 },
  deviceLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs, maxWidth: '42%', borderRadius: borderRadius.full, backgroundColor: theme.surfaceLight },
  chatList: { flex: 1, minHeight: 0, ...(Platform.OS === 'web' && { overflowAnchor: 'none' }) },
  chatContainer: {
    width: '100%',
    maxWidth: 832,
    alignSelf: 'center',
    paddingHorizontal: compact ? spacing.md : spacing.lg,
    paddingTop: compact ? spacing.sm : spacing.md,
    paddingBottom: spacing.xs,
    flexGrow: 1,
  },
  activeChat: { justifyContent: 'flex-end' },
  emptyChat: { justifyContent: 'center' },
  starter: {
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: spacing.sm,
    padding: compact ? spacing.md : spacing.xl,
  },
  starterIcon: {
    width: 56,
    height: 56,
    backgroundColor: theme.activeTint,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starterTitle: { ...typography.h2, fontFamily: typography.h1?.fontFamily, lineHeight: compact ? 30 : 38, color: theme.text, textAlign: 'center', fontSize: compact ? 24 : 30 },
  starterCopy: { ...typography.body, fontSize: compact ? 14 : 16, color: theme.textSecondary, maxWidth: 420, textAlign: 'center' },
  notice: { ...typography.bodySmall, color: theme.textSecondary, padding: spacing.md, backgroundColor: theme.surface,
    borderRadius: borderRadius.lg, borderWidth: 1, borderColor: theme.border },
  chatFollowUps: { gap: spacing.sm },
  agentStatus: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm,
    padding: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md, backgroundColor: theme.surface },
  agentCopy: { ...typography.bodySmall, color: theme.text, flexGrow: 1, flexShrink: 1 },
  retryPrompt: { alignSelf: 'flex-start' },
  starterQuestions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  starterActions: { justifyContent: 'center', marginTop: spacing.md, alignSelf: 'stretch' },
  starterAction: {
    minHeight: 52, paddingHorizontal: compact ? spacing.sm : spacing.md, paddingVertical: spacing.xs,
    borderRadius: borderRadius.lg, backgroundColor: 'transparent',
    ...(compact && { flexBasis: '47%', flexGrow: 1, gap: spacing.xs }),
  },
  prompt: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: 12,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    borderRadius: borderRadius.full,
  },
  promptText: { ...typography.bodySmall, fontSize: 14, color: theme.accent, fontWeight: '700', flexShrink: 1 },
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
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  assistantIcon: { width: 32, height: 32, borderRadius: borderRadius.md, backgroundColor: theme.activeTint,
    alignItems: 'center', justifyContent: 'center' },
  assistantLabel: { ...typography.bodySmall, color: theme.accent, fontWeight: '700', marginBottom: spacing.xs },
  messageContent: {
    maxWidth: '86%',
    flexShrink: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: borderRadius.lg,
  },
  userMessageContent: {
    borderBottomRightRadius: 4,
    backgroundColor: theme.adapt('#3A3A3A', theme.primary),
  },
  aiMessageContent: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderBottomLeftRadius: 4,
  },
  richMessage: { flex: 1 },
  userMessageText: {
    ...typography.body,
    color: '#F5F5F5',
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
    maxWidth: 832,
    alignSelf: 'center',
    paddingHorizontal: compact ? spacing.md : spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  inputWrapper: {
    minWidth: 0,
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
