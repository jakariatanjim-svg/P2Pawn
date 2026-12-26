// A stack of screens. Android's back button walks it.
import { busy } from './busy.ts';
import { clear } from '../ui/dom.ts';
import { closeAllLayers, closeTopLayer } from '../ui/widgets.ts';

export interface Screen {
  el: HTMLElement;
  onShow?: () => void;
  onHide?: () => void;
  /** Return true if the screen handled "back" itself. */
  onBack?: () => boolean;
  destroy?: () => void;
}

const stack: Screen[] = [];

function top(): Screen | undefined {
  return stack[stack.length - 1];
}

function show(screen: Screen): void {
  // A screen being built is heavy work, not a slow phone.
  busy(1200);
  const root = document.getElementById('app') as HTMLElement;
  clear(root);
  root.appendChild(screen.el);
  window.scrollTo(0, 0);
  if (screen.onShow) screen.onShow();
}

function hide(screen: Screen | undefined): void {
  closeAllLayers();
  if (screen && screen.onHide) screen.onHide();
}

export function push(screen: Screen): void {
  hide(top());
  stack.push(screen);
  show(screen);
}

export function pop(): void {
  if (stack.length < 2) return;
  const old = stack.pop() as Screen;
  hide(old);
  if (old.destroy) old.destroy();
  show(top() as Screen);
}

export function replace(screen: Screen): void {
  const old = stack.pop();
  hide(old);
  if (old && old.destroy) old.destroy();
  stack.push(screen);
  show(screen);
}

/** Leaves every screen and starts over, at home. */
export function reset(screen: Screen): void {
  while (stack.length) {
    const old = stack.pop() as Screen;
    hide(old);
    if (old.destroy) old.destroy();
  }
  push(screen);
}

export function home(): void {
  if (stack.length < 2) return;
  const first = stack[0];
  while (stack.length > 1) {
    const old = stack.pop() as Screen;
    hide(old);
    if (old.destroy) old.destroy();
  }
  show(first);
}

export function back(): boolean {
  if (closeTopLayer()) return true;
  const screen = top();
  if (screen && screen.onBack && screen.onBack()) return true;
  if (stack.length > 1) {
    pop();
    return true;
  }
  return false;
}
