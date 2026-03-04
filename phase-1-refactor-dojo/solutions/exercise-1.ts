//  MOCK DATA & STUBS — do not modify this section

interface CartItem {
  productId: string;
  quantity: number;
}

interface Order {
  id: string;
  userId: string;
  items: CartItem[];
  total: number;
  status: string;
}

const mockProducts: Record<string, { stock: number; price: number }> = {
  "prod-001": { stock: 10, price: 29.99 },
  "prod-002": { stock: 5, price: 49.99 },
  "prod-003": { stock: 0, price: 9.99 },
};

const mockUsers: Record<string, { email: string; stripe_customer_id: string }> =
  {
    "user-abc": {
      email: "alice@example.com",
      stripe_customer_id: "cus_alice123",
    },
    "user-xyz": { email: "bob@example.com", stripe_customer_id: "cus_bob456" },
  };

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("SELECT stock")) {
      const product = mockProducts[params[0]];
      if (!product) throw new Error(`Product not found: ${params[0]}`);
      return product;
    }

    if (sql.includes("SELECT price")) {
      const product = mockProducts[params[0]];
      if (!product) throw new Error(`Product not found: ${params[0]}`);
      return product;
    }

    if (sql.includes("SELECT stripe_customer_id")) {
      const user = mockUsers[params[0]];
      if (!user) throw new Error(`User not found: ${params[0]}`);
      return user;
    }

    if (sql.includes("SELECT email")) {
      const user = mockUsers[params[0]];
      if (!user) throw new Error(`User not found: ${params[0]}`);
      return user;
    }

    if (sql.includes("INSERT INTO orders")) {
      console.log(`  [db] Order saved:`, params[0]);
      return {};
    }
    return {};
  },
};

// --- Fake Stripe ---
class Stripe {
  constructor(private key: string) {}
  charges = {
    async create(opts: { amount: number; currency: string; customer: string }) {
      console.log(
        `  [stripe] Charged ${opts.amount / 100} ${opts.currency.toUpperCase()} to customer ${opts.customer}`,
      );
      return { id: "ch_mock_" + Math.random().toString(36).slice(2) };
    },
  };
}

// --- Fake nodemailer ---
const nodemailer = {
  createTransport(_config: object) {
    return {
      async sendMail(opts: {
        from: string;
        to: string;
        subject: string;
        html: string;
      }) {
        console.log(`  [email] "${opts.subject}" → ${opts.to}`);
      },
    };
  },
};

// --- Fake fetch ---
export const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(
    `  [analytics] Event "${body.event}" for user ${body.userId} — total €${body.total}`,
  );
  return { ok: true };
};

// --- Fake process.env ---
const process = { env: { STRIPE_KEY: "sk_test_mock" } };

// ============================================================

class StockValidator {
  async validate(items: CartItem[]): Promise<void> {
    for (const item of items) {
      const product = await db.query(
        `SELECT stock FROM products WHERE id = $1`,
        [item.productId],
      );
      if (product.stock < item.quantity)
        throw new Error(`Product ${item.productId} out of stock`);
    }
  }
}

class PriceCalculator {
  async calculate(items: CartItem[]): Promise<number> {
    let subtotal = 0;
    for (const item of items) {
      const product = await db.query(
        `SELECT price FROM products WHERE id = $1`,
        [item.productId],
      );
      subtotal += product.price * item.quantity;
    }
    return subtotal + subtotal * 0.21;
  }
}

class PaymentGateway {
  constructor(private stripe: Stripe) {} // dep: doesn't change

  async charge(userId: string, total: number): Promise<void> {
    const user = await db.query(
      `SELECT stripe_customer_id FROM users WHERE id = $1`,
      [userId],
    );
    await this.stripe.charges.create({
      amount: Math.round(total * 100),
      currency: "eur",
      customer: user.stripe_customer_id,
    });
  }
}

class OrderRepository {
  private orders: Order[] = [];

  async save(order: Order): Promise<void> {
    await db.query(
      `INSERT INTO orders (id, user_id, items, total, status) VALUES ($1,$2,$3,$4,$5)`,
      [
        order.id,
        order.userId,
        JSON.stringify(order.items),
        order.total,
        order.status,
      ],
    );
    this.orders.push(order);
  }
}

class OrderMailer {
  async sendConfirmation(userId: string, order: Order): Promise<void> {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 587,
    });
    const user = await db.query(`SELECT email FROM users WHERE id = $1`, [
      userId,
    ]);
    await transporter.sendMail({
      from: "shop@example.com",
      to: user.email,
      subject: "Order Confirmed!",
      html: `<h1>Thanks!</h1><p>Order #${order.id} for €${order.total} confirmed.</p>`,
    });
  }
}

class AnalyticsTracker {
  async track(userId: string, total: number, itemCount: number): Promise<void> {
    await fetch("https://analytics.example.com/api/events", {
      method: "POST",
      body: JSON.stringify({
        event: "order_placed",
        userId,
        total,
        items: itemCount,
      }),
    });
  }
}

class OrderManager {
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
    const total = await this.pricing.calculate(items);
    await this.payment.charge(userId, total);

    const order: Order = {
      id: crypto.randomUUID(),
      userId,
      items,
      total,
      status: "confirmed",
    };
    await this.repo.save(order);

    await this.mailer.sendConfirmation(userId, order);
    await this.analytics.track(userId, total, items.length);

    return order;
  }
}

// 1. Create dependencies (once, at app startup)
const stock = new StockValidator();
const pricing = new PriceCalculator();
const payment = new PaymentGateway(new Stripe(process.env.STRIPE_KEY!));
const repo = new OrderRepository();
const mailer = new OrderMailer();
const analytics = new AnalyticsTracker();

// 2. Inject them into OrderManager (once)
const manager = new OrderManager(
  stock,
  pricing,
  payment,
  repo,
  mailer,
  analytics,
);

// 3. Use it as many times as you want — same instance, different data
const order1 = await manager.placeOrder("user-abc", [
  { productId: "prod-001", quantity: 2 },
  { productId: "prod-002", quantity: 1 },
]);

const order2 = await manager.placeOrder("user-xyz", [
  { productId: "prod-001", quantity: 5 },
]);

// Same manager, same dependencies, different data each time ✅
