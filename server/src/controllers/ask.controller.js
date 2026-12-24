// The AskService instance lives in app.locals (created in app.js), so tests can give it a fake AI.
// The response always has `answer` (the contract); `answerable`, `facts` (the facts the answer
// was built from) and `asOf` (the ball it is up to date with) let the app show its sources.
export async function askQuestion(req, res) {
  const result = await req.app.locals.ask.ask(req.params.id, req.user ?? null, req.body.question);
  res.json(result);
}
