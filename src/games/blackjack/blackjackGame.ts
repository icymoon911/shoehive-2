/**
 * games/blackjack/blackjackGame.ts
 *
 * A complete, self-contained reference game built entirely on the framework's
 * public primitives: the `GameDefinition` lifecycle hooks (`onGameStart`,
 * `onTurnStart`, `onTurnEnd`, `onGameEnd`), the table turn system, the deck/hand
 * model, and the chat/spectator-aware broadcast helpers.
 *
 * It exists so a newcomer can read one file and see how the pieces fit together.
 *
 * Flow:
 *  1. A client sends `blackjack:start` -> `table.startGame()`.
 *  2. `onGameStart` deals two cards to every seated player and to the dealer
 *     (the dealer's second card is a hidden "hole" card).
 *  3. The turn system walks each seated player in seat order. On their turn a
 *     player sends `blackjack:hit` (draw another card) or `blackjack:stand`
 *     (end their turn). Busting (> 21) also ends their turn.
 *  4. When the last player's turn ends, `onTurnEnd` sees `getCurrentTurn() === null`
 *     and calls `table.endGame()`.
 *  5. `onGameEnd` reveals the dealer's hole card, draws for the dealer to 17,
 *     compares hands, and broadcasts the results.
 */

import { Card, CardRank, Hand } from '../../core/card/index';
import type { GameDefinition } from '../../core/GameManager';
import { CLIENT_MESSAGE_TYPES } from '../../core/commands/index';
import type { MessageRouter } from '../../events/MessageRouter';

/** The game id used to register and look up the Blackjack game. */
export const BLACKJACK_GAME_ID = 'blackjack';

/** Client command actions understood by the Blackjack command handlers. */
export const BLACKJACK_COMMANDS = {
  HIT: 'blackjack:hit',
  STAND: 'blackjack:stand',
  START: 'blackjack:start',
} as const;

/** Hand id used for the dealer's hand attribute snapshot on the table. */
const DEALER_ATTRIBUTE = 'dealer';

/** Hand id used for the per-round results snapshot on the table. */
const RESULTS_ATTRIBUTE = 'results';

/** The dealer stands on 17 or above (a "stand on soft 17" simplification). */
const DEALER_STANDS_ON = 17;

/**
 * The live dealer hands, keyed by table id.
 *
 * The dealer's hand is NOT stored as a table attribute, because attributes are
 * serialized verbatim into the broadcast table state and would leak the hidden
 * hole card to clients. Instead we keep the authoritative `Hand` here and mirror
 * only a sanitized snapshot (visible during play, full at reveal) into the
 * `dealer` table attribute.
 */
const dealerHands = new Map<string, Hand>();

/**
 * Maps a card rank to its Blackjack value. Aces are 11 here and are softened to
 * 1 later by {@link computeHandValue} if the hand would otherwise bust.
 *
 * We compute from the rank (rather than trusting `card.value`) so Blackjack is
 * fully self-contained and does not depend on the core deck's default values.
 *
 * @param rank The card rank.
 * @returns The Blackjack value of the rank.
 */
export function cardValue(rank: CardRank): number {
  if (rank === CardRank.ACE) return 11;
  if (
    rank === CardRank.KING ||
    rank === CardRank.QUEEN ||
    rank === CardRank.JACK ||
    rank === CardRank.TEN
  ) {
    return 10;
  }
  return parseInt(rank, 10);
}

/**
 * Computes the best Blackjack value for a set of cards. Aces count as 11 unless
 * that would bust the hand, in which case they are reduced to 1 one at a time.
 *
 * @param cards The cards to evaluate.
 * @returns The best (highest not-busting if possible) hand value.
 */
export function computeHandValue(cards: Card[]): number {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += cardValue(card.rank);
    if (card.rank === CardRank.ACE) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

/**
 * Returns true if the cards form a natural Blackjack (exactly two cards totaling 21).
 *
 * @param cards The cards to evaluate.
 * @returns True if the hand is a natural Blackjack.
 */
export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && computeHandValue(cards) === 21;
}

/**
 * The outcome of a single seat versus the dealer.
 */
export type BlackjackOutcome = 'blackjack' | 'win' | 'lose' | 'push';

/**
 * A per-seat result snapshot broadcast at the end of a round.
 */
export interface BlackjackResult {
  seatIndex: number;
  playerId: string | null;
  value: number;
  outcome: BlackjackOutcome;
}

/**
 * Creates the Blackjack {@link GameDefinition}. Register it with
 * `gameManager.registerGame({ gameDefinition: createBlackjackGameDefinition() })`.
 *
 * @returns A ready-to-register Blackjack game definition.
 */
export function createBlackjackGameDefinition(): GameDefinition {
  return {
    id: BLACKJACK_GAME_ID,
    name: 'Blackjack',
    description: 'Classic casino Blackjack (21). Beat the dealer without going over 21.',
    minPlayers: 1,
    maxPlayers: 7,
    defaultSeats: 7,
    maxSeatsPerPlayer: 1,
    turnDuration: 30000,

    onGameStart: ({ table }) => {
      // Fresh shuffled deck for the round.
      table.createDeck({ numberOfDecks: 1 });
      table.shuffleDeck();
      const deck = table.getDeck();
      if (!deck) return;

      // Two visible cards to every seated player.
      const seats = table.getSeats();
      for (let seatIndex = 0; seatIndex < seats.length; seatIndex++) {
        if (!seats[seatIndex].getPlayer()) continue;
        table.dealCardToSeat({ seatIndex, isVisible: true });
        table.dealCardToSeat({ seatIndex, isVisible: true });
      }

      // Dealer: one face-up card, one hidden hole card.
      const dealerHand = new Hand(DEALER_ATTRIBUTE);
      const upCard = deck.drawCard({ isVisible: true });
      const holeCard = deck.drawCard({ isVisible: false });
      if (upCard) dealerHand.addCard({ card: upCard });
      if (holeCard) dealerHand.addCard({ card: holeCard });
      dealerHands.set(table.id, dealerHand);

      // Mirror only the public view of the dealer hand into the table state.
      table.setAttribute({ key: DEALER_ATTRIBUTE, value: dealerHand.getVisibleState() });
    },

    onTurnStart: ({ table }) => {
      // Let everyone (players + spectators) see whose turn it is.
      table.broadcastTableState();
    },

    onTurnEnd: ({ table }) => {
      // The turn system advances before invoking this hook, so a null current
      // turn means every seated player has acted: time to resolve the round.
      if (table.getCurrentTurn() === null) {
        table.endGame();
      }
    },

    onGameEnd: ({ table }) => {
      const dealerHand = dealerHands.get(table.id);
      const deck = table.getDeck();

      let dealerValue = 0;
      let dealerBlackjack = false;

      if (dealerHand) {
        // Reveal the hole card.
        for (const card of dealerHand.getCards()) {
          card.isVisible = true;
        }
        // Dealer draws until reaching the stand threshold.
        while (deck && computeHandValue(dealerHand.getCards()) < DEALER_STANDS_ON) {
          const card = deck.drawCard({ isVisible: true });
          if (!card) break;
          dealerHand.addCard({ card });
        }
        dealerValue = computeHandValue(dealerHand.getCards());
        dealerBlackjack = isBlackjack(dealerHand.getCards());

        // Publish the fully revealed dealer hand.
        table.setAttribute({ key: DEALER_ATTRIBUTE, value: dealerHand.getFullState() });
      }

      // Compare each seated player against the dealer.
      const results: BlackjackResult[] = [];
      const seats = table.getSeats();
      for (let seatIndex = 0; seatIndex < seats.length; seatIndex++) {
        const player = seats[seatIndex].getPlayer();
        if (!player) continue;

        const hand = seats[seatIndex].getHand({ handId: 'main' });
        const cards = hand ? hand.getCards() : [];
        const value = computeHandValue(cards);
        const playerBlackjack = isBlackjack(cards);

        let outcome: BlackjackOutcome;
        if (value > 21) {
          outcome = 'lose';
        } else if (playerBlackjack && !dealerBlackjack) {
          outcome = 'blackjack';
        } else if (dealerBlackjack && !playerBlackjack) {
          outcome = 'lose';
        } else if (dealerValue > 21) {
          outcome = 'win';
        } else if (value > dealerValue) {
          outcome = 'win';
        } else if (value < dealerValue) {
          outcome = 'lose';
        } else {
          outcome = 'push';
        }

        results.push({ seatIndex, playerId: player.id, value, outcome });
      }

      table.setAttribute({ key: RESULTS_ATTRIBUTE, value: results });
      dealerHands.delete(table.id);

      // Make sure the final state (revealed dealer + results) reaches everyone.
      table.broadcastTableState();
    },
  };
}

/**
 * Registers the Blackjack client command handlers (`hit`, `stand`, `start`).
 *
 * @param messageRouter The message router to register handlers on.
 */
export function registerBlackjackCommandHandlers({
  messageRouter,
}: {
  messageRouter: MessageRouter;
}): void {
  messageRouter.registerCommandHandler({
    action: BLACKJACK_COMMANDS.START,
    handler: (player) => {
      player.getTable()?.startGame();
    },
  });

  messageRouter.registerCommandHandler({
    action: BLACKJACK_COMMANDS.HIT,
    handler: (player) => {
      const table = player.getTable();
      if (!table) return;

      const current = table.getCurrentTurn();
      if (!current || current.player?.id !== player.id) {
        player.sendMessage({
          message: { type: CLIENT_MESSAGE_TYPES.ERROR, message: 'It is not your turn' },
        });
        return;
      }

      table.dealCardToSeat({ seatIndex: current.seatIndex, isVisible: true });

      const hand = table.getHandAtSeat({ seatIndex: current.seatIndex, handId: 'main' });
      const value = hand ? computeHandValue(hand.getCards()) : 0;
      if (value > 21) {
        // Bust: their turn is over.
        table.skipTurn();
      } else {
        table.broadcastTableState();
      }
    },
  });

  messageRouter.registerCommandHandler({
    action: BLACKJACK_COMMANDS.STAND,
    handler: (player) => {
      const table = player.getTable();
      if (!table) return;

      const current = table.getCurrentTurn();
      if (!current || current.player?.id !== player.id) {
        player.sendMessage({
          message: { type: CLIENT_MESSAGE_TYPES.ERROR, message: 'It is not your turn' },
        });
        return;
      }

      table.skipTurn();
    },
  });
}
