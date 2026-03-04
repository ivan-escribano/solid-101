// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface PaymentResult {
  id: string;
  status: string;
}

interface RefundResult {
  id: string;
  status: string;
}

const mockPayments: Record<string, any> = {};

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("INSERT INTO payments")) {
      mockPayments[params[0]] = { id: params[0], amount: params[1], status: params[2] ?? "completed" };
      console.log(`  [db] Saved payment ${params[0]}`);
      return {};
    }
    if (sql.includes("UPDATE payments SET status")) {
      if (mockPayments[params[1]]) mockPayments[params[1]].status = params[0];
      console.log(`  [db] Updated ${params[1]} -> ${params[0]}`);
      return {};
    }
    if (sql.includes("INSERT INTO audit_log")) {
      console.log(`  [audit] ${params[0]}: ${params[1]}`);
      return {};
    }
    if (sql.includes("SELECT * FROM payments")) {
      return mockPayments[params[0]] ?? null;
    }
    if (sql.includes("SELECT COUNT")) {
      return { rows: [{ count: 3 }] };
    }
    return { rows: [] };
  },
};

class Stripe {
  constructor(private key: string) {
    console.log(`  [stripe] Initialized`);
  }
  charges = {
    async create(opts: any) {
      console.log(`  [stripe] Charged ${opts.amount} ${opts.currency}`);
      return { id: "ch_" + Math.random().toString(36).slice(2, 10) };
    },
  };
  refunds = {
    async create(opts: any) {
      console.log(`  [stripe] Refunded charge ${opts.charge}`);
      return { id: "re_" + Math.random().toString(36).slice(2, 10) };
    },
  };
  balance = {
    async retrieve() {
      return { available: [{ amount: 50000 }] };
    },
  };
}

const nodemailer = {
  createTransport(_config: object) {
    return {
      async sendMail(opts: any) {
        console.log(`  [email] "${opts.subject}" -> ${opts.to}`);
      },
    };
  },
};

const fetch = async (url: string, opts?: RequestInit) => {
  if (opts?.body) {
    const body = JSON.parse(opts.body as string);
    console.log(`  [fetch] ${body.event ?? "request"} -> ${url.slice(0, 40)}...`);
  } else {
    console.log(`  [fetch] GET ${url.slice(0, 40)}...`);
  }
  return { ok: true, json: async () => ({ result: 1.08 }) };
};

const pdfBuffer = Buffer.from("fake-pdf-content");

const process = { env: { STRIPE_KEY: "sk_test_xxx" } };

// ============================================================
//  ROUND 6: MIX — The Real-World Mess
//  Find ALL SOLID violations and refactor.
//  This is what real legacy code looks like: multiple
//  violations stacked together.
// ============================================================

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

    // Mixed: payment + DB + audit in one method
    await db.query(
      `INSERT INTO payments (id, amount, status) VALUES ($1,$2,'completed')`,
      [charge.id, amount],
    );
    await db.query(
      `INSERT INTO audit_log (event, data) VALUES ('charge', $1)`,
      [JSON.stringify({ amount, currency })],
    );

    return { id: charge.id, status: "completed" };
  }

  async refund(paymentId: string, amount: number) {
    const stripe = new Stripe(process.env.STRIPE_KEY!);
    const refund = await stripe.refunds.create({ charge: paymentId, amount });
    await db.query(`UPDATE payments SET status = 'refunded' WHERE id = $1`, [paymentId]);
    await db.query(
      `INSERT INTO audit_log (event, data) VALUES ('refund', $1)`,
      [JSON.stringify({ paymentId, amount })],
    );
    return { id: refund.id, status: "refunded" };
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
    const transporter = nodemailer.createTransport({ host: "smtp.gmail.com", port: 587 });
    await transporter.sendMail({
      from: "billing@app.com",
      to: email,
      subject: "Receipt",
      attachments: [{ filename: "receipt.pdf", content: pdf }],
    });
  }

  async validateFraud(amount: number, userId: string) {
    if (amount > 10000) return false;
    const recent = await db.query(
      `SELECT COUNT(*) FROM payments WHERE user_id = $1 AND created_at > NOW() - '1 hour'::interval`,
      [userId],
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
  async charge(amount: number, currency: string, source: string) {
    console.log(`  [crypto] Charged ${amount} ${currency}`);
    return { id: "crypto_" + Math.random().toString(36).slice(2, 10), status: "completed" };
  }

  async refund(paymentId: string, amount: number) {
    throw new Error("Crypto payments cannot be refunded"); // LSP violation!
  }

  async getBalance() {
    console.log(`  [crypto] Balance check`);
    return 12345;
  }

  // DEAD CODE — crypto doesn't need PDF/email/fraud
  async generateInvoicePDF(paymentId: string) { return Buffer.from(""); }
  async sendReceiptEmail(paymentId: string, email: string) { /* copy-paste */ }
  async validateFraud(amount: number, userId: string) { return true; }
  async getExchangeRate(from: string, to: string) {
    const res = await fetch(`https://api.exchangerate.host/convert?from=${from}&to=${to}`);
    const data = await res.json();
    return data.result;
  }
}

// ============================================================
//  USAGE
// ============================================================

const stripe = new StripeProcessor();

const payment = await stripe.charge(4999, "eur", "src_visa");
console.log(`  Payment: ${payment.id}`);

await stripe.sendReceiptEmail(payment.id, "alice@example.com");

const balance = await stripe.getBalance();
console.log(`  Balance: ${balance}`);

const rate = await stripe.getExchangeRate("EUR", "USD");
console.log(`  EUR/USD: ${rate}`);

// Crypto — works for charge, but...
const crypto = new CryptoProcessor();
const cryptoPayment = await crypto.charge(100, "btc", "wallet_abc");
// await crypto.refund(cryptoPayment.id, 100); // BOOM! "Crypto payments cannot be refunded"
