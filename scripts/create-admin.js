// 建立或重設管理員帳號：npm run create-admin -- <email> <密碼> [名稱]
// 會連到 .env 的 DATABASE_URL（可以是 Supabase）
import { sql, migrate } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const [email, pw, name = '退休城邦審核員'] = process.argv.slice(2);
if (!email || !pw) { console.error('用法：npm run create-admin -- admin@example.com 你的密碼 [名稱]'); process.exit(1); }
if (pw.length < 10) { console.error('管理員密碼至少需要 10 個字元'); process.exit(1); }
await migrate();
const e = email.trim().toLowerCase();
const hash = await hashPassword(pw);
const [cur] = await sql`SELECT id FROM admins WHERE email = ${e}`;
if (cur) {
  await sql`UPDATE admins SET pw_hash = ${hash}, name = ${name} WHERE id = ${cur.id}`;
  await sql`DELETE FROM sessions WHERE kind = 'admin' AND subject_id = ${cur.id}`;
  console.log(`已重設管理員 ${e} 的密碼（舊的登入狀態已全部登出）`);
} else {
  await sql`INSERT INTO admins(email, name, pw_hash, created_at) VALUES(${e}, ${name}, ${hash}, ${Date.now()})`;
  console.log(`已建立管理員 ${e}`);
}
await sql.end();
