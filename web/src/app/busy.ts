// "The app is doing something heavy right now."
//
// Building a screen, starting a wasm engine, drawing a win: each costs frames
// and none of them is the game being slow. They say so, and the frame watcher
// sets those moments aside instead of forming an opinion from them.
export function busy(ms: number): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  const detail = Math.max(0, Math.round(ms));
  const event = typeof CustomEvent === 'function' ? new CustomEvent('p2pawn:busy', { detail }) : new Event('p2pawn:busy');
  window.dispatchEvent(event);
}
