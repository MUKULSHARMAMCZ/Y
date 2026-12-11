import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  follows,
  hashtags,
  likes,
  postHashtags,
  postMedia,
  posts,
  profiles,
  reports,
  reposts,
  users,
} from '../db/schema.ts';
import { generatePublicId, hmacHash } from '../lib/security/crypto.ts';
import { extractHashtags } from '../lib/domain/policy.ts';

// Seed accounts are display-only demo content: they have no wallet, so nobody can sign into them.
export const SEED_MODERATOR_USERNAME = 'claire_trust';
export const SEED_MEMBER_USERNAME = 'elena_vance';

let seedCompleted = false;
let seedPromise: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (seedCompleted) return;
  if (seedPromise) return seedPromise;
  seedPromise = runSeed()
    .then(() => {
      seedCompleted = true;
    })
    .catch((err) => {
      seedPromise = null;
      console.error('Seed check error:', err);
    });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existing = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users);

  if ((existing[0]?.count ?? 0) >= 4) {
    return;
  }

  const now = new Date();
  const seedUsers = [
    {
      username: SEED_MEMBER_USERNAME,
      displayName: 'Elena Vance',
      role: 'USER',
      bio: 'Investigative journalist covering constitutional law, digital autonomy, and municipal transparency. Views are strictly my own.',
      avatarUrl: '/images/avatar_journalist.jpg',
      coverUrl: '/images/cover_civic_hall.jpg',
      location: 'Geneva & Lisbon',
      website: 'https://example.org/elena',
    },
    {
      username: 'marcus_hale',
      displayName: 'Marcus Hale',
      role: 'USER',
      bio: 'First Amendment attorney & cryptography policy researcher. Defending lawful dissenting speech since 2011.',
      avatarUrl: '/images/avatar_attorney.jpg',
      coverUrl: '/images/cover_civic_hall.jpg',
      location: 'Boston, MA',
      website: 'https://example.org/hale',
    },
    {
      username: 'nadia_khoury',
      displayName: 'Nadia Khoury',
      role: 'USER',
      bio: 'Urban economist, satirist, and reluctant critic of central bank press conferences. Expect blunt debate and dark humour.',
      avatarUrl: null,
      coverUrl: null,
      location: 'Beirut / London',
      website: '',
    },
    {
      username: 'tomas_lind',
      displayName: 'Tomas Lindqvist',
      role: 'USER',
      bio: 'Distributed systems engineer. Passkey advocate. No algorithmic feeds, no black-box shadowbans.',
      avatarUrl: null,
      coverUrl: null,
      location: 'Gothenburg',
      website: 'https://example.org/lind',
    },
    {
      username: SEED_MODERATOR_USERNAME,
      displayName: 'Claire Osei',
      role: 'MODERATOR',
      bio: 'Human Trust & Safety reviewer at Project y. Enforcing narrow statutory prohibitions while protecting lawful political and cultural dissent.',
      avatarUrl: '/images/avatar_journalist.jpg',
      coverUrl: null,
      location: 'Dublin',
      website: '',
    },
    {
      username: 'projecty_council',
      displayName: 'Project y Governance',
      role: 'ADMIN',
      bio: 'Official platform charter, cryptographic security disclosures, and quarterly human moderation transparency notices.',
      avatarUrl: '/images/avatar_attorney.jpg',
      coverUrl: '/images/cover_civic_hall.jpg',
      location: 'Public Charter',
      website: '',
    },
  ];

  const createdUsers: Record<string, string> = {};

  for (const u of seedUsers) {
    const existingUser = await db
      .select({ id: profiles.userId })
      .from(profiles)
      .where(eq(profiles.username, u.username))
      .limit(1);

    if (existingUser.length > 0) {
      createdUsers[u.username] = existingUser[0].id;
      continue;
    }

    const [insertedUser] = await db
      .insert(users)
      .values({
        publicId: generatePublicId('usr'),
        role: u.role,
        accountStatus: 'ACTIVE',
      })
      .returning();

    createdUsers[u.username] = insertedUser.id;

    await db.insert(profiles).values({
      userId: insertedUser.id,
      username: u.username,
      displayName: u.displayName,
      bio: u.bio,
      avatarUrl: u.avatarUrl,
      coverUrl: u.coverUrl,
      location: u.location,
      website: u.website,
    });
  }

  const seedPosts = [
    {
      author: 'projecty_council',
      minutesAgo: 620,
      content:
        'Welcome to Project y. Every feed here is strictly chronological or transparently ordered by human conversation—never opaque AI ranking. Accounts belong cryptographically to your mobile device, desktop access requires explicit QR approval, and moderation is human-operated under narrow statutory boundaries. #FreeExpression #OpenDebate',
    },
    {
      author: 'elena_vance',
      minutesAgo: 510,
      content:
        'Just finished reading the municipal procurement audit from three European capitals. Governments routinely invoke "commercial confidentiality" to hide taxpayer contracts that failed basic engineering milestones. Open public scrutiny is not optional in a functioning republic. #PressFreedom #CivicTech',
      mediaUrl: '/images/media_public_square.jpg',
      mediaAlt: 'Citizens conversing across a sunlit stone public square under colonnades',
    },
    {
      author: 'marcus_hale',
      minutesAgo: 440,
      content:
        'A reminder that bears repeating: defending the right to voice sharp criticism of governments, institutions, corporations, or religious doctrines is the entire baseline of free speech. Prohibitions should remain razor-thin: CSAM, grooming, explicit pornography, NCII, and credible threats of violence. Everything else belongs in debate. #ConstitutionalLaw #FreeExpression',
    },
    {
      author: 'tomas_lind',
      minutesAgo: 380,
      content:
        'Why phone-first + WebAuthn device credentials beat passwords every single time: phishing a password from a desktop form takes 12 seconds. Phishing an ephemeral, single-use desktop QR challenge bound to a desktop secret cookie and requiring explicit tap approval on your trusted phone breaks the entire credential-stuffing business model. #DigitalPrivacy #Security',
    },
    {
      author: 'nadia_khoury',
      minutesAgo: 315,
      content:
        'Central bank press conference bingo today: "transitory" appeared four times, "data-dependent" seven times, and "well-anchored expectations" twice while grocery prices laughed quietly from the gallery. Satire remains the most accurate economic indicator we have. #Economics #OpenDebate',
    },
    {
      author: 'elena_vance',
      minutesAgo: 260,
      content:
        'Question for @tomas_lind and @marcus_hale: When someone transfers their account to a new phone via a 16-word recovery phrase, what is the cleanest way to defend against a stolen phrase without locking out legitimate users who lost their old device? #DigitalPrivacy #Security',
    },
    {
      author: 'tomas_lind',
      minutesAgo: 215,
      content:
        'Every recovery phrase rotation must atomically invalidate the old phrase, revoke every previous device and desktop session, emit an immutable audit trail entry, and notify the account owner immediately. Zero silent takeovers, zero plaintext phrase storage, and aggressive rate-limiting on recovery endpoints. #Security #DigitalPrivacy',
    },
    {
      author: 'marcus_hale',
      minutesAgo: 180,
      content:
        'Transparent moderation means two things that legacy platforms refuse to do: (1) cite the exact policy clause and plain-English explanation for every action, and (2) guarantee a real human appeal path with a different reviewer. Never let an opaque automated classifier exile a citizen from public discourse. #FreeExpression #ConstitutionalLaw',
    },
    {
      author: 'nadia_khoury',
      minutesAgo: 145,
      content:
        'Unpopular opinion that gets you shouted down at policy conferences: housing affordability will never be solved by subsidy vouchers while zoning boards spend 18 months debating the shadow cast by a four-story apartment building. Build more homes or stop pretending to care. #OpenDebate #Economics',
    },
    {
      author: 'claire_trust',
      minutesAgo: 110,
      content:
        'Quarterly human moderation note: 68% of user reports this week were political disagreements or harsh satire that fully comply with our open-expression charter and were closed as No Violation. Meanwhile, credible threats and exploitative content were escalated and actioned within minutes. #PressFreedom #FreeExpression',
    },
    {
      author: 'elena_vance',
      minutesAgo: 78,
      content:
        'Public squares work best when you can verify who is speaking without handing your private phone number to advertisers or strangers. Private auth credentials stay strictly separated from public profiles here. #DigitalPrivacy #PressFreedom',
    },
    {
      author: 'marcus_hale',
      minutesAgo: 42,
      content:
        'Read the full appellate opinion on cross-border takedown orders today: https://example.org/opinions/2026-expression-brief — the court reaffirmed that extraterritorial speech suppression demands strict statutory clarity, not informal pressure campaigns. #ConstitutionalLaw #PressFreedom',
    },
    {
      author: 'tomas_lind',
      minutesAgo: 18,
      content:
        'Chronological feeds are weirdly calming. You read what people actually wrote in the order they wrote it, hit the bottom, and go live your life. No engagement bait loop engineered to keep your blood pressure elevated. #CivicTech #OpenDebate',
    },
  ];

  const insertedPostIds: string[] = [];

  for (const sp of seedPosts) {
    const authorId = createdUsers[sp.author];
    if (!authorId) continue;
    const createdAt = new Date(now.getTime() - sp.minutesAgo * 60 * 1000);

    const [p] = await db
      .insert(posts)
      .values({
        authorId,
        content: sp.content,
        linkPreviewUrl: sp.content.includes('https://example.org/opinions')
          ? 'https://example.org/opinions/2026-expression-brief'
          : null,
        linkPreviewTitle: sp.content.includes('https://example.org/opinions')
          ? 'example.org'
          : null,
        linkPreviewDescription: sp.content.includes('https://example.org/opinions')
          ? 'External reference at example.org/opinions/2026-expression-brief'
          : null,
        createdAt,
        updatedAt: createdAt,
      })
      .returning();

    insertedPostIds.push(p.id);

    await db
      .update(profiles)
      .set({ postsCount: sql`${profiles.postsCount} + 1` })
      .where(eq(profiles.userId, authorId));

    if (sp.mediaUrl) {
      await db.insert(postMedia).values({
        postId: p.id,
        uploaderId: authorId,
        storageKey: `seed-${p.id}.jpg`,
        url: sp.mediaUrl,
        mimeType: 'image/jpeg',
        mediaType: 'IMAGE',
        sizeBytes: 184200,
        width: 1200,
        height: 900,
        altText: sp.mediaAlt ?? 'Editorial photograph',
        sha256: hmacHash(p.id, 'seed_media'),
        scanStatus: 'CLEARED',
        scanProvider: 'bundled-seed',
        scannedAt: createdAt,
      });
    }

    const tags = extractHashtags(sp.content);
    for (const tag of tags) {
      const [tagRow] = await db
        .insert(hashtags)
        .values({ tag, usageCount: 1, lastUsedAt: createdAt })
        .onConflictDoUpdate({
          target: hashtags.tag,
          set: {
            usageCount: sql`${hashtags.usageCount} + 1`,
            lastUsedAt: createdAt,
          },
        })
        .returning();

      await db
        .insert(postHashtags)
        .values({ postId: p.id, hashtagId: tagRow.id })
        .onConflictDoNothing();
    }
  }

  // Add realistic replies, follows, likes, reposts, and 1 sample open report for moderation testing
  if (insertedPostIds.length >= 6) {
    const replyPairs = [
      {
        parentIdx: 1,
        author: 'marcus_hale',
        content:
          'Public procurement sunlight clauses are one of the highest-leverage civic reforms available. Looking forward to your follow-up piece.',
      },
      {
        parentIdx: 2,
        author: 'nadia_khoury',
        content:
          'Agreed—narrow, legible rules beat vague "community vibe" enforcement every day of the week.',
      },
      {
        parentIdx: 5,
        author: 'tomas_lind',
        content:
          'Great question @elena_vance. The trade-off is real: atomic rotation + instant old-device revocation + visible audit notifications minimize silent compromise while keeping recovery self-sovereign.',
      },
    ];

    for (const rp of replyPairs) {
      const parentId = insertedPostIds[rp.parentIdx];
      const authorId = createdUsers[rp.author];
      if (!parentId || !authorId) continue;

      await db.insert(posts).values({
        authorId,
        content: rp.content,
        replyToPostId: parentId,
        rootPostId: parentId,
      });
      await db
        .update(posts)
        .set({ repliesCount: sql`${posts.repliesCount} + 1` })
        .where(eq(posts.id, parentId));
      await db
        .update(profiles)
        .set({ postsCount: sql`${profiles.postsCount} + 1` })
        .where(eq(profiles.userId, authorId));
    }

    // Seed follows
    const followPairs: Array<[string, string]> = [
      ['elena_vance', 'marcus_hale'],
      ['elena_vance', 'tomas_lind'],
      ['elena_vance', 'nadia_khoury'],
      ['marcus_hale', 'elena_vance'],
      ['marcus_hale', 'tomas_lind'],
      ['nadia_khoury', 'elena_vance'],
      ['tomas_lind', 'elena_vance'],
      ['tomas_lind', 'marcus_hale'],
      ['claire_trust', 'projecty_council'],
    ];
    for (const [a, b] of followPairs) {
      const fId = createdUsers[a];
      const tId = createdUsers[b];
      if (!fId || !tId) continue;
      const ins = await db
        .insert(follows)
        .values({ followerId: fId, followingId: tId, status: 'ACTIVE' })
        .onConflictDoNothing()
        .returning({ id: follows.id });
      if (ins.length > 0) {
        await db
          .update(profiles)
          .set({ followingCount: sql`${profiles.followingCount} + 1` })
          .where(eq(profiles.userId, fId));
        await db
          .update(profiles)
          .set({ followersCount: sql`${profiles.followersCount} + 1` })
          .where(eq(profiles.userId, tId));
      }
    }

    // Seed likes & reposts with exact reconciled counts
    const likeSeeds: Array<[string, number]> = [
      ['elena_vance', 0],
      ['marcus_hale', 0],
      ['tomas_lind', 0],
      ['nadia_khoury', 0],
      ['marcus_hale', 1],
      ['tomas_lind', 1],
      ['nadia_khoury', 1],
      ['elena_vance', 2],
      ['tomas_lind', 2],
      ['elena_vance', 3],
      ['marcus_hale', 3],
      ['elena_vance', 8],
      ['marcus_hale', 8],
    ];
    for (const [uname, idx] of likeSeeds) {
      const uId = createdUsers[uname];
      const pId = insertedPostIds[idx];
      if (!uId || !pId) continue;
      const ins = await db
        .insert(likes)
        .values({ userId: uId, postId: pId })
        .onConflictDoNothing()
        .returning({ id: likes.id });
      if (ins.length > 0) {
        await db
          .update(posts)
          .set({ likesCount: sql`${posts.likesCount} + 1` })
          .where(eq(posts.id, pId));
      }
    }

    const repostSeeds: Array<[string, number]> = [
      ['elena_vance', 2],
      ['tomas_lind', 1],
      ['marcus_hale', 3],
      ['nadia_khoury', 0],
    ];
    for (const [uname, idx] of repostSeeds) {
      const uId = createdUsers[uname];
      const pId = insertedPostIds[idx];
      if (!uId || !pId) continue;
      const ins = await db
        .insert(reposts)
        .values({ userId: uId, postId: pId })
        .onConflictDoNothing()
        .returning({ id: reposts.id });
      if (ins.length > 0) {
        await db
          .update(posts)
          .set({ repostsCount: sql`${posts.repostsCount} + 1` })
          .where(eq(posts.id, pId));
      }
    }

    // Seed 1 sample report (political satire mistakenly reported -> ideal human moderation test case!)
    const reporterId = createdUsers['tomas_lind'];
    const targetUserId = createdUsers['nadia_khoury'];
    const targetPostId = insertedPostIds[4];
    if (reporterId && targetUserId && targetPostId) {
      await db.insert(reports).values({
        reporterId,
        targetType: 'POST',
        targetPostId,
        targetUserId,
        category: 'OTHER',
        details:
          'Sample human-review case: User reported blunt satire criticizing central bank communication. Policy review should confirm protected speech (No Violation).',
        evidenceSnapshotJson: JSON.stringify({
          capturedAt: now.toISOString(),
          targetType: 'POST',
          postId: targetPostId,
          authorUsername: 'nadia_khoury',
          contentAtReportTime: seedPosts[4].content,
          redactionPolicy: 'PRIVATE_PHONE_AND_DEVICE_METADATA_REDACTED',
        }),
        priority: 'NORMAL',
        status: 'OPEN',
      });
    }
  }
}
