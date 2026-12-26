import { useEffect, useRef, useState } from 'react';
import { useNow } from '../../hooks/useNow.js';
import Button from '../Button.jsx';
import Spinner from '../Spinner.jsx';

const MAX_LENGTH = 200;
const SUGGESTIONS = ['Who is the top scorer?', 'Who has the best bowling figures?', 'What is the current partnership?'];

// Speech recognition and speech synthesis are browser features (Chrome, Edge, Safari); where
// they are missing, the mic and "Listen" buttons are simply not shown.
const SpeechRecognition = typeof window === 'undefined' ? undefined : (window.SpeechRecognition ?? window.webkitSpeechRecognition);
const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

function speak(text) {
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-IN';
  window.speechSynthesis.speak(utterance);
}

// Voice input: one question per tap of the mic.
function useVoiceInput(onQuestion) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);
  const onQuestionRef = useRef(onQuestion);
  useEffect(() => {
    onQuestionRef.current = onQuestion;
  });
  useEffect(() => () => recognitionRef.current?.abort(), []);

  function start() {
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => onQuestionRef.current(event.results[0][0].transcript);
    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      setError(
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Microphone access is blocked. Allow it in your browser to ask by voice.'
          : event.error === 'no-speech'
            ? "Didn't catch that. Tap the mic and try again."
            : 'Voice input stopped. Try again or type your question.',
      );
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError(null);
    setListening(true);
    recognition.start();
  }

  return { supported: Boolean(SpeechRecognition), listening, error, start, stop: () => recognitionRef.current?.stop() };
}

// "Ask the match": questions answered only from this match's data, with the facts behind each answer.
// `ask` is useAsk() from the match layout, so the conversation stays when the fan changes page.
export default function AskPanel({ ask: { entries, pending, retryAt, ask } }) {
  const [question, setQuestion] = useState('');
  const now = useNow(retryAt);
  const waitSeconds = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;
  const blocked = pending || waitSeconds > 0;

  async function submit(text, { spoken = false } = {}) {
    const trimmed = text.trim();
    if (!trimmed || blocked) return;
    setQuestion('');
    const result = await ask(trimmed);
    if (result && spoken && canSpeak) speak(result.answer); // asked by voice → answered by voice
  }

  const voice = useVoiceInput((heard) => {
    setQuestion(heard);
    submit(heard, { spoken: true });
  });

  return (
    <section aria-labelledby="ask-heading" className="rounded-3xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <h2 id="ask-heading" className="font-display text-xl font-bold uppercase">
        Ask the match
      </h2>
      <p className="mt-0.5 text-sm text-ink-300">Answers use only this match&apos;s live data. If the data can&apos;t answer, it says so.</p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(question);
        }}
        className="mt-3 flex gap-2"
      >
        <label htmlFor="ask-question" className="sr-only">
          Your question
        </label>
        <input
          id="ask-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={MAX_LENGTH}
          autoComplete="off"
          placeholder="Who is the top scorer?"
          className="min-w-0 flex-1 rounded-xl border border-ink-600 bg-ink-900 px-4 py-3 text-sm text-white placeholder:text-ink-400 focus:border-neon-400 focus:outline-none"
        />
        {voice.supported && (
          <button
            type="button"
            onClick={voice.listening ? voice.stop : voice.start}
            disabled={blocked && !voice.listening}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? 'Stop listening' : 'Ask by voice'}
            title={voice.listening ? 'Stop listening' : 'Ask by voice'}
            className={`grid size-12 shrink-0 place-items-center rounded-xl border transition-colors disabled:opacity-60 ${
              voice.listening ? 'animate-pulse border-red-400 bg-red-500/15 text-red-300' : 'border-ink-600 text-ink-300 hover:border-neon-400 hover:text-neon-400'
            }`}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
        )}
        <Button type="submit" isLoading={pending} disabled={!question.trim() || waitSeconds > 0} className="shrink-0 px-4">
          {waitSeconds > 0 ? <span aria-label={`Wait ${waitSeconds} seconds`}>{waitSeconds} s</span> : 'Ask'}
        </Button>
      </form>
      {voice.listening && (
        <p role="status" className="mt-2 text-sm text-red-300">
          Listening… ask your question.
        </p>
      )}
      {voice.error && (
        <p role="alert" className="mt-2 text-sm text-red-400">
          {voice.error}
        </p>
      )}

      {entries.length === 0 && (
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={blocked}
              onClick={() => submit(suggestion)}
              className="shrink-0 rounded-full border border-ink-600 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-ink-300 transition-colors hover:border-neon-400 hover:text-neon-400 disabled:opacity-60"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <ol aria-live="polite" className="mt-4 space-y-3 empty:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-2xl bg-ink-900/70 p-3 text-sm">
            <p className="font-semibold text-white">{entry.question}</p>
            {entry.status === 'pending' && (
              <p className="mt-1.5 flex items-center gap-2 text-ink-300">
                <Spinner className="size-4 text-neon-400" />
                Checking the match data…
              </p>
            )}
            {entry.status === 'failed' && <p className="mt-1.5 text-red-400">{entry.error}</p>}
            {entry.status === 'answered' && (
              <>
                <p className={`mt-1.5 ${entry.answerable ? 'text-white' : 'text-ink-300 italic'}`}>{entry.answer}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
                  {entry.facts.length > 0 && (
                    <details className="group">
                      <summary className="cursor-pointer hover:text-white">
                        Based on {entry.facts.length === 1 ? '1 fact' : `${entry.facts.length} facts`}
                        {entry.asOf?.score && ` · ${entry.asOf.score}`}
                      </summary>
                      <ul className="mt-1.5 space-y-1 border-l border-ink-700 pl-3">
                        {entry.facts.map((fact) => (
                          <li key={fact.label}>
                            <span className="text-ink-300">{fact.label}:</span> {fact.value}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {canSpeak && (
                    <button type="button" onClick={() => speak(entry.answer)} className="font-semibold hover:text-neon-400">
                      Listen
                    </button>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
