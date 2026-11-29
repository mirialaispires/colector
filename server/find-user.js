/* Uso (no servidor ou no PC onde roda o colector):  node server/find-user.js trecho-do-email
   Mostra as contas cujo e-mail contém o trecho, com um resumo do que há nelas (ajuda a confirmar quem é a pessoa). */
'use strict';
const { db } = require('./server.js');
const term = (process.argv[2] || '').trim().toLowerCase();
if (!term) { console.log('Informe um trecho do e-mail, por exemplo: node server/find-user.js ana'); process.exit(1); }
const like = '%' + term.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
const rows = db.prepare("SELECT id, email, created_at FROM users WHERE email LIKE ? ESCAPE '\\' ORDER BY email LIMIT 20").all(like);
if (!rows.length) { console.log('Nenhuma conta encontrada com "' + term + '".'); process.exit(0); }
const count = (t, id) => db.prepare('SELECT COUNT(*) n FROM ' + t + ' WHERE user_id = ?').get(id).n;
for (const u of rows) {
  const last = db.prepare('SELECT MAX(expires_at) e FROM sessions WHERE user_id = ?').get(u.id).e;
  console.log(u.email);
  console.log('   criada em ' + new Date(u.created_at).toLocaleString('pt-BR') +
    ' | pastas: ' + count('idols', u.id) + ' | photocards: ' + count('cards', u.id) + ' | compras: ' + count('cegs', u.id) +
    (last ? ' | último acesso por volta de ' + new Date(last - 30 * 86400000).toLocaleDateString('pt-BR') : ''));
}
process.exit(0);
