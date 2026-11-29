import { EventEmitter } from 'node:events';

export type Change = { eventId: number; kind: 'order_new' | 'order' | 'sheet' };

// Diffusion en direct vers l'espace pro (SSE).
export const bus = new EventEmitter();
bus.setMaxListeners(100);

export const notify = (c: Change) => bus.emit('change', c);

/** Dernier passage de l'agent d'impression (pour afficher s'il est connecté). */
export const agent = { lastSeen: 0 };
