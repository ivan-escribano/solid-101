// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface CartItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  category: string;
}

interface Coupon {
  code: string;
  type: "percentage" | "fixed" | "bogo";
  value: number;
  minPurchase: number;
  maxUses: number;
  currentUses: number;
  expiresAt: Date;
  applicableCategories: string[];
}

interface DiscountResult {
  originalTotal: number;
  discount: number;
  finalTotal: number;
  appliedCoupon: string | null;
}

const mockCoupons: Record<string, Coupon> = {
  SAVE20: {
    code: "SAVE20",
    type: "percentage",
    value: 20,
    minPurchase: 50,
    maxUses: 100,
    currentUses: 42,
    expiresAt: new Date("2027-12-31"),
    applicableCategories: [],
  },
  FLAT10: {
    code: "FLAT10",
    type: "fixed",
    value: 10,
    minPurchase: 30,
    maxUses: 500,
    currentUses: 123,
    expiresAt: new Date("2027-06-30"),
    applicableCategories: ["electronics"],
  },
  BOGO: {
    code: "BOGO",
    type: "bogo",
    value: 0,
    minPurchase: 0,
    maxUses: 50,
    currentUses: 10,
    expiresAt: new Date("2027-03-31"),
    applicableCategories: ["clothing"],
  },
};

class Pool {
  constructor(private config: { connectionString: string }) {}
  async query(sql: string, params: any[]): Promise<{ rows: any[] }> {
    if (sql.includes("SELECT * FROM coupons")) {
      const coupon = mockCoupons[params[0]];
      return { rows: coupon ? [coupon] : [] };
    }
    if (sql.includes("UPDATE coupons")) {
      console.log(`  [db] Coupon ${params[0]} usage incremented`);
      return { rows: [] };
    }
    if (sql.includes("INSERT INTO coupon_usage")) {
      console.log(`  [db] Usage logged: ${params[0]} → -€${params[1]}`);
      return { rows: [] };
    }
    if (sql.includes("SELECT COUNT")) return { rows: [{ count: 200 }] };
    if (sql.includes("SELECT SUM")) return { rows: [{ sum: 1500 }] };
    if (sql.includes("SELECT coupon_code")) return { rows: [{ coupon_code: "SAVE20", uses: 42, total: 800 }] };
    return { rows: [] };
  }
}

class Redis {
  private store = new Map<string, string>();
  constructor(private url: string) {}
  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async set(key: string, value: string, _mode: string, _ttl: number): Promise<void> {
    this.store.set(key, value);
  }
  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}

const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(`  [analytics] ${body.event}: ${body.coupon ?? "n/a"} → -€${body.discount ?? 0}`);
  return { ok: true };
};

const process = { env: { DATABASE_URL: "postgresql://localhost/shop", REDIS_URL: "redis://localhost" } };

// ============================================================
//  PR #2 — "Add discount engine for checkout"
//  Review this code. Find at least 5 SOLID violations.
// ============================================================

class DiscountEngine {
  private db = new Pool({ connectionString: process.env.DATABASE_URL });
  private redis = new Redis(process.env.REDIS_URL);

  async applyDiscount(items: CartItem[], couponCode?: string): Promise<DiscountResult> {
    const originalTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    let discount = 0;

    if (couponCode) {
      // Validate coupon
      const cached = await this.redis.get(`coupon:${couponCode}`);
      let coupon: Coupon;

      if (cached) {
        coupon = JSON.parse(cached);
      } else {
        const result = await this.db.query("SELECT * FROM coupons WHERE code = $1", [couponCode]);
        if (!result.rows[0]) throw new Error("Invalid coupon code");
        coupon = result.rows[0];
        await this.redis.set(`coupon:${couponCode}`, JSON.stringify(coupon), "EX", 3600);
      }

      // Check expiry
      if (new Date() > new Date(coupon.expiresAt)) {
        throw new Error("Coupon has expired");
      }

      // Check usage limit
      if (coupon.currentUses >= coupon.maxUses) {
        throw new Error("Coupon usage limit reached");
      }

      // Check minimum purchase
      if (originalTotal < coupon.minPurchase) {
        throw new Error(`Minimum purchase of ${coupon.minPurchase} required`);
      }

      // Filter applicable items
      const applicableItems =
        coupon.applicableCategories.length > 0
          ? items.filter((i) => coupon.applicableCategories.includes(i.category))
          : items;

      const applicableTotal = applicableItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      );

      // Calculate discount based on type
      switch (coupon.type) {
        case "percentage":
          discount = applicableTotal * (coupon.value / 100);
          break;

        case "fixed":
          discount = Math.min(coupon.value, applicableTotal);
          break;

        case "bogo":
          const cheapest = applicableItems.sort((a, b) => a.price - b.price)[0];
          if (cheapest && applicableItems.length >= 2) {
            discount = cheapest.price;
          }
          break;

        // TODO: loyalty points
        // TODO: referral discount
        // TODO: tiered discount
        default:
          throw new Error(`Unknown discount type: ${coupon.type}`);
      }

      // Update coupon usage
      await this.db.query(
        "UPDATE coupons SET current_uses = current_uses + 1 WHERE code = $1",
        [couponCode],
      );
      await this.redis.del(`coupon:${couponCode}`);

      // Log usage
      await this.db.query(
        "INSERT INTO coupon_usage (coupon_code, discount_amount, original_total) VALUES ($1,$2,$3)",
        [couponCode, discount, originalTotal],
      );

      // Send analytics
      await fetch("https://analytics.example.com/events", {
        method: "POST",
        body: JSON.stringify({
          event: "coupon_applied",
          coupon: couponCode,
          type: coupon.type,
          discount,
          originalTotal,
        }),
      });
    }

    return {
      originalTotal,
      discount: Math.round(discount * 100) / 100,
      finalTotal: Math.round((originalTotal - discount) * 100) / 100,
      appliedCoupon: couponCode || null,
    };
  }

  async getCouponReport(): Promise<{ totalUsage: number; totalDiscount: number; topCoupons: any[] }> {
    const usage = await this.db.query("SELECT COUNT(*) FROM coupon_usage", []);
    const totalDiscount = await this.db.query("SELECT SUM(discount_amount) FROM coupon_usage", []);
    const top = await this.db.query(
      "SELECT coupon_code, COUNT(*) as uses, SUM(discount_amount) as total FROM coupon_usage GROUP BY coupon_code ORDER BY uses DESC LIMIT 10",
      [],
    );
    return {
      totalUsage: usage.rows[0].count,
      totalDiscount: totalDiscount.rows[0].sum,
      topCoupons: top.rows,
    };
  }
}

// ============================================================
//  USAGE
// ============================================================

const engine = new DiscountEngine();

const result1 = await engine.applyDiscount(
  [
    { productId: "p1", name: "Laptop", price: 999, quantity: 1, category: "electronics" },
    { productId: "p2", name: "Mouse", price: 25, quantity: 2, category: "electronics" },
  ],
  "SAVE20",
);

console.log(`  Original: €${result1.originalTotal}`);
console.log(`  Discount: -€${result1.discount}`);
console.log(`  Final:    €${result1.finalTotal}`);

const result2 = await engine.applyDiscount(
  [{ productId: "p3", name: "T-Shirt", price: 30, quantity: 1, category: "clothing" }],
);

console.log(`  No coupon: €${result2.finalTotal}`);

const report = await engine.getCouponReport();
console.log(`  Report: ${report.totalUsage} uses, €${report.totalDiscount} total discount`);
