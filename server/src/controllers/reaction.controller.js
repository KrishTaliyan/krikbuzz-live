// The ReactionService instance lives in app.locals (created in app.js).
export function postReaction(req, res) {
  req.app.locals.reactions.react(req.params.id, req.user, req.body.reaction);
  res.status(202).json({ status: 'sent' }); // 202: sent to every fan with the next second's batch
}
