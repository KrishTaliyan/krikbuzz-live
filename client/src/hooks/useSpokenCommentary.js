import { useEffect, useRef, useState } from 'react';
import { ballKind, describeBall } from '../utils/cricket.js';

const STORAGE_KEY = 'krikbuzz:spoken-commentary';
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

// Commentary read aloud with the browser's own speech (no AI call, nothing sent anywhere), off until
// the fan turns it on; the choice is remembered on this device. A ball arrives every few seconds,
// faster than a line can be read, so a quiet ball is skipped while a line is still being read, and
// a wicket, four or six always cuts in.
export function useSpokenCommentary(latestBall, line) {
  const [on, setOn] = useState(() => canSpeak && localStorage.getItem(STORAGE_KEY) === 'on');
  const spokenSeq = useRef(null);

  useEffect(() => {
    if (!canSpeak) return;
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    if (!on) {
      window.speechSynthesis.cancel();
      spokenSeq.current = null;
    }
  }, [on]);

  useEffect(() => {
    if (!on || !latestBall || spokenSeq.current === latestBall.seq) return;
    const big = ['wicket', 'four', 'six'].includes(ballKind(latestBall));
    if (window.speechSynthesis.speaking && !big) return; // tried again when the AI line arrives
    spokenSeq.current = latestBall.seq;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(line?.text ?? describeBall(latestBall));
    utterance.rate = 1.1;
    window.speechSynthesis.speak(utterance);
  }, [on, latestBall, line]);

  useEffect(() => () => canSpeak && window.speechSynthesis.cancel(), []); // stop when leaving the page

  return { on, toggle: () => setOn((current) => !current) };
}
