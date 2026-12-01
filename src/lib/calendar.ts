// Magnet calendrier : octogone 65,55 × 65,91 mm (gabarit Canva de l'atelier), photo + mois + grille.
// Même géométrie pour l'aperçu client (SVG) et le PDF ; en mm depuis le coin haut-gauche de l'octogone.

export const CAL = {
	w: 65.55,
	h: 65.91,
	corner: 9.5, // pan coupé de l'octogone
	brand: 'Magnova Studio ®',
	brandInset: 3.6, // centre du texte de marque depuis chaque bord
	strip: { x: 7.8, y: 7.5, w: 7.2, h: 27 }, // bande du mois, à gauche de la photo
	photo: { x: 15, y: 7.5, w: 42.75, h: 27 },
	grid: { left: 7.8, right: 57.75, head: 37.2, line: 38.6, row0: 41, step: 2.85 }
} as const;

/** Format de la photo à recadrer (sans fond perdu : le cadre est imprimé autour). */
export const CAL_PHOTO = { width_mm: CAL.photo.w, height_mm: CAL.photo.h, bleed_mm: 0 } as const;

export const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
/** Couleur de la bande, mois par mois (reprise du gabarit). */
export const MONTH_COLORS = ['#e8d5ce', '#d9e4ee', '#c8dcf0', '#b9efc3', '#a9e5c2', '#f3a843', '#c6bee6', '#efe9b2', '#f4cd8c', '#f1c9d6', '#f4b9b9', '#f19c9c'];
export const WEEKDAYS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Année proposée : celle qui vient pour un événement de septembre à décembre, sinon l'année en cours. */
export function calendarYear(eventDate: string) {
	const [y, m] = eventDate.split('-').map(Number);
	return m >= 9 ? y + 1 : y;
}

/** Les 12 mois de l'année, au format « 2027-01 ». */
export const yearMonths = (year: number) => MONTHS.map((_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

export const monthName = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];
export const monthColor = (ym: string) => MONTH_COLORS[Number(ym.slice(5, 7)) - 1];

/** Jours du mois en semaines commençant le dimanche (comme le gabarit) ; null = case vide. */
export function monthWeeks(ym: string): (number | null)[][] {
	const [y, m] = ym.split('-').map(Number);
	const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
	const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
	const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
	const weeks: (number | null)[][] = [];
	for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
	return weeks;
}

/** Centre horizontal de la colonne d'un jour (0 = dimanche). */
export const dayX = (col: number) => CAL.grid.left + ((CAL.grid.right - CAL.grid.left) * (col + 0.5)) / 7;

/** Sommets de l'octogone (mm), dans le sens horaire depuis le haut-gauche. */
export function octagon(w: number = CAL.w, h: number = CAL.h, c: number = CAL.corner): [number, number][] {
	return [
		[c, 0], [w - c, 0], [w, c], [w, h - c], [w - c, h], [c, h], [0, h - c], [0, c]
	];
}
