import { Table } from '../../src/core/Table';
import { EventBus } from '../../src/events/EventBus';
import { CHAT_EVENTS } from '../../src/events/EventTypes';
import { CHAT_MESSAGE_TYPES } from '../../src/core/commands';

// The lobby-chat fan-out test constructs a WebSocketManager, which instantiates
// a ws server. Mock the ws module the same way the WebSocketManager test does.
const mockWSServer = {
  on: jest.fn(),
  handleUpgrade: jest.fn(),
  emit: jest.fn(),
};

jest.mock('ws', () => {
  return {
    Server: jest.fn(() => mockWSServer),
    WebSocket: {
      CONNECTING: 0,
      OPEN: 1,
      CLOSING: 2,
      CLOSED: 3,
    },
  };
});

import { WebSocketManager } from '../../src/core/WebSocketManager';
import { MessageRouter } from '../../src/events/MessageRouter';
import { GameManager } from '../../src/core/GameManager';
import { Lobby } from '../../src/core/Lobby';
import { TableFactory } from '../../src/core/TableFactory';
import * as http from 'http';

function makePlayer(id: string): any {
  return {
    id,
    getTable: jest.fn().mockReturnValue(null),
    setTable: jest.fn(),
    sendMessage: jest.fn(),
    getAttributes: jest.fn().mockReturnValue({}),
  };
}

describe('Chat', () => {
  describe('table chat', () => {
    test('broadcasts a TABLE message to seated players and spectators', () => {
      const eventBus = new EventBus();
      const table = new Table(eventBus, 2, 1, 'chat-table');
      const player = makePlayer('p1');
      const spectator = makePlayer('s1');
      table.addPlayer({ player });
      table.addSpectator({ player: spectator });

      const spy = jest.spyOn(eventBus, 'emit');
      table.broadcastChat({ player, text: 'hello table' });

      const expectedMessage = {
        message: {
          type: CHAT_MESSAGE_TYPES.TABLE,
          data: { tableId: 'chat-table', playerId: 'p1', text: 'hello table' },
        },
      };
      expect(player.sendMessage).toHaveBeenCalledWith(expectedMessage);
      expect(spectator.sendMessage).toHaveBeenCalledWith(expectedMessage);
      expect(spy).toHaveBeenCalledWith(CHAT_EVENTS.TABLE_MESSAGE, {
        table,
        player,
        text: 'hello table',
      });
    });

    test('table and lobby chat carry distinct message types', () => {
      expect(CHAT_MESSAGE_TYPES.TABLE).not.toBe(CHAT_MESSAGE_TYPES.LOBBY);
    });
  });

  describe('lobby chat', () => {
    test('fans out a LOBBY message to every connected player via WebSocketManager', () => {
      jest.clearAllMocks();
      const eventBus = new EventBus();
      const messageRouter = new MessageRouter(eventBus);

      const gameManager = {
        getAvailableGames: jest.fn().mockReturnValue([]),
        getAllTables: jest.fn().mockReturnValue([]),
        getGameDefinition: jest.fn().mockReturnValue(null),
      } as unknown as GameManager;
      const lobby = { updateLobbyState: jest.fn() } as unknown as Lobby;
      const tableFactory = { createTable: jest.fn() } as unknown as TableFactory;

      const wsManager = new WebSocketManager(
        {} as http.Server,
        eventBus,
        messageRouter,
        gameManager,
        undefined,
        600000,
        lobby,
        tableFactory,
      );

      const player1 = makePlayer('p1');
      const player2 = makePlayer('p2');
      // Inject connected players into the manager's private map.
      (wsManager as any).players = new Map([
        ['p1', player1],
        ['p2', player2],
      ]);

      const sender = makePlayer('p1');
      eventBus.emit(CHAT_EVENTS.LOBBY_MESSAGE, { player: sender, text: 'hi lobby' });

      const expectedMessage = {
        message: {
          type: CHAT_MESSAGE_TYPES.LOBBY,
          data: { playerId: 'p1', text: 'hi lobby' },
        },
      };
      expect(player1.sendMessage).toHaveBeenCalledWith(expectedMessage);
      expect(player2.sendMessage).toHaveBeenCalledWith(expectedMessage);
    });
  });
});
