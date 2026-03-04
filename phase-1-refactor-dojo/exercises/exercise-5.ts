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

class Pool {
  constructor(private config: { connectionString: string }) {
    console.log(`  [pg] Connected to: ${config.connectionString}`);
  }

  async query(sql: string, params: any[]) {
    if (sql.includes("event_type")) {
      const events = mockEvents[params[0]] ?? [];
      console.log(`  [pg] Query: ${events.length} event types for ${params[0]}`);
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

class Redis {
  private store: Record<string, string> = {};
  constructor(private url: string) {
    console.log(`  [redis] Connected to: ${url}`);
  }
  async get(key: string): Promise<string | null> {
    const val = this.store[key] ?? null;
    console.log(`  [redis] GET ${key} -> ${val ? "HIT" : "MISS"}`);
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
//  ROUND 5: DIP — The Concrete Trap
//  AnalyticsService creates its own Pool and Redis inside.
//  You can't test the engagement score math without spinning
//  up real PostgreSQL and Redis. Refactor with interfaces
//  and constructor injection.
// ============================================================

class AnalyticsService {
  private db = new Pool({ connectionString: process.env.DATABASE_URL });
  private cache = new Redis(process.env.REDIS_URL);

  async getUserActivity(userId: string, period: string): Promise<ActivityReport> {
    // Check cache first
    const cached = await this.cache.get(`activity:${userId}:${period}`);
    if (cached) return JSON.parse(cached);

    // Query database
    const result = await this.db.query(
      `SELECT event_type, COUNT(*) as count, MAX(created_at) as last_seen
       FROM user_events WHERE user_id = $1 AND created_at > NOW() - $2::interval
       GROUP BY event_type`,
      [userId, period],
    );

    // Business logic: calculate engagement score
    const events = result.rows;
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

    // Cache for 5 minutes
    await this.cache.set(`activity:${userId}:${period}`, JSON.stringify(report), "EX", 300);

    return report;
  }

  async getTopUsers(period: string, limit: number): Promise<TopUser[]> {
    const result = await this.db.query(
      `SELECT user_id, COUNT(*) as event_count FROM user_events
       WHERE created_at > NOW() - $1::interval
       GROUP BY user_id ORDER BY event_count DESC LIMIT $2`,
      [period, limit],
    );
    return result.rows as any;
  }
}

// ============================================================
//  USAGE
// ============================================================

const analytics = new AnalyticsService();

const report = await analytics.getUserActivity("user-abc", "7 days");
console.log(`  Score: ${report.engagementScore}`);
console.log(`  Events: ${report.totalEvents} total, ${report.uniqueTypes} types`);

const topUsers = await analytics.getTopUsers("30 days", 5);
console.log(`  Top users:`, topUsers);

// In tests... you MUST have a running PostgreSQL and Redis
// to test engagement score logic. That's the problem.
