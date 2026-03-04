# SOLID Principles — Quick Overview

5 design principles for Object-Oriented Programming (OOP).

Software always changes: new features, bug fixes, refactors... it's in its nature.
These principles guide you to adapt to those changes without ending up with unmaintainable, chaotic code.

Think of building with **LEGO** (SOLID code) vs **stone and cement** (non-SOLID code):
- LEGO: place pieces one by one. Something doesn't fit? Swap it without touching the rest. Extend, reorganize, and improve on what you already have.
- Stone: everything is glued together. Mess up one wall and you tear down the whole thing. A small change can mean demolishing half the building.

---

## S — Single Responsibility Principle

> A class should have **one responsibility** and **one reason to change**.

If you need "and" to describe your class ("it does X **and** Y **and** Z"), it's already wrong. A `User` class shouldn't handle payments, send emails, and validate data.

**Analogy — The Restaurant:**
A restaurant where the waiter does everything — greets guests, takes orders, cooks, serves food, and handles the bill — is total chaos. In a real restaurant, each person has a clear role: the chef cooks, the waiter takes orders, the host greets guests. If the chef gets sick, you hire another chef without touching the waiter. That's Single Responsibility.

---

## O — Open/Closed Principle

> A class should be **open for extension** but **closed for modification**.

If it already works, don't touch it to add more things — more code, more mess, more chance of breaking.

Use the **Strategy Pattern**: create an interface, implement each strategy in its own class, and inject it through the constructor. You extend without modifying.

**Red flag:** a `switch` or `if/else` that grows every time you add something new.

**Analogy — The Power Outlet:**
You have a wall outlet and a charger with a different plug. You don't tear the wall apart to change every outlet in the house. You grab an adapter. A fan with another plug type? Another adapter. The outlet never changes (closed), but you can plug in anything through adapters (open for extension).

---

## L — Liskov Substitution Principle

> A child class that inherits from a parent must be able to **replace it without causing failures**.

If it inherits, it's supposed to maintain the same properties and behaviors.

When inheritance doesn't fit, use **composition**. Ask: "Does this **have** an X?" instead of "**Is** this an X?"

**Red flag:** a child class returns `null` or throws an error because it can't fulfill the parent's behavior — the inheritance design is wrong.

**Analogy — The Restaurant (again):**
A base class `Employee` with a `serveCustomer()` method. The Waiter serves customers, the Host does too. Both can substitute `Employee` without issues. But the Chef doesn't serve customers. Force him to inherit `serveCustomer()` and he'll `throw Error("I cook, I don't serve")`. That breaks Liskov. Solution: don't force that inheritance — create a different structure for Chef.

---

## I — Interface Segregation Principle

> Don't force classes to implement methods they don't use.

Focus on what they **can do**, not what they **are**.

Small, focused interfaces are always better than one giant interface with too many responsibilities.

**Red flag:** a method returns `0`, `null`, `undefined`, or throws an error because it doesn't apply — the interface is doing too much.

**Analogy — The Remote Control:**
You buy a universal remote with 100 buttons. You only use 5 for your TV. The rest clutter, confuse, and serve no purpose. A remote with just the 5 buttons you need — power, volume up, volume down, channel up, channel down — would be much better. Small, focused, no junk.

### LSP vs ISP — The Difference

- **LSP** — You implement something you **can't do**. Dangerous: can break in production with `throw Error` or unexpected behavior.
- **ISP** — You implement something you **don't need**. Doesn't break, but it's noise: methods returning `null` or `0` for no reason.

In one sentence:
- LSP: split so nobody can **LIE** (promise something they can't deliver)
- ISP: split so nobody implements **JUNK** (carry useless baggage)

Fix for both: smaller, more focused interfaces and classes.

---

## D — Dependency Inversion Principle

> Business logic must **never depend on concrete details** like MySQL, Redis, or Postgres directly.

1. **Injection:** pass dependencies through the constructor. The class creates nothing internally — it receives everything from outside. Switch from Postgres to MySQL or want to test with a FakeDB? Don't touch the class.
2. **Inversion:** in the constructor, don't use concrete classes — use interfaces. Instead of receiving `MongoDB` or `Redis`, receive a `DBInterface` that either can implement.

**Analogy — The Online Store:**
Your `CheckoutService` only knows it has a `PaymentProcessor`. It doesn't care how payment works internally. Switch from Stripe to PayPal? Change the implementation — the checkout never notices. Want to test? Inject a `FakeProcessor`. Everything works because the logic depends on the abstraction, not the detail.
