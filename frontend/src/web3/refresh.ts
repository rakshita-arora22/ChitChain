/** App-wide "data changed" signal: confirmed transactions fire it, polling hooks listen. */
const EVENT = "chitchain:refresh";

export function requestRefresh() {
  window.dispatchEvent(new Event(EVENT));
}

export function onRefresh(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
