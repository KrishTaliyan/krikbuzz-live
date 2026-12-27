// The commentary line to show for a ball: the one stored on it (from the API or a replay) or the
// one pushed live as a separate message. An AI line wins over a template line, whichever arrived first.
export function pickCommentary(ball, live) {
  if (!ball) return null;
  const stored = ball.commentary ? { text: ball.commentary, source: ball.commentarySource ?? 'ai' } : null;
  return [live, stored].find((line) => line?.source === 'ai') ?? live ?? stored;
}
