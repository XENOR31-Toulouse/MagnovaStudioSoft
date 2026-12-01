import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// En dev, charge .env (en prod, Docker passe les variables).
try {
	process.loadEnvFile();
} catch {
	/* pas de .env */
}

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	width_mm REAL NOT NULL CHECK (width_mm > 0),
	height_mm REAL NOT NULL CHECK (height_mm > 0),
	bleed_mm REAL NOT NULL DEFAULT 2 CHECK (bleed_mm >= 0),
	shape TEXT NOT NULL DEFAULT 'square' CHECK (shape IN ('square', 'round', 'rect', 'heart')),
	active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS product_packs (
	id INTEGER PRIMARY KEY,
	product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
	quantity INTEGER NOT NULL CHECK (quantity > 0),
	price_cents INTEGER NOT NULL CHECK (price_cents >= 0)
);
CREATE TABLE IF NOT EXISTS events (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	date TEXT NOT NULL,
	code TEXT NOT NULL UNIQUE,
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
	welcome TEXT NOT NULL DEFAULT '',
	payment_methods TEXT NOT NULL DEFAULT 'cash,card',
	print_mode TEXT NOT NULL DEFAULT 'delay' CHECK (print_mode IN ('full', 'delay', 'immediate')),
	print_delay_min INTEGER NOT NULL DEFAULT 10,
	created_at INTEGER NOT NULL,
	closed_at INTEGER,
	purged_at INTEGER
);
CREATE TABLE IF NOT EXISTS event_products (
	event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
	pack_id INTEGER NOT NULL REFERENCES product_packs(id) ON DELETE CASCADE,
	price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
	PRIMARY KEY (event_id, pack_id)
);
CREATE TABLE IF NOT EXISTS orders (
	id INTEGER PRIMARY KEY,
	event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
	number INTEGER NOT NULL,
	token TEXT NOT NULL UNIQUE,
	first_name TEXT NOT NULL,
	email TEXT,
	total_cents INTEGER NOT NULL,
	status TEXT NOT NULL DEFAULT 'pending'
		CHECK (status IN ('pending', 'paid', 'printing', 'printed', 'delivered', 'cancelled')),
	payment_method TEXT CHECK (payment_method IN ('cash', 'card', 'stripe')),
	created_at INTEGER NOT NULL,
	paid_at INTEGER,
	delivered_at INTEGER,
	UNIQUE (event_id, number)
);
CREATE TABLE IF NOT EXISTS order_items (
	id INTEGER PRIMARY KEY,
	order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
	product_id INTEGER NOT NULL REFERENCES products(id),
	image TEXT NOT NULL,
	copies INTEGER NOT NULL CHECK (copies > 0)
);
CREATE TABLE IF NOT EXISTS sheets (
	id INTEGER PRIMARY KEY,
	event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
	product_id INTEGER NOT NULL REFERENCES products(id),
	status TEXT NOT NULL DEFAULT 'filling' CHECK (status IN ('filling', 'ready', 'printed')),
	capacity INTEGER NOT NULL,
	pdf_path TEXT,
	created_at INTEGER NOT NULL,
	first_paid_at INTEGER,
	print_requested_at INTEGER,
	printed_at INTEGER
);
CREATE TABLE IF NOT EXISTS sheet_slots (
	sheet_id INTEGER NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
	position INTEGER NOT NULL,
	order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
	PRIMARY KEY (sheet_id, position)
);
CREATE INDEX IF NOT EXISTS orders_event ON orders(event_id, status);
CREATE INDEX IF NOT EXISTS items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS sheets_event ON sheets(event_id, product_id, status);
CREATE INDEX IF NOT EXISTS slots_item ON sheet_slots(order_item_id);
-- Fournitures de montage : stock NULL = pas encore compté (jamais d'alerte ni de format masqué).
CREATE TABLE IF NOT EXISTS supplies (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	per TEXT NOT NULL DEFAULT 'piece' CHECK (per IN ('piece', 'sheet')),
	stock INTEGER
);
CREATE TABLE IF NOT EXISTS product_supplies (
	product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
	supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE,
	PRIMARY KEY (product_id, supply_id)
);
CREATE TABLE IF NOT EXISTS supply_moves (
	id INTEGER PRIMARY KEY,
	supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE,
	delta INTEGER NOT NULL,
	at INTEGER NOT NULL,
	event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
	sheet_id INTEGER
);
CREATE INDEX IF NOT EXISTS moves_supply ON supply_moves(supply_id, at);
CREATE INDEX IF NOT EXISTS moves_event ON supply_moves(event_id);
`;

let _db: DatabaseSync | undefined;

/** Ouverture paresseuse : rien n'est créé tant que le serveur ne sert pas de requête (utile au build). */
export function db() {
	if (!_db) {
		fs.mkdirSync(DATA_DIR, { recursive: true });
		_db = new DatabaseSync(path.join(DATA_DIR, 'magnova.db'));
		_db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
		_db.exec(SCHEMA);
		migrate(_db);
		addColumns(_db);
		seed(_db);
	}
	return _db;
}

export function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
	return db()
		.prepare(sql)
		.all(...params)
		.map((r) => ({ ...r }) as T);
}

export function get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
	const r = db().prepare(sql).get(...params);
	return r ? ({ ...r } as T) : undefined;
}

export function run(sql: string, ...params: SQLInputValue[]) {
	const r = db().prepare(sql).run(...params);
	return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}

/** Transaction synchronue : tout ou rien. */
export function tx<T>(fn: () => T): T {
	const d = db();
	d.exec('BEGIN IMMEDIATE');
	try {
		const out = fn();
		d.exec('COMMIT');
		return out;
	} catch (e) {
		d.exec('ROLLBACK');
		throw e;
	}
}

/**
 * Colonnes ajoutées après coup, sans numéro de version : chacune est ajoutée si elle manque.
 * (Une colonne nouvelle va ici ; une table nouvelle va dans SCHEMA.)
 */
const EXTRA_COLUMNS: [table: string, column: string, type: string][] = [
	// Montage : pièce montée, ratée (à refaire), ou refaite gratuitement.
	['sheet_slots', 'assembled_at', 'INTEGER'],
	['sheet_slots', 'failed_at', 'INTEGER'],
	['sheet_slots', 'fail_reason', 'TEXT'],
	['sheet_slots', 'remake', 'INTEGER NOT NULL DEFAULT 0'],
	// Commande saisie au stand par la tablette (« stand »), sinon par le client lui-même.
	['orders', 'source', 'TEXT'],
	// Rentabilité : prix de l'emplacement et heures de stand de l'événement, coût matière d'une pièce.
	['events', 'stand_fee_cents', 'INTEGER'],
	['events', 'stand_hours', 'REAL'],
	['products', 'cost_cents', 'INTEGER'],
	// Mariages, entreprises : pièces offertes par un hôte, quota par invité, texte imprimé sur la pièce.
	['events', 'offered_by', 'TEXT'],
	['events', 'offered_per_guest', 'INTEGER'],
	['events', 'offered_cap', 'INTEGER'],
	['events', 'offered_extra', 'INTEGER NOT NULL DEFAULT 1'],
	['events', 'caption', 'TEXT'],
	['orders', 'guest', 'TEXT'],
	['orders', 'offered_cents', 'INTEGER NOT NULL DEFAULT 0'],
	['orders', 'offered_pieces', 'INTEGER NOT NULL DEFAULT 0'],
	// Précommande : le lien client sert avant l'ouverture ; rien ne s'imprime avant le paiement au stand.
	['events', 'preorder', 'INTEGER NOT NULL DEFAULT 0'],
	['events', 'opens_at', 'INTEGER'],
	['orders', 'preorder', 'INTEGER NOT NULL DEFAULT 0'],
	// Paiement en ligne : le PaymentIntent Stripe, pour rembourser si la commande est annulée.
	['orders', 'stripe_payment', 'TEXT'],
	// Emails : 1 = ticket envoyé, « prête » à envoyer ; 2 = « prête » envoyé ; NULL = pas d'email.
	['orders', 'mail_ready', 'INTEGER'],
	// Fournitures : prix d'achat d'un lot (ex. 12,90 € les 100), pour le coût matière des formats.
	['supplies', 'pack_cents', 'INTEGER'],
	['supplies', 'pack_size', 'INTEGER NOT NULL DEFAULT 1'],
	// Réassort : où l'acheter, et en dessous de combien en racheter.
	['supplies', 'supplier', 'TEXT'],
	['supplies', 'url', 'TEXT'],
	['supplies', 'reorder_at', 'INTEGER'],
	// Casse : la pièce ratée a-t-elle gâché son dos ? (NULL = pièce d'avant : comptée comme gâchée.)
	['sheet_slots', 'wasted', 'INTEGER'],
	// Mouvement de stock : NULL = impression (ou réassort ancien), 'restock' = réassort, 'count' = inventaire,
	// 'return' = dos rendu (pièce ratée avant montage).
	['supply_moves', 'reason', 'TEXT']
];

function addColumns(d: DatabaseSync) {
	for (const [table, column, type] of EXTRA_COLUMNS) {
		const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
		if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
	}
}

/** Mises à jour de schéma des bases déjà créées (PRAGMA user_version). */
function migrate(d: DatabaseSync) {
	const { user_version } = d.prepare('PRAGMA user_version').get() as { user_version: number };
	if (user_version < 1) {
		// v1 : forme « cœur ». SQLite ne modifie pas un CHECK : on reconstruit la table products.
		const { sql } = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'products'").get() as { sql: string };
		if (!sql.includes("'heart'")) {
			d.exec('PRAGMA foreign_keys = OFF');
			try {
				d.exec(`BEGIN;
					${sql.replace(/CREATE TABLE "?products"?/, 'CREATE TABLE products_v1').replace("'rect')", "'rect', 'heart')")};
					INSERT INTO products_v1 SELECT * FROM products;
					DROP TABLE products;
					ALTER TABLE products_v1 RENAME TO products;
					COMMIT;`);
			} catch (e) {
				d.exec('ROLLBACK');
				throw e;
			} finally {
				d.exec('PRAGMA foreign_keys = ON');
			}
		}
		d.exec('PRAGMA user_version = 1');
	}
	if (user_version < 2) {
		// v2 : type d'objet (magnet, badge, porte-clés, décapsuleur). Les produits existants sont des magnets.
		const cols = d.prepare('PRAGMA table_info(products)').all() as { name: string }[];
		if (!cols.some((c) => c.name === 'kind'))
			d.exec(`ALTER TABLE products ADD COLUMN kind TEXT NOT NULL DEFAULT 'magnet' CHECK (kind IN ('magnet', 'badge', 'keychain', 'opener'))`);
		d.exec('PRAGMA user_version = 2');
	}
	if (user_version < 3) {
		// v3 : badges et décapsuleurs, désactivés. Une base neuve les reçoit avec les magnets (seed).
		const n = d.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
		if (n.n > 0) addFormats(d, OTHER_FORMATS);
		d.exec('PRAGMA user_version = 3');
	}
	if (user_version < 4) {
		// v4 : tailles d'impression des gabarits Canva. Seuls les produits jamais retouchés dans Produits changent.
		const fix = d.prepare('UPDATE products SET width_mm = ?, height_mm = ?, bleed_mm = ? WHERE name = ? AND width_mm = ? AND height_mm = ? AND bleed_mm = 2');
		fix.run(50, 50, 0.1, 'Magnet carré 50 × 50', 50, 50);
		fix.run(78.2, 52.3, 2, 'Magnet rectangle 78 × 53', 78, 53);
		fix.run(45, 45, 4.5, 'Magnet rond 45 mm', 45, 45);
		fix.run(45, 45, 4.5, 'Badge rond 45 mm', 45, 45);
		d.exec('PRAGMA user_version = 4');
	}
	if (user_version < 5) {
		// v5 : magnet calendrier (photo dans un modèle imprimé) et mois choisi pour chaque photo.
		const cols = (t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
		if (!cols('products').includes('template')) d.exec(`ALTER TABLE products ADD COLUMN template TEXT CHECK (template IN ('calendar'))`);
		if (!cols('order_items').includes('month')) d.exec('ALTER TABLE order_items ADD COLUMN month TEXT');
		const n = d.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
		if (n.n > 0) addFormats(d, CALENDAR_FORMATS);
		d.exec('PRAGMA user_version = 5');
	}
	if (user_version < 6) {
		// v6 : SumUp remplacé par Stripe. « sumup » (carte au stand) devient « card » ; « stripe » = payé en ligne.
		const { sql } = d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get() as { sql: string };
		if (sql.includes("'sumup'")) {
			// Les anciennes lignes « sumup » sont copiées telles quelles puis renommées : CHECK suspendu le temps de la copie.
			d.exec('PRAGMA foreign_keys = OFF; PRAGMA ignore_check_constraints = ON');
			try {
				d.exec(`BEGIN;
					${sql.replace(/CREATE TABLE "?orders"?/, 'CREATE TABLE orders_v6').replace("'sumup'", "'card'")};
					INSERT INTO orders_v6 SELECT * FROM orders;
					UPDATE orders_v6 SET payment_method = 'card' WHERE payment_method = 'sumup';
					DROP TABLE orders;
					ALTER TABLE orders_v6 RENAME TO orders;
					CREATE INDEX IF NOT EXISTS orders_event ON orders(event_id, status);
					COMMIT;`);
			} catch (e) {
				d.exec('ROLLBACK');
				throw e;
			} finally {
				d.exec('PRAGMA foreign_keys = ON; PRAGMA ignore_check_constraints = OFF');
			}
		}
		d.exec("UPDATE events SET payment_methods = replace(payment_methods, 'sumup', 'card')");
		d.exec('PRAGMA user_version = 6');
	}
}

type Format = {
	name: string;
	w: number;
	h: number;
	shape: 'square' | 'rect' | 'round' | 'heart';
	/** Fond perdu en mm, 2 par défaut. Taille imprimée = w (ou h) + 2 × bleed. */
	bleed?: number;
	kind?: 'magnet' | 'badge' | 'keychain' | 'opener';
	template?: 'calendar';
	active?: boolean;
	packs: [quantity: number, cents: number][];
};

/**
 * Les formats de l'atelier (magnovastudio.fr), créés au premier lancement.
 * Carré, rectangle et rond 45 suivent les gabarits Canva de l'atelier (taille imprimée = w + 2 × fond perdu) :
 * carré 50,2 mm, rectangle 82,2 × 56,3 mm, rond 45 mm découpé à 54 mm. Les autres : fond perdu de 2 mm provisoire.
 */
export const DEFAULT_FORMATS: Format[] = [
	{ name: 'Magnet carré 50 × 50', w: 50, h: 50, bleed: 0.1, shape: 'square', packs: [[1, 300], [2, 500], [5, 1100]] },
	{ name: 'Magnet rectangle 78 × 53', w: 78.2, h: 52.3, bleed: 2, shape: 'rect', packs: [[1, 400], [2, 700]] },
	{ name: 'Magnet cœur 57 × 53', w: 57, h: 53, shape: 'heart', packs: [[1, 400], [2, 700]] },
	{ name: 'Magnet rond 25 mm', w: 25, h: 25, shape: 'round', packs: [[1, 200], [3, 500]] },
	{ name: 'Magnet rond 32 mm', w: 32, h: 32, shape: 'round', packs: [[1, 250], [2, 400]] },
	{ name: 'Magnet rond 45 mm', w: 45, h: 45, bleed: 4.5, shape: 'round', packs: [[1, 300], [2, 500]] },
	{ name: 'Magnet rond 58 mm', w: 58, h: 58, shape: 'round', packs: [[1, 350], [2, 600]] }
];

/**
 * Badges et décapsuleurs du site, créés désactivés (invisibles des clients) aux prix des magnets de même taille :
 * vérifier prix et fond perdu dans Produits, puis cocher « Actif ». Format des porte-clés encore inconnu.
 */
export const OTHER_FORMATS: Format[] = [
	{ name: 'Badge cœur 57 × 53', w: 57, h: 53, shape: 'heart', kind: 'badge', active: false, packs: [[1, 400], [2, 700]] },
	{ name: 'Badge rond 25 mm', w: 25, h: 25, shape: 'round', kind: 'badge', active: false, packs: [[1, 200], [3, 500]] },
	{ name: 'Badge rond 32 mm', w: 32, h: 32, shape: 'round', kind: 'badge', active: false, packs: [[1, 250], [2, 400]] },
	{ name: 'Badge rond 45 mm', w: 45, h: 45, bleed: 4.5, shape: 'round', kind: 'badge', active: false, packs: [[1, 300], [2, 500]] },
	{ name: 'Badge rond 58 mm', w: 58, h: 58, shape: 'round', kind: 'badge', active: false, packs: [[1, 350], [2, 600]] },
	{ name: 'Décapsuleur rond 25 mm', w: 25, h: 25, shape: 'round', kind: 'opener', active: false, packs: [[1, 200], [3, 500]] },
	{ name: 'Décapsuleur rond 32 mm', w: 32, h: 32, shape: 'round', kind: 'opener', active: false, packs: [[1, 250], [2, 400]] },
	{ name: 'Décapsuleur rond 58 mm', w: 58, h: 58, shape: 'round', kind: 'opener', active: false, packs: [[1, 350], [2, 600]] }
];

/**
 * Magnet calendrier (octogone du gabarit Canva, 12 par planche) : le client choisit le mois de chaque photo.
 * Créé désactivé, prix provisoires : à vérifier dans Produits avant de cocher « Actif ».
 */
export const CALENDAR_FORMATS: Format[] = [
	{ name: 'Magnet calendrier', w: 65.55, h: 65.91, bleed: 0, shape: 'square', template: 'calendar', active: false, packs: [[1, 500], [12, 4500]] }
];

/** Ajoute les formats dont le nom n'existe pas encore (jamais de doublon, rien de modifié). */
function addFormats(d: DatabaseSync, list: Format[]) {
	const exists = d.prepare('SELECT 1 FROM products WHERE name = ?');
	const addProduct = d.prepare('INSERT INTO products (name, width_mm, height_mm, bleed_mm, shape, kind, active) VALUES (?, ?, ?, ?, ?, ?, ?)');
	const addPack = d.prepare('INSERT INTO product_packs (product_id, quantity, price_cents) VALUES (?, ?, ?)');
	for (const f of list) {
		if (exists.get(f.name)) continue;
		const id = addProduct.run(f.name, f.w, f.h, f.bleed ?? 2, f.shape, f.kind ?? 'magnet', f.active === false ? 0 : 1).lastInsertRowid;
		for (const [q, c] of f.packs) addPack.run(id, q, c);
		if (f.template) d.prepare('UPDATE products SET template = ? WHERE id = ?').run(f.template, id);
	}
}

function seed(d: DatabaseSync) {
	const n = d.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
	if (n.n > 0) return;
	addFormats(d, [...DEFAULT_FORMATS, ...OTHER_FORMATS, ...CALENDAR_FORMATS]);
}
