// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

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

const mockUsers: Record<string, { email: string; stripe_customer_id: string }> = {
  "user-abc": { email: "alice@example.com", stripe_customer_id: "cus_alice123" },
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

class Stripe {
  constructor(private key: string) {}
  charges = {
    async create(opts: { amount: number; currency: string; customer: string }) {
      console.log(`  [stripe] Charged ${opts.amount / 100} ${opts.currency.toUpperCase()} to customer ${opts.customer}`);
      return { id: "ch_mock_" + Math.random().toString(36).slice(2) };
    },
  };
}

const nodemailer = {
  createTransport(_config: object) {
    return {
      async sendMail(opts: { from: string; to: string; subject: string; html: string }) {
        console.log(`  [email] "${opts.subject}" -> ${opts.to}`);
      },
    };
  },
};

export const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(`  [analytics] Event "${body.event}" for user ${body.userId} — total €${body.total}`);
  return { ok: true };
};

const process = { env: { STRIPE_KEY: "sk_test_mock" } };

// ============================================================
//  ROUND 1: SRP — The God Method
//  Refactor this class. One method does EVERYTHING.
//  How many responsibilities can you spot?
// ============================================================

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
      amount: Math.round(total * 100),
      currency: "eur",
      customer: user.stripe_customer_id,
    });

    // 4. Save order
    const order: Order = { id: crypto.randomUUID(), userId, items, total, status: "confirmed" };
    await db.query(
      `INSERT INTO orders (id, user_id, items, total, status) VALUES ($1,$2,$3,$4,$5)`,
      [order.id, order.userId, JSON.stringify(order.items), order.total, order.status],
    );
    this.orders.push(order);

    // 5. Send confirmation email
    const transporter = nodemailer.createTransport({ host: "smtp.gmail.com", port: 587 });
    const userEmail = await db.query(`SELECT email FROM users WHERE id = $1`, [userId]);
    await transporter.sendMail({
      from: "shop@example.com",
      to: userEmail.email,
      subject: "Order Confirmed!",
      html: `<h1>Thanks!</h1><p>Order #${order.id} for €${total} confirmed.</p>`,
    });

    // 6. Update analytics
    await fetch("https://analytics.example.com/api/events", {
      method: "POST",
      body: JSON.stringify({ event: "order_placed", userId, total, items: items.length }),
    });

    return order;
  }
}

// ============================================================
//  USAGE
// ============================================================

const manager = new OrderManager();

const order1 = await manager.placeOrder("user-abc", [
  { productId: "prod-001", quantity: 2 },
  { productId: "prod-002", quantity: 1 },
]);

const order2 = await manager.placeOrder("user-xyz", [
  { productId: "prod-001", quantity: 5 },
]);
