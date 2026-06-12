import { Table } from '../core/Table';
import { Player } from '../core/Player';

/**
 * Chat events.
 *
 * Lobby chat and table chat are kept distinct so clients can render them
 * separately. LOBBY_MESSAGE is global; TABLE_MESSAGE is scoped to the players
 * and spectators of a single table.
 */
export const CHAT_EVENTS = {
  LOBBY_MESSAGE: 'chat:lobby:message',
  TABLE_MESSAGE: 'chat:table:message',
} as const;

export type ChatEventType = (typeof CHAT_EVENTS)[keyof typeof CHAT_EVENTS];

/**
 * Payload structures for the built-in chat events.
 */
export interface DefaultChatEventPayloadMap {
  [CHAT_EVENTS.LOBBY_MESSAGE]: { player: Player; text: string };
  [CHAT_EVENTS.TABLE_MESSAGE]: { table: Table; player: Player; text: string };
}
