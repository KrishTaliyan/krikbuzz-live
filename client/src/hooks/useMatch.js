import { useOutletContext } from 'react-router';

// The live match state shared by every match page (see layouts/MatchLayout.jsx):
// { matchId, live, latestBall, momentBall, nextOver, predictions, chat, ask }.
export function useMatch() {
  return useOutletContext();
}
