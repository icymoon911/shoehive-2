import { Table } from '../core/Table';
import { Player } from '../core/Player';

/**
 * Game lifecycle events.
 *
 * These events are emitted by the turn system and by a table's game lifecycle
 * (start/end). Game authors can listen for them, but the recommended way to
 * react is via the lifecycle hooks on the GameDefinition
 * (onGameStart / onTurnStart / onTurnEnd / onGameEnd).
 */
export const GAME_EVENTS = {
  STARTED: 'game:started',
  ENDED: 'game:ended',
  TURN_STARTED: 'game:turn:started',
  TURN_ENDED: 'game:turn:ended',
  TURN_TIMEOUT: 'game:turn:timeout',
} as const;

export type GameEventType = (typeof GAME_EVENTS)[keyof typeof GAME_EVENTS];

/**
 * Payload structures for the built-in game lifecycle events.
 */
export interface DefaultGameEventPayloadMap {
  [GAME_EVENTS.STARTED]: { table: Table };
  [GAME_EVENTS.ENDED]: { table: Table };
  [GAME_EVENTS.TURN_STARTED]: { table: Table; seatIndex: number; player: Player | null };
  [GAME_EVENTS.TURN_ENDED]: {
    table: Table;
    seatIndex: number;
    player: Player | null;
    timedOut: boolean;
  };
  [GAME_EVENTS.TURN_TIMEOUT]: { table: Table; seatIndex: number; player: Player | null };
}
