import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client';

export * from './generated/client';

/** How long a query waits for a free connection, or for Postgres to answer at all. */
const CONNECTION_TIMEOUT_MS = 10_000;

/**
 * What every PrismaClient in this repo is constructed with.
 *
 * The `pg` driver ignores `schema` and `connection_limit` in the URL, which Prisma's
 * own engine used to read, and waits for a connection forever by default.
 *
 * Behind a transaction-mode pooler set `connection_limit=1` on serverless hosts, or
 * a burst of instances exhausts it. The driver keeps no prepared statements, so
 * `pgbouncer=true` is no longer needed.
 */
export function prismaOptions(url = process.env.DATABASE_URL): { adapter: PrismaPg } {
  if (!url) throw new Error('DATABASE_URL is not set');
  const params = new URL(url).searchParams;
  const limit = Number(params.get('connection_limit'));
  return {
    adapter: new PrismaPg(
      {
        connectionString: url,
        connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
        // The adapter drops time zone offsets, so the session has to be in UTC.
        options: '-c TimeZone=UTC',
        ...(limit > 0 && { max: limit }),
      },
      { schema: params.get('schema') ?? undefined },
    ),
  };
}

/**
 * Prove Postgres answers, or throw a sentence that says why. `$connect()` is not
 * enough: with the `pg` driver it opens nothing and succeeds without a database.
 */
export async function pingDatabase(prisma: Pick<PrismaClient, '$queryRaw'>): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (err) {
    const { code, meta } = err as {
      code?: string;
      meta?: { driverAdapterError?: { cause?: { originalMessage?: string; kind?: string } } };
    };
    const cause = meta?.driverAdapterError?.cause;
    throw new Error(
      `Cannot reach Postgres: ${cause?.originalMessage ?? cause?.kind ?? code ?? String(err)}`,
      { cause: err },
    );
  }
}

/** Postgres SQLSTATEs we branch on. */
export const PG_CHECK_VIOLATION = '23514';
export const PG_UNIQUE_VIOLATION = '23505';
export const PG_FOREIGN_KEY_VIOLATION = '23503';
/** RAISE EXCEPTION from a plpgsql trigger without an explicit ERRCODE. */
export const PG_RAISE_EXCEPTION = 'P0001';

/**
 * Names of the invariants declared in the _lms_invariants migration.
 *
 * Code that catches a constraint violation looks for these, not for the wording
 * around them: Postgres messages are localised and reworded between versions, and
 * the quoted constraint name is the part that does not change.
 */
export const ONE_LIVE_JOB_INDEX = 'transcode_jobs_one_live_per_asset';
export const CERTIFICATE_ENROLLMENT_UNIQUE = 'certificates_enrollment_id_key';
export const CERTIFICATE_SERIAL_UNIQUE = 'certificates_serial_key';
export const ENROLLMENT_UNIQUE = 'enrollments_user_id_course_id_key';
export const READY_ASSET_COMPLETE = 'video_assets_ready_is_complete';
export const SECONDS_WATCHED_TRIGGER = 'seconds_watched';

/**
 * The Postgres error behind a Prisma one.
 *
 * Prisma reports its own code (`P2002` for a unique violation, `P2010` for raw SQL,
 * `P2039` for a trigger) and keeps the driver's error under `meta`. A guard keyed on the wrong one type-checks, compiles and never
 * fires, which for the certificate race means nine 500s out of ten requests.
 */
function pgError(err: unknown): { code?: string; message: string } {
  const e = err as {
    code?: string;
    message?: string;
    meta?: { driverAdapterError?: { cause?: { originalCode?: string; originalMessage?: string } } };
  } | null;
  const driver = e?.meta?.driverAdapterError?.cause;
  return {
    code: driver?.originalCode ?? e?.code,
    message: driver?.originalMessage ?? e?.message ?? '',
  };
}

function violates(err: unknown, sqlState: string, constraint = ''): boolean {
  const e = pgError(err);
  return e.code === sqlState && e.message.includes(constraint);
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  return violates(err, PG_UNIQUE_VIOLATION, constraint);
}

export function isCheckViolation(err: unknown, constraint?: string): boolean {
  return violates(err, PG_CHECK_VIOLATION, constraint);
}

/**
 * True when a second live transcode job was queued for an asset that already
 * has one. Callers treat it as "already queued" and return the existing job
 * rather than as an error, which is what makes re-uploading idempotent.
 */
export function isDuplicateLiveJob(err: unknown): boolean {
  return isUniqueViolation(err, ONE_LIVE_JOB_INDEX);
}

/**
 * True when a second certificate was requested for an enrollment that already
 * has one. This is the race the idempotency of `POST /certificates` rests on:
 * the loser catches this and reads back the winner's row.
 */
export function isDuplicateCertificate(err: unknown): boolean {
  return isUniqueViolation(err, CERTIFICATE_ENROLLMENT_UNIQUE);
}

/**
 * True when the lesson_progress trigger refused a row claiming more watched
 * seconds than the media has. Seeing this means the interval engine let
 * something through that it should have clamped, so it is logged loudly rather
 * than swallowed.
 */
export function isSecondsWatchedViolation(err: unknown): boolean {
  return (
    violates(err, PG_RAISE_EXCEPTION, SECONDS_WATCHED_TRIGGER) ||
    violates(err, PG_CHECK_VIOLATION, SECONDS_WATCHED_TRIGGER)
  );
}

let client: PrismaClient | undefined;

/**
 * Memoized singleton.
 *
 * Next.js hot-reload re-evaluates modules on every edit and the worker imports
 * this from several files; without the memo each one opens its own pool and a
 * few minutes of development exhausts Postgres's connection limit.
 */
export function getPrisma(): PrismaClient {
  if (!client) client = new PrismaClient(prismaOptions());
  return client;
}
