import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';

it('ajoute la forme cœur à une base créée avant la v1, sans perdre les données', async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'magnova-migr-'));
	// Base « ancienne » : products sans 'heart', un pack qui la référence.
	const old = new DatabaseSync(path.join(dir, 'magnova.db'));
	old.exec(`
		CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, width_mm REAL NOT NULL CHECK (width_mm > 0),
			height_mm REAL NOT NULL CHECK (height_mm > 0), bleed_mm REAL NOT NULL DEFAULT 2 CHECK (bleed_mm >= 0),
			shape TEXT NOT NULL DEFAULT 'square' CHECK (shape IN ('square', 'round', 'rect')), active INTEGER NOT NULL DEFAULT 1);
		CREATE TABLE product_packs (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
			quantity INTEGER NOT NULL, price_cents INTEGER NOT NULL);
		INSERT INTO products (name, width_mm, height_mm) VALUES ('Carré', 50, 50);
		INSERT INTO product_packs (product_id, quantity, price_cents) VALUES (1, 1, 300);`);
	old.close();

	process.env.DATA_DIR = dir;
	const { all, run } = await import('./db');
	run("INSERT INTO products (name, width_mm, height_mm, shape) VALUES ('Cœur', 57, 53, 'heart')");
	expect(all<{ name: string }>("SELECT name FROM products WHERE kind = 'magnet' AND template IS NULL ORDER BY id").map((r) => r.name)).toEqual(['Carré', 'Cœur']);
	// v2 : les anciens produits deviennent des magnets, et on peut créer d'autres objets.
	expect(all<{ kind: string }>('SELECT kind FROM products WHERE id = 1')[0].kind).toBe('magnet');
	run("INSERT INTO products (name, width_mm, height_mm, shape, kind) VALUES ('Badge', 45, 45, 'round', 'badge')");
	expect(() => run("INSERT INTO products (name, width_mm, height_mm, kind) VALUES ('X', 1, 1, 'mug')")).toThrow();
	run("DELETE FROM products WHERE name = 'Badge'");
	// v3 : badges et décapsuleurs ajoutés désactivés, sans recréer les magnets.
	expect(all("SELECT * FROM products WHERE kind = 'magnet' AND template IS NULL")).toHaveLength(2);
	// v5 : magnet calendrier ajouté désactivé ; les photos gardent leur mois.
	expect(all("SELECT * FROM products WHERE template = 'calendar' AND active = 0")).toHaveLength(1);
	expect(all('PRAGMA table_info(order_items)').map((c: any) => c.name)).toContain('month');
	run("DELETE FROM products WHERE template = 'calendar'");
	expect(all("SELECT * FROM products WHERE kind != 'magnet' AND active = 0")).toHaveLength(8);
	run("DELETE FROM products WHERE kind != 'magnet'");
	// La clé étrangère pointe toujours vers products (pas vers une table renommée).
	expect(all<{ table: string }>('PRAGMA foreign_key_list(product_packs)')[0].table).toBe('products');
	run('DELETE FROM products WHERE id = 1');
	expect(all('SELECT * FROM product_packs')).toHaveLength(0);
});
