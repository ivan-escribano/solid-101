# 🥋 Round 1 Correction: SRP — The God Method

## Grade: 7/10 — Good instinct, but important details to polish

---

## ✅ What You Did Right

1. **Detected all 6 responsibilities correctly** — stock, calculation, payment, persistence, email, analytics
2. **Separated into independent classes** — each one has a single reason to change
3. **OrderManager became an orchestrator** — delegates everything, does no logic itself

---

## ⚠️ What Needs Improvement (3 Key Issues)

---

### Problem 1: Missing `await` on Async Calls

```
┌─────────────────────────────────────────────────────────────┐
│                     MISSING AWAITS                           │
│                                                             │
│  ❌ Your code:                                               │
│  new StockManager(items).validateStock();        // no await│
│  new PaymentManager(userId, total).chargePayment(); // no   │
│  new EmailService(userId, order, total).sendEmail(); // no  │
│                                                             │
│  ✅ Should be:                                               │
│  await new StockManager(items).validateStock();             │
│  await new PaymentManager(userId, total).chargePayment();   │
│  await new EmailService(userId, order, total).sendEmail();  │
│                                                             │
│  💥 Without await:                                           │
│  • Stock isn't validated BEFORE charging                    │
│  • Payment isn't confirmed BEFORE saving the order          │
│  • Errors disappear as uncaught Promises                    │
│  • The flow runs out of order — chaos                       │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

#### Why This Matters

```typescript
// ❌ Without await — this is what actually happens:
async placeOrder(userId: string, items: CartItem[]) {
  new StockManager(items).validateStock();          // fires and forgets
  const total = await new CalculatorManager(items).calculateTotal();
  new PaymentManager(userId, total).chargePayment(); // fires and forgets

  // Stock validation hasn't finished yet!
  // Payment hasn't finished yet!
  // But we're already saving the order... 💥
  const order = { id: crypto.randomUUID(), ... };
  await db.query(`INSERT INTO orders...`);
}

// ✅ With await — each step WAITS for the previous one:
async placeOrder(userId: string, items: CartItem[]) {
  await this.stock.validate(items);           // waits → stock OK
  const total = await this.pricing.calculate(items);  // waits → total ready
  await this.payment.charge(userId, total);   // waits → payment confirmed
  // NOW it's safe to save the order
}
```

#### The Rule

Every function that returns a `Promise` (any `async` function) MUST be `await`ed if the next step depends on its result or its success.

---

### Problem 2: Dependencies Created Inside the Method (violates DIP)

#### First: What IS a Dependency?

```
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│  A DEPENDENCY is anything your class NEEDS to function       │
│  but that IS NOT the class itself.                           │
│                                                              │
│  Think of it like a CHEF:                                    │
│                                                              │
│  DEPENDENCIES (needs to EXIST as a chef):                    │
│  • Kitchen       → always the same kitchen                   │
│  • Knives        → always the same knives                    │
│  • Oven          → always the same oven                      │
│                                                              │
│  DATA (changes with every dish):                             │
│  • Ingredients   → chicken today, pasta tomorrow             │
│  • Recipe        → different every time                      │
│  • # of guests   → varies                                    │
│                                                              │
│  The chef does NOT change kitchens for every dish.           │
│  But DOES change ingredients for every dish.                 │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

#### The Quick Test

```
┌──────────────────────────────────────────────────┐
│                                                  │
│  "If I call this method 100 times in a row,      │
│   does this thing change on each call?"           │
│                                                  │
│   YES → it's DATA         → goes in METHOD       │
│   NO  → it's DEPENDENCY   → goes in CONSTRUCTOR  │
│                                                  │
│   Examples:                                      │
│   • userId         → changes every call → DATA   │
│   • items[]        → changes every call → DATA   │
│   • total          → changes every call → DATA   │
│   • StockValidator → always the same    → DEP    │
│   • PaymentGateway → always the same    → DEP    │
│   • Database pool  → always the same    → DEP    │
│   • Stripe client  → always the same    → DEP    │
│   • Logger         → always the same    → DEP    │
│                                                  │
└──────────────────────────────────────────────────┘
```

#### Common Dependencies You'll See in Real Projects

```
Dependency              Real-world example
─────────────────────────────────────────────
Database               → PostgreSQL Pool, Prisma Client
External APIs          → Stripe, SendGrid, Twilio
Cache                  → Redis client
Logger                 → Winston, Pino
Your own services      → UserRepository, EmailService
Config                 → Environment variables, feature flags
```

#### Now: The Actual Problem in Your Code

```
┌─────────────────────────────────────────────────────────────┐
│                    YOUR CODE                                 │
│                                                             │
│  class OrderManager {                                       │
│    async placeOrder(userId, items) {                        │
│      new StockManager(items).validateStock();               │
│      new PaymentManager(userId, total).chargePayment();     │
│      new EmailService(userId, order, total).sendEmail();    │
│    }           ▲                                            │
│  }             │                                            │
│                │                                            │
│     OrderManager CREATES its own dependencies               │
│     → it knows them, controls them, is TIED to them         │
│     → you CANNOT swap them for testing                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

```typescript
// ❌ How do you test this without charging for real?
async placeOrder(userId, items) {
  new PaymentManager(userId, total).chargePayment(); // Always uses the real one
}
// There's no slot to inject a FakePaymentManager
// You're TIED to the concrete implementation
```

#### The Fix: Inject via Constructor

```typescript
// ✅ Dependencies come from OUTSIDE
class OrderManager {
  constructor(
    private stock: StockValidator,
    private payment: PaymentGateway, // ← injected from outside
  ) {}

  async placeOrder(userId: string, items: CartItem[]) {
    await this.stock.validate(items);
    await this.payment.charge(userId, total); // ← uses whatever it was given
  }
}
```

Now you use the SAME `OrderManager` in production and tests:

```typescript
// Production → real dependencies
const real = new OrderManager(
  new StockValidator(),
  new StripePaymentGateway(),  // Charges for real
);

// Tests → fake dependencies
const test = new OrderManager(
  new StockValidator(),
  new FakePaymentGateway(),    // Charges nothing, just logs
);

// Same OrderManager, different behavior
// WITHOUT touching a single line of OrderManager
```

#### Analogy

```
❌ Your current code:
   A chef who can ONLY cook with the pan that's bolted
   to the stove. Want to try a different pan?
   Unbolt the entire kitchen.

✅ With injection:
   A chef you HAND a pan to. Want to try a different one?
   Hand them another. The chef cooks the same way.
```

---

### Problem 3: Data in Constructor Instead of Method

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│  ❌ YOUR PATTERN:                                            │
│  new StockManager(items).validateStock()                    │
│       ▲ data               ▲ action                         │
│       │                    │                                │
│       │  Create a new instance EVERY TIME                   │
│       │  Just to call ONE method                            │
│       │  Then throw it in the garbage                       │
│                                                             │
│  ✅ CORRECT PATTERN:                                         │
│  this.stock.validate(items)                                 │
│       ▲ already existed  ▲ data goes here                   │
│       │                                                     │
│       │  Instance created ONCE                              │
│       │  Reused on every call                               │
│       │  Data changes, the class doesn't                    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

#### Side by Side Comparison

```typescript
// ❌ Your pattern: data in constructor, empty method
class StockManager {
  constructor(private items: CartItem[]) {} // data here

  async validateStock() {                   // no params
    for (const item of this.items) { ... }
  }
}

// Every call = new instance (create, use, garbage)
new StockManager(items1).validateStock();
new StockManager(items2).validateStock();
new StockManager(items3).validateStock();
```

```typescript
// ✅ Correct pattern: data in method, dependencies in constructor
class StockValidator {
  // constructor empty or with DEPENDENCIES (db, config...)

  async validate(items: CartItem[]) {       // data goes here
    for (const item of items) { ... }
  }
}

// One instance, many calls (create once, reuse forever)
const validator = new StockValidator();
validator.validate(items1); // reuse
validator.validate(items2); // reuse
validator.validate(items3); // reuse
```

#### The Mental Rule

```
┌──────────────────────────────────────────────────┐
│                                                  │
│   CONSTRUCTOR  →  things that DON'T change       │
│                   (dependencies, config)          │
│                   = the chef's KITCHEN            │
│                                                  │
│   METHOD       →  things that DO change          │
│                   (data for each call)            │
│                   = the chef's INGREDIENTS        │
│                                                  │
│   Ask: "Does this change on every call?"         │
│   YES → method parameter                         │
│   NO  → constructor dependency                   │
│                                                  │
└──────────────────────────────────────────────────┘
```

#### Concrete Example: Your PaymentManager

```typescript
// ❌ Your version: userId and total change every order
//    but you put them in the constructor
class PaymentManager {
  constructor(
    private userId: string, // ← changes every call
    private total: number,  // ← changes every call
  ) {}
  async chargePayment() { ... }
}

// 3 orders = 3 instances (wasteful)
new PaymentManager('alice', 100).chargePayment();
new PaymentManager('bob', 200).chargePayment();
new PaymentManager('carol', 50).chargePayment();


// ✅ Correct: userId and total go in the method
class PaymentGateway {
  constructor(private stripe: Stripe) {} // ← DOESN'T change

  async charge(userId: string, total: number) { // ← DOES change
    ...
  }
}

// 3 orders = 1 instance, 3 calls (efficient, reusable)
const gateway = new PaymentGateway(stripe);
gateway.charge('alice', 100);
gateway.charge('bob', 200);
gateway.charge('carol', 50);
```

---

## 🔧 Your Code vs Corrected Code — Full Comparison

### Your Version

```typescript
class OrderManager {
  async placeOrder(userId: string, items: CartItem[]): Promise<Order> {
    new StockManager(items).validateStock();                          // ⚠️ no await
    const total = await new CalculatorManager(items).calculateTotal();
    new PaymentManager(userId, total).chargePayment();                // ⚠️ no await
    const order: Order = { id: crypto.randomUUID(), userId, items, total, status: 'confirmed' };
    await db.query(`INSERT INTO orders...`, [...]);
    this.orders.push(order);
    new EmailService(userId, order, total).sendConfirmationEmail();    // ⚠️ no await
    await new AnalyticsManager(userId, total, items).updateAnalytics();
    return order;
  }
}
```

### Corrected Version

```typescript
class StockValidator {
  async validate(items: CartItem[]): Promise<void> {
    for (const item of items) {
      const product = await db.query(`SELECT stock FROM products WHERE id = $1`, [item.productId]);
      if (product.stock < item.quantity) throw new Error(`Product ${item.productId} out of stock`);
    }
  }
}

class PriceCalculator {
  async calculate(items: CartItem[]): Promise<number> {
    let subtotal = 0;
    for (const item of items) {
      const product = await db.query(`SELECT price FROM products WHERE id = $1`, [item.productId]);
      subtotal += product.price * item.quantity;
    }
    return subtotal + subtotal * 0.21;
  }
}

class PaymentGateway {
  async charge(userId: string, total: number): Promise<void> {
    const stripe = new Stripe(process.env.STRIPE_KEY!);
    const user = await db.query(`SELECT stripe_customer_id FROM users WHERE id = $1`, [userId]);
    await stripe.charges.create({
      amount: Math.round(total * 100), currency: 'eur', customer: user.stripe_customer_id,
    });
  }
}

class OrderRepository {
  async save(order: Order): Promise<void> {
    await db.query(`INSERT INTO orders (id, user_id, items, total, status) VALUES ($1,$2,$3,$4,$5)`,
      [order.id, order.userId, JSON.stringify(order.items), order.total, order.status]);
  }
}

class OrderMailer {
  async sendConfirmation(userId: string, order: Order): Promise<void> {
    const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587 });
    const user = await db.query(`SELECT email FROM users WHERE id = $1`, [userId]);
    await transporter.sendMail({
      from: 'shop@example.com', to: user.email, subject: 'Order Confirmed!',
      html: `<h1>Thanks!</h1><p>Order #${order.id} for €${order.total} confirmed.</p>`,
    });
  }
}

class AnalyticsTracker {
  async track(userId: string, total: number, itemCount: number): Promise<void> {
    await fetch('https://analytics.example.com/api/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'order_placed', userId, total, items: itemCount }),
    });
  }
}

// Orchestrator — dependencies injected, everything awaited
class OrderManager {
  constructor(
    private stock: StockValidator,       // dep: doesn't change
    private pricing: PriceCalculator,    // dep: doesn't change
    private payment: PaymentGateway,     // dep: doesn't change
    private repo: OrderRepository,       // dep: doesn't change
    private mailer: OrderMailer,         // dep: doesn't change
    private analytics: AnalyticsTracker, // dep: doesn't change
  ) {}

  async placeOrder(userId: string, items: CartItem[]): Promise<Order> {
    await this.stock.validate(items);                          // ✅ await
    const total = await this.pricing.calculate(items);         // ✅ await
    await this.payment.charge(userId, total);                  // ✅ await

    const order: Order = { id: crypto.randomUUID(), userId, items, total, status: 'confirmed' };
    await this.repo.save(order);                               // ✅ await

    await this.mailer.sendConfirmation(userId, order);         // ✅ await
    await this.analytics.track(userId, total, items.length);   // ✅ await

    return order;
  }
}
```

---

## 📌 Summary of All 3 Problems

```
┌──────────┬────────────────────────────────┬──────────────────────────────┐
│ Problem  │ What Went Wrong                │ The Fix                      │
├──────────┼────────────────────────────────┼──────────────────────────────┤
│ 1. await │ Async calls without await      │ ALWAYS await async methods   │
│          │ → flow runs out of order       │ when the next step depends   │
│          │ → errors vanish silently       │ on the result                │
├──────────┼────────────────────────────────┼──────────────────────────────┤
│ 2. DIP   │ Dependencies created INSIDE    │ Inject via constructor       │
│          │ → can't swap for testing       │ → pass from outside          │
│          │ → tied to concrete classes     │ → same class, swap behavior  │
├──────────┼────────────────────────────────┼──────────────────────────────┤
│ 3. Data  │ Data in constructor instead    │ Constructor = dependencies   │
│  vs Dep  │ of method                      │ (things that DON'T change)   │
│          │ → disposable instances         │ Method = data                │
│          │ → wasteful, can't reuse        │ (things that DO change)      │
└──────────┴────────────────────────────────┴──────────────────────────────┘

MENTAL MODEL:
  Constructor = the chef's KITCHEN     (fixed, doesn't change)
  Method      = the chef's INGREDIENTS (variable, changes every call)
```
