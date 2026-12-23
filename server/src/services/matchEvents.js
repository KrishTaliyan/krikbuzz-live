import { EventEmitter } from 'node:events';

// In-process event bus between the parts of the server.
// The simulator emits 'ball' (with the stored ball) after each delivery is saved;
// the WebSocket hub and the AI commentary service listen for it.
// To run several server instances (G1), this is the piece that moves to Redis pub/sub.
export const matchEvents = new EventEmitter();
