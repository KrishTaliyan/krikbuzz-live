import { ArrowUp, Mic, Sparkles } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNow } from '../../hooks/useNow.js';
import Spinner from '../Spinner.jsx';

const MAX_LENGTH = 200;
const SUGGESTIONS = ['Who is the top scorer?', 'What is the current run rate?', 'How many wickets have fallen?', 'What happened in the last over?'];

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

// "Ask the match" as a conversation: questions answered only from this match's data, each answer
// with the facts behind it. `ask` is useAsk() from the match layout, so the conversation stays
// when the fan changes page.
export default function AskPanel({ ask: { entries, pending, retryAt, ask } }) {
  const [question, setQuestion] = useState('');
  const now = useNow(retryAt);
  const waitSeconds = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;
  const blocked = pending || waitSeconds > 0;
  const conversation = [...entries].reverse(); // the hook keeps newest first; read top to bottom
  const listRef = useRef(null);

  // Keep the newest message in view.
  const newest = entries[0];
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [newest?.id, newest?.status]);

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
    <section aria-labelledby="ask-heading" className="flex flex-col rounded-3xl border border-ink-700 bg-ink-850/80">
      <header className="flex items-center gap-3 border-b border-ink-700 px-4 py-3 sm:px-5">
        <AiAvatar />
        <div className="min-w-0">
          <h2 id="ask-heading" className="font-display text-xl leading-tight font-bold uppercase">
            Ask the match
          </h2>
          <p className="text-xs text-ink-400">Match AI · answers use only this match&apos;s live data</p>
        </div>
      </header>

      <ol ref={listRef} aria-live="polite" aria-label="Conversation" className="max-h-96 min-h-40 space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
        {conversation.length === 0 && (
          <li className="flex items-end gap-2">
            <AiAvatar size="sm" />
            <p className="max-w-[85%] rounded-2xl rounded-bl-md bg-ink-800 px-3.5 py-2.5 text-sm text-ink-300">
              Ask me about the score, a batter, a bowler or the chase. I answer only from this match&apos;s data, and I say so
              when it can&apos;t answer.
            </p>
          </li>
        )}
        {conversation.map((entry) => (
          <li key={entry.id} className="space-y-3">
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-neon-400 px-3.5 py-2.5 text-sm font-medium text-on-neon">
              <span className="sr-only">You asked: </span>
              {entry.question}
            </p>
            <div className="flex items-end gap-2">
              <AiAvatar size="sm" />
              <Answer entry={entry} />
            </div>
          </li>
        ))}
      </ol>

      <div className="border-t border-ink-700 px-4 py-3 sm:px-5">
        {entries.length === 0 && (
          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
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

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit(question);
          }}
          className="flex gap-2"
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
            placeholder="Ask about this match…"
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
              <Mic aria-hidden="true" className="size-5" />
            </button>
          )}
          <button
            type="submit"
            disabled={!question.trim() || blocked}
            aria-busy={pending || undefined}
            className="grid h-12 min-w-12 shrink-0 place-items-center rounded-xl bg-neon-400 px-3 font-semibold text-on-neon transition-colors hover:bg-neon-300 disabled:cursor-not-allowed disabled:bg-ink-700 disabled:text-ink-400"
          >
            {waitSeconds > 0 ? (
              <span aria-label={`Wait ${waitSeconds} seconds`}>{waitSeconds} s</span>
            ) : pending ? (
              <Spinner />
            ) : (
              <>
                <ArrowUp aria-hidden="true" className="size-5" />
                <span className="sr-only">Ask</span>
              </>
            )}
          </button>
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
      </div>
    </section>
  );
}

function AiAvatar({ size = 'md' }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-neon-400/15 text-neon-400 ring-1 ring-neon-400/40 ${size === 'sm' ? 'size-7' : 'size-10'}`}
    >
      <Sparkles className={size === 'sm' ? 'size-3.5' : 'size-5'} />
    </span>
  );
}

// The AI's reply bubble: checking, failed, or the answer with the facts it was built from.
function Answer({ entry }) {
  const bubble = 'max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm';
  if (entry.status === 'pending') {
    return (
      <p className={`${bubble} flex items-center gap-2 bg-ink-800 text-ink-300`}>
        <span aria-hidden="true" className="flex gap-1">
          {[0, 1, 2].map((dot) => (
            <span key={dot} className="size-1.5 animate-bounce rounded-full bg-neon-400" style={{ animationDelay: `${dot * 120}ms` }} />
          ))}
        </span>
        Checking the match data…
      </p>
    );
  }
  if (entry.status === 'failed') {
    return <p className={`${bubble} border border-red-500/30 bg-red-500/10 text-red-300`}>{entry.error}</p>;
  }
  return (
    <div className={`${bubble} bg-ink-800`}>
      <p className={entry.answerable ? 'text-white' : 'text-ink-300 italic'}>{entry.answer}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
        {entry.facts.length > 0 && (
          <details>
            <summary className="cursor-pointer hover:text-white">
              Based on {entry.facts.length === 1 ? '1 fact' : `${entry.facts.length} facts`}
              {entry.asOf?.score && ` · ${entry.asOf.score}`}
            </summary>
            <ul className="mt-1.5 space-y-1 border-l border-ink-600 pl-3">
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
    </div>
  );
}
