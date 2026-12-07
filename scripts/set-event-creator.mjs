import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const [rawSlug, rawEmail] = process.argv.slice(2);
const slug = rawSlug?.trim().toLowerCase();
const email = rawEmail?.trim().toLowerCase();
if (!slug || !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || process.stdin.isTTY) {
  console.error('Indica o slug do evento e o email da conta. Envia a palavra-passe pela entrada padrão.');
  process.exit(1);
}

const password = readFileSync(0, 'utf8').trim();
if (password.length < 6 || password.length > 128) {
  console.error('A palavra-passe deve ter entre 6 e 128 caracteres.');
  process.exit(1);
}

const databasePath = path.resolve(process.env.DATABASE_PATH || path.join(process.env.DATA_DIR || 'data', 'eventox.db'));
let db;
try {
  db = new Database(databasePath, { fileMustExist: true });
  db.pragma('busy_timeout = 5000');

  db.transaction(() => {
    const event = db.prepare('SELECT id, owner_id, host_name FROM events WHERE slug = ?').get(slug);
    if (!event) throw new Error('Evento não encontrado nesta base de dados.');

    const emailAccount = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
    const owner = event.owner_id === null
      ? null
      : db.prepare('SELECT id FROM users WHERE id = ?').get(event.owner_id);
    if (event.owner_id !== null && !owner) throw new Error('A conta associada ao evento não foi encontrada.');
    if (owner && emailAccount && owner.id !== emailAccount.id) {
      throw new Error('Este email pertence a outra conta. O proprietário e as senhas foram preservados.');
    }

    const account = owner ?? emailAccount;
    const now = new Date().toISOString();
    const salt = randomBytes(16).toString('hex');
    const hash = `scrypt:${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
    if (account) {
      db.prepare('UPDATE users SET email = ?, password_hash = ?, updated_at = ?, is_active = 1 WHERE id = ?')
        .run(email, hash, now, account.id);
    }

    const ownerId = account?.id ?? db.prepare(`
      INSERT INTO users (name, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
    `).run(event.host_name, email, hash, now, now).lastInsertRowid;
    db.prepare('UPDATE events SET owner_id = ? WHERE id = ?').run(ownerId, event.id);
  }).immediate();
  console.log(`Conta de criador configurada para /${slug} com o email ${email}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Não foi possível configurar a conta de criador.');
  process.exitCode = 1;
} finally {
  db?.close();
}
