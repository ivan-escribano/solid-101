# Mistakes Cheat Card

Common mistakes detected across all exercises (Refactor Dojo + Code Review).

---

## Part 1: Refactor Dojo Mistakes (Rounds 1-6)

```
╔══════════════════════════════════════════════════════════════════╗
║          REFACTOR DOJO — MISTAKES CHEAT CARD                    ║
╠══════════════════════════════════════════════════════════════════╣
║                                                                  ║
║  CRITICAL — REPEATED ACROSS ROUNDS                               ║
║                                                                  ║
║  1. Missing await on async calls                                ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 1 ✗ Round 2 ✗ Round 6 ✗                         │      ║
║  │                                                       │      ║
║  │ Without await the code keeps running without          │      ║
║  │ waiting for the result. Looks like it works but       │      ║
║  │ the data never arrives. Silent bug in production.     │      ║
║  │                                                       │      ║
║  │ BAD:  this.service.doThing()                          │      ║
║  │ GOOD: await this.service.doThing()                    │      ║
║  │                                                       │      ║
║  │ RULE: See async? Write await. No exceptions.          │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  2. Concrete classes instead of interfaces                      ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 2 ✗ Round 5 ✗ Round 6 ✗                         │      ║
║  │                                                       │      ║
║  │ If your constructor receives Pool or Redis, your      │      ║
║  │ class is married to that technology. Change DB        │      ║
║  │ and you rewrite the entire class.                     │      ║
║  │                                                       │      ║
║  │ BAD:  constructor(db: Pool, cache: Redis)             │      ║
║  │ GOOD: constructor(store: DataStore, cache: CacheStore)│      ║
║  │                                                       │      ║
║  │ RULE: Dependency type = ALWAYS interface.             │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║                                                                  ║
║  IMPORTANT — APPEARED 1-2 TIMES                                  ║
║                                                                  ║
║  3. Dependencies created inside methods                         ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 1 ✗ (fixed by Round 2 ✓)                        │      ║
║  │                                                       │      ║
║  │ Using new inside a method means the class creates     │      ║
║  │ its own dependencies. You can't swap, mock or         │      ║
║  │ test them. Inject through constructor instead.        │      ║
║  │                                                       │      ║
║  │ BAD:  new StockManager(items).validate()              │      ║
║  │ GOOD: this.stock.validate(items)                      │      ║
║  │                                                       │      ║
║  │ RULE: new inside method = untestable.                 │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  4. Data in constructor instead of method param                 ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 1 ✗                                             │      ║
║  │                                                       │      ║
║  │ Constructor = things that live for the whole class     │      ║
║  │ lifetime (dependencies, config). Method params =      │      ║
║  │ things that change every call (userId, total).        │      ║
║  │                                                       │      ║
║  │ BAD:  new PaymentManager(userId, total).charge()      │      ║
║  │ GOOD: this.payment.charge(userId, total)              │      ║
║  │                                                       │      ║
║  │ Changes every call? → method param                    │      ║
║  │ Same across calls?  → constructor                     │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  5. Strategy created but switch kept                            ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 6 ✗                                             │      ║
║  │                                                       │      ║
║  │ You created the strategy classes but then wrote a     │      ║
║  │ switch to pick between them. That defeats the whole   │      ║
║  │ purpose. The interface IS the switch.                 │      ║
║  │                                                       │      ║
║  │ BAD:  Created StripePayment + PayPalPayment           │      ║
║  │       ...then wrote switch(method) anyway             │      ║
║  │ GOOD: await this.gateway.charge(amount)               │      ║
║  │                                                       │      ║
║  │ RULE: Interface exists? Switch dies.                  │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  6. Half-refactored class                                       ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 6 ✗                                             │      ║
║  │                                                       │      ║
║  │ You refactored processPayment to use the interface    │      ║
║  │ but left refundPayment still using new Stripe()       │      ║
║  │ inside. Partial refactor = inconsistent class.        │      ║
║  │                                                       │      ║
║  │ RULE: Refactoring? Check ALL methods in the class.    │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  7. Interface too fat for new type                              ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 4 ✗                                             │      ║
║  │                                                       │      ║
║  │ MediaManager forced Podcast to implement transcode()  │      ║
║  │ which makes no sense for audio. If a new type         │      ║
║  │ can't fulfill all methods, the interface is too big.  │      ║
║  │                                                       │      ║
║  │ RULE: New type forces dead methods? Split further.    │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  8. Optional method in interface                                ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 6 ✗                                             │      ║
║  │                                                       │      ║
║  │ Making a method optional with ? means some classes    │      ║
║  │ will implement it and some won't. That's a sign       │      ║
║  │ the interface has two responsibilities mixed.         │      ║
║  │                                                       │      ║
║  │ BAD:  refundCharge?(id: string): Promise<string>      │      ║
║  │ GOOD: Split into Chargeable + Refundable              │      ║
║  │                                                       │      ║
║  │ RULE: Optional in interface? Split it.                │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  9. notify() returning channel name (mixed concerns)            ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 2 ✗                                             │      ║
║  │                                                       │      ║
║  │ A method called notify() should notify, not return    │      ║
║  │ what channel it used. That mixes action with          │      ║
║  │ identity. Use a readonly property for the name        │      ║
║  │ and the method purely for the action.                 │      ║
║  │                                                       │      ║
║  │ RULE: One method = one job. Readonly for identity,    │      ║
║  │ method for action.                                    │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  10. Injection ≠ Inversion                                      ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ Round 5 ✗                                             │      ║
║  │                                                       │      ║
║  │ Passing a dep through constructor = Injection (WHERE  │      ║
║  │ it comes from). Using an interface as the type =      │      ║
║  │ Inversion (WHAT TYPE it is). You did injection but    │      ║
║  │ with concrete classes. You need BOTH for DIP.         │      ║
║  │                                                       │      ║
║  │ Injection = WHERE deps come from (constructor) ✓      │      ║
║  │ Inversion = WHAT TYPE they are (interface) ✗          │      ║
║  │ You need BOTH for DIP.                                │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║                                                                  ║
║  SCORES: R1:7 R2:8 R3:6 R4:8.5 R5:6 R6:7                      ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
```

---

## Part 2: Code Review Mistakes (PR #1-2)

```
╔══════════════════════════════════════════════════════════════════╗
║          CODE REVIEW — MISTAKES CHEAT CARD                      ║
╠══════════════════════════════════════════════════════════════════╣
║                                                                  ║
║  CRITICAL — SAME MISTAKES FROM DOJO CARRIED OVER                ║
║                                                                  ║
║  1. Missing await (STILL)                                       ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#1 ✗ PR#2 ✗                                         │      ║
║  │                                                       │      ║
║  │ 5th and 6th time across all exercises. Same bug:      │      ║
║  │ async method called without await. The call fires     │      ║
║  │ but nobody waits for it. This must become muscle      │      ║
║  │ memory: see async, write await.                       │      ║
║  │                                                       │      ║
║  │ BAD:  this.sendNotificationManager.send({ ... })      │      ║
║  │ BAD:  this.couponAnalyticsManager.track(...)          │      ║
║  │                                                       │      ║
║  │ RULE: This one must become automatic.                 │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  2. Concrete classes as deps (STILL)                            ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#2 ✗                                                │      ║
║  │                                                       │      ║
║  │ 4th time. Constructor receives Pool and Redis          │      ║
║  │ directly. Class is locked to those specific           │      ║
║  │ technologies. Every constructor you write: check      │      ║
║  │ if the types are interfaces or concrete classes.      │      ║
║  │                                                       │      ║
║  │ BAD:  constructor(private db: Pool, private redis: Redis)    ║
║  │ GOOD: constructor(store: CouponStore, cache: CacheStore)     ║
║  │                                                       │      ║
║  │ RULE: Every constructor → check the types.            │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  3. new X() inside methods (STILL)                              ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#1 ✗                                                │      ║
║  │                                                       │      ║
║  │ Creating new Twilio() inside a method hides the       │      ║
║  │ dependency. Nobody from outside knows it's there.     │      ║
║  │ Can't mock it, can't swap it, can't test it.         │      ║
║  │                                                       │      ║
║  │ BAD:  async send() { new Twilio(...) }                │      ║
║  │ GOOD: constructor(private twilio: Twilio) {}          │      ║
║  │                                                       │      ║
║  │ RULE: new inside method = hidden dependency.          │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║                                                                  ║
║  NEW MISTAKES — FIRST APPEARANCE                                 ║
║                                                                  ║
║  4. Record<string, string> instead of typed interface           ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#1 ✗                                                │      ║
║  │                                                       │      ║
║  │ Record<string, string> accepts anything. No           │      ║
║  │ autocomplete, no validation, no documentation.        │      ║
║  │ If you know what fields the object has, type them.    │      ║
║  │                                                       │      ║
║  │ BAD:  send(params: Record<string, string>)            │      ║
║  │ GOOD: send(payload: NotificationPayload)              │      ║
║  │                                                       │      ║
║  │ RULE: If you know the shape, type it.                 │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  5. Unnecessary wrapper class                                   ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#1 ✗                                                │      ║
║  │                                                       │      ║
║  │ SendNotificationManager receives a strategy and       │      ║
║  │ just calls .send() on it. The class adds zero         │      ║
║  │ logic. It's a middleman doing nothing. Delete it      │      ║
║  │ and inject the channel strategy directly.             │      ║
║  │                                                       │      ║
║  │ BAD:  SendNotificationManager just proxies to strategy│      ║
║  │ GOOD: Delete it. Inject the channel directly.         │      ║
║  │                                                       │      ║
║  │ RULE: Class that only calls another class = delete.   │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  6. Single strategy instead of Map                              ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#2 ✗                                                │      ║
║  │                                                       │      ║
║  │ Injecting one strategy means only one discount        │      ║
║  │ type works at a time. But the system has multiple     │      ║
║  │ coupon types. Use a Map so the engine can pick        │      ║
║  │ the right strategy based on the coupon type.          │      ║
║  │                                                       │      ║
║  │ BAD:  constructor(private strategy: DiscountStrategy)  │      ║
║  │       → only ONE discount type works at a time        │      ║
║  │ GOOD: constructor(strategies: Map<string, Strategy>)  │      ║
║  │       → all types available, picked by coupon.type    │      ║
║  │                                                       │      ║
║  │ RULE: Multiple variants at runtime? Use a Map.        │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  7. Dependency passed as method param                           ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#2 ✗                                                │      ║
║  │                                                       │      ║
║  │ Passing db as a method argument means every caller    │      ║
║  │ needs to know about the database. That's a leaked     │      ║
║  │ implementation detail. Dependencies go in the         │      ║
║  │ constructor, data goes in the method.                 │      ║
║  │                                                       │      ║
║  │ BAD:  analytics.usage(this.db)  ← db is dependency   │      ║
║  │ GOOD: constructor(private db) {} ← inject once        │      ║
║  │                                                       │      ║
║  │ RULE: Dependency → constructor. Data → method.        │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  8. Mixed responsibilities in one "Manager"                     ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#2 ✗                                                │      ║
║  │                                                       │      ║
║  │ CouponAnalyticsManager did tracking, querying and     │      ║
║  │ reporting. Three reasons to change = three classes.   │      ║
║  │ If analytics changes, reporting shouldn't break.      │      ║
║  │                                                       │      ║
║  │ BAD:  track() + usage() + getCouponReport() in one    │      ║
║  │ GOOD: EventTracker → track()                          │      ║
║  │       CouponReportService → usage(), getReport()      │      ║
║  │                                                       │      ║
║  │ RULE: 2+ reasons to change? Split.                    │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  9. Duplicate filtering logic                                   ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#2 ✗                                                │      ║
║  │                                                       │      ║
║  │ The engine filters items before passing them to the   │      ║
║  │ strategy, then BogoDiscountStrategy filters again.    │      ║
║  │ Double filtering = duplicated logic and risk of       │      ║
║  │ inconsistency. Filter once, trust the input.          │      ║
║  │                                                       │      ║
║  │ RULE: Filter once in the caller. Strategy trusts      │      ║
║  │ the input it receives.                                │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║  10. Reporting not extracted                                    ║
║  ┌───────────────────────────────────────────────────────┐      ║
║  │ PR#1 ✗ PR#2 ✗                                         │      ║
║  │                                                       │      ║
║  │ getHistory() and getStats() left inside the sending   │      ║
║  │ service. getCouponReport() left in the discount       │      ║
║  │ engine. Reporting reads data, processing writes it.   │      ║
║  │ Different directions, different classes.              │      ║
║  │                                                       │      ║
║  │ RULE: Reporting ≠ processing. Always separate.        │      ║
║  └───────────────────────────────────────────────────────┘      ║
║                                                                  ║
║                                                                  ║
║  SCORES: PR#1: 7.5   PR#2: 7                                   ║
║                                                                  ║
║  Improved: SRP splits, Strategy pattern, written analysis       ║
║  Persistent: await, interfaces, reporting extraction            ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
```

---

## 5 Rules That Fix 90% of Mistakes

```
1. async? → ALWAYS await
2. dependency? → interface, NEVER concrete class
3. changes every call? → method param
4. stays the same? → constructor param
5. class has useless methods? → split the interface
```
