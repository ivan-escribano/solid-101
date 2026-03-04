# SOLID Refactor Dojo — 6 Rounds

Practice detecting and fixing SOLID violations in TypeScript.
**Format:** Read the code → detect the violation → propose your refactor → check the solution.

## Structure

```
phase-1-refactor-dojo/
├── exercises/           ← Bad code to refactor (the problem)
│   ├── exercise-1.ts    Round 1: SRP — The God Method
│   ├── exercise-2.ts    Round 2: OCP — The Growing Switch
│   ├── exercise-3.ts    Round 3: LSP — The Sneaky Override
│   ├── exercise-4.ts    Round 4: ISP — The Swiss Army Interface
│   ├── exercise-5.ts    Round 5: DIP — The Concrete Trap
│   └── exercise-6.ts    Round 6: MIX — The Real-World Mess
├── solutions/           ← Refactored solutions (all 6 rounds)
│   ├── exercise-1.ts
│   ├── exercise-2.ts
│   ├── exercise-3.ts
│   ├── exercise-4.ts
│   ├── exercise-5.ts
│   └── exercise-6.ts
└── round-1-correction.md  ← Detailed correction for round 1
```

## How to Run

```bash
npx tsx phase-1-refactor-dojo/exercises/exercise-1.ts
npx tsx phase-1-refactor-dojo/solutions/exercise-1.ts
```

---

# ROUND 1: SRP — The God Method

## Context

You work on the backend of an e-commerce platform. A junior dev shipped the "place order" feature solo. It works, tests pass, PM is happy. But you open the PR and see one file, one 60-line method doing everything. Your job as senior: review this before it hits `main`.

## The Problem

Every time someone needs to change something (payment provider, email format, tax logic, analytics...) they'll open this file, understand the ENTIRE flow, and pray they don't break anything.

## The Code

```typescript
class OrderManager {
  private orders: Order[] = [];

  async placeOrder(userId: string, items: CartItem[]): Promise<Order> {
    // 1. Validate stock
    for (const item of items) {
      const product = await db.query(`SELECT stock FROM products WHERE id = $1`, [item.productId]);
      if (product.stock < item.quantity) throw new Error(`Product ${item.productId} out of stock`);
    }

    // 2. Calculate totals
    let subtotal = 0;
    for (const item of items) {
      const product = await db.query(`SELECT price FROM products WHERE id = $1`, [item.productId]);
      subtotal += product.price * item.quantity;
    }
    const tax = subtotal * 0.21;
    const total = subtotal + tax;

    // 3. Charge payment
    const stripe = new Stripe(process.env.STRIPE_KEY!);
    const user = await db.query(`SELECT stripe_customer_id FROM users WHERE id = $1`, [userId]);
    await stripe.charges.create({
      amount: Math.round(total * 100), currency: 'eur', customer: user.stripe_customer_id,
    });

    // 4. Save order
    const order: Order = { id: crypto.randomUUID(), userId, items, total, status: 'confirmed' };
    await db.query(
      `INSERT INTO orders (id, user_id, items, total, status) VALUES ($1,$2,$3,$4,$5)`,
      [order.id, order.userId, JSON.stringify(order.items), order.total, order.status]
    );
    this.orders.push(order);

    // 5. Send confirmation email
    const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587 });
    const userEmail = await db.query(`SELECT email FROM users WHERE id = $1`, [userId]);
    await transporter.sendMail({
      from: 'shop@example.com', to: userEmail.email, subject: 'Order Confirmed!',
      html: `<h1>Thanks!</h1><p>Order #${order.id} for €${total} confirmed.</p>`,
    });

    // 6. Update analytics
    await fetch('https://analytics.example.com/api/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'order_placed', userId, total, items: items.length }),
    });

    return order;
  }
}
```

## Your Mission

1. **How many responsibilities can you spot?** Name them like backlog tickets
2. **How would you split it?** Give me class/service names and what each one does
3. **Bonus:** If the PM says "we're switching from Stripe to PayPal", how many files do you touch with the current code vs your refactor?

---

# ROUND 2: OCP — The Growing Switch

## Context

You're building a notification service for a SaaS platform. It started with email only. Then Slack was added. Then SMS. Now the PM wants push notifications and WhatsApp. Every time a new channel is added, the same file gets modified and the test suite breaks.

## The Problem

The `notify` method is a magnet for changes. Every new channel = open this file, add another `case`, retest everything. Last time someone added SMS they accidentally broke the Slack formatting.

## The Code

```typescript
class NotificationService {
  async notify(userId: string, message: string, channel: string): Promise<void> {
    const user = await db.query(`SELECT * FROM users WHERE id = $1`, [userId]);

    switch (channel) {
      case 'email':
        const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587 });
        await transporter.sendMail({
          from: 'noreply@app.com', to: user.email,
          subject: 'Notification', html: `<p>${message}</p>`,
        });
        break;

      case 'slack':
        await fetch(user.slackWebhookUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: message }),
        });
        break;

      case 'sms':
        const twilio = new Twilio(process.env.TWILIO_SID!, process.env.TWILIO_TOKEN!);
        await twilio.messages.create({
          body: message, from: process.env.TWILIO_PHONE!, to: user.phone,
        });
        break;

      // TODO: push notifications
      // TODO: whatsapp
      default:
        throw new Error(`Unknown channel: ${channel}`);
    }

    await db.query(
      `INSERT INTO notification_logs (user_id, channel, message) VALUES ($1,$2,$3)`,
      [userId, channel, message]
    );
  }
}
```

## Your Mission

1. **Which SOLID principle is violated and why?**
2. **Refactor it** so adding WhatsApp or Push requires ZERO changes to existing code
3. **Bonus:** What happens to the logging at the bottom? Where does it belong?

---

# ROUND 3: LSP — The Sneaky Override

## Context

You're building a file storage service. Started with local disk, then S3 was added. Now someone added `ReadOnlyArchive` for compliance — old records that legally cannot be modified or deleted. It "extends" the base storage class.

## The Problem

QA reports the archive cleanup job crashes in production with `"Operation not permitted"`. The dev who wrote `ReadOnlyArchive` says "it's by design — archives can't be deleted." But the cleanup job doesn't know that.

## The Code

```typescript
class FileStorage {
  async upload(path: string, content: Buffer): Promise<string> {
    await fs.writeFile(`/storage/${path}`, content);
    return `/storage/${path}`;
  }
  async download(path: string): Promise<Buffer> {
    return fs.readFile(`/storage/${path}`);
  }
  async delete(path: string): Promise<void> {
    await fs.unlink(`/storage/${path}`);
  }
  async list(prefix: string): Promise<string[]> {
    const files = await fs.readdir('/storage');
    return files.filter(f => f.startsWith(prefix));
  }
}

class S3Storage extends FileStorage {
  async upload(path: string, content: Buffer) {
    await s3.putObject({ Bucket: 'my-bucket', Key: path, Body: content }).promise();
    return `s3://my-bucket/${path}`;
  }
  async download(path: string) {
    const obj = await s3.getObject({ Bucket: 'my-bucket', Key: path }).promise();
    return obj.Body as Buffer;
  }
  async delete(path: string) {
    await s3.deleteObject({ Bucket: 'my-bucket', Key: path }).promise();
  }
  async list(prefix: string) {
    const res = await s3.listObjectsV2({ Bucket: 'my-bucket', Prefix: prefix }).promise();
    return res.Contents?.map(o => o.Key!) ?? [];
  }
}

class ReadOnlyArchive extends FileStorage {
  async upload(path: string, content: Buffer): Promise<string> {
    throw new Error('Operation not permitted: archive is read-only');
  }
  async delete(path: string): Promise<void> {
    throw new Error('Operation not permitted: archive is read-only');
  }
  // download and list inherited — work fine
}

// Works with any FileStorage... or does it?
async function cleanupOldFiles(storage: FileStorage, olderThan: Date) {
  const files = await storage.list('');
  for (const file of files) {
    await storage.delete(file); // BOOM with ReadOnlyArchive
  }
}
```

## Your Mission

1. **Explain the LSP violation** — why is `ReadOnlyArchive extends FileStorage` a problem?
2. **Refactor it** so `cleanupOldFiles` can never receive something that doesn't support deletion
3. **Bonus:** The dev argues "but an archive IS a type of storage!" — how do you respond?

---

# ROUND 4: ISP — The Swiss Army Interface

## Context

You're building a CMS (Content Management System). The team defined a single `ContentManager` interface for all content types. Worked for Articles. Then Videos were added. Now Podcasts are coming and it's getting painful.

## The Problem

Every new content type implements methods it doesn't need. Podcast has `renderHTML` returning empty string. Video has `getWordCount` returning 0. Dead code is spreading.

## The Code

```typescript
interface ContentManager {
  create(data: any): Promise<Content>;
  publish(id: string): Promise<void>;
  archive(id: string): Promise<void>;
  // Text
  getWordCount(id: string): Promise<number>;
  spellCheck(id: string): Promise<SpellResult[]>;
  renderHTML(id: string): Promise<string>;
  // Media
  transcode(id: string, format: string): Promise<string>;
  getThumbnail(id: string): Promise<string>;
  getDuration(id: string): Promise<number>;
  // SEO
  generateMetaTags(id: string): Promise<MetaTags>;
  validateSEO(id: string): Promise<SEOReport>;
}

class ArticleManager implements ContentManager {
  async create(data: any) { /* works */ }
  async publish(id: string) { /* works */ }
  async archive(id: string) { /* works */ }
  async getWordCount(id: string) { /* works */ }
  async spellCheck(id: string) { /* works */ }
  async renderHTML(id: string) { /* works */ }
  async generateMetaTags(id: string) { /* works */ }
  async validateSEO(id: string) { /* works */ }
  async transcode(id: string, fmt: string) { return ''; }  // dead
  async getThumbnail(id: string) { return ''; }             // dead
  async getDuration(id: string) { return 0; }               // dead
}

class VideoManager implements ContentManager {
  async create(data: any) { /* works */ }
  async publish(id: string) { /* works */ }
  async archive(id: string) { /* works */ }
  async transcode(id: string, fmt: string) { /* works */ }
  async getThumbnail(id: string) { /* works */ }
  async getDuration(id: string) { /* works */ }
  async generateMetaTags(id: string) { /* works */ }
  async validateSEO(id: string) { /* works */ }
  async getWordCount(id: string) { return 0; }   // dead
  async spellCheck(id: string) { return []; }     // dead
  async renderHTML(id: string) { return ''; }     // dead
}

// Now imagine PodcastManager... implements ALL 11 methods, uses ~5
```

## Your Mission

1. **How would you split this interface?** Name each smaller interface and its methods
2. **Show which interfaces** ArticleManager, VideoManager, and PodcastManager would implement
3. **Bonus:** A teammate says "but one big interface is simpler!" — what's your argument?

---

# ROUND 5: DIP — The Concrete Trap

## Context

You're building a user analytics dashboard. The service pulls user activity data, processes it, and caches results. It works fine... until the team needs to write unit tests and realizes every test hits a real database and a real Redis instance.

## The Problem

The `AnalyticsService` directly instantiates its dependencies. You can't test the business logic without spinning up PostgreSQL and Redis. CI takes 8 minutes. Devs skip running tests locally.

## The Code

```typescript
import { Pool } from 'pg';
import Redis from 'ioredis';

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
       GROUP BY event_type`, [userId, period]
    );

    // Business logic: calculate engagement score
    const events = result.rows;
    const totalEvents = events.reduce((sum, e) => sum + parseInt(e.count), 0);
    const uniqueTypes = events.length;
    const engagementScore = Math.min(100, (totalEvents * 2) + (uniqueTypes * 10));

    const report: ActivityReport = {
      userId, period, events, totalEvents, uniqueTypes, engagementScore,
      generatedAt: new Date(),
    };

    // Cache for 5 minutes
    await this.cache.set(`activity:${userId}:${period}`, JSON.stringify(report), 'EX', 300);

    return report;
  }

  async getTopUsers(period: string, limit: number): Promise<TopUser[]> {
    const result = await this.db.query(
      `SELECT user_id, COUNT(*) as event_count FROM user_events
       WHERE created_at > NOW() - $1::interval
       GROUP BY user_id ORDER BY event_count DESC LIMIT $2`, [period, limit]
    );
    return result.rows;
  }
}

// In tests...
// You MUST have a running PostgreSQL and Redis to test engagement score logic
```

## Your Mission

1. **Identify the DIP violation** — what are the concrete dependencies and why is this painful?
2. **Refactor it** with interfaces and constructor injection so the engagement score logic is testable with zero infrastructure
3. **Bonus:** Write a 5-line fake implementation for tests that proves your refactor works

---

# ROUND 6: MIX — The Real-World Mess

## Context

You're joining a fintech startup mid-project. The payments module was built by a contractor who left. It "works" but everyone's afraid to touch it. Your first task: figure out what's wrong and propose a refactor plan.

## The Problem

This is what real legacy code looks like. Multiple SOLID violations stacked together. Your job is to detect ALL of them and prioritize the refactor.

## The Code

```typescript
interface PaymentProcessor {
  charge(amount: number, currency: string, source: string): Promise<PaymentResult>;
  refund(paymentId: string, amount: number): Promise<RefundResult>;
  getBalance(): Promise<number>;
  generateInvoicePDF(paymentId: string): Promise<Buffer>;
  sendReceiptEmail(paymentId: string, email: string): Promise<void>;
  validateFraud(amount: number, userId: string): Promise<boolean>;
  getExchangeRate(from: string, to: string): Promise<number>;
}

class StripeProcessor implements PaymentProcessor {
  async charge(amount: number, currency: string, source: string) {
    const stripe = new Stripe(process.env.STRIPE_KEY!);
    const charge = await stripe.charges.create({ amount, currency, source });
    await db.query(`INSERT INTO payments (id, amount, status) VALUES ($1,$2,'completed')`,
      [charge.id, amount]);
    await db.query(`INSERT INTO audit_log (event, data) VALUES ('charge', $1)`,
      [JSON.stringify({ amount, currency })]);
    return { id: charge.id, status: 'completed' };
  }

  async refund(paymentId: string, amount: number) {
    const stripe = new Stripe(process.env.STRIPE_KEY!);
    const refund = await stripe.refunds.create({ charge: paymentId, amount });
    await db.query(`UPDATE payments SET status = 'refunded' WHERE id = $1`, [paymentId]);
    await db.query(`INSERT INTO audit_log (event, data) VALUES ('refund', $1)`,
      [JSON.stringify({ paymentId, amount })]);
    return { id: refund.id, status: 'refunded' };
  }

  async getBalance() {
    const stripe = new Stripe(process.env.STRIPE_KEY!);
    const balance = await stripe.balance.retrieve();
    return balance.available[0].amount;
  }

  async generateInvoicePDF(paymentId: string) {
    const payment = await db.query(`SELECT * FROM payments WHERE id = $1`, [paymentId]);
    // ... 40 lines of PDF generation with pdfkit ...
    return pdfBuffer;
  }

  async sendReceiptEmail(paymentId: string, email: string) {
    const pdf = await this.generateInvoicePDF(paymentId);
    const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587 });
    await transporter.sendMail({
      from: 'billing@app.com', to: email, subject: 'Receipt',
      attachments: [{ filename: 'receipt.pdf', content: pdf }],
    });
  }

  async validateFraud(amount: number, userId: string) {
    if (amount > 10000) return false;
    const recent = await db.query(
      `SELECT COUNT(*) FROM payments WHERE user_id = $1 AND created_at > NOW() - '1 hour'::interval`,
      [userId]
    );
    return parseInt(recent.rows[0].count) < 5;
  }

  async getExchangeRate(from: string, to: string) {
    const res = await fetch(`https://api.exchangerate.host/convert?from=${from}&to=${to}`);
    const data = await res.json();
    return data.result;
  }
}

class CryptoProcessor implements PaymentProcessor {
  async charge(amount: number, currency: string, source: string) { /* works */ }
  async refund(paymentId: string, amount: number) {
    throw new Error('Crypto payments cannot be refunded');
  }
  async getBalance() { /* works */ }
  async generateInvoicePDF(paymentId: string) { return Buffer.from(''); }       // dead
  async sendReceiptEmail(paymentId: string, email: string) { /* copy-paste */ } // dead
  async validateFraud(amount: number, userId: string) { return true; }          // dead
  async getExchangeRate(from: string, to: string) { /* works */ }
}
```

## Your Mission

1. **List EVERY SOLID violation you can find.** For each one, name the principle and point to the specific line(s)
2. **Prioritize:** If you could only fix 2 violations this sprint, which ones and why?
3. **Sketch the refactor:** Show the target architecture — interfaces, classes, and who depends on whom
4. **Bonus:** The CTO asks "why should we spend time refactoring something that works?" — what's your 30-second pitch?

---
---
---

# SOLUTIONS

---

# Solution 1: SRP — The God Method

## Responsibilities Detected (6 total)

```
1. Stock Validation      → "Can we fulfill this order?"
2. Price Calculation     → "How much does it cost?"
3. Payment Processing    → "Charge the customer"
4. Order Persistence     → "Save to database"
5. Email Notification    → "Tell the customer"
6. Analytics Tracking    → "Track the event"
```

## Refactored Structure

```typescript
// Each class = one job
class StockValidator {
  async validate(items: CartItem[]): Promise<void> { /* only stock checks */ }
}
class PriceCalculator {
  calculate(items: CartItem[]): { subtotal: number; tax: number; total: number } { /* only math */ }
}
class PaymentGateway {
  async charge(userId: string, amount: number): Promise<void> { /* only payment */ }
}
class OrderRepository {
  async save(order: Order): Promise<void> { /* only DB */ }
}
class OrderMailer {
  async sendConfirmation(order: Order, email: string): Promise<void> { /* only email */ }
}
class AnalyticsTracker {
  async track(event: string, data: Record<string, any>): Promise<void> { /* only analytics */ }
}

// Orchestrator — thin, delegates everything
class OrderService {
  constructor(
    private stock: StockValidator,
    private pricing: PriceCalculator,
    private payment: PaymentGateway,
    private repo: OrderRepository,
    private mailer: OrderMailer,
    private analytics: AnalyticsTracker,
  ) {}

  async placeOrder(userId: string, items: CartItem[]): Promise<Order> {
    await this.stock.validate(items);
    const { total } = this.pricing.calculate(items);
    await this.payment.charge(userId, total);
    const order = Order.create(userId, items, total);
    await this.repo.save(order);
    await this.mailer.sendConfirmation(order, userId);
    await this.analytics.track('order_placed', { userId, total });
    return order;
  }
}
```

## Bonus Answer

- **Current code:** Switch Stripe to PayPal → edit `OrderManager` (1 file, but you touch payment logic next to email logic next to analytics — risk of breaking everything)
- **Refactored:** Switch Stripe to PayPal → edit only `PaymentGateway` (1 file, isolated, zero risk to email/analytics/etc.)

---

# Solution 2: OCP — The Growing Switch

## The Violation

**OCP violated:** Every new notification channel forces you to MODIFY the existing `NotificationService` class (add a new `case`). The class is not closed for modification.

## Refactored Structure

```typescript
// Interface — the "socket" that never changes
interface NotificationChannel {
  send(user: User, message: string): Promise<void>;
}

// Each channel is a separate class — add new ones without touching old ones
class EmailChannel implements NotificationChannel {
  async send(user: User, message: string) {
    const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587 });
    await transporter.sendMail({ from: 'noreply@app.com', to: user.email, html: `<p>${message}</p>` });
  }
}
class SlackChannel implements NotificationChannel {
  async send(user: User, message: string) {
    await fetch(user.slackWebhookUrl, {
      method: 'POST', body: JSON.stringify({ text: message }),
    });
  }
}
class SmsChannel implements NotificationChannel {
  async send(user: User, message: string) {
    const twilio = new Twilio(process.env.TWILIO_SID!, process.env.TWILIO_TOKEN!);
    await twilio.messages.create({ body: message, from: process.env.TWILIO_PHONE!, to: user.phone });
  }
}

// WhatsApp? Just add a class. ZERO changes to anything above.
class WhatsAppChannel implements NotificationChannel {
  async send(user: User, message: string) { /* WhatsApp API call */ }
}

// Service — closed for modification, open for extension
class NotificationService {
  constructor(
    private channels: Map<string, NotificationChannel>,
    private logger: NotificationLogger,
  ) {}

  async notify(userId: string, message: string, channelName: string) {
    const user = await userRepo.findById(userId);
    const channel = this.channels.get(channelName);
    if (!channel) throw new Error(`Unknown channel: ${channelName}`);
    await channel.send(user, message);
    await this.logger.log(userId, channelName, message);
  }
}
```

## Bonus Answer

The logging belongs in its own `NotificationLogger` class (SRP). It's a cross-cutting concern — it shouldn't live inside any specific channel, nor inside the switch. The `NotificationService` orchestrator calls it after any channel sends.

---

# Solution 3: LSP — The Sneaky Override

## The Violation

`ReadOnlyArchive extends FileStorage` promises it can do everything `FileStorage` can (upload, download, delete, list). But it LIES — `upload` and `delete` throw errors. Any function that accepts `FileStorage` (like `cleanupOldFiles`) will crash when it receives a `ReadOnlyArchive`. The child cannot safely replace the parent.

## Refactored Structure

```typescript
// Split by capability
interface Readable {
  download(path: string): Promise<Buffer>;
  list(prefix: string): Promise<string[]>;
}
interface Writable {
  upload(path: string, content: Buffer): Promise<string>;
}
interface Deletable {
  delete(path: string): Promise<void>;
}

// Full storage = all capabilities
interface FullStorage extends Readable, Writable, Deletable {}

class LocalStorage implements FullStorage {
  async upload(path: string, content: Buffer) { /* works */ }
  async download(path: string) { /* works */ }
  async delete(path: string) { /* works */ }
  async list(prefix: string) { /* works */ }
}
class S3Storage implements FullStorage {
  async upload(path: string, content: Buffer) { /* works */ }
  async download(path: string) { /* works */ }
  async delete(path: string) { /* works */ }
  async list(prefix: string) { /* works */ }
}

// Archive only implements what it actually supports
class ReadOnlyArchive implements Readable {
  async download(path: string) { /* works */ }
  async list(prefix: string) { /* works */ }
  // No upload, no delete — and TypeScript ENFORCES this at compile time
}

// Now this function ONLY accepts things that can delete
async function cleanupOldFiles(storage: Readable & Deletable, olderThan: Date) {
  const files = await storage.list('');
  for (const file of files) {
    await storage.delete(file); // Guaranteed to work
  }
}

// cleanupOldFiles(new ReadOnlyArchive()) → TypeScript ERROR at compile time
```

## Bonus Answer

"An archive IS storage" is true in the REAL WORLD. But in YOUR SYSTEM, storage means "can read, write, and delete." An archive can only read. So in your system, an archive is NOT a full storage — it's a `Readable`. Model what your code needs, not what English dictionaries say.

---

# Solution 4: ISP — The Swiss Army Interface

## Split the Interface

```typescript
// Core — every content type needs this
interface ContentLifecycle {
  create(data: any): Promise<Content>;
  publish(id: string): Promise<void>;
  archive(id: string): Promise<void>;
}

// Text-specific
interface TextContent {
  getWordCount(id: string): Promise<number>;
  spellCheck(id: string): Promise<SpellResult[]>;
  renderHTML(id: string): Promise<string>;
}

// Media-specific
interface MediaContent {
  transcode(id: string, format: string): Promise<string>;
  getThumbnail(id: string): Promise<string>;
  getDuration(id: string): Promise<number>;
}

// SEO — optional for any type
interface SEOOptimizable {
  generateMetaTags(id: string): Promise<MetaTags>;
  validateSEO(id: string): Promise<SEOReport>;
}
```

## Who Implements What

```typescript
//                          Lifecycle  Text  Media  SEO
// ArticleManager              Y       Y      -     Y
// VideoManager                Y       -      Y     Y
// PodcastManager              Y       -      Y     -

class ArticleManager implements ContentLifecycle, TextContent, SEOOptimizable {
  // Only 8 methods — all meaningful
}

class VideoManager implements ContentLifecycle, MediaContent, SEOOptimizable {
  // Only 8 methods — all meaningful
}

class PodcastManager implements ContentLifecycle, MediaContent {
  // Only 6 methods — all meaningful (no SEO needed for podcasts)
}
```

## Bonus Answer

"One big interface is simpler" is true for DAY ONE. But on day 30 you have 3 content types with 33 method implementations, and 9 of them are dead code returning empty strings or zero. Each dead method is a lie in your codebase — it says "I can do this" but actually can't. Small interfaces are more files, but zero dead code and TypeScript catches mistakes at compile time.

---

# Solution 5: DIP — The Concrete Trap

## The Violation

Two concrete dependencies hardcoded inside the class:
- `new Pool(...)` — PostgreSQL connection created internally
- `new Redis(...)` — Redis connection created internally

**Pain points:**
- Can't test engagement score math without a real PostgreSQL
- Can't test caching behavior without a real Redis
- CI is slow because every test needs infrastructure
- Can't swap to MySQL or Memcached without rewriting the class

## Refactored Structure

```typescript
// Abstractions — what the service NEEDS, not HOW it's provided
interface ActivityStore {
  getEventsByUser(userId: string, period: string): Promise<EventRow[]>;
  getTopUsersByEvents(period: string, limit: number): Promise<TopUser[]>;
}
interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: any, ttlSeconds: number): Promise<void>;
}

// Service depends on abstractions — injected via constructor
class AnalyticsService {
  constructor(private store: ActivityStore, private cache: CacheStore) {}

  async getUserActivity(userId: string, period: string): Promise<ActivityReport> {
    const cached = await this.cache.get<ActivityReport>(`activity:${userId}:${period}`);
    if (cached) return cached;

    const events = await this.store.getEventsByUser(userId, period);

    // Business logic — now testable with ZERO infrastructure
    const totalEvents = events.reduce((sum, e) => sum + e.count, 0);
    const uniqueTypes = events.length;
    const engagementScore = Math.min(100, (totalEvents * 2) + (uniqueTypes * 10));

    const report: ActivityReport = {
      userId, period, events, totalEvents, uniqueTypes, engagementScore, generatedAt: new Date(),
    };

    await this.cache.set(`activity:${userId}:${period}`, report, 300);
    return report;
  }
}

// Production implementations
class PgActivityStore implements ActivityStore { /* real SQL queries */ }
class RedisCache implements CacheStore { /* real Redis calls */ }

// Production wiring
const service = new AnalyticsService(new PgActivityStore(), new RedisCache());
```

## Bonus: 5-Line Fake for Tests

```typescript
class FakeStore implements ActivityStore {
  async getEventsByUser() { return [{ event_type: 'login', count: 10 }, { event_type: 'click', count: 5 }]; }
  async getTopUsersByEvents() { return []; }
}
class FakeCache implements CacheStore {
  async get() { return null; }
  async set() {}
}

// Test engagement score with ZERO infrastructure
const svc = new AnalyticsService(new FakeStore(), new FakeCache());
const report = await svc.getUserActivity('user-1', '7 days');
assert(report.engagementScore === 50); // (15 * 2) + (2 * 10) = 50
```

---

# Solution 6: MIX — The Real-World Mess

## All Violations Found

```
VIOLATION                    PRINCIPLE    WHERE
─────────────────────────────────────────────────────────────────
Fat interface (7 methods     ISP          PaymentProcessor has charge,
  including PDF, email,                   refund, PDF, email, fraud,
  fraud, exchange rates)                  exchange rates all together

StripeProcessor does         SRP          charge() also saves to DB
  payment + DB + audit                    and writes audit logs
  in same method

CryptoProcessor.refund()     LSP          Throws "cannot refund" but
  throws error                            interface promises it can

Hardcoded `new Stripe()`     DIP          Created inside methods,
  and `new Pool()` inside                 not injected
  methods

Adding PayPal = must         OCP          New processor requires
  implement 7 methods,                    implementing the entire
  including PDF generation                fat interface

sendReceiptEmail calls       SRP          Email sending mixed with
  generateInvoicePDF                      PDF generation inside a
  inside a payment class                  payment processor
```

## Priority: Fix These 2 First

**1. ISP (split the interface)** — because it's the root cause. The fat interface forces every new processor to implement things it doesn't need, which then causes LSP violations (throwing errors for unsupported operations).

**2. SRP (extract DB + audit from charge/refund)** — because mixing payment API calls with direct SQL queries means you can't test payment logic without a database, and any DB schema change risks breaking payment processing.

## Target Architecture

```typescript
// Split interfaces by role
interface Chargeable {
  charge(amount: number, currency: string, source: string): Promise<PaymentResult>;
}
interface Refundable {
  refund(paymentId: string, amount: number): Promise<RefundResult>;
}
interface BalanceCheckable {
  getBalance(): Promise<number>;
}

// Separate concerns completely
interface InvoiceGenerator {
  generate(paymentId: string): Promise<Buffer>;
}
interface ReceiptMailer {
  send(paymentId: string, email: string): Promise<void>;
}
interface FraudValidator {
  validate(amount: number, userId: string): Promise<boolean>;
}
interface ExchangeRateProvider {
  getRate(from: string, to: string): Promise<number>;
}

// Each processor implements ONLY what it supports
class StripeProcessor implements Chargeable, Refundable, BalanceCheckable {
  constructor(private stripe: Stripe) {} // Injected, not created inside
  async charge(amount: number, currency: string, source: string) { /* only Stripe API */ }
  async refund(paymentId: string, amount: number) { /* only Stripe API */ }
  async getBalance() { /* only Stripe API */ }
}

class CryptoProcessor implements Chargeable, BalanceCheckable {
  // No Refundable — honest about what it can do
  async charge(amount: number, currency: string, source: string) { /* works */ }
  async getBalance() { /* works */ }
}

// Orchestrator — thin, delegates
class PaymentService {
  constructor(
    private processor: Chargeable,
    private repo: PaymentRepository,  // DB is separate
    private audit: AuditLogger,       // Audit is separate
    private fraud: FraudValidator,    // Fraud is separate
  ) {}

  async processPayment(amount: number, currency: string, source: string, userId: string) {
    const isSafe = await this.fraud.validate(amount, userId);
    if (!isSafe) throw new Error('Fraud detected');
    const result = await this.processor.charge(amount, currency, source);
    await this.repo.save(result);
    await this.audit.log('charge', { amount, currency });
    return result;
  }
}
```

## Bonus: 30-Second Pitch to CTO

"It works TODAY. But every time we add a payment provider, a dev spends 2 days implementing PDF generation and email sending inside a payment class — things that have nothing to do with payments. Last month the crypto refund crashed production because the interface promised something it can't do. If we spend 3 days splitting this now, adding PayPal next month takes 2 hours instead of 2 days, and we stop shipping bugs where payment code breaks email code."
