// Recadrage côté téléphone : seule l'image finale, à la résolution d'impression, part sur le réseau.

export type Rotation = 0 | 90 | 180 | 270;
export type Crop = { u: number; v: number; zoom: number; rot: Rotation };
export type Rect = { x: number; y: number; w: number; h: number };

/** Côté le plus long gardé en mémoire : évite que Safari sur iPhone plante avec des photos de 48 Mpx. */
const MAX_SOURCE = 2048;
export const MAX_ZOOM = 5;
export const BLUR_DPI = 150;

export const defaultCrop = (): Crop => ({ u: 0.5, v: 0.5, zoom: 1, rot: 0 });

/** Charge la photo réduite et tournée dans un canvas (l'orientation EXIF est appliquée par le navigateur). */
export async function loadSource(file: Blob, rot: Rotation): Promise<HTMLCanvasElement> {
	const url = URL.createObjectURL(file);
	const img = new Image();
	try {
		img.src = url;
		await img.decode();
	} catch {
		URL.revokeObjectURL(url);
		throw new Error('Format de photo non pris en charge.');
	}
	const k = Math.min(1, MAX_SOURCE / Math.max(img.naturalWidth, img.naturalHeight));
	const w = Math.round(img.naturalWidth * k);
	const h = Math.round(img.naturalHeight * k);
	const turned = rot % 180 !== 0;
	const c = document.createElement('canvas');
	c.width = turned ? h : w;
	c.height = turned ? w : h;
	const ctx = c.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	ctx.translate(c.width / 2, c.height / 2);
	ctx.rotate((rot * Math.PI) / 180);
	ctx.drawImage(img, -w / 2, -h / 2, w, h);
	img.src = '';
	URL.revokeObjectURL(url);
	return c;
}

/** Libère tout de suite la mémoire d'un canvas (Safari la garde sinon). */
export function release(c: HTMLCanvasElement) {
	c.width = 0;
	c.height = 0;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Zone de la photo (en px de la source) qui sera imprimée, au ratio exact du magnet. */
export function cropRect(W: number, H: number, aspect: number, crop: Crop): Rect {
	const w0 = Math.min(W, H * aspect);
	const w = w0 / crop.zoom;
	const h = w0 / aspect / crop.zoom;
	const cx = clamp(crop.u * W, w / 2, W - w / 2);
	const cy = clamp(crop.v * H, h / 2, H - h / 2);
	return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Recentre u, v pour que le cadre reste toujours dans la photo. */
export function clampCrop(W: number, H: number, aspect: number, crop: Crop): Crop {
	const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
	const r = cropRect(W, H, aspect, { ...crop, zoom });
	return { ...crop, zoom, u: (r.x + r.w / 2) / W, v: (r.y + r.h / 2) / H };
}

export async function renderCrop(src: HTMLCanvasElement, crop: Crop, target: { w: number; h: number }) {
	const r = cropRect(src.width, src.height, target.w / target.h, crop);
	const out = document.createElement('canvas');
	out.width = target.w;
	out.height = target.h;
	const ctx = out.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, target.w, target.h);
	const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/jpeg', 0.92));
	release(out);
	if (!blob) throw new Error('Impossible de préparer la photo.');
	return { blob, dpi: Math.round(r.w / (target.w / 300)) };
}

/** Envoi avec progression (fetch ne la donne pas) ; rejette avec le message du serveur. */
export function uploadWithProgress(url: string, form: FormData, onProgress: (ratio: number) => void) {
	return new Promise<any>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('POST', url);
		xhr.timeout = 60_000;
		xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
		xhr.onload = () => {
			let body: any = null;
			try {
				body = JSON.parse(xhr.responseText);
			} catch {
				/* réponse non JSON */
			}
			if (xhr.status >= 200 && xhr.status < 300) resolve(body);
			else reject(Object.assign(new Error(body?.message ?? `Erreur ${xhr.status}`), { status: xhr.status }));
		};
		xhr.onerror = () => reject(new Error('Réseau indisponible'));
		xhr.ontimeout = () => reject(new Error('Délai dépassé'));
		xhr.send(form);
	});
}

/** Nouvelle tentative automatique (réseau saturé), sauf si le serveur refuse franchement (4xx). */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
	for (let i = 1; ; i++) {
		try {
			return await fn();
		} catch (e: any) {
			const refused = e?.status >= 400 && e?.status < 500 && e?.status !== 429;
			if (refused || i >= attempts) throw e;
			await new Promise((r) => setTimeout(r, 1000 * 2 ** (i - 1)));
		}
	}
}
