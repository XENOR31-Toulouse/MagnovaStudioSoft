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

function tones(notes: number[], step: number, type: OscillatorType = 'sine') {
	if (!audio) return;
	const t = audio.currentTime;
	for (const [i, f] of notes.entries()) {
		const o = audio.createOscillator();
		const g = audio.createGain();
		o.type = type;
		o.frequency.value = f;
		g.gain.setValueAtTime(0.0001, t + i * step);
		g.gain.exponentialRampToValueAtTime(0.3, t + i * step + 0.02);
		g.gain.exponentialRampToValueAtTime(0.0001, t + i * step + step * 0.95);
		o.connect(g).connect(audio.destination);
		o.start(t + i * step);
		o.stop(t + i * step + step);
	}
}

/** Nouvelle commande : deux notes vives. */
export const beep = () => tones([880, 1320], 0.15);

/** Commande prête à remettre : trois notes montantes, plus douces, qu'on distingue de la première. */
export const chime = () => tones([523, 659, 784], 0.22, 'triangle');

/** Petit retour haptique sur les tablettes Android (ignoré ailleurs). */
export const haptic = () => navigator.vibrate?.(25);
