import { useEffect, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureAuthSession, fetchWithAuth } from '../services/authHeaders';
import { restoreCoolifyAccount } from '../services/coolifyAccount';
import { refreshOwnedDevices, useDeviceDirectory } from '../store/deviceDirectory';
import useAppStore from '../store/useAppStore';
import { chatRequestHistory, chatTitle, legacyChatKey, readLegacyChat } from '../utils/chatSession';

const legacyId = 'saved-on-this-device';
const noMessages = [];
const defaultSuggestions = [
  { label: 'Check pH', question: 'How often should I check the pH in my hydroponic system?' },
  { label: 'Plan nutrients', question: 'How should I plan hydroponic nutrients for my crop?' },
  { label: 'Check wilting', question: 'What should I check first if my hydroponic plants are wilting?' },
];
const userMessage = (id, text) => ({ id: id + '-user', role: 'user', text });
const toMessages = turns => turns.flatMap(({ id, question, reply }) => [
  userMessage(id, question),
  ...(reply ? [{ id: id + '-assistant', role: 'assistant', text: reply }] : []),
]);

async function requestChat(path, options) {
  const controller = new AbortController();
  const parentSignal = options?.signal;
  const abort = () => controller.abort();
  if (parentSignal?.aborted) abort();
  else parentSignal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, options?.method === 'POST' ? 32_000 : 10_000);
  try {
    const res = await fetchWithAuth('/api/chat' + path, { ...options, signal: controller.signal });
    if (!res.ok) {
      const error = new Error('Ask HyGrow request failed.');
      error.status = res.status;
      throw error;
    }
    if (res.status !== 204) return await res.json();
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener('abort', abort);
  }
}

export function useAskHyGrow(uid, workspace, selectedDevice) {
  const actorId = workspace?.actorId ?? uid;
  const ownDevice = useDeviceDirectory(state => state.uid === uid ? state.devices.find(device => device.deviceId === state.activeDeviceId) : null);
  const device = workspace ? selectedDevice : ownDevice;
  const deviceId = device?.deviceId;
  const request = (path, options) => requestChat(workspace ? '/workspace' + path : path, {
    ...options,
    ...(workspace && { headers: { ...options?.headers, 'X-HyGrow-Account': uid } }),
  });
  const [archive, setArchive] = useState(null);
  const [chat, setChat] = useState(null);
  const [pending, setPending] = useState(null);
  const [deletingUid, setDeletingUid] = useState(null);
  const [suggestionData, setSuggestionData] = useState(null);
  const [revision, setRevision] = useState(0);
  const [archiveError, setArchiveError] = useState(false);
  const controllers = useRef({});
  const retry = useRef(null);
  const current = chat?.uid === uid ? chat : null;
  const messages = current?.messages ?? noMessages;
  const sending = Boolean(uid && pending?.uid === uid);
  const isDeleting = Boolean(uid && deletingUid === uid && controllers.current.remove);
  const isBusy = sending || isDeleting || current?.loading === true;
  const refresh = () => setRevision(n => n + 1);

  useEffect(() => () => {
    Object.values(controllers.current).forEach(controller => controller?.abort());
    controllers.current = {};
    retry.current = null;
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const controller = new AbortController();
    controllers.current.archive = controller;
    const isCurrent = captureAuthSession(actorId);
    setArchiveError(false);
    if (!workspace) void readLegacyChat(AsyncStorage, uid).then(legacy => {
      if (!controller.signal.aborted && isCurrent()) {
        setArchive(previous => ({ uid, legacy, conversations: previous?.uid === uid ? previous.conversations : [] }));
      }
    });
    void request('/conversations', { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted && isCurrent()) {
        setArchive(previous => ({ uid, conversations: data.conversations ?? [], legacy: previous?.uid === uid ? previous.legacy : [] }));
      }
    }).catch(() => {
      if (!controller.signal.aborted && isCurrent()) setArchiveError(true);
    });
    return () => controller.abort();
  }, [actorId, uid, revision]);

  useEffect(() => {
    if (!uid) return;
    const controller = new AbortController();
    const isCurrent = captureAuthSession(actorId);
    const query = deviceId ? '?deviceId=' + encodeURIComponent(deviceId) : '';
    void request('/suggestions' + query, { signal: controller.signal }).then(({ suggestions }) => {
      if (!controller.signal.aborted && isCurrent() && Array.isArray(suggestions) && suggestions.length) {
        setSuggestionData({ uid, deviceId, suggestions });
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [actorId, uid, deviceId]);

  function startNew() {
    if (!uid || controllers.current.send || controllers.current.remove) return false;
    controllers.current.open?.abort();
    retry.current = null;
    setChat({ uid, id: null, messages: noMessages });
    return true;
  }

  async function open(id) {
    if (!uid || controllers.current.send || controllers.current.remove) return;
    const isCurrent = captureAuthSession(actorId);
    if (!isCurrent()) return;
    controllers.current.open?.abort();
    retry.current = null;
    if (id === legacyId) {
      controllers.current.open = null;
      const legacy = archive?.uid === uid ? archive.legacy : [];
      setChat({ uid, id, messages: legacy.filter(entry => entry.id !== 'welcome') });
      return;
    }
    const controller = new AbortController();
    controllers.current.open = controller;
    setChat({ uid, id, messages: noMessages, loading: true });
    try {
      const { turns } = await request('/conversations/' + encodeURIComponent(id), { signal: controller.signal });
      if (!controller.signal.aborted && isCurrent()) {
        const last = turns.at(-1);
        const unfinished = last && !last.reply ? last.question : null;
        if (unfinished) retry.current = { question: unfinished, from: id, id, requestId: last.id };
        setChat({ uid, id, messages: toMessages(turns), unfinished });
      }
    } catch {
      if (!controller.signal.aborted && isCurrent()) setChat({ uid, id, messages: noMessages, error: 'Could not load this conversation.' });
    } finally {
      if (controllers.current.open === controller) controllers.current.open = null;
    }
  }

  function forgetConversation(id) {
    // Ignore an archive refresh that started before deletion completed.
    controllers.current.archive?.abort();
    setArchive(previous => previous?.uid === uid ? {
      ...previous,
      ...(id === legacyId ? { legacy: [] } : { conversations: previous.conversations.filter(item => item.id !== id) }),
    } : previous);
    if (retry.current?.id === id) retry.current = null;
    setChat(previous => previous?.uid === uid && previous.id === id ? null : previous);
    refresh();
  }

  async function remove(id) {
    const isCurrent = captureAuthSession(actorId);
    if (!uid || !isCurrent() || controllers.current.remove || controllers.current.send || controllers.current.open) return false;
    const controller = new AbortController();
    controllers.current.remove = controller;
    setDeletingUid(uid);
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      if (id === legacyId) await AsyncStorage.removeItem(legacyChatKey(uid));
      else await request('/conversations/' + encodeURIComponent(id), { method: 'DELETE', signal: controller.signal });
      if (!isCurrent() || controllers.current.remove !== controller) return false;
      forgetConversation(id);
      return true;
    } finally {
      clearTimeout(timeout);
      if (controllers.current.remove === controller) {
        controllers.current.remove = null;
        setDeletingUid(null);
      }
    }
  }

  async function send(question) {
    const isCurrent = captureAuthSession(actorId);
    if (!uid || !isCurrent() || controllers.current.remove || controllers.current.send || current?.loading || current?.error) return false;
    const from = current?.id ?? null;
    const attempt = retry.current?.question === question && retry.current?.from === from
      ? retry.current
      : { question, from, id: from && from !== legacyId ? from : randomUUID(), requestId: randomUUID() };
    retry.current = attempt;
    const controller = new AbortController();
    controllers.current.send = controller;
    const timeout = setTimeout(() => controller.abort(), 32_000);
    const message = userMessage(attempt.requestId, question);
    const currentTitle = archive?.uid === uid ? archive.conversations.find(thread => thread.id === attempt.id)?.title : null;
    const title = currentTitle ?? current?.title ?? chatTitle(question);
    const priorMessages = messages.filter(item => item.id !== message.id);
    setPending({ uid, id: attempt.id, title, message });
    try {
      const data = await request('', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ message: question, conversationId: attempt.id, requestId: attempt.requestId, deviceId,
          history: current?.id === legacyId ? chatRequestHistory(messages) : undefined }),
      });
      if (controllers.current.send !== controller || !isCurrent()) return false;
      if (!data.success || typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('Missing answer.');
      if (data.updated === 'thresholds') void refreshOwnedDevices(uid);
      if (data.updated === 'settings') {
        void restoreCoolifyAccount().then(user => {
          if (user?.id === uid && isCurrent()) useAppStore.getState().login(user);
        }).catch(() => {});
      }
      if (Array.isArray(data.suggestions) && data.suggestions.length) setSuggestionData({ uid, deviceId, suggestions: data.suggestions });
      if (data.saved) {
        setChat({ uid, id: attempt.id, title, messages: [...priorMessages, ...toMessages([{ id: attempt.requestId, question, reply: data.reply }])] });
        retry.current = null;
        refresh();
        return true;
      }
      if (data.questionSaved) {
        retry.current = { ...attempt, from: attempt.id };
        setChat({ uid, id: attempt.id, title, messages: [...priorMessages, message], unfinished: question, notice: data.reply });
        refresh();
        return true;
      } else {
        setChat({ uid, id: from, title: current?.title, messages, notice: data.reply });
      }
    } catch (error) {
      if (controllers.current.send === controller && isCurrent()) {
        if (error.status === 410) {
          forgetConversation(attempt.id);
          setChat({ uid, id: null, messages: noMessages, notice: 'This chat was deleted. Send your question to start a new one.' });
          return false;
        }
        const notice = error.status === 429 ? 'Too many questions in a short time. Try again in a minute.'
          : 'Could not send the question. Try again when you’re connected.';
        setChat({ uid, id: from, title: current?.title, messages, unfinished: current?.unfinished, notice });
      }
    } finally {
      clearTimeout(timeout);
      if (controllers.current.send === controller) {
        controllers.current.send = null;
        if (isCurrent()) setPending(null);
      }
    }
    return false;
  }

  async function rename(id, title) {
    const currentSession = captureAuthSession(actorId);
    if (!uid || id === legacyId || isBusy || !currentSession()) return false;
    const { conversation } = await request('/conversations/' + encodeURIComponent(id), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }),
    });
    if (!currentSession() || conversation?.id !== id) return false;
    setArchive(previous => previous?.uid === uid ? { ...previous,
      conversations: previous.conversations.map(item => item.id === id ? { ...item, title: conversation.title } : item),
    } : previous);
    setChat(previous => previous?.uid === uid && previous.id === id ? { ...previous, title: conversation.title } : previous);
    refresh();
    return true;
  }

  const scopedArchive = archive?.uid === uid ? archive : null;
  const savedConversations = scopedArchive?.conversations ?? [];
  const activeConversation = sending ? pending : current?.title ? { id: current.id, title: current.title } : null;
  const conversations = activeConversation && !savedConversations.some(item => item.id === activeConversation.id)
    ? [{ id: activeConversation.id, title: activeConversation.title }, ...savedConversations] : savedConversations;
  const legacy = scopedArchive?.legacy?.some(entry => entry.role === 'user');
  return {
    thread: current,
    messages: sending ? [...messages.filter(item => item.id !== pending.message.id), pending.message] : messages,
    selectedConversationId: sending ? pending.id : current?.id,
    sending, isBusy, isDeleting, archiveError, deviceName: device?.name,
    observationTarget: !workspace && device?.activeCycleId ? {
      deviceId: device.deviceId, cycleId: device.activeCycleId, label: device.activeCrop || device.name,
    } : null,
    conversations: legacy ? [...conversations, { id: legacyId, title: 'Saved on this device' }] : conversations,
    suggestions: suggestionData?.uid === uid && suggestionData.deviceId === deviceId ? suggestionData.suggestions : defaultSuggestions,
    open, startNew, send, refresh, remove, rename,
  };
}
