import { EventEmitter } from 'node:events';

// In-process event bus between the parts of the server.
// The simulator emits 'ball' (with the stored ball) after each delivery is saved;
// the WebSocket hub and the AI commentary service listen for it.
// With several server instances (G1), matchRelay.js carries these events between them through Redis.
export const matchEvents = new EventEmitter();
