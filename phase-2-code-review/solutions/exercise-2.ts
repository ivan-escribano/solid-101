// ============================================================
//  TYPES & INTERFACES
// ============================================================

interface CartItem {
  id?: string;
  productId?: string;
  name?: string;
  price: number;
  quantity: number;
  category: string;
}

interface Coupon {
  code: string;
  type: "percentage" | "fixed" | "bogo";
  value: number;
  expiresAt: string;
  maxUses: number;
  currentUses: number;
  minPurchase: number;
  applicableCategories: string[];
}

interface DiscountResult {
  originalTotal: number;
  discount: number;
  finalTotal: number;
  appliedCoupon: string | null;
}

interface Pool {
  query(sql: string, params: any[]): Promise<{ rows: any[] }>;
}

interface Redis {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: string, ttl: number): Promise<void>;
  del(key: string): Promise<void>;
}

// ============================================================
//  INTERFACES — depend on these, never concrete classes
// ============================================================

interface CouponStore {
  findByCode(code: string): Promise<Coupon | null>;
  incrementUsage(code: string): Promise<void>;
}

interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: any, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

interface DiscountStrategy {
  calculate(items: CartItem[], coupon: Coupon): number;
}

interface UsageLogger {
  log(
    couponCode: string,
    discount: number,
    originalTotal: number,
  ): Promise<void>;
}

interface EventTracker {
  track(event: string, data: Record<string, any>): Promise<void>;
}

// ============================================================
//  IMPLEMENTATIONS
// ============================================================

class PgCouponStore implements CouponStore {
  constructor(private db: Pool) {}

  async findByCode(code: string): Promise<Coupon | null> {
    const result = await this.db.query(
      "SELECT * FROM coupons WHERE code = $1",
      [code],
    );
    return result.rows[0] ?? null;
  }

  async incrementUsage(code: string): Promise<void> {
    await this.db.query(
      "UPDATE coupons SET current_uses = current_uses + 1 WHERE code = $1",
      [code],
    );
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

  async del(key: string): Promise<void> {
    await this.redis.del(key);
  }
}

// Each strategy does ONE thing: calculate. No filtering, no DB calls.

class PercentageDiscount implements DiscountStrategy {
  calculate(items: CartItem[], coupon: Coupon): number {
    const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    return total * (coupon.value / 100);
  }
}

class FixedDiscount implements DiscountStrategy {
  calculate(items: CartItem[], coupon: Coupon): number {
    const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    return Math.min(coupon.value, total);
  }
}

class BogoDiscount implements DiscountStrategy {
  calculate(items: CartItem[], coupon: Coupon): number {
    // items already filtered by engine — no duplicate filtering
    const cheapest = [...items].sort((a, b) => a.price - b.price)[0];
    return cheapest && items.length >= 2 ? cheapest.price : 0;
  }
}

class DbUsageLogger implements UsageLogger {
  constructor(private db: Pool) {}

  async log(
    couponCode: string,
    discount: number,
    originalTotal: number,
  ): Promise<void> {
    await this.db.query(
      "INSERT INTO coupon_usage (coupon_code, discount_amount, original_total) VALUES ($1,$2,$3)",
      [couponCode, discount, originalTotal],
    );
  }
}

class HttpEventTracker implements EventTracker {
  async track(event: string, data: Record<string, any>): Promise<void> {
    await fetch("https://analytics.example.com/events", {
      method: "POST",
      body: JSON.stringify({ event, ...data }),
    });
  }
}

// ============================================================
//  VALIDATOR — single responsibility: check coupon constraints
// ============================================================

class CouponValidator {
  validate(coupon: Coupon, cartTotal: number): void {
    if (new Date() > new Date(coupon.expiresAt)) {
      throw new Error("Coupon has expired");
    }
    if (coupon.currentUses >= coupon.maxUses) {
      throw new Error("Coupon usage limit reached");
    }
    if (cartTotal < coupon.minPurchase) {
      throw new Error(`Minimum purchase of ${coupon.minPurchase} required`);
    }
  }
}

// ============================================================
//  SERVICE — depends ONLY on interfaces, no Pool, no Redis
// ============================================================

class DiscountService {
  constructor(
    private strategies: Map<string, DiscountStrategy>, // Map, not single strategy
    private store: CouponStore, // interface, not Pool
    private cache: CacheStore, // interface, not Redis
    private validator: CouponValidator,
    private usageLogger: UsageLogger, // interface
    private tracker: EventTracker, // interface
  ) {}

  async applyDiscount(
    items: CartItem[],
    couponCode?: string,
  ): Promise<DiscountResult> {
    const originalTotal = items.reduce(
      (sum, i) => sum + i.price * i.quantity,
      0,
    );
    let discount = 0;

    if (couponCode) {
      // 1. Fetch coupon (cache → store)
      let coupon = await this.cache.get<Coupon>(`coupon:${couponCode}`);
      if (!coupon) {
        coupon = await this.store.findByCode(couponCode);
        if (!coupon) throw new Error(`Coupon not found: ${couponCode}`);
        await this.cache.set(`coupon:${couponCode}`, coupon, 3600);
      }

      // 2. Validate constraints
      this.validator.validate(coupon, originalTotal);

      // 3. Filter applicable items (engine's job, not strategy's)
      const applicableItems =
        coupon.applicableCategories.length > 0
          ? items.filter((i) =>
              coupon!.applicableCategories.includes(i.category),
            )
          : items;

      // 4. Calculate discount — Map lookup, no switch
      const strategy = this.strategies.get(coupon.type);
      if (!strategy) throw new Error(`Unknown discount type: ${coupon.type}`);
      discount = strategy.calculate(applicableItems, coupon);

      // 5. Update usage
      await this.store.incrementUsage(couponCode);
      await this.cache.del(`coupon:${couponCode}`);

      // 6. Log & track
      await this.usageLogger.log(couponCode, discount, originalTotal);
      await this.tracker.track("coupon_applied", {
        coupon: couponCode,
        type: coupon.type,
        discount,
        originalTotal,
      });
    }

    return {
      originalTotal,
      discount: Math.round(discount * 100) / 100,
      finalTotal: Math.round((originalTotal - discount) * 100) / 100,
      appliedCoupon: couponCode || null,
    };
  }
}

// Reporting is SEPARATE (SRP ✅)
class CouponReportService {
  constructor(private store: CouponStore) {}
  // getReport(), getTopCoupons(), etc.
}

// ============================================================
//  USAGE — wire once, reuse forever
// ============================================================

// Mock implementations
class MockPool implements Pool {
  async query(sql: string, params: any[]): Promise<{ rows: any[] }> {
    // Mock database queries
    return { rows: [] };
  }
}

class MockRedis implements Redis {
  private store = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async set(
    key: string,
    value: string,
    mode: string,
    ttl: number,
  ): Promise<void> {
    this.store.set(key, value);
    // In real implementation, would set TTL
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}

const pgPool = new MockPool();
const redisClient = new MockRedis();

const strategies = new Map<string, DiscountStrategy>([
  ["percentage", new PercentageDiscount()],
  ["fixed", new FixedDiscount()],
  ["bogo", new BogoDiscount()],
  // Adding loyalty? One line:
  // ['loyalty', new LoyaltyDiscount()],
]);

const discountService = new DiscountService(
  strategies,
  new PgCouponStore(pgPool),
  new RedisCache(redisClient),
  new CouponValidator(),
  new DbUsageLogger(pgPool),
  new HttpEventTracker(),
);

export const result = await discountService.applyDiscount(
  [
    {
      productId: "p1",
      name: "Laptop",
      price: 999,
      quantity: 1,
      category: "electronics",
    },
    {
      productId: "p2",
      name: "Mouse",
      price: 25,
      quantity: 2,
      category: "electronics",
    },
  ],
  "SAVE20",
);

console.log(`  Original: €${result.originalTotal}`);
console.log(`  Discount: -€${result.discount}`);
console.log(`  Final:    €${result.finalTotal}`);
