import { invalidateAll } from '$app/navigation';

/** Recharge la page quand le serveur signale un changement sur cet événement (SSE + filet toutes les 30 s). */
export function liveEvent(eventId: number, onNewOrder?: () => void) {
	const es = new EventSource('/pro/api/stream');
	es.onmessage = (m) => {
		const c = JSON.parse(m.data);
		if (c.eventId !== eventId) return;
		if (c.kind === 'order_new') onNewOrder?.();
		invalidateAll();
	};
	const t = setInterval(() => document.visibilityState === 'visible' && invalidateAll(), 30_000);
	return () => {
		es.close();
		clearInterval(t);
	};
}

let audio: AudioContext | null = null;

/** Le son doit être activé par un geste (règle des navigateurs). */
export function enableSound() {
	audio ??= new AudioContext();
	audio.resume();
	beep();
}

export function beep() {
	if (!audio) return;
	const t = audio.currentTime;
	for (const [i, f] of [880, 1320].entries()) {
		const o = audio.createOscillator();
		const g = audio.createGain();
		o.frequency.value = f;
		g.gain.setValueAtTime(0.0001, t + i * 0.15);
		g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.15 + 0.02);
		g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.15 + 0.14);
		o.connect(g).connect(audio.destination);
		o.start(t + i * 0.15);
		o.stop(t + i * 0.15 + 0.15);
	}
}
