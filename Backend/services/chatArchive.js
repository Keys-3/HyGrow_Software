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
`;

export function chatId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    throw new HttpError(400, 'Invalid conversation or request ID.');
  }
  return id;
}

export function createChatArchive(pool) {
  return {
    async list(uid) {
      const { rows } = await pool.query(`
        SELECT conversation_id AS id, LEFT((array_agg(question ORDER BY created_at, request_id))[1], 100) AS title,
          MAX(created_at) AS "updatedAt"
        FROM hygrow_chat_turns WHERE uid = $1 GROUP BY conversation_id
        ORDER BY MAX(created_at) DESC, conversation_id LIMIT 50
      `, [uid]);
      return rows;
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
    async saveTurn(uid, conversationId, requestId, question, reply) {
      const { rows } = await pool.query(`
        INSERT INTO hygrow_chat_turns (uid, conversation_id, request_id, question, reply)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (uid, conversation_id, request_id) DO UPDATE SET request_id = EXCLUDED.request_id
        RETURNING question, reply
      `, [uid, chatId(conversationId), chatId(requestId), question, reply]);
      return rows[0];
    },
  };
}
