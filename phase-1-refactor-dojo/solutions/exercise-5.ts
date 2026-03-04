// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface EventRow {
  event_type: string;
  count: number;
  last_seen: Date;
}

interface ActivityReport {
  userId: string;
  period: string;
  events: EventRow[];
  totalEvents: number;
  uniqueTypes: number;
  engagementScore: number;
  generatedAt: Date;
}

interface TopUser {
  user_id: string;
  event_count: number;
}

const mockEvents: Record<string, EventRow[]> = {
  "user-abc": [
    { event_type: "login", count: 15, last_seen: new Date() },
    { event_type: "page_view", count: 42, last_seen: new Date() },
    { event_type: "click", count: 8, last_seen: new Date() },
  ],
  "user-xyz": [
    { event_type: "login", count: 3, last_seen: new Date() },
    { event_type: "page_view", count: 7, last_seen: new Date() },
  ],
};

// Simulates a real PostgreSQL Pool
class Pool {
  constructor(private config: { connectionString: string }) {
    console.log(`  [pg] Connected to: ${config.connectionString}`);
  }

  async query(sql: string, params: any[]) {
    if (sql.includes("event_type")) {
      const events = mockEvents[params[0]] ?? [];
      console.log(
        `  [pg] Query: ${events.length} event types for ${params[0]}`,
      );
      return { rows: events };
    }

    if (sql.includes("user_id, COUNT")) {
      console.log(`  [pg] Query: top users`);
      return {
        rows: [
          { user_id: "user-abc", event_count: 65 },
          { user_id: "user-xyz", event_count: 10 },
        ],
      };
    }
    return { rows: [] };
  }
}

// Simulates a real Redis client
class Redis {
  private store: Record<string, string> = {};

  constructor(private url: string) {
    console.log(`  [redis] Connected to: ${url}`);
  }

  async get(key: string): Promise<string | null> {
    const val = this.store[key] ?? null;
    console.log(`  [redis] GET ${key} → ${val ? "HIT" : "MISS"}`);
    return val;
  }

  async set(key: string, value: string, _ex: string, _ttl: number) {
    this.store[key] = value;
    console.log(`  [redis] SET ${key} (TTL: ${_ttl}s)`);
  }
}

const process = {
  env: {
    DATABASE_URL: "postgresql://localhost:5432/analytics",
    REDIS_URL: "redis://localhost:6379",
  },
};

// ============================================================
//  EXERCISE — Refactor this class to follow DIP
//  The engagement score math should be testable with ZERO infrastructure
// ============================================================

// Interfaces — what the service NEEDS
interface ActivityStore {
  getEventsByUser(userId: string, period: string): Promise<EventRow[]>;
  getTopUsersByEvents(period: string, limit: number): Promise<TopUser[]>;
}

interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: any, ttlSeconds: number): Promise<void>;
}

// Service depends on INTERFACES
class AnalyticsService {
  constructor(
    private store: ActivityStore,
    private cache: CacheStore,
  ) {}

  async getUserActivity(
    userId: string,
    period: string,
  ): Promise<ActivityReport> {
    const cached = await this.cache.get<ActivityReport>(
      `activity:${userId}:${period}`,
    );
    if (cached) return cached;

    const events = await this.store.getEventsByUser(userId, period);

    const totalEvents = events.reduce((sum, e) => sum + e.count, 0);
    const uniqueTypes = events.length;
    const engagementScore = Math.min(100, totalEvents * 2 + uniqueTypes * 10);

    const report: ActivityReport = {
      userId,
      period,
      events,
      totalEvents,
      uniqueTypes,
      engagementScore,
      generatedAt: new Date(),
    };

    await this.cache.set(`activity:${userId}:${period}`, report, 300);
    return report;
  }

  async getTopUsers(period: string, limit: number): Promise<TopUser[]> {
    return this.store.getTopUsersByEvents(period, limit);
  }
}

// Production implementations — the CONCRETE classes live here
class PgActivityStore implements ActivityStore {
  constructor(private db: Pool) {}

  async getEventsByUser(userId: string, period: string): Promise<EventRow[]> {
    const result = await this.db.query(
      `SELECT event_type, COUNT(*) as count, MAX(created_at) as last_seen
       FROM user_events WHERE user_id = $1 AND created_at > NOW() - $2::interval
       GROUP BY event_type`,
      [userId, period],
    );
    return result.rows as any;
  }

  async getTopUsersByEvents(period: string, limit: number): Promise<TopUser[]> {
    const result = await this.db.query(
      `SELECT user_id, COUNT(*) as event_count FROM user_events
       WHERE created_at > NOW() - $1::interval
       GROUP BY user_id ORDER BY event_count DESC LIMIT $2`,
      [period, limit],
    );
    return result.rows as any;
  }
}

class RedisCache implements CacheStore {
  constructor(private redis: Redis) {}

  async get<T>(key: string): Promise<T | null> {
    const val = await this.redis.get(key);
    return val ? JSON.parse(val) : null;
  }

  async set(key: string, value: any, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  }
}

// Fake implementations — for tests, zero infrastructure
class FakeStore implements ActivityStore {
  async getEventsByUser(): Promise<EventRow[]> {
    return [
      { event_type: "login", count: 10, last_seen: new Date() },
      { event_type: "click", count: 5, last_seen: new Date() },
    ];
  }
  async getTopUsersByEvents(): Promise<TopUser[]> {
    return [];
  }
}

class FakeCache implements CacheStore {
  async get(): Promise<null> {
    return null;
  }
  async set(): Promise<void> {}
}

// ============================================================
//  PRODUCTION USAGE
// ============================================================

const analytics = new AnalyticsService(
  new PgActivityStore(new Pool({ connectionString: process.env.DATABASE_URL })),
  new RedisCache(new Redis(process.env.REDIS_URL)),
);

export const report = await analytics.getUserActivity("user-abc", "7 days");
console.log(`  Score: ${report.engagementScore}`);

// ============================================================
//  TEST USAGE — no PostgreSQL, no Redis, just math
// ============================================================

const testService = new AnalyticsService(new FakeStore(), new FakeCache());
const testReport = await testService.getUserActivity("user-test", "7 days");

// (10 + 5) * 2 + 2 * 10 = 30 + 20 = 50
console.log(testReport.engagementScore === 50 ? "✅ PASS" : "❌ FAIL");
