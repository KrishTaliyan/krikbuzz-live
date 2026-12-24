// Checks that a text written by the AI only uses facts the server gave it.
// Used for both commentary lines and "Ask the match" answers: a text that fails a check is never
// shown to fans.

// Numbers written as words. "one" is left out on purpose: it is mostly not a number in English
// ("this one", "no one"), and counting it would reject far more good lines than bad ones.
const NUMBER_WORDS = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  thousand: 1000,
  dozen: 12,
  century: 100,
  'half-century': 50,
};

// Every number in a text, in digits ("45", "7.25") or in words ("fifty").
export function findNumbers(text) {
  const found = [];
  for (const match of text.matchAll(/\d+(?:\.\d+)?/g)) found.push({ raw: match[0], value: Number(match[0]) });
  for (const match of text.toLowerCase().matchAll(/\b(?:half-century|[a-z]+)\b/g)) {
    const value = NUMBER_WORDS[match[0]];
    if (value !== undefined) found.push({ raw: match[0], value });
  }
  return found;
}

// The first number in `text` that is not in `allowed` (a Set of numbers), or null.
export function findUngroundedNumber(text, allowed) {
  return findNumbers(text).find(({ value }) => !allowed.has(value))?.raw ?? null;
}

// The set of numbers that appear in some facts, e.g. "45/2 after 4.3 overs" → {45, 2, 4.3}.
export function numbersIn(...texts) {
  return new Set(texts.flatMap((text) => findNumbers(String(text)).map(({ value }) => value)));
}

function wordsOf(names) {
  return new Set(names.flatMap((name) => name.toLowerCase().split(/\s+/)).filter(Boolean));
}

// Finds a name the text should not contain. `allowedNames` are the people and teams the facts
// mention; `knownNames` are all the players in the match (so a real player who is not part of
// these facts is caught too).
//
// A capitalised word in the middle of a sentence is treated as a name, so it must be one of the
// allowed names. At the start of a sentence a capitalised word is usually just an ordinary word
// ("What a ball"), so there it is only rejected if it belongs to a player not in the facts.
// Returns the offending word, or null.
export function findUnknownName(text, { allowedNames, knownNames = [] }) {
  const allowed = wordsOf(allowedNames);
  const known = wordsOf(knownNames);
  for (const match of text.matchAll(/\b[A-Z][a-z]+/g)) {
    const word = match[0].toLowerCase();
    if (allowed.has(word)) continue;
    const before = text.slice(0, match.index).trimEnd();
    const startsSentence = before === '' || /[.!?:;]$/.test(before);
    if (!startsSentence || known.has(word)) return match[0];
  }
  return null;
}
