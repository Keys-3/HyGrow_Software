import { HttpError } from '../utils/errors.js';

export const chatArchiveSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_chat_turns (
    uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    conversation_id uuid NOT NULL,
    request_id uuid NOT NULL,
    question text NOT NULL,
    reply text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (uid, conversation_id, request_id)
  );
  CREATE INDEX IF NOT EXISTS hygrow_chat_turns_by_conversation
    ON hygrow_chat_turns (uid, conversation_id, created_at DESC, request_id);
  CREATE TABLE IF NOT EXISTS hygrow_deleted_chat_conversations (
    uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    conversation_id uuid NOT NULL,
    PRIMARY KEY (uid, conversation_id)
  );
  CREATE TABLE IF NOT EXISTS hygrow_chat_titles (
    uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    conversation_id uuid NOT NULL,
    title varchar(80) NOT NULL,
    PRIMARY KEY (uid, conversation_id)
  );
`;

export function chatId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    throw new HttpError(400, 'Invalid conversation or request ID.');
  }
  return id;
}

export function chatTitle(question) {
  const subject = question.trim().replace(/\s+/g, ' ').replace(
    /^(?:please\s+)?(?:show(?: me)?|summarize|check|can you (?:show(?: me)?|tell me)) (?:my |the )?/i, '',
  ).replace(/[?.!]+$/, '');
  const short = subject.length > 64 ? subject.slice(0, 62).replace(/\s+\S*$/, '') + '…' : subject;
  return short ? short[0].toUpperCase() + short.slice(1) : 'New chat';
}

export function createChatArchive(pool) {
  async function changeConversation(uid, conversationId, change) {
    const id = chatId(conversationId).toLowerCase();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // A reply in flight and deletion must serialize across API instances.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`hygrow-chat:${uid}:${id}`]);
      const result = await change(client, id);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async list(uid) {
      const { rows } = await pool.query(`
        SELECT recent.conversation_id AS id, first_turn.question, custom.title, recent.updated_at AS "updatedAt"
        FROM (
          SELECT conversation_id, MAX(created_at) AS updated_at
          FROM hygrow_chat_turns WHERE uid = $1 GROUP BY conversation_id
          ORDER BY updated_at DESC, conversation_id LIMIT 50
        ) AS recent
        CROSS JOIN LATERAL (
          SELECT question FROM hygrow_chat_turns
          WHERE uid = $1 AND conversation_id = recent.conversation_id
          ORDER BY created_at, request_id LIMIT 1
        ) AS first_turn
        LEFT JOIN hygrow_chat_titles AS custom ON custom.uid = $1 AND custom.conversation_id = recent.conversation_id
        ORDER BY recent.updated_at DESC, recent.conversation_id
      `, [uid]);
      return rows.map(({ question, title, ...row }) => ({ ...row, title: title ?? chatTitle(question) }));
    },
    async turns(uid, conversationId, limit = 50) {
      const { rows } = await pool.query(`
        SELECT request_id AS id, question, reply FROM hygrow_chat_turns
        WHERE uid = $1 AND conversation_id = $2
        ORDER BY created_at DESC, request_id DESC LIMIT $3
      `, [uid, chatId(conversationId), limit]);
      return rows.reverse();
    },
    async findTurn(uid, conversationId, requestId) {
      const { rows } = await pool.query(`
        SELECT question, reply FROM hygrow_chat_turns WHERE uid = $1 AND conversation_id = $2 AND request_id = $3
      `, [uid, chatId(conversationId), chatId(requestId)]);
      return rows[0];
    },
    rename(uid, conversationId, title) {
      return changeConversation(uid, conversationId, async (client, id) => {
        const { rowCount } = await client.query(`
          INSERT INTO hygrow_chat_titles (uid, conversation_id, title)
          SELECT $1::uuid, $2::uuid, $3::text WHERE EXISTS (
            SELECT 1 FROM hygrow_chat_turns WHERE uid = $1 AND conversation_id = $2
          ) ON CONFLICT (uid, conversation_id) DO UPDATE SET title = EXCLUDED.title
        `, [uid, id, title]);
        if (!rowCount) throw new HttpError(404, 'Conversation was not found.');
        return { id, title };
      });
    },
    remove(uid, conversationId) {
      return changeConversation(uid, conversationId, async (client, id) => {
        const { rowCount } = await client.query('DELETE FROM hygrow_chat_turns WHERE uid = $1 AND conversation_id = $2', [uid, id]);
        if (rowCount) {
          await client.query('DELETE FROM hygrow_chat_titles WHERE uid = $1 AND conversation_id = $2', [uid, id]);
          await client.query(`
            INSERT INTO hygrow_deleted_chat_conversations (uid, conversation_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
          `, [uid, id]);
        }
      });
    },
    saveTurn(uid, conversationId, requestId, question, reply) {
      return changeConversation(uid, conversationId, async (client, id) => {
        const { rows } = await client.query(`
          INSERT INTO hygrow_chat_turns (uid, conversation_id, request_id, question, reply)
          SELECT $1::uuid, $2::uuid, $3::uuid, $4::text, $5::text WHERE NOT EXISTS (
            SELECT 1 FROM hygrow_deleted_chat_conversations WHERE uid = $1 AND conversation_id = $2
          )
          ON CONFLICT (uid, conversation_id, request_id) DO UPDATE SET reply = CASE
            WHEN hygrow_chat_turns.reply = '' AND hygrow_chat_turns.question = EXCLUDED.question THEN EXCLUDED.reply
            ELSE hygrow_chat_turns.reply
          END
          RETURNING question, reply
        `, [uid, id, chatId(requestId), question, reply]);
        if (!rows.length) throw new HttpError(410, 'This conversation was deleted. Start a new chat to continue.');
        return rows[0];
      });
    },
  };
}
