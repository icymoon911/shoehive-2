import { Table } from '../../src/core/Table';
import { TurnManager } from '../../src/core/TurnManager';
import { EventBus } from '../../src/events/EventBus';
import { GAME_EVENTS } from '../../src/events/EventTypes';

// We use plain object players (not the real Player class) so the tests stay
// focused on the turn loop and do not depend on WebSocket plumbing.
function makePlayer(id: string): any {
  return {
    id,
    getTable: jest.fn().mockReturnValue(null),
    setTable: jest.fn(),
    sendMessage: jest.fn(),
    getAttributes: jest.fn().mockReturnValue({}),
  };
}

describe('TurnManager', () => {
  let eventBus: EventBus;
  let table: Table;
  let player0: any;
  let player1: any;

  beforeEach(() => {
    eventBus = new EventBus();
    // 3 seats: seat 2 is intentionally left empty to prove occupied-seat skipping.
    table = new Table(eventBus, 3, 1, 'turn-table');
    player0 = makePlayer('p0');
    player1 = makePlayer('p1');
    table.addPlayer({ player: player0 });
    table.addPlayer({ player: player1 });
    table.sitPlayerAtSeat({ playerId: 'p0', seatIndex: 0 });
    table.sitPlayerAtSeat({ playerId: 'p1', seatIndex: 1 });
  });

  test('startGame begins at the first occupied seat', () => {
    const tm = new TurnManager(table, eventBus, { durationMs: 1000 });
    tm.startGame();

    const current = tm.getCurrentTurn();
    expect(current?.seatIndex).toBe(0);
    expect(current?.player).toBe(player0);

    tm.destroy();
  });

  test('skipTurn advances through occupied seats then to null', () => {
    const tm = new TurnManager(table, eventBus, { durationMs: 1000 });
    tm.startGame();
    expect(tm.getCurrentTurn()?.seatIndex).toBe(0);

    tm.skipTurn();
    expect(tm.getCurrentTurn()?.seatIndex).toBe(1);

    tm.skipTurn();
    expect(tm.getCurrentTurn()).toBeNull();

    tm.destroy();
  });

  test('emits TURN_STARTED and TURN_ENDED with the seat and player', () => {
    const spy = jest.spyOn(eventBus, 'emit');
    const tm = new TurnManager(table, eventBus, { durationMs: 1000 });

    tm.startGame();
    expect(spy).toHaveBeenCalledWith(GAME_EVENTS.TURN_STARTED, {
      table,
      seatIndex: 0,
      player: player0,
    });

    tm.skipTurn();
    expect(spy).toHaveBeenCalledWith(GAME_EVENTS.TURN_ENDED, {
      table,
      seatIndex: 0,
      player: player0,
      timedOut: false,
    });
    expect(spy).toHaveBeenCalledWith(GAME_EVENTS.TURN_STARTED, {
      table,
      seatIndex: 1,
      player: player1,
    });

    tm.destroy();
  });

  test('invokes onTurnStart and onTurnEnd hooks', () => {
    const onTurnStart = jest.fn();
    const onTurnEnd = jest.fn();
    const tm = new TurnManager(table, eventBus, { durationMs: 1000, onTurnStart, onTurnEnd });

    tm.startGame();
    expect(onTurnStart).toHaveBeenCalledWith({ table, seatIndex: 0, player: player0 });

    tm.skipTurn();
    expect(onTurnEnd).toHaveBeenCalledWith({
      table,
      seatIndex: 0,
      player: player0,
      timedOut: false,
    });

    tm.destroy();
  });

  test('auto-skips the current turn when the timer fires', () => {
    jest.useFakeTimers();
    const spy = jest.spyOn(eventBus, 'emit');
    const tm = new TurnManager(table, eventBus, { durationMs: 5000 });

    tm.startGame();
    expect(tm.getCurrentTurn()?.seatIndex).toBe(0);

    jest.advanceTimersByTime(5000);

    expect(spy).toHaveBeenCalledWith(GAME_EVENTS.TURN_TIMEOUT, {
      table,
      seatIndex: 0,
      player: player0,
    });
    expect(spy).toHaveBeenCalledWith(GAME_EVENTS.TURN_ENDED, {
      table,
      seatIndex: 0,
      player: player0,
      timedOut: true,
    });
    expect(tm.getCurrentTurn()?.seatIndex).toBe(1);

    tm.destroy();
    jest.useRealTimers();
  });

  test('destroy clears the active timer so no further timeout fires', () => {
    jest.useFakeTimers();
    const tm = new TurnManager(table, eventBus, { durationMs: 5000 });
    tm.startGame();

    tm.destroy();
    const spy = jest.spyOn(eventBus, 'emit');
    jest.advanceTimersByTime(60000);

    expect(spy).not.toHaveBeenCalledWith(GAME_EVENTS.TURN_TIMEOUT, expect.anything());
    expect(tm.getCurrentTurn()).toBeNull();

    jest.useRealTimers();
  });
});
