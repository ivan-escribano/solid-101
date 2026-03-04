# SOLID Principles — Practical Guide in TypeScript

---

## What Are the SOLID Principles?

```
┌─────────────────────────────────────────────────────────────────┐
│                    THE PROBLEM SOLID SOLVES                      │
│                                                                 │
│   Day 1          Month 3           Month 12                     │
│   ┌─────┐        ┌──────────┐      ┌────────────────────┐      │
│   │small│   →    │ growing  │  →   │ UNMAINTAINABLE     │      │
│   │ app │        │  tangled │      │ everything breaks  │      │
│   └─────┘        └──────────┘      │ when you touch it  │      │
│                                    └────────────────────┘      │
│                                                                 │
│   WITH SOLID:                                                   │
│   ┌─────┐        ┌──────────┐      ┌────────────────────┐      │
│   │small│   →    │ growing  │  →   │ STILL MANAGEABLE   │      │
│   │ app │        │  modular │      │ change one piece   │      │
│   └─────┘        └──────────┘      │ rest stays intact  │      │
│                                    └────────────────────┘      │
└─────────────────────────────────────────────────────────────────┘
```

SOLID is an acronym coined by Robert C. Martin ("Uncle Bob") that represents **5 design principles for object-oriented programming**. They are not rules specific to any language — they work in TypeScript, Java, Python, C#, or any OOP language.

The core idea is simple: **software changes constantly**. Requirements shift, features get added, bugs get fixed. SOLID principles exist so that when change happens, you don't have to rewrite everything. Each principle attacks a specific type of coupling that makes code fragile.

Think of it like building with LEGO blocks instead of carving a sculpture from a single block of stone. With LEGO, you can swap pieces, add new ones, and rearrange without breaking the whole structure. With stone, every change risks cracking everything.

### When to apply them

- You are **not** expected to apply all 5 from the first line of code on a tiny project
- They shine when your codebase **grows beyond one person's short-term memory**
- Use them as a **refactoring compass**: when code starts hurting, SOLID tells you _where_ to cut

### The 5 Principles at a Glance

```
╔═══════════╦═══════════╦═══════════╦═══════════╦═══════════╗
║     S     ║     O     ║     L     ║     I     ║     D     ║
║  Single   ║   Open    ║  Liskov   ║ Interface ║Dependency ║
║ Respons.  ║  Closed   ║  Subst.   ║  Segreg.  ║ Inversion ║
╠═══════════╬═══════════╬═══════════╬═══════════╬═══════════╣
║ 1 class   ║ Extend    ║ Child can ║ Small     ║ Depend on ║
║ 1 reason  ║ without   ║ replace   ║ focused   ║ abstract- ║
║ to change ║ modifying ║ parent    ║ interfaces║ ions only ║
╚═══════════╩═══════════╩═══════════╩═══════════╩═══════════╝

Goal: Code you can CHANGE without BREAKING everything else
```

---

## S — Single Responsibility Principle (SRP)

> **"A class should have only one reason to change"**

```
        BAD                              GOOD
  ┌──────────────────┐          ┌──────────────┐
  │   UserService     │          │ UserService  │──→ Only user logic
  │                  │          └──────────────┘
  │ • registerUser() │          ┌──────────────┐
  │ • sendEmail()    │          │ EmailService │──→ Only sends emails
  │ • saveToDb()     │          └──────────────┘
  │ • generatePDF()  │          ┌──────────────┐
  └──────────────────┘          │  PdfService  │──→ Only generates PDFs
                                └──────────────┘
  Change email provider →
  you touch EVERYTHING           Change email → only touch EmailService
```

### 3 Key Ideas

1. **One class = one job.** If you describe your class with "does X **and** Y", you're already violating SRP
2. **"Reason to change"** = if the PM asks to switch email providers, how many files do you touch? More than one → something's wrong
3. **Red flag:** Classes over 200 lines, or methods that have nothing to do with each other

### TypeScript Example

```typescript
// BAD — God class — does everything
class UserService {
  register(email: string, pw: string) {
    // validates → saves to DB → sends email → writes audit log
  }
}

// GOOD — Each class, one job
class UserRepository {
  async save(user: User): Promise<void> { /* DB only */ }
}
class WelcomeMailer {
  async send(user: User): Promise<void> { /* email only */ }
}
class AuditLogger {
  log(event: string, id: string): void { /* logs only */ }
}

class UserRegistrator {
  constructor(
    private repo: UserRepository,
    private mailer: WelcomeMailer,
    private logger: AuditLogger
  ) {}

  async register(email: string, pw: string): Promise<User> {
    const user = User.create(email, pw);
    await this.repo.save(user);
    await this.mailer.send(user);
    this.logger.log('user_registered', user.id);
    return user;
  }
}
```

**Analogy:** A restaurant. The chef cooks, the waiter serves, the cashier handles payments. If the chef also handles payments, the food burns.

### REMEMBER — SRP

- If your class needs "and" to describe itself, split it
- Ask: "who would request this change?" → different people = different classes
- SRP ≠ "one function per class" — it's ONE RESPONSIBILITY (can have multiple methods)

---

## O — Open/Closed Principle (OCP)

> **"Open for extension, closed for modification"**

```
     BAD: Infinite switch              GOOD: Strategy pattern

  ┌──────────────────────┐        ┌─────────────────────┐
  │  calculateDiscount() │        │  DiscountStrategy    │ ← interface
  │                      │        └──────────┬──────────┘
  │  switch(type) {      │                   │
  │    case 'silver': .. │        ┌──────────┼──────────┐
  │    case 'gold': ...  │        │          │          │
  │    case 'plat': ...  │        ▼          ▼          ▼
  │    case '???':       │   ┌────────┐ ┌────────┐ ┌────────┐
  │  }                   │   │ Silver │ │  Gold  │ │  New!  │
  └──────────────────────┘   └────────┘ └────────┘ └────────┘

  Each new type →              Each new type →
  EDIT the switch              ADD a class (touch nothing)
```

### 3 Key Ideas

1. **Never edit working code** to add new behavior. Extend it instead
2. **Strategy Pattern** is your best friend: define an interface, create implementations, inject what you need
3. **Red flag:** `switch` or `if/else` chains that grow every sprint

### TypeScript Example

```typescript
// BAD — Every new discount → edit this function
function calcDiscount(price: number, tier: string): number {
  switch (tier) {
    case 'silver': return price * 0.95;
    case 'gold':   return price * 0.90;
    default:       return price;
  }
}

// GOOD — Open for extension, closed for modification
interface DiscountStrategy {
  apply(price: number): number;
}

class SilverDiscount implements DiscountStrategy {
  apply(price: number) { return price * 0.95; }
}
class GoldDiscount implements DiscountStrategy {
  apply(price: number) { return price * 0.90; }
}
class PlatinumDiscount implements DiscountStrategy {
  apply(price: number) { return price * 0.85; }
}

class PriceCalculator {
  constructor(private strategy: DiscountStrategy) {}
  calculate(price: number) { return this.strategy.apply(price); }
}

// Usage
new PriceCalculator(new PlatinumDiscount()).calculate(100); // 85
```

**Analogy:** A wall socket. You don't rewire your house every time you buy a new appliance. The socket (interface) is closed, but you can plug in anything (extension).

### REMEMBER — OCP

- If a `switch` grows every sprint, you need OCP
- Interfaces + Strategy = clean extension
- "Closed" ≠ "never touch" — the design doesn't FORCE you to touch it

---

## L — Liskov Substitution Principle (LSP)

> **"If B extends A, you should be able to use B wherever you use A without anything breaking"**

```
           ┌────────────┐
           │   Shape     │   area(): number
           └─────┬──────┘
                 │
        ┌────────┴────────┐
        ▼                 ▼
  ┌───────────┐    ┌───────────┐
  │ Rectangle │    │  Square   │
  │ w=5, h=3  │    │ size=4    │
  │ area()=15 │    │ area()=16 │
  └───────────┘    └───────────┘
        ✅                ✅       Both fulfill the "contract"

  CLASSIC VIOLATION:
  ┌────────────┐
  │ Rectangle  │  setWidth() / setHeight()
  └─────┬──────┘
        ▼
  ┌───────────┐
  │  Square   │  setWidth() → also changes height!
  └───────────┘
  The child CHANGES the expected behavior of the parent
```

### 3 Key Ideas

1. **A child should never surprise you.** If the parent promises something, the child must deliver exactly that
2. **If your subclass throws errors the parent doesn't** or ignores parent methods → LSP violation
3. **Prefer composition over inheritance.** If "Square extends Rectangle" is awkward, maybe Square isn't a Rectangle in your system

### TypeScript Example

```typescript
// BAD — Square inherits from Rectangle but breaks the contract
class Rectangle {
  constructor(protected w: number, protected h: number) {}
  setWidth(w: number)  { this.w = w; }
  setHeight(h: number) { this.h = h; }
  area() { return this.w * this.h; }
}

class Square extends Rectangle {
  setWidth(w: number)  { this.w = w; this.h = w; } // Surprise!
  setHeight(h: number) { this.w = h; this.h = h; } // Surprise!
}

function printArea(rect: Rectangle) {
  rect.setWidth(5);
  rect.setHeight(3);
  console.log(rect.area()); // Rectangle: 15 ✅ | Square: 9 ✅?
}

// GOOD — Each shape is independent, clear contract
interface Shape {
  area(): number;
}

class RectFixed implements Shape {
  constructor(private w: number, private h: number) {}
  area() { return this.w * this.h; }
}
class SquareFixed implements Shape {
  constructor(private size: number) {}
  area() { return this.size * this.size; }
}

function printShapeArea(s: Shape) {
  console.log(s.area()); // Always predictable
}
```

**Analogy:** A substitute bus driver. You expect them to drive the same route. If they take a different road, passengers end up somewhere else. The substitute (child) must deliver the same as the original (parent).

### REMEMBER — LSP

- Mental test: can I swap parent for child without breaking? If not → violation
- If a child method does `throw new Error("Not supported")` → red flag
- When inheritance doesn't fit, use interfaces + composition

---

## I — Interface Segregation Principle (ISP)

> **"Don't force anyone to implement what they don't use"**

```
     BAD: Fat interface              GOOD: Segregated interfaces

  ┌─────────────────────┐        ┌──────────┐  ┌──────────┐
  │    Machine           │        │ Printer  │  │ Scanner  │
  │                     │        └────┬─────┘  └────┬─────┘
  │ • print()           │             │             │
  │ • scan()            │        ┌────┴─────┐  ┌────┴─────┐
  │ • fax()             │        │ Simple   │  │  Multi   │
  │ • staple()          │        │ Printer  │  │ Function │
  └─────────┬───────────┘        │print() ✅│  │print() ✅│
       ┌────┴────┐               └──────────┘  │scan()  ✅│
       ▼         ▼                              └──────────┘
  ┌─────────┐ ┌─────────┐
  │ Simple  │ │  Multi  │       Simple Printer only implements
  │ Printer │ │Function │       what it NEEDS
  │print()✅│ │all   ✅ │
  │scan()   │ └─────────┘
  │fax()    │
  └─────────┘
```

### 3 Key Ideas

1. **Many small interfaces > one huge interface.** Each class implements only what it needs
2. **If you implement a method with `throw Error` or leave it empty** → your interface is too big
3. **In TypeScript this is free:** `implements A, B` composes small interfaces

### TypeScript Example

```typescript
// BAD — Fat interface
interface Worker {
  work(): void;
  eat(): void;
  sleep(): void;
}

class Robot implements Worker {
  work()  { console.log('Working...'); }
  eat()   { throw new Error('Robots dont eat'); }
  sleep() { throw new Error('Robots dont sleep'); }
}

// GOOD — Segregated interfaces
interface Workable  { work(): void; }
interface Feedable  { eat(): void; }
interface Restable  { sleep(): void; }

class HumanWorker implements Workable, Feedable, Restable {
  work()  { console.log('Working...'); }
  eat()   { console.log('Eating...'); }
  sleep() { console.log('Sleeping...'); }
}

class RobotWorker implements Workable {
  work() { console.log('Working 24/7...'); }
  // No eat(), no sleep() → doesn't need them
}
```

**Analogy:** A universal remote with 80 buttons — you only use 5. Wouldn't a remote with just your buttons be better? ISP says: give each user ONLY the buttons they'll use.

### REMEMBER — ISP

- If you see `throw new Error("not implemented")` → the interface is too fat
- Split interfaces by ROLE, not by entity
- In TS: `class X implements A, B, C` is how you compose small interfaces

---

## D — Dependency Inversion Principle (DIP)

> **"Depend on abstractions, not on concrete implementations"**

```
     BAD: Direct coupling            GOOD: Dependency inversion

  ┌──────────────┐               ┌──────────────┐
  │  OrderService │               │  OrderService │
  └──────┬───────┘               └──────┬───────┘
         │ depends on                   │ depends on
         ▼                              ▼
  ┌──────────────┐               ┌──────────────────┐
  │ MySQLDatabase│               │  DatabasePort     │ ← interface
  └──────────────┘               └────────┬─────────┘
                                          │
  Switch to Postgres →             ┌──────┴──────┐
  rewrite OrderService             ▼             ▼
                              ┌─────────┐  ┌──────────┐
                              │  MySQL  │  │ Postgres │
                              └─────────┘  └──────────┘

                              Switch to Postgres →
                              OrderService DOESN'T NOTICE
```

### 3 Key Ideas

1. **Business logic should NEVER depend on details** (database, external APIs). Both depend on an interface
2. **Dependency injection** = pass dependencies through the constructor, don't instantiate inside
3. **Real benefit:** test with mocks, swap providers without touching logic, modular code

### TypeScript Example

```typescript
// BAD — Coupled to MySQL
class OrderService {
  private db = new MySQLConnection(); // hardcoded
  async createOrder(order: Order) {
    await this.db.query('INSERT INTO orders...', order);
  }
}

// GOOD — Depends on an abstraction
interface OrderRepository {
  save(order: Order): Promise<void>;
  findById(id: string): Promise<Order | null>;
}

class OrderService {
  constructor(private repo: OrderRepository) {} // Injected
  async createOrder(order: Order) {
    await this.repo.save(order);
  }
}

// Swap implementations freely
class MySQLOrderRepo implements OrderRepository {
  async save(order: Order)     { /* MySQL INSERT */ }
  async findById(id: string)   { /* MySQL SELECT */ }
}
class MongoOrderRepo implements OrderRepository {
  async save(order: Order)     { /* Mongo insert */ }
  async findById(id: string)   { /* Mongo findOne */ }
}

// Production          → new OrderService(new MySQLOrderRepo())
// Tests (no DB!)      → new OrderService(new FakeOrderRepo())
// Migration to Mongo  → new OrderService(new MongoOrderRepo())
```

**Analogy:** A USB-C charger. Your laptop depends on the USB-C STANDARD (interface), not a specific charger (implementation). Any compatible charger works. New manufacturer? Your laptop needs no changes.

### REMEMBER — DIP

- Business logic should NEVER directly import `mysql`, `axios`, `sendgrid`, etc.
- Constructor injection: pass dependencies in, don't instantiate them inside
- If you can't test with a mock easily → probably violates DIP

---

## How the Principles Connect

```
┌─────────────────────────────────────────────────────────┐
│              HOW DO THEY CONNECT?                         │
│                                                         │
│   SRP ──────► "Separate responsibilities"               │
│     │                                                   │
│     ▼                                                   │
│   OCP ──────► "Separated pieces extend without          │
│     │          touching each other"                      │
│     ▼                                                   │
│   LSP ──────► "Extensions honor the contract"           │
│     │                                                   │
│     ▼                                                   │
│   ISP ──────► "Contracts are small and clear"           │
│     │                                                   │
│     ▼                                                   │
│   DIP ──────► "Everything depends on those contracts,   │
│                not on implementations"                   │
└─────────────────────────────────────────────────────────┘

NATURAL FLOW:
Separate → Extend → Substitute → Segregate → Invert
```

---

## Cheat Sheet

```
╔════════════╦══════════════════════════════╦═══════════════════════════╗
║ Principle  ║ Key Question                ║ Red Flag                  ║
╠════════════╬══════════════════════════════╬═══════════════════════════╣
║    SRP     ║ Does it do MORE than        ║ Class > 200 lines         ║
║            ║ ONE thing?                  ║ "and" in the description  ║
╠════════════╬══════════════════════════════╬═══════════════════════════╣
║    OCP     ║ Do I edit old code to       ║ switch/if-else that grows ║
║            ║ add something new?          ║ every sprint              ║
╠════════════╬══════════════════════════════╬═══════════════════════════╣
║    LSP     ║ Can I swap parent for       ║ Subclass throws Error     ║
║            ║ child without breaking?     ║ that parent doesn't       ║
╠════════════╬══════════════════════════════╬═══════════════════════════╣
║    ISP     ║ Do I implement methods      ║ Empty methods or          ║
║            ║ I don't need?               ║ throw "not implemented"   ║
╠════════════╬══════════════════════════════╬═══════════════════════════╣
║    DIP     ║ Does my logic depend on     ║ new ConcreteClass()       ║
║            ║ a concrete detail?          ║ inside business logic     ║
╚════════════╩══════════════════════════════╩═══════════════════════════╝
```

---

## Executive Summary

```
S → One class, one job. If you describe it with "and", split it.
O → Extend, don't modify. Strategy pattern is your friend.
L → A child replaces its parent without surprises. If not, use composition.
I → Small interfaces. Nobody should implement what they don't use.
D → Depend on interfaces, not concrete classes. Always inject.

GOLDEN RULE: If you can't test something easily,
             you're probably violating at least one of these principles.
```
