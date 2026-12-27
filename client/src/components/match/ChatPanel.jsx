import { MessagesSquare, SendHorizontal } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth.js';
import { useNow } from '../../hooks/useNow.js';
import Avatar from '../Avatar.jsx';
import Button from '../Button.jsx';
import Spinner from '../Spinner.jsx';
import ConnectionBadge from './ConnectionBadge.jsx';

const MAX_LENGTH = 280;

// Match chat: the latest messages (newest at the bottom) and, for logged-in fans, a message box.
// `connection` and `watching` come from the live match connection that delivers the messages.
export default function ChatPanel({ chat, connection, watching = null }) {
  const { user, isRestoring } = useAuth();
  const location = useLocation();
  const listRef = useRef(null);
  const [text, setText] = useState('');
  const now = useNow(chat.feedback?.retryAt);
  const waitSeconds = chat.feedback?.retryAt ? Math.max(0, Math.ceil((chat.feedback.retryAt - now) / 1000)) : 0;

  // Keep the newest message in view, unless the fan has scrolled up to read older ones.
  const lastMessage = chat.messages.at(-1);
  const stickToBottom = useRef(true);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && (stickToBottom.current || lastMessage?.userId === user?.id)) list.scrollTop = list.scrollHeight;
  }, [lastMessage?.id, lastMessage?.userId, user?.id]);

  async function handleSubmit(event) {
    event.preventDefault();
    const message = text.trim();
    if (!message) return;
    if (await chat.send(message)) setText('');
  }

  return (
    <div className="rounded-3xl border border-ink-700 bg-ink-850/80">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-700 px-4 py-3 sm:px-5">
        <h2 id="chat-heading" className="flex items-center gap-2 font-display text-xl font-bold uppercase">
          <MessagesSquare aria-hidden="true" className="size-5 text-neon-400" />
          Fan chat
        </h2>
        {connection && <ConnectionBadge connection={connection} watching={watching} />}
      </header>
      {chat.status === 'loading' && (
        <p role="status" className="flex items-center justify-center gap-3 py-10 text-ink-300">
          <Spinner className="size-5 text-neon-400" />
          Loading the chat…
        </p>
      )}

      {chat.status === 'error' && (
        <div role="alert" className="py-10 text-center">
          <p className="text-ink-300">{chat.error?.message ?? 'Could not load the chat.'}</p>
          <Button variant="secondary" onClick={chat.retry} className="mt-4">
            Try again
          </Button>
        </div>
      )}

      {chat.status === 'ready' && (
        <ol
          ref={listRef}
          role="log"
          aria-label="Match chat"
          tabIndex={0}
          onScroll={(event) => {
            const list = event.currentTarget;
            stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
          }}
          className="h-96 space-y-4 overflow-y-auto p-4 sm:p-5 lg:h-[30rem]"
        >
          {chat.messages.length === 0 && (
            <li className="pt-24 text-center text-sm text-ink-400">No messages yet. Start the conversation!</li>
          )}
          {chat.messages.map((message) => {
            const mine = message.userId === user?.id;
            const time = (
              <time dateTime={message.createdAt} className="text-[11px] text-ink-400 tabular-nums">
                {messageTime(message.createdAt)}
              </time>
            );
            if (mine) {
              return (
                <li key={message.id} className="flex flex-col items-end text-sm">
                  <p className="flex items-baseline gap-2">
                    {time}
                    <span className="font-semibold text-neon-400">You</span>
                  </p>
                  <p className="mt-1 max-w-[85%] rounded-2xl rounded-tr-md bg-neon-400 px-3.5 py-2 break-words text-on-neon">{message.text}</p>
                </li>
              );
            }
            return (
              <li key={message.id} className="flex gap-2.5 text-sm">
                <Avatar id={message.userId} name={message.name} size="sm" className="mt-0.5" />
                <div className="min-w-0 max-w-[85%]">
                  <p className="flex items-baseline gap-2">
                    <span className="truncate font-semibold text-white">{message.name}</span>
                    {time}
                  </p>
                  <p className="mt-1 w-fit max-w-full rounded-2xl rounded-tl-md bg-ink-800 px-3.5 py-2 break-words text-ink-300">{message.text}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div className="border-t border-ink-700 p-4 sm:p-5">
        {!user && !isRestoring && (
          <p className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-300">
            Join the conversation.
            <Link
              to="/login"
              state={{ from: location.pathname }}
              className="rounded-xl bg-neon-400 px-4 py-2 font-semibold whitespace-nowrap text-on-neon hover:bg-neon-300"
            >
              Log in to chat
            </Link>
          </p>
        )}

        {user && (
          <form onSubmit={handleSubmit}>
            <div className="flex gap-2">
              <label htmlFor="chat-message" className="sr-only">
                Message
              </label>
              <input
                id="chat-message"
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={MAX_LENGTH}
                autoComplete="off"
                placeholder="Say something about the match…"
                aria-describedby="chat-help"
                className="min-w-0 flex-1 rounded-xl border border-ink-600 bg-ink-900 px-4 py-3 text-sm text-white placeholder:text-ink-400 focus:border-neon-400 focus:outline-none"
              />
              <Button type="submit" isLoading={chat.sending} disabled={!text.trim() || waitSeconds > 0} className="shrink-0 px-4">
                {!chat.sending && <SendHorizontal aria-hidden="true" className="size-4" />}
                Send
              </Button>
            </div>
            <p id="chat-help" className="mt-2 flex justify-between gap-3 text-xs text-ink-400">
              <span>Be kind: messages are checked before they appear. 5 messages every 10 seconds.</span>
              {text.length > MAX_LENGTH - 40 && <span className="tabular-nums">{MAX_LENGTH - text.length}</span>}
            </p>
            {chat.feedback?.kind === 'held' && (
              <p role="status" className="mt-2 text-sm text-amber-300">
                {chat.feedback.text}
              </p>
            )}
            {chat.feedback?.kind === 'error' && (
              <p role="alert" className="mt-2 text-sm text-red-400">
                {chat.feedback.text}
                {waitSeconds > 0 && ` You can send again in ${waitSeconds} s.`}
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

// "11:53 pm" for a message sent today, "26 Dec, 11:53 pm" for an older one.
function messageTime(createdAt) {
  const sent = new Date(createdAt);
  const time = sent.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sent.toDateString() === new Date().toDateString()) return time;
  return `${sent.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}
