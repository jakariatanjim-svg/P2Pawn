// What the game screen needs from each way of playing.
import type { PieceSymbol, Square } from 'chess.js';
import type { Color, Game } from '../chess/game.ts';

export interface Player {
  name: string;
  /** The chosen picture's id, when the other side sent one. */
  avatar?: string;
  /** The chosen banner's id, when the other side sent one. */
  banner?: string;
  /** A ready picture address (an engine's own icon), instead of an avatar id. */
  avatarUrl?: string;
  rating?: number;
}

export interface Notice {
  text: string;
  actions: Array<{ label: string; primary?: boolean; run: () => void }>;
}

export interface Controller {
  readonly title: string;
  /** What this game is, for the history list: a friend, a bot, or the phone
   *  between two players. */
  readonly kind?: 'local' | 'friend' | 'bot' | 'other';
  /** True when the board is being shown back rather than played. */
  readonly replay?: boolean;
  game: Game;
  /** The colour this device plays, or null when both players share it. */
  readonly me: Color | null;
  readonly canRematch: boolean;
  player(color: Color): Player;
  canMove(color: Color): boolean;
  move(from: Square, to: Square, promotion?: PieceSymbol): void;
  resignLabel(): string;
  resign(): void;
  draw(): void;
  /** One short line under the board. */
  status(): string;
  /** A question or message that needs attention, such as a draw offer. */
  notice(): Notice | null;
  /** Extra PGN headers that describe the game, such as the engine's
   *  strength, so a saved score says what it was played against. */
  pgnTags?(): { [name: string]: string };
  /** Comments to place in the movetext, keyed by ply. */
  pgnNotes?(): { [ply: number]: string };
  /** The other player's public ID, when the game knows it, for a friend request. */
  friendKey?(): string;
  /** Called a few times a second while the game is on screen. */
  tick(): void;
  rematch(): void;
  canUndo(): boolean;
  undo(): void;
  /** Ask for one move back. On a shared phone that is a question to the two
   *  players at the table; between phones it is a question to the opponent,
   *  and nothing moves until they agree. */
  requestUndo?(): void;
  /** Text to confirm before leaving, or null to leave straight away. */
  leaveWarning(): string | null;
  visibility(visible: boolean): void;
  subscribe(listener: () => void): () => void;
  close(): void;
}

export class Emitter {
  private listeners: Array<() => void> = [];

  subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  protected emit(): void {
    this.listeners.slice().forEach((listener) => listener());
  }
}
