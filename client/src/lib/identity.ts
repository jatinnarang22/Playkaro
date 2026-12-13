// Pages are opened over plain http on the LAN, which is not a "secure context":
// crypto.randomUUID and navigator.clipboard may be missing there, so avoid both.

function safeGet(store: Storage, key: string): string | null {
  try { return store.getItem(key); } catch { return null; }
}
function safeSet(store: Storage, key: string, value: string): void {
  try { store.setItem(key, value); } catch { /* private mode */ }
}

function randomHex(bytes = 12): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** One id per browser tab: survives a refresh (a reconnect is the same viewer),
 *  while two tabs on one laptop count as two viewers — handy for testing. */
export function getClientId(): string {
  let id = safeGet(sessionStorage, 'pk.clientId');
  if (!id) {
    id = randomHex();
    safeSet(sessionStorage, 'pk.clientId', id);
  }
  return id;
}

export const getName = (): string => safeGet(localStorage, 'pk.name') ?? '';
export const saveName = (name: string): void => safeSet(localStorage, 'pk.name', name);
