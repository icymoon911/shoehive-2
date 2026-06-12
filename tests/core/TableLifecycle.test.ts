import { Table, TableState } from '../../src/core/Table';
import { EventBus } from '../../src/events/EventBus';
import { GAME_EVENTS, TABLE_EVENTS } from '../../src/events/EventTypes';
import type { GameDefinition } from '../../src/core/GameManager';

function makePlayer(id: string): any {
  return {
    id,
    getTable: jest.fn().mockReturnValue(null),
    setTable: jest.fn(),
    sendMessage: jest.fn(),
    getAttributes: jest.fn().mockReturnValue({}),
  };
}

function countEmits(spy: jest.SpyInstance, event: string): number {
  return spy.mock.calls.filter((call) => call[0] === event).length;
}

describe('Table lifecycle: capacity, spectators, and game hooks', () => {
  let eventBus: EventBus;

  beforeEach(() => {
    eventBus = new EventBus();
  });

  describe('maxPlayers capacity', () => {
    test('rejects a join once the player cap is reached', () => {
      const table = new Table(eventBus, 4, 1, 'cap-table', 'game', {}, { maxPlayers: 1 });
      const player1 = makePlayer('p1');
      const player2 = makePlayer('p2');

      expect(table.addPlayer({ player: player1 })).toBe(true);
      expect(table.addPlayer({ player: player2 })).toBe(false);
      expect(table.getPlayerCount()).toBe(1);
    });

    test('defaults to unlimited players (Infinity) when no cap is configured', () => {
      const table = new Table(eventBus, 2, 1, 'default-cap');
      expect(table.addPlayer({ player: makePlayer('a') })).toBe(true);
      expect(table.addPlayer({ player: makePlayer('b') })).toBe(true);
      expect(table.getPlayerCount()).toBe(2);
    });
  });

  describe('spectators', () => {
    test('adds, queries, and removes a spectator', () => {
      const table = new Table(eventBus, 2, 1, 'spec-table');
      const spectator = makePlayer('s1');

      expect(table.addSpectator({ player: spectator })).toBe(true);
      expect(table.getSpectatorCount()).toBe(1);
      expect(table.isSpectator({ playerId: 's1' })).toBe(true);
      expect(table.getSpectators()).toContain(spectator);

      expect(table.removeSpectator({ playerId: 's1' })).toBe(true);
      expect(table.getSpectatorCount()).toBe(0);
      expect(table.isSpectator({ playerId: 's1' })).toBe(false);
    });

    test('does not add the same spectator twice', () => {
      const table = new Table(eventBus, 2, 1, 'spec-table-2');
      const spectator = makePlayer('s1');
      // Once added, getTable() would normally return the table; emulate that.
      spectator.getTable.mockReturnValue(table);

      expect(table.addSpectator({ player: spectator })).toBe(false);
    });
  });

  describe('EMPTY event', () => {
    test('fires only when both players and spectators are gone', () => {
      const table = new Table(eventBus, 2, 1, 'empty-table');
      const player = makePlayer('p');
      const spectator = makePlayer('s');
      table.addPlayer({ player });
      table.addSpectator({ player: spectator });

      const spy = jest.spyOn(eventBus, 'emit');

      // Removing the player leaves a spectator: not empty yet.
      table.removePlayer({ playerId: 'p' });
      expect(countEmits(spy, TABLE_EVENTS.EMPTY)).toBe(0);

      // Removing the last spectator empties the table.
      table.removeSpectator({ playerId: 's' });
      expect(countEmits(spy, TABLE_EVENTS.EMPTY)).toBe(1);
    });
  });

  describe('startGame / endGame hooks', () => {
    function makeDefinition(overrides: Partial<GameDefinition> = {}): GameDefinition {
      return {
        id: 'hook-game',
        name: 'Hook Game',
        description: 'test',
        minPlayers: 1,
        maxPlayers: 4,
        defaultSeats: 4,
        maxSeatsPerPlayer: 1,
        turnDuration: 0, // no timer in tests
        onGameStart: jest.fn(),
        onTurnStart: jest.fn(),
        onTurnEnd: jest.fn(),
        onGameEnd: jest.fn(),
        ...overrides,
      };
    }

    test('startGame runs onGameStart, sets ACTIVE, and emits STARTED', () => {
      const definition = makeDefinition();
      const table = new Table(
        eventBus,
        4,
        1,
        'game-table',
        'hook-game',
        {},
        {
          minPlayers: 1,
          gameDefinition: definition,
        },
      );
      const player = makePlayer('p');
      table.addPlayer({ player });
      table.sitPlayerAtSeat({ playerId: 'p', seatIndex: 0 });

      const spy = jest.spyOn(eventBus, 'emit');
      const started = table.startGame();

      expect(started).toBe(true);
      expect(definition.onGameStart).toHaveBeenCalledWith({ table });
      expect(table.getState()).toBe(TableState.ACTIVE);
      expect(spy).toHaveBeenCalledWith(GAME_EVENTS.STARTED, { table });
    });

    test('startGame is refused when fewer than minPlayers are seated', () => {
      const definition = makeDefinition({ minPlayers: 2 });
      const table = new Table(
        eventBus,
        4,
        1,
        'game-table-2',
        'hook-game',
        {},
        {
          gameDefinition: definition,
        },
      );
      const player = makePlayer('p');
      table.addPlayer({ player });
      table.sitPlayerAtSeat({ playerId: 'p', seatIndex: 0 });

      expect(table.startGame()).toBe(false);
      expect(definition.onGameStart).not.toHaveBeenCalled();
    });

    test('endGame runs onGameEnd, sets ENDED, and emits ENDED', () => {
      const definition = makeDefinition();
      const table = new Table(
        eventBus,
        4,
        1,
        'game-table-3',
        'hook-game',
        {},
        {
          gameDefinition: definition,
        },
      );

      const spy = jest.spyOn(eventBus, 'emit');
      table.endGame();

      expect(definition.onGameEnd).toHaveBeenCalledWith({ table });
      expect(table.getState()).toBe(TableState.ENDED);
      expect(spy).toHaveBeenCalledWith(GAME_EVENTS.ENDED, { table });
    });
  });
});
