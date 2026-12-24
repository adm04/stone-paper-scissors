export const MOVES = ['rock', 'paper', 'scissors'];
export const LABEL = { rock: 'Stone', paper: 'Paper', scissors: 'Scissors' };
/** What each move defeats. */
export const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
export const VERB = { rock: 'smashes', paper: 'wraps', scissors: 'cuts' };

/** 1 if a beats b, -1 if b beats a, 0 for a draw. */
export function compare(a, b) {
  const d = (MOVES.indexOf(a) - MOVES.indexOf(b) + 3) % 3;
  return d === 2 ? -1 : d;
}

export const randomId = (n = 16) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Commitment to a move. Including the player's id stops anyone passing off another's hash as their own. */
export async function commitment(id, rid, move, nonce) {
  const data = new TextEncoder().encode(`${id}|${rid}|${move}|${nonce}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
