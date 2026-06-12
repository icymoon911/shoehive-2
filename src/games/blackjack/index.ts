/**
 * games/blackjack/index.ts
 *
 * Public surface for the bundled Blackjack reference game.
 */

export {
  BLACKJACK_GAME_ID,
  BLACKJACK_COMMANDS,
  createBlackjackGameDefinition,
  registerBlackjackCommandHandlers,
  computeHandValue,
  cardValue,
  isBlackjack,
} from './blackjackGame';

export type { BlackjackOutcome, BlackjackResult } from './blackjackGame';
