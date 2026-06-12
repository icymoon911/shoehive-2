import { Table } from '../../src/core/Table';
import { EventBus } from '../../src/events/EventBus';
import { MessageRouter } from '../../src/events/MessageRouter';
import { CardRank, CardSuit, Card } from '../../src/core/card';
import { CLIENT_MESSAGE_TYPES } from '../../src/core/commands';
import {
  BLACKJACK_GAME_ID,
  BLACKJACK_COMMANDS,
  createBlackjackGameDefinition,
  registerBlackjackCommandHandlers,
  computeHandValue,
  cardValue,
  isBlackjack,
} from '../../src/games/blackjack/blackjackGame';

function card(rank: CardRank): Card {
  return { suit: CardSuit.SPADES, rank, isVisible: true };
}

function makePlayer(id: string): any {
  return {
    id,
    getTable: jest.fn().mockReturnValue(null),
    setTable: jest.fn(),
    sendMessage: jest.fn(),
    getAttributes: jest.fn().mockReturnValue({}),
  };
}

describe('Blackjack', () => {
  describe('card values', () => {
    test('cardValue handles aces, tens, and faces', () => {
      expect(cardValue(CardRank.ACE)).toBe(11);
      expect(cardValue(CardRank.TEN)).toBe(10);
      expect(cardValue(CardRank.KING)).toBe(10);
      expect(cardValue(CardRank.QUEEN)).toBe(10);
      expect(cardValue(CardRank.JACK)).toBe(10);
      expect(cardValue(CardRank.SEVEN)).toBe(7);
    });

    test('computeHandValue counts a ten-ranked card as 10 (not undefined)', () => {
      // Guards against the core deck quirk where rank "T" has no numeric value.
      expect(computeHandValue([card(CardRank.TEN), card(CardRank.FIVE)])).toBe(15);
    });

    test('computeHandValue softens aces to avoid busting', () => {
      expect(computeHandValue([card(CardRank.ACE), card(CardRank.KING)])).toBe(21);
      expect(computeHandValue([card(CardRank.ACE), card(CardRank.ACE), card(CardRank.NINE)])).toBe(
        21,
      );
      expect(
        computeHandValue([card(CardRank.KING), card(CardRank.QUEEN), card(CardRank.TWO)]),
      ).toBe(22);
    });

    test('isBlackjack only for two cards totaling 21', () => {
      expect(isBlackjack([card(CardRank.ACE), card(CardRank.KING)])).toBe(true);
      expect(isBlackjack([card(CardRank.TEN), card(CardRank.FIVE)])).toBe(false);
      expect(isBlackjack([card(CardRank.ACE), card(CardRank.ACE), card(CardRank.NINE)])).toBe(
        false,
      );
    });
  });

  describe('game definition', () => {
    test('exposes the expected shape and hooks', () => {
      const def = createBlackjackGameDefinition();
      expect(def.id).toBe(BLACKJACK_GAME_ID);
      expect(def.minPlayers).toBe(1);
      expect(def.maxPlayers).toBe(7);
      expect(typeof def.onGameStart).toBe('function');
      expect(typeof def.onTurnStart).toBe('function');
      expect(typeof def.onTurnEnd).toBe('function');
      expect(typeof def.onGameEnd).toBe('function');
    });
  });

  describe('dealing', () => {
    test('onGameStart deals two cards to each player and to the dealer', () => {
      const eventBus = new EventBus();
      const def = createBlackjackGameDefinition();
      const table = new Table(
        eventBus,
        7,
        1,
        'bj-table',
        BLACKJACK_GAME_ID,
        {},
        {
          gameDefinition: def,
        },
      );
      const player = makePlayer('p0');
      table.addPlayer({ player });
      table.sitPlayerAtSeat({ playerId: 'p0', seatIndex: 0 });

      def.onGameStart!({ table });

      const hand = table.getHandAtSeat({ seatIndex: 0, handId: 'main' });
      expect(hand?.getCards().length).toBe(2);

      const dealer = table.getAttribute({ key: 'dealer' }) as {
        cards: Card[];
        hiddenCardCount: number;
      };
      // Dealer shows exactly one card; the hole card stays hidden in the snapshot.
      expect(dealer.cards.length).toBe(1);
      expect(dealer.hiddenCardCount).toBe(1);
    });
  });

  describe('turn enforcement', () => {
    let eventBus: EventBus;
    let messageRouter: MessageRouter;
    let table: Table;
    let player0: any;

    beforeEach(() => {
      eventBus = new EventBus();
      messageRouter = new MessageRouter(eventBus);
      registerBlackjackCommandHandlers({ messageRouter });

      const def = createBlackjackGameDefinition();
      def.turnDuration = 0; // avoid arming real timers during the test
      table = new Table(
        eventBus,
        7,
        1,
        'bj-turn-table',
        BLACKJACK_GAME_ID,
        {},
        {
          gameDefinition: def,
        },
      );

      player0 = makePlayer('p0');
      table.addPlayer({ player: player0 });
      table.sitPlayerAtSeat({ playerId: 'p0', seatIndex: 0 });

      // After joining, the player's table lookup must resolve to this table.
      player0.getTable.mockReturnValue(table);

      table.startGame();
    });

    test('hit deals a card to the acting player', () => {
      expect(table.getCurrentTurn()?.player).toBe(player0);

      messageRouter.processMessage({
        player: player0,
        messageStr: JSON.stringify({ action: BLACKJACK_COMMANDS.HIT }),
      });

      const hand = table.getHandAtSeat({ seatIndex: 0, handId: 'main' });
      expect(hand?.getCards().length).toBe(3);
    });

    test('hit by a non-acting player is rejected', () => {
      const intruder = makePlayer('intruder');
      intruder.getTable.mockReturnValue(table);

      messageRouter.processMessage({
        player: intruder,
        messageStr: JSON.stringify({ action: BLACKJACK_COMMANDS.HIT }),
      });

      expect(intruder.sendMessage).toHaveBeenCalledWith({
        message: expect.objectContaining({ type: CLIENT_MESSAGE_TYPES.ERROR }),
      });
    });

    test('stand ends the only player turn, which resolves the round', () => {
      messageRouter.processMessage({
        player: player0,
        messageStr: JSON.stringify({ action: BLACKJACK_COMMANDS.STAND }),
      });

      // With a single seat, ending that turn ends the round.
      expect(table.getCurrentTurn()).toBeNull();
    });
  });
});
