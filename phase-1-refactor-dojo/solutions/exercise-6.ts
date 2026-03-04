// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface Payment {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  method: string;
  status: "pending" | "completed" | "failed" | "refunded";
  createdAt: Date;
}

interface FraudCheck {
  riskScore: number;
  approved: boolean;
  reasons: string[];
}

const mockPayments: Record<string, Payment> = {};

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("INSERT INTO payments")) {
      const payment: Payment = {
        id: params[0],
        userId: params[1],
        amount: params[2],
        currency: params[3],
        method: params[4],
        status: params[5],
        createdAt: new Date(),
      };
      mockPayments[payment.id] = payment;
      console.log(`  [db] Saved payment ${payment.id}`);
      return payment;
    }
    if (sql.includes("UPDATE payments SET status")) {
      if (mockPayments[params[1]]) mockPayments[params[1]].status = params[0];
      console.log(`  [db] Updated ${params[1]} → ${params[0]}`);
      return {};
    }
    if (sql.includes("SELECT * FROM payments")) {
      console.log(`  [db] Fetched payment ${params[0]}`);
      return mockPayments[params[0]] ?? null;
    }
    return {};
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
}

class PayPal {
  constructor(
    private clientId: string,
    private secret: string,
  ) {
    console.log(`  [paypal] Initialized`);
  }
  async createPayment(amount: number, currency: string) {
    console.log(`  [paypal] Payment ${amount} ${currency}`);
    return { id: "PAY-" + Math.random().toString(36).slice(2, 10) };
  }
  async refundPayment(paymentId: string) {
    console.log(`  [paypal] Refund ${paymentId}`);
    return { id: "REF-" + Math.random().toString(36).slice(2, 10) };
  }
}

const process = {
  env: {
    STRIPE_KEY: "sk_test_xxx",
    PAYPAL_CLIENT: "client_xxx",
    PAYPAL_SECRET: "secret_xxx",
    FRAUD_API_KEY: "fraud_xxx",
    SMTP_HOST: "smtp.gmail.com",
  },
};

// ============================================================
//  EXERCISE — Find ALL SOLID violations and refactor
// ============================================================

// ============================================================
//  INTERFACES — depend on these, never on concrete classes
// ============================================================

interface FraudChecker {
  check(userId: string, amount: number, currency: string): Promise<FraudCheck>;
}

interface PaymentGateway {
  readonly method: string;
  charge(amount: number, currency: string, userId: string): Promise<string>;
  refund(chargeId: string): Promise<string>;
}

interface PaymentRepository {
  save(payment: Payment): Promise<void>;
  findById(id: string): Promise<Payment | null>;
  updateStatus(id: string, status: Payment["status"]): Promise<void>;
}

interface ReceiptMailer {
  sendReceipt(email: string, payment: Payment, chargeId: string): Promise<void>;
  sendRefundNotice(email: string, payment: Payment): Promise<void>;
}

interface EventTracker {
  track(event: string, data: Record<string, any>): Promise<void>;
}

interface UserLookup {
  getEmail(userId: string): Promise<string>;
}

// ============================================================
//  IMPLEMENTATIONS — concrete classes implement interfaces
// ============================================================

class ApiFraudChecker implements FraudChecker {
  constructor(private apiKey: string) {}

  async check(
    userId: string,
    amount: number,
    currency: string,
  ): Promise<FraudCheck> {
    const response = await fetch("https://fraud-api.example.com/check", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ userId, amount, currency }),
    });
    return response.json();
  }
}

class StripeGateway implements PaymentGateway {
  readonly method = "stripe";

  constructor(private stripe: Stripe) {}

  async charge(
    amount: number,
    currency: string,
    userId: string,
  ): Promise<string> {
    const result = await this.stripe.charges.create({
      amount: Math.round(amount * 100),
      currency,
      customer: userId,
    });
    return result.id;
  }

  async refund(chargeId: string): Promise<string> {
    const result = await this.stripe.refunds.create({ charge: chargeId });
    return result.id;
  }
}

class PayPalGateway implements PaymentGateway {
  readonly method = "paypal";

  constructor(private paypal: PayPal) {}

  async charge(amount: number, currency: string): Promise<string> {
    const result = await this.paypal.createPayment(amount, currency);
    return result.id;
  }

  async refund(paymentId: string): Promise<string> {
    const result = await this.paypal.refundPayment(paymentId);
    return result.id;
  }
}

class DbPaymentRepository implements PaymentRepository {
  async save(payment: Payment): Promise<void> {
    await db.query(
      "INSERT INTO payments (id, user_id, amount, currency, method, status) VALUES ($1,$2,$3,$4,$5,$6)",
      [
        payment.id,
        payment.userId,
        payment.amount,
        payment.currency,
        payment.method,
        payment.status,
      ],
    );
  }

  async findById(id: string): Promise<Payment | null> {
    return db.query("SELECT * FROM payments WHERE id = $1", [id]);
  }

  async updateStatus(id: string, status: Payment["status"]): Promise<void> {
    await db.query("UPDATE payments SET status = $1 WHERE id = $2", [
      status,
      id,
    ]);
  }
}

class EmailReceiptMailer implements ReceiptMailer {
  constructor(private smtpHost: string) {}

  private async send(to: string, subject: string, html: string): Promise<void> {
    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
      host: this.smtpHost,
      port: 587,
    });
    await transporter.sendMail({ from: "billing@app.com", to, subject, html });
  }

  async sendReceipt(
    email: string,
    payment: Payment,
    chargeId: string,
  ): Promise<void> {
    await this.send(
      email,
      `Receipt for payment ${payment.id}`,
      `<p>You paid ${payment.currency} ${payment.amount}. Transaction: ${chargeId}</p>`,
    );
  }

  async sendRefundNotice(email: string, payment: Payment): Promise<void> {
    await this.send(
      email,
      `Refund for payment ${payment.id}`,
      `<p>Your payment of ${payment.currency} ${payment.amount} has been refunded.</p>`,
    );
  }
}

class HttpEventTracker implements EventTracker {
  async track(event: string, data: Record<string, any>): Promise<void> {
    await fetch("https://analytics.example.com/events", {
      method: "POST",
      body: JSON.stringify({ event, ...data }),
    });
  }
}

class DbUserLookup implements UserLookup {
  async getEmail(userId: string): Promise<string> {
    const user = await db.query("SELECT email FROM users WHERE id = $1", [
      userId,
    ]);
    return user.email;
  }
}

// ============================================================
//  SERVICES — depend ONLY on interfaces
// ============================================================

class PaymentProcessor {
  constructor(
    private fraud: FraudChecker,
    private gateway: PaymentGateway,
    private repo: PaymentRepository,
    private mailer: ReceiptMailer,
    private analytics: EventTracker,
    private users: UserLookup,
  ) {}

  async processPayment(
    userId: string,
    amount: number,
    currency: string,
  ): Promise<Payment> {
    // Fraud check
    const fraudResult = await this.fraud.check(userId, amount, currency);
    if (!fraudResult.approved) {
      throw new Error(`Payment blocked: ${fraudResult.reasons.join(", ")}`);
    }

    // Charge — NO switch, just call the interface
    const chargeId = await this.gateway.charge(amount, currency, userId);

    // Save
    const payment: Payment = {
      id: "pay_" + Math.random().toString(36).slice(2, 10),
      userId,
      amount,
      currency,
      method: this.gateway.method,
      status: "completed",
      createdAt: new Date(),
    };
    await this.repo.save(payment);

    // Notify
    const email = await this.users.getEmail(userId);
    await this.mailer.sendReceipt(email, payment, chargeId);

    // Track
    await this.analytics.track("payment_completed", {
      userId,
      amount,
      currency,
      method: this.gateway.method,
    });

    return payment;
  }

  async refundPayment(paymentId: string): Promise<void> {
    const payment = await this.repo.findById(paymentId);
    if (!payment) throw new Error("Payment not found");

    // Refund — NO switch, same interface
    await this.gateway.refund(paymentId);

    // Update status
    await this.repo.updateStatus(paymentId, "refunded");

    // Notify
    const email = await this.users.getEmail(payment.userId);
    await this.mailer.sendRefundNotice(email, payment);
  }
}

// Reporting is a SEPARATE responsibility (SRP)
class PaymentReportService {
  constructor(private repo: PaymentRepository) {}

  async getReport(
    userId: string,
  ): Promise<{ total: number; count: number; methods: string[] }> {
    // In real code, repo would have a findByUser method
    const result = await db.query("SELECT * FROM payments WHERE user_id = $1", [
      userId,
    ]);
    const payments: Payment[] = Array.isArray(result)
      ? result
      : [result].filter(Boolean);
    return {
      total: payments.reduce((sum, p) => sum + p.amount, 0),
      count: payments.length,
      methods: [...new Set(payments.map((p) => p.method))],
    };
  }
}

// ============================================================
//  PRODUCTION USAGE
// ============================================================

const stripeProcessor = new PaymentProcessor(
  new ApiFraudChecker(process.env.FRAUD_API_KEY),
  new StripeGateway(new Stripe(process.env.STRIPE_KEY)),
  new DbPaymentRepository(),
  new EmailReceiptMailer(process.env.SMTP_HOST),
  new HttpEventTracker(),
  new DbUserLookup(),
);

export const payment = await stripeProcessor.processPayment(
  "user-abc",
  99.99,
  "eur",
);

console.log(`  Payment: ${payment.id} — ${payment.status}`);

await stripeProcessor.refundPayment(payment.id);

// PayPal? Just swap the gateway — ZERO changes to PaymentProcessor
const paypalProcessor = new PaymentProcessor(
  new ApiFraudChecker(process.env.FRAUD_API_KEY),
  new PayPalGateway(
    new PayPal(process.env.PAYPAL_CLIENT, process.env.PAYPAL_SECRET),
  ),
  new DbPaymentRepository(),
  new EmailReceiptMailer(process.env.SMTP_HOST),
  new HttpEventTracker(),
  new DbUserLookup(),
);

// Reporting — separate service, separate responsibility
const reports = new PaymentReportService(new DbPaymentRepository());
const report = await reports.getReport("user-abc");
console.log(`  Report: ${report.count} payments, €${report.total}`);
