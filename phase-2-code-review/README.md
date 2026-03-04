# SOLID Code Review Simulator

Review PRs like a senior engineer. For each issue you find:
- Name the **SOLID principle** violated
- Explain **WHY** it's a problem
- Suggest a **fix**

Use this review template for each issue:

```
| # | Line(s) | Principle | Problem | Suggested Fix |
|---|---------|-----------|---------|---------------|
| 1 |         |           |         |               |
```

---

## PR #1: "Quick fix for user notifications"

### PR Description
> "Fixed the notification system — now supports email, SMS and push. Also added retry logic and logging. Ready for review!" — Junior Dev

### Context
The team asked for a simple notification service. The junior dev delivered it in a single PR. It works, tests pass, QA approved. But you're the senior doing the final code review before merge.

### The Code

```typescript
class NotificationManager {
  private retryAttempts = 3;

  async sendNotification(
    userId: string,
    message: string,
    type: string,
    priority: string,
  ): Promise<void> {
    // Get user preferences
    const user = await db.query('SELECT * FROM users WHERE id = $1', [userId]);

    // Retry logic
    for (let attempt = 1; attempt <= this.retryAttempts; attempt++) {
      try {
        switch (type) {
          case 'email':
            const transporter = require('nodemailer').createTransport({
              host: 'smtp.gmail.com',
              port: 587,
            });
            await transporter.sendMail({
              from: 'app@example.com',
              to: user.email,
              subject: priority === 'high' ? '🚨 ' + message : message,
              html: `<p>${message}</p>`,
            });
            break;

          case 'sms':
            const twilio = new Twilio(
              process.env.TWILIO_SID!,
              process.env.TWILIO_TOKEN!,
            );
            await twilio.messages.create({
              body: message,
              from: process.env.TWILIO_PHONE!,
              to: user.phone,
            });
            break;

          case 'push':
            await fetch('https://push-api.example.com/send', {
              method: 'POST',
              body: JSON.stringify({
                token: user.pushToken,
                title: 'Notification',
                body: message,
                priority,
              }),
            });
            break;

          default:
            throw new Error(`Unknown type: ${type}`);
        }

        // Log success
        await db.query(
          'INSERT INTO notification_logs (user_id, type, message, status, attempt) VALUES ($1,$2,$3,$4,$5)',
          [userId, type, message, 'sent', attempt],
        );

        // Track analytics
        await fetch('https://analytics.example.com/events', {
          method: 'POST',
          body: JSON.stringify({
            event: 'notification_sent',
            userId,
            type,
            priority,
            attempt,
          }),
        });

        return;
      } catch (error) {
        console.log(`Attempt ${attempt} failed for ${type}: ${error}`);
        if (attempt === this.retryAttempts) {
          await db.query(
            'INSERT INTO notification_logs (user_id, type, message, status, attempt) VALUES ($1,$2,$3,$4,$5)',
            [userId, type, message, 'failed', attempt],
          );
          throw error;
        }
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }

  async getUserNotificationHistory(userId: string): Promise<any[]> {
    const result = await db.query(
      'SELECT * FROM notification_logs WHERE user_id = $1 ORDER BY created_at DESC',
      [userId],
    );
    return result.rows;
  }

  async getNotificationStats(): Promise<{
    total: number;
    failed: number;
    successRate: number;
  }> {
    const total = await db.query('SELECT COUNT(*) FROM notification_logs');
    const failed = await db.query(
      "SELECT COUNT(*) FROM notification_logs WHERE status = 'failed'",
    );
    return {
      total: total.rows[0].count,
      failed: failed.rows[0].count,
      successRate:
        (total.rows[0].count - failed.rows[0].count) / total.rows[0].count,
    };
  }
}
```

### Your Review

Find **at least 5 SOLID violations**. Fill in the table. Then suggest how you'd restructure this.

---

## PR #2: "Add discount engine for checkout"

### PR Description
> "New discount system! Supports percentage, fixed amount, and buy-one-get-one. Also validates coupons and logs usage. All in one clean class." — Mid-level Dev

### Context
The checkout team needs a discount engine. The mid-level dev built it as a single service. It handles all discount types, coupon validation, and usage tracking. The PM is already asking about "loyalty points" and "referral discounts" for next sprint.

### The Code

```typescript
interface CartItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  category: string;
}

interface Coupon {
  code: string;
  type: 'percentage' | 'fixed' | 'bogo';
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

class DiscountEngine {
  private db = new Pool({ connectionString: process.env.DATABASE_URL });
  private redis = new Redis(process.env.REDIS_URL);

  async applyDiscount(
    items: CartItem[],
    couponCode?: string,
  ): Promise<DiscountResult> {
    const originalTotal = items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );
    let discount = 0;

    if (couponCode) {
      // Validate coupon
      const cached = await this.redis.get(`coupon:${couponCode}`);
      let coupon: Coupon;

      if (cached) {
        coupon = JSON.parse(cached);
      } else {
        const result = await this.db.query(
          'SELECT * FROM coupons WHERE code = $1',
          [couponCode],
        );
        if (!result.rows[0]) throw new Error('Invalid coupon code');
        coupon = result.rows[0];
        await this.redis.set(
          `coupon:${couponCode}`,
          JSON.stringify(coupon),
          'EX',
          3600,
        );
      }

      // Check expiry
      if (new Date() > new Date(coupon.expiresAt)) {
        throw new Error('Coupon has expired');
      }

      // Check usage limit
      if (coupon.currentUses >= coupon.maxUses) {
        throw new Error('Coupon usage limit reached');
      }

      // Check minimum purchase
      if (originalTotal < coupon.minPurchase) {
        throw new Error(
          `Minimum purchase of ${coupon.minPurchase} required`,
        );
      }

      // Filter applicable items
      const applicableItems = coupon.applicableCategories.length > 0
        ? items.filter((i) => coupon.applicableCategories.includes(i.category))
        : items;

      const applicableTotal = applicableItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      );

      // Calculate discount based on type
      switch (coupon.type) {
        case 'percentage':
          discount = applicableTotal * (coupon.value / 100);
          break;

        case 'fixed':
          discount = Math.min(coupon.value, applicableTotal);
          break;

        case 'bogo':
          const cheapest = applicableItems.sort((a, b) => a.price - b.price)[0];
          if (cheapest && applicableItems.length >= 2) {
            discount = cheapest.price;
          }
          break;

        // TODO: loyalty points
        // TODO: referral discount
        // TODO: tiered discount (spend $100 get 10%, $200 get 20%)
        default:
          throw new Error(`Unknown discount type: ${coupon.type}`);
      }

      // Update coupon usage
      await this.db.query(
        'UPDATE coupons SET current_uses = current_uses + 1 WHERE code = $1',
        [couponCode],
      );
      await this.redis.del(`coupon:${couponCode}`);

      // Log usage
      await this.db.query(
        'INSERT INTO coupon_usage (coupon_code, discount_amount, original_total) VALUES ($1,$2,$3)',
        [couponCode, discount, originalTotal],
      );

      // Send analytics
      await fetch('https://analytics.example.com/events', {
        method: 'POST',
        body: JSON.stringify({
          event: 'coupon_applied',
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

  async getCouponReport(): Promise<{
    totalUsage: number;
    totalDiscount: number;
    topCoupons: any[];
  }> {
    const usage = await this.db.query('SELECT COUNT(*) FROM coupon_usage');
    const totalDiscount = await this.db.query(
      'SELECT SUM(discount_amount) FROM coupon_usage',
    );
    const top = await this.db.query(
      'SELECT coupon_code, COUNT(*) as uses, SUM(discount_amount) as total FROM coupon_usage GROUP BY coupon_code ORDER BY uses DESC LIMIT 10',
    );
    return {
      totalUsage: usage.rows[0].count,
      totalDiscount: totalDiscount.rows[0].sum,
      topCoupons: top.rows,
    };
  }
}
```

### Your Review

Find **at least 5 SOLID violations**. Pay attention to what happens when the PM asks for "loyalty points" next sprint.

---

## PR #3: "Refactored user service — now with roles!"

### PR Description
> "Refactored the user service to support roles. Admin, Moderator, and Regular users each have different permissions. Also added audit logging." — Senior Dev

### Context
A senior dev refactored the user permission system. They used class inheritance to model the different roles. The PM wants to add "ContentCreator" and "PremiumUser" roles next month. The current dev says "just extend BaseUser, it's easy!"

### The Code

```typescript
interface AuditEntry {
  userId: string;
  action: string;
  resource: string;
  timestamp: Date;
  allowed: boolean;
}

class BaseUser {
  constructor(
    public id: string,
    public name: string,
    public email: string,
    public role: string,
  ) {}

  async canAccessDashboard(): Promise<boolean> {
    return true;
  }

  async canEditContent(contentId: string): Promise<boolean> {
    const content = await db.query(
      'SELECT * FROM content WHERE id = $1',
      [contentId],
    );
    return content.author_id === this.id;
  }

  async canDeleteContent(contentId: string): Promise<boolean> {
    return false;
  }

  async canManageUsers(): Promise<boolean> {
    return false;
  }

  async canViewAnalytics(): Promise<boolean> {
    return false;
  }

  async canModerateComments(): Promise<boolean> {
    return false;
  }

  async canAccessAPI(): Promise<boolean> {
    return true;
  }

  async canExportData(): Promise<boolean> {
    return false;
  }

  async performAction(action: string, resource: string): Promise<boolean> {
    let allowed = false;

    switch (action) {
      case 'access_dashboard':
        allowed = await this.canAccessDashboard();
        break;
      case 'edit_content':
        allowed = await this.canEditContent(resource);
        break;
      case 'delete_content':
        allowed = await this.canDeleteContent(resource);
        break;
      case 'manage_users':
        allowed = await this.canManageUsers();
        break;
      case 'view_analytics':
        allowed = await this.canViewAnalytics();
        break;
      case 'moderate_comments':
        allowed = await this.canModerateComments();
        break;
      case 'access_api':
        allowed = await this.canAccessAPI();
        break;
      case 'export_data':
        allowed = await this.canExportData();
        break;
      default:
        throw new Error(`Unknown action: ${action}`);
    }

    // Audit log
    const entry: AuditEntry = {
      userId: this.id,
      action,
      resource,
      timestamp: new Date(),
      allowed,
    };
    await db.query(
      'INSERT INTO audit_log (user_id, action, resource, timestamp, allowed) VALUES ($1,$2,$3,$4,$5)',
      [entry.userId, entry.action, entry.resource, entry.timestamp, entry.allowed],
    );

    // Analytics
    await fetch('https://analytics.example.com/events', {
      method: 'POST',
      body: JSON.stringify({
        event: 'permission_check',
        userId: this.id,
        action,
        resource,
        allowed,
      }),
    });

    return allowed;
  }
}

class AdminUser extends BaseUser {
  constructor(id: string, name: string, email: string) {
    super(id, name, email, 'admin');
  }

  async canDeleteContent(contentId: string): Promise<boolean> {
    return true;
  }

  async canManageUsers(): Promise<boolean> {
    return true;
  }

  async canViewAnalytics(): Promise<boolean> {
    return true;
  }

  async canModerateComments(): Promise<boolean> {
    return true;
  }

  async canExportData(): Promise<boolean> {
    return true;
  }
}

class ModeratorUser extends BaseUser {
  constructor(id: string, name: string, email: string) {
    super(id, name, email, 'moderator');
  }

  async canDeleteContent(contentId: string): Promise<boolean> {
    const content = await db.query(
      'SELECT * FROM content WHERE id = $1',
      [contentId],
    );
    return content.flagged === true;
  }

  async canModerateComments(): Promise<boolean> {
    return true;
  }

  async canViewAnalytics(): Promise<boolean> {
    return true; // only moderation analytics, but returns true for ALL analytics
  }
}

class RegularUser extends BaseUser {
  constructor(id: string, name: string, email: string) {
    super(id, name, email, 'regular');
  }
}

// Usage
function createUser(
  id: string,
  name: string,
  email: string,
  role: string,
): BaseUser {
  switch (role) {
    case 'admin':
      return new AdminUser(id, name, email);
    case 'moderator':
      return new ModeratorUser(id, name, email);
    case 'regular':
      return new RegularUser(id, name, email);
    // TODO: content_creator
    // TODO: premium_user
    default:
      throw new Error(`Unknown role: ${role}`);
  }
}

const user = createUser('u-1', 'Alice', 'alice@example.com', 'admin');
await user.performAction('delete_content', 'content-123');
await user.performAction('manage_users', '');
```

### Your Review

Find **at least 5 SOLID violations**. Think about what happens when "ContentCreator" and "PremiumUser" are added. Is inheritance the right model here?

---
---
---

# SOLUTIONS

---

## PR #1 Solution: "Quick fix for user notifications"

### Violations Found

| # | Principle | Problem | Suggested Fix |
|---|-----------|---------|---------------|
| 1 | **SRP** | `sendNotification` handles sending, retry logic, logging, and analytics — 4 responsibilities in one method | Extract into: `NotificationChannel` (send), `RetryExecutor` (retry), `NotificationLogger` (log), `EventTracker` (analytics) |
| 2 | **OCP** | `switch(type)` forces editing this class for every new channel (push, WhatsApp, Telegram...) | Strategy pattern: `NotificationChannel` interface with `send()`, one class per channel, `Map<string, NotificationChannel>` |
| 3 | **DIP** | Creates `nodemailer.createTransport()` and `new Twilio()` INSIDE the method — hardcoded concrete dependencies | Inject dependencies via constructor through interfaces. `new Twilio()` inside = can't mock, can't test, can't swap |
| 4 | **SRP** | `getUserNotificationHistory()` and `getNotificationStats()` are reporting methods living in a sending service | Move to `NotificationReportService` — different responsibility, different change reason |
| 5 | **DIP** | Direct `db.query()` calls — tightly coupled to database implementation | Extract `NotificationLogRepository` interface. Service depends on interface, not on raw SQL |
| 6 | **ISP** | Priority formatting logic is embedded in the email case — mixing channel-specific formatting with delivery | Each channel handles its own formatting internally. Priority is data passed in, not logic baked into a switch case |

### Refactored Structure

```
NotificationChannel (interface)     → send(user, message, priority)
├── EmailChannel (implements)       → uses nodemailer
├── SmsChannel (implements)         → uses Twilio
├── PushChannel (implements)        → uses push API
└── WhatsAppChannel (implements)    → add without touching anything

RetryExecutor                       → retry(fn, maxAttempts)
NotificationLogger (interface)      → logSuccess(), logFailure()
EventTracker (interface)            → track(event, data)

NotificationService                 → constructor(channels, retry, logger, tracker)
  notify(userId, message, channel, priority)

NotificationReportService           → getHistory(), getStats()
```

---

## PR #2 Solution: "Add discount engine for checkout"

### Violations Found

| # | Principle | Problem | Suggested Fix |
|---|-----------|---------|---------------|
| 1 | **OCP** | `switch(coupon.type)` must be modified for every new discount type (loyalty, referral, tiered). The TODOs in the code prove it. | Strategy pattern: `DiscountStrategy` interface with `calculate(items, coupon)`, one class per type |
| 2 | **SRP** | `applyDiscount()` does 6 things: validate coupon, check constraints, calculate discount, update usage, log, track analytics | Split into: `CouponValidator`, `DiscountCalculator`, `CouponRepository`, `UsageLogger`, `EventTracker` |
| 3 | **DIP** | `new Pool()` and `new Redis()` created inside class — hardcoded to PostgreSQL and Redis | Inject `CouponStore` and `CacheStore` interfaces via constructor (same lesson as Dojo Round 5) |
| 4 | **SRP** | `getCouponReport()` is a reporting method in a discount calculation service | Move to `CouponReportService` — different responsibility |
| 5 | **DIP** | Direct `fetch()` to analytics API — hardcoded external dependency | Inject `EventTracker` interface. Tomorrow it could be Segment, Mixpanel, or a queue |
| 6 | **ISP** | The `Coupon` interface has fields that not all discount types use (`applicableCategories` is irrelevant for fixed discounts, `value` means different things for percentage vs BOGO) | Split coupon config by type, or use discriminated unions so each type only has relevant fields |

### Refactored Structure

```
DiscountStrategy (interface)         → calculate(items, value): number
├── PercentageDiscount (implements)
├── FixedDiscount (implements)
├── BogoDiscount (implements)
└── LoyaltyDiscount (implements)     → add without touching anything

CouponValidator                      → validate(coupon, cart): throws if invalid
CouponStore (interface)              → find(code), incrementUsage(code)
CacheStore (interface)               → get(key), set(key, value, ttl)
UsageLogger (interface)              → log(couponCode, discount, total)
EventTracker (interface)             → track(event, data)

DiscountService                      → constructor(strategies, validator, store, cache, logger, tracker)
  applyDiscount(items, couponCode?)

CouponReportService                  → getTotalUsage(), getTopCoupons()
```

---

## PR #3 Solution: "Refactored user service — now with roles!"

### Violations Found

| # | Principle | Problem | Suggested Fix |
|---|-----------|---------|---------------|
| 1 | **OCP** | `createUser()` factory has a `switch(role)` — every new role means modifying this function. `performAction()` also has a switch that grows with every new permission | Replace with permission map or policy objects. New role = new config, not new code |
| 2 | **ISP** | `BaseUser` has 8 permission methods. `RegularUser` uses 3 of them (dashboard, editOwn, api). Every new permission added to BaseUser forces ALL subclasses to consider it | Don't define permissions as individual methods. Use a `Set<Permission>` or `Policy` object. Each role only declares what it CAN do |
| 3 | **LSP** | `ModeratorUser.canViewAnalytics()` returns `true` but the comment says "only moderation analytics" — it LIES. Code that calls `canViewAnalytics()` thinks it means ALL analytics | Either split into `canViewModerationAnalytics()` and `canViewFullAnalytics()`, or use granular permission strings like `'analytics:moderation'` vs `'analytics:full'` |
| 4 | **SRP** | `performAction()` mixes permission checking, audit logging, and analytics tracking in one method | Extract `AuditLogger` and `EventTracker`. `performAction` should only check permission and delegate the rest |
| 5 | **DIP** | Direct `db.query()` inside `canEditContent()` and `canDeleteContent()` — permission logic is coupled to database | Inject a `ContentRepository` interface. Permission logic should receive data, not fetch it |
| 6 | **OCP** | Inheritance hierarchy (AdminUser, ModeratorUser, RegularUser) is rigid. ContentCreator needs "edit + moderate but not delete" — which class does it extend? None fit cleanly | Composition over inheritance. Use a `Role` with a `Set<Permission>` instead of class hierarchy. Roles are DATA, not types |

### Refactored Structure

```
Permission = string enum
  'dashboard:access' | 'content:edit_own' | 'content:edit_all' |
  'content:delete_own' | 'content:delete_flagged' | 'content:delete_all' |
  'users:manage' | 'analytics:view' | 'analytics:moderation' |
  'comments:moderate' | 'api:access' | 'data:export'

Role (interface)                     → name, permissions: Set<Permission>

// Roles are DATA, not classes
const ADMIN: Role       = { name: 'admin', permissions: new Set([...all]) };
const MODERATOR: Role   = { name: 'moderator', permissions: new Set([...]) };
const REGULAR: Role     = { name: 'regular', permissions: new Set([...]) };
const CREATOR: Role     = { name: 'creator', permissions: new Set([...]) };
// New role = new object. Zero code changes.

PermissionChecker (interface)        → check(user, permission, resource?): boolean
AuditLogger (interface)              → log(entry: AuditEntry)
EventTracker (interface)             → track(event, data)

AuthorizationService                 → constructor(checker, logger, tracker)
  authorize(user, action, resource?)

// No inheritance. No switch. No lies.
// Adding "PremiumUser" = one new Role object.
```

### Why Composition Beats Inheritance Here

```
Inheritance problem:
  BaseUser → AdminUser → ???
  BaseUser → ModeratorUser → ???
  What if ContentCreator needs moderate + analytics but NOT delete?
  No existing class fits. Diamond inheritance or copy-paste.

Composition solution:
  Every role is just a bag of permissions.
  ContentCreator = { moderate, analytics, edit_own }
  Mix and match. No class hierarchy needed.
```
