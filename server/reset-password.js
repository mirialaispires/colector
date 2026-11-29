/* Uso:  node server/reset-password.js email-exato@exemplo.com
   Cria uma senha temporária para a conta (e encerra os logins abertos). Passe a senha para a pessoa por um canal seguro. */
'use strict';
const crypto = require('node:crypto');
const { db, hashPassword } = require('./server.js');
const email = (process.argv[2] || '').trim().toLowerCase();
if (!email) { console.log('Informe o e-mail exato: node server/reset-password.js ana@exemplo.com'); process.exit(1); }
const u = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
if (!u) { console.log('Nenhuma conta com o e-mail "' + email + '". Use find-user.js para procurar.'); process.exit(1); }
const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';   // sem letras que se confundem (l, o, 0, 1)
const temp = Array.from(crypto.randomBytes(12), (b) => alphabet[b % alphabet.length]).join('');
db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(temp), u.id);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
console.log('Senha temporária para ' + email + ':  ' + temp);
console.log('Peça para a pessoa entrar com ela. (Ainda não há tela para trocar a senha pelo site.)');
process.exit(0);
