import fs from 'node:fs';
import { config } from 'dotenv';
import { and, eq, isNull } from 'drizzle-orm';
import { maskEmail, normalizeEmail } from '../src/lib/security/credentials.ts';

config({ path: '.env.local' });
config({ path: '.env' });

function isLockHeldByOtherProcess(lockPath: string): boolean {
  if (!fs.existsSync(lockPath)) {
    return false;
  }

  const rawPid = fs.readFileSync(lockPath, 'utf8').trim();
  const pid = Number(rawPid);
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const rawEmail = process.argv[2] ?? '';
  const email = normalizeEmail(rawEmail);

  if (!email) {
    console.error('Usage: npm run admin:grant -- someone@example.com');
    process.exit(1);
  }

  if (
    !process.env.SQL_HOST &&
    !process.env.PGLITE_DATA_DIR &&
    isLockHeldByOtherProcess('.pglite.lock')
  ) {
    console.error(
      'The local dev server is using the database. Stop it, then run this command again.'
    );
    process.exit(1);
  }

  const [{ db }, { users }, { recordAuditLog }] = await Promise.all([
    import('../src/db/index.ts'),
    import('../src/db/schema.ts'),
    import('../src/services/audit.service.ts'),
  ]);

  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);

  if (!user) {
    console.error('No account found for that email.');
    process.exit(1);
  }

  await db
    .update(users)
    .set({ role: 'ADMIN', updatedAt: new Date() })
    .where(eq(users.id, user.id));

  const masked = maskEmail(email);
  await recordAuditLog({
    actorUserId: user.id,
    targetUserId: user.id,
    category: 'SECURITY',
    eventType: 'ADMIN_ROLE_GRANTED',
    metadata: { email: masked },
  });

  console.log(`Granted ADMIN to ${masked}`);
  process.exit(0);
}

main().catch((error) => {
  console.error('Failed to grant admin role:', error);
  process.exit(1);
});
