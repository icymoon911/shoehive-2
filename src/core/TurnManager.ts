import { EventBus } from '../events/EventBus';
import { GAME_EVENTS } from '../events/GameEvents';
import { Player } from './Player';
import type { Table } from './Table';

/**
 * Information about the seat whose turn it currently is.
 */
export interface CurrentTurn {
  seatIndex: number;
  player: Player | null;
}

/**
 * Drives the turn loop for a single table.
 *
 * The manager performs a single ordered pass over the occupied seats (lowest
 * seat index first, no automatic wrap-around). Each turn is given a fixed time
 * limit; if the player does not act in time the turn is automatically skipped.
 * A game re-arms the loop for the next round by calling {@link startGame} again.
 *
 * Turn transitions are reported both as events on the EventBus
 * (GAME_EVENTS.TURN_STARTED / TURN_ENDED / TURN_TIMEOUT) and through the
 * optional onTurnStart / onTurnEnd callbacks, which the Table wires up to the
 * matching GameDefinition lifecycle hooks.
 */
export class TurnManager {
  private readonly table: Table;
  private readonly eventBus: EventBus;
  private readonly durationMs: number;
  private readonly onTurnStart?: (ctx: {
    table: Table;
    seatIndex: number;
    player: Player | null;
  }) => void;
  private readonly onTurnEnd?: (ctx: {
    table: Table;
    seatIndex: number;
    player: Player | null;
    timedOut: boolean;
  }) => void;

  private currentTurn: CurrentTurn | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    table: Table,
    eventBus: EventBus,
    {
      durationMs,
      onTurnStart,
      onTurnEnd,
    }: {
      durationMs: number;
      onTurnStart?: (ctx: { table: Table; seatIndex: number; player: Player | null }) => void;
      onTurnEnd?: (ctx: {
        table: Table;
        seatIndex: number;
        player: Player | null;
        timedOut: boolean;
      }) => void;
    },
  ) {
    this.table = table;
    this.eventBus = eventBus;
    this.durationMs = durationMs;
    this.onTurnStart = onTurnStart;
    this.onTurnEnd = onTurnEnd;
  }

  /**
   * Starts a fresh pass over the occupied seats, beginning the turn of the
   * first seated player. Does nothing if no seats are occupied.
   */
  public startGame(): void {
    this.clearTimer();
    this.currentTurn = null;
    const first = this.findNextOccupiedSeat(-1);
    if (first) {
      this.startTurn({ seatIndex: first.seatIndex });
    }
  }

  /**
   * The seat whose turn it currently is, or null if no turn is active
   * (before the game starts or after the final seat has acted).
   */
  public getCurrentTurn(): CurrentTurn | null {
    return this.currentTurn;
  }

  /**
   * Ends the current player's turn voluntarily (e.g. they chose to act/pass)
   * and advances to the next seated player.
   */
  public skipTurn(): void {
    this.endTurn({ timedOut: false });
  }

  /**
   * Ends the current turn and advances to the next occupied seat. By the time
   * the onTurnEnd hook runs, getCurrentTurn() already reflects the next turn
   * (or null when the pass is complete), so games can detect the end of a round.
   *
   * @param timedOut Whether the turn ended because the time limit expired.
   */
  public endTurn({ timedOut = false }: { timedOut?: boolean } = {}): void {
    const ended = this.currentTurn;
    if (!ended) return;

    this.clearTimer();

    const next = this.findNextOccupiedSeat(ended.seatIndex);
    // Advance state BEFORE invoking hooks so observers see the post-advance turn.
    this.currentTurn = next;

    this.eventBus.emit(GAME_EVENTS.TURN_ENDED, {
      table: this.table,
      seatIndex: ended.seatIndex,
      player: ended.player,
      timedOut,
    });
    this.onTurnEnd?.({
      table: this.table,
      seatIndex: ended.seatIndex,
      player: ended.player,
      timedOut,
    });

    if (next) {
      this.startTurn({ seatIndex: next.seatIndex });
    }
  }

  /**
   * Clears any pending turn timer. Called by Table.destroy() to prevent the
   * timer from keeping the process alive or firing against a dead table.
   */
  public destroy(): void {
    this.clearTimer();
    this.currentTurn = null;
  }

  /**
   * Begins the turn for a specific seat: records it as current, arms the timeout,
   * and notifies listeners.
   */
  private startTurn({ seatIndex }: { seatIndex: number }): void {
    const player = this.table.getSeat({ seatIndex })?.getPlayer() ?? null;
    this.currentTurn = { seatIndex, player };
    this.armTimer();

    this.eventBus.emit(GAME_EVENTS.TURN_STARTED, { table: this.table, seatIndex, player });
    this.onTurnStart?.({ table: this.table, seatIndex, player });
  }

  /**
   * Arms the per-turn timeout. A non-positive duration disables auto-skip.
   */
  private armTimer(): void {
    this.clearTimer();
    if (this.durationMs <= 0) return;

    this.timer = setTimeout(() => {
      const timedOutTurn = this.currentTurn;
      if (!timedOutTurn) return;

      this.eventBus.emit(GAME_EVENTS.TURN_TIMEOUT, {
        table: this.table,
        seatIndex: timedOutTurn.seatIndex,
        player: timedOutTurn.player,
      });
      this.endTurn({ timedOut: true });
    }, this.durationMs);
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Finds the first occupied seat with an index strictly greater than
   * `fromIndex`. Pass -1 to find the first occupied seat overall. Returns null
   * if there are no further occupied seats (the pass is complete).
   */
  private findNextOccupiedSeat(fromIndex: number): CurrentTurn | null {
    const seats = this.table.getSeats();
    for (let i = fromIndex + 1; i < seats.length; i++) {
      const player = seats[i]?.getPlayer() ?? null;
      if (player) {
        return { seatIndex: i, player };
      }
    }
    return null;
  }
}
