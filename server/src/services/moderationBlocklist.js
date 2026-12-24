// The first, local moderation step: a short list of unambiguous abuse in English and in Hindi
// written in Latin script (common in Indian cricket chat). A message containing one of these is
// rejected at once, without calling the AI, even when the AI provider is down.
//
// It is deliberately short. Judging context (banter vs. harassment, spelled-out evasions, other
// languages) is the AI step's job; this list only catches what is never acceptable.

// Whole words only, so "class", "assess" or "Scunthorpe" are never blocked.
const BLOCKED_WORDS = new Set([
  'fuck', 'fucker', 'fucking', 'fucked', 'fck', 'motherfucker', 'cunt', 'bitch', 'bitches', 'bastard',
  'asshole', 'slut', 'whore', 'retard', 'retarded', 'nigger', 'nigga', 'faggot',
  'chutiya', 'chutiye', 'chutia', 'madarchod', 'maderchod', 'behenchod', 'bhenchod', 'bhosdike', 'bhosdika',
  'bhosda', 'gandu', 'gaandu', 'randi', 'harami', 'haramkhor', 'lund', 'lauda', 'lavda', 'loda',
]);

// Word starts that are long and distinctive enough to match safely ("fuckingg", "chutiyapa").
const BLOCKED_PREFIXES = ['fuck', 'motherfuck', 'chutiy', 'madarchod', 'behenchod', 'bhenchod', 'bhosd'];

// Undo common disguises: case, accents, digits or symbols for letters, stretched letters.
const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

export function normalizeForBlocklist(text) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // accents
    .replace(/[013457@$!]/g, (character) => LOOKALIKES[character])
    .replace(/([a-z])\1{2,}/g, '$1'); // "fuuuuck" → "fuck"
}

// Returns the first blocked word in the text, or null.
export function findBlockedTerm(text) {
  const words = normalizeForBlocklist(text).split(/[^a-z]+/).filter(Boolean);
  for (const word of words) {
    if (BLOCKED_WORDS.has(word) || BLOCKED_PREFIXES.some((prefix) => word.startsWith(prefix))) return word;
  }
  return null;
}
