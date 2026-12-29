// Asking a player from a match to be a friend. The match knows the other
// phone's public ID, so the game and the history can both offer the request.
import { friendList, outgoingRequests, sendFriendRequest } from '../net/friends.ts';

export type FriendState = 'friend' | 'requested' | 'open';

/** Whether this public ID is already a friend, has been asked, or can be asked. */
export function friendStateOf(pub: string): FriendState {
  const key = String(pub || '').toLowerCase();
  if (friendList().some((friend) => friend.nostrPub === key)) return 'friend';
  if (outgoingRequests().some((request) => request.pub === key)) return 'requested';
  return 'open';
}

/** Sends the request, and returns one short line saying what happened. */
export async function askToBeFriend(name: string, pub: string): Promise<string> {
  const outcome = await sendFriendRequest({ name, nostrPub: pub });
  if (outcome === 'sent') return 'Friend request sent to ' + name;
  if (outcome === 'again') return 'Request already sent to ' + name;
  if (outcome === 'friend') return name + ' is already your friend';
  if (outcome === 'offline') return "Couldn't reach " + name + ' right now. Try again later';
  return "That's your own ID";
}
