export const legacyChatKey = uid => `chat_history_${uid}`;

export async function readLegacyChat(storage, uid) {
  try {
    const saved = JSON.parse(await storage.getItem(legacyChatKey(uid)));
    return Array.isArray(saved) ? saved.filter(m => m && typeof m.id === 'string' && ['user', 'assistant'].includes(m.role)
      && typeof m.text === 'string' && m.text.length <= 20000).slice(-100) : [];
  } catch { return []; }
}

// Match the saved title before the conversation list refreshes.
export function chatTitle(question) {
  const subject = question.trim().replace(/\s+/g, ' ').replace(
    /^(?:please\s+)?(?:show(?: me)?|summarize|check|can you (?:show(?: me)?|tell me)) (?:my |the )?/i, '',
  ).replace(/[?.!]+$/, '');
  const short = subject.length > 64 ? subject.slice(0, 62).replace(/\s+\S*$/, '') + '…' : subject;
  return short ? short[0].toUpperCase() + short.slice(1) : 'New chat';
}

// The backend accepts complete user/model pairs only, with at most 20 entries.
export function chatRequestHistory(messages) {
  const pairs = [];
  let pending = null;
  for (const message of messages) {
    if (typeof message?.text !== 'string' || !message.text.trim()) continue;
    if (message.role === 'user') pending = { role: 'user', text: message.text.slice(0, 4000) };
    else if (message.role === 'assistant' && pending) {
      if (typeof message.id !== 'string' || !message.id.endsWith('-error')) {
        pairs.push(pending, { role: 'model', text: message.text.slice(0, 4000) });
      }
      pending = null;
    }
  }
  return pairs.slice(-20);
}
