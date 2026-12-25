// A game on lichess.org. The server is in charge: every update carries all the
// moves and both clocks, and our own move is shown while it is being sent.
import type { PieceSymbol, Square } from 'chess.js';
import { Emitter, type Controller, type Notice, type Player } from './controller.ts';
import { Game, type Color, type Result, type TimeControl } from '../chess/game.ts';
import * as api from '../net/lichess-api.ts';
import type { HttpCall } from '../app/platform.ts';
import { confirmDialog, toast } from '../ui/widgets.ts';

export class LichessController extends Emitter implements Controller {
  title = 'Lichess';
  readonly canRematch = false;
  game = new Game(null);
  me: Color | null;
  private id: string;
  private myId: string;
  private names: { w: Player; b: Player } = { w: { name: 'White' }, b: { name: 'Black' } };
  private tc: TimeControl | null = null;
  private startFen: string | null = null;
  private moves: string[] = [];
  private state: any = null;
  private stream: HttpCall | null = null;
  private problem = 'Loading game…';
  private closed = false;
  private drawIn = false;
  private drawOut = false;
  private gone: { claimAt: number | null } | null = null;
  private countdown = -1;

  constructor(gameId: string, myId: string, color: Color) {
    super();
    this.id = gameId;
    this.myId = myId;
    this.me = color;
    this.connect();
  }

  player(color: Color): Player {
    return this.names[color];
  }

  canMove(color: Color): boolean {
    return this.live() && color === this.me && this.game.turn() === this.me;
  }

  move(from: Square, to: Square, promotion?: PieceSymbol): void {
    if (!this.me || !this.canMove(this.me)) return;
    const uci = from + to + (promotion || '');
    if (!this.game.play(from, to, promotion)) return;
    this.moves = this.moves.concat(uci);
    this.drawIn = false;
    this.emit();
    api.sendMove(this.id, uci).then(undefined, (error: Error) => {
      toast(error.message);
      this.moves = [];
      this.game = this.freshGame();
      this.apply(this.state);
    });
  }

  resignLabel(): string {
    return this.moves.length < 2 ? 'Abort' : 'Resign';
  }

  resign(): void {
    if (!this.live()) return;
    const abort = this.resignLabel() === 'Abort';
    confirmDialog(
      abort ? 'Abort this game?' : 'Resign this game?',
      '',
      abort ? 'Abort' : 'Resign',
      true,
    ).then((ok) => {
      if (ok) (abort ? api.abortGame(this.id) : api.resignGame(this.id)).then(undefined, this.report);
    });
  }

  draw(): void {
    if (!this.live()) return;
    if (this.drawIn) {
      api.answerDraw(this.id, true).then(undefined, this.report);
      return;
    }
    if (this.drawOut) {
      toast('Draw offer already sent');
      return;
    }
    confirmDialog('Offer a draw?', 'Your opponent has to accept it.', 'Offer draw').then((ok) => {
      if (ok) api.answerDraw(this.id, true).then(undefined, this.report);
    });
  }

  status(): string {
    if (this.problem) return this.problem;
    if (this.game.result) return '';
    if (this.drawOut) return 'Draw offer sent';
    const check = this.game.checkSquare() ? 'Check · ' : '';
    const turn = this.game.turn();
    return check + (turn === this.me ? 'Your move' : this.names[turn].name + ' to move');
  }

  notice(): Notice | null {
    if (this.drawIn && this.live()) {
      return {
        text: 'Your opponent offers a draw',
        actions: [
          { label: 'Decline', run: () => api.answerDraw(this.id, false).then(undefined, this.report) },
          { label: 'Accept', primary: true, run: () => api.answerDraw(this.id, true).then(undefined, this.report) },
        ],
      };
    }
    if (this.gone && this.live()) {
      const claimAt = this.gone.claimAt;
      if (claimAt === null) return { text: 'Your opponent left the game', actions: [] };
      const wait = Math.ceil((claimAt - Date.now()) / 1000);
      if (wait > 0) return { text: 'Opponent left. You can claim the win in ' + wait + ' s', actions: [] };
      return {
        text: 'Your opponent left the game',
        actions: [
          { label: 'Claim victory', primary: true, run: () => api.claimVictory(this.id).then(undefined, this.report) },
        ],
      };
    }
    return null;
  }

  tick(): void {
    if (!this.gone || this.gone.claimAt === null) return;
    const wait = Math.max(0, Math.ceil((this.gone.claimAt - Date.now()) / 1000));
    if (wait !== this.countdown) {
      this.countdown = wait;
      this.emit();
    }
  }

  rematch(): void {}

  canUndo(): boolean {
    return false;
  }

  undo(): void {}

  leaveWarning(): string | null {
    return this.live() ? 'The game goes on at Lichess and your clock keeps running.' : null;
  }

  visibility(): void {}

  close(): void {
    this.closed = true;
    if (this.stream) this.stream.cancel();
  }

  private live(): boolean {
    const status = this.state && this.state.status;
    return !this.game.result && (status === 'started' || status === 'created');
  }

  private report = (error: Error): void => {
    toast(error.message);
  };

  private connect(): void {
    if (this.closed) return;
    const stream = api.gameStream(this.id, (event) => this.receive(event));
    this.stream = stream;
    api.finished(stream).then(
      () => this.reconnect(2000),
      (error: api.LichessError) => {
        if (error.status === 401 || error.status === 404) {
          this.problem = error.message;
          this.emit();
        } else this.reconnect(error.status === 429 ? 60000 : 3000);
      },
    );
  }

  private reconnect(delay: number): void {
    if (this.closed || this.game.result) return;
    this.problem = 'Reconnecting…';
    this.emit();
    setTimeout(() => this.connect(), delay);
  }

  private freshGame(): Game {
    return new Game(this.tc, this.startFen);
  }

  private receive(event: any): void {
    if (this.closed) return;
    this.problem = '';
    if (event.type === 'gameFull') {
      const name = (side: any): Player => ({
        // Lichess sends an aiLevel instead of a username when the opponent is
        // its own computer; the app has no name of its own to add to that.
        name: side.aiLevel ? 'Lichess computer · level ' + side.aiLevel : side.name || 'Anonymous',
        rating: side.rating,
      });
      this.names = { w: name(event.white), b: name(event.black) };
      if (event.white.id === this.myId) this.me = 'w';
      else if (event.black.id === this.myId) this.me = 'b';
      this.tc = event.clock ? { base: event.clock.initial / 1000, inc: event.clock.increment / 1000 } : null;
      this.startFen = event.initialFen && event.initialFen !== 'startpos' ? event.initialFen : null;
      if (this.tc) this.title = 'Lichess · ' + this.tc.base / 60 + '+' + this.tc.inc;
      this.moves = [];
      this.game = this.freshGame();
      this.apply(event.state);
    } else if (event.type === 'gameState') {
      this.apply(event);
    } else if (event.type === 'opponentGone') {
      const claim = event.claimWinInSeconds;
      this.gone = event.gone
        ? { claimAt: typeof claim === 'number' ? Date.now() + claim * 1000 : null }
        : null;
      this.emit();
    }
  }

  private apply(state: any): void {
    if (!state) return;
    this.state = state;
    const moves: string[] = state.moves ? state.moves.split(' ') : [];
    // Only replay what is new, unless the server disagrees with what we have.
    const continues =
      this.game.ply() === this.moves.length && this.moves.every((move, index) => moves[index] === move);
    if (!continues) {
      this.game = this.freshGame();
      this.moves = [];
    }
    for (let i = this.moves.length; i < moves.length; i++) this.game.replay(moves[i]);
    this.moves = moves;
    if (this.tc) {
      this.game.stopClock();
      this.game.setClock('w', state.wtime);
      this.game.setClock('b', state.btime);
      // Lichess starts the clocks once both sides have moved.
      if (state.status === 'started' && moves.length >= 2) this.game.startClock(this.game.turn());
    }
    const result = this.resultOf(state);
    if (result) {
      this.game.finish(result);
      this.gone = null;
    }
    this.drawIn = !result && !!(this.me === 'w' ? state.bdraw : state.wdraw);
    this.drawOut = !result && !!(this.me === 'w' ? state.wdraw : state.bdraw);
    this.emit();
  }

  private resultOf(state: any): Result | null {
    const winner: Color | null = state.winner === 'white' ? 'w' : state.winner === 'black' ? 'b' : null;
    switch (state.status) {
      case 'created':
      case 'started':
        return null;
      case 'mate':
        return { winner, reason: 'checkmate' };
      case 'resign':
        return { winner, reason: 'resignation' };
      case 'stalemate':
        return { winner: null, reason: 'stalemate' };
      case 'timeout':
        return { winner, reason: 'abandonment' };
      case 'outoftime':
        return { winner, reason: 'timeout' };
      case 'draw': {
        const position = this.game.positionResult();
        return { winner: null, reason: position && !position.winner ? position.reason : 'agreement' };
      }
      case 'aborted':
      case 'noStart':
        return { winner, reason: 'aborted' };
      default:
        return { winner, reason: 'other' };
    }
  }
}
