import { bus, type Change } from '#lib/server/bus.ts';
import type { RequestHandler } from './$types';

/** Flux SSE : nouvelles commandes et changements de statut, en direct. */
export const GET: RequestHandler = ({ request }) => {
	const enc = new TextEncoder();
	let cleanup = () => {};
	const stream = new ReadableStream({
		start(ctrl) {
			const write = (s: string) => {
				try {
					ctrl.enqueue(enc.encode(s));
				} catch {
					cleanup();
				}
			};
			const send = (c: Change) => write(`data: ${JSON.stringify(c)}\n\n`);
			const ping = setInterval(() => write(': ping\n\n'), 25_000);
			bus.on('change', send);
			cleanup = () => {
				clearInterval(ping);
				bus.off('change', send);
			};
			request.signal.addEventListener('abort', () => {
				cleanup();
				try {
					ctrl.close();
				} catch {
					/* déjà fermé */
				}
			});
			write('retry: 3000\n\n');
		},
		cancel() {
			cleanup();
		}
	});
	return new Response(stream, {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' }
	});
};
