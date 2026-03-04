// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface User {
  id: string;
  email: string;
  phone: string;
  slackWebhookUrl: string;
}

const mockUsers: Record<string, User> = {
  "user-abc": {
    id: "user-abc",
    email: "alice@example.com",
    phone: "+34600111222",
    slackWebhookUrl: "https://hooks.slack.com/services/T00/B00/xxx",
  },
  "user-xyz": {
    id: "user-xyz",
    email: "bob@example.com",
    phone: "+34600333444",
    slackWebhookUrl: "https://hooks.slack.com/services/T00/B00/yyy",
  },
};

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("SELECT * FROM users")) return mockUsers[params[0]];
    if (sql.includes("INSERT INTO notification_logs")) {
      console.log(`  [db] Log saved: ${params[1]} -> ${params[0]}`);
      return {};
    }
    return {};
  },
};

const nodemailer = {
  createTransport(_config: object) {
    return {
      async sendMail(opts: { from: string; to: string; subject: string; html: string }) {
        console.log(`  [email] "${opts.subject}" -> ${opts.to}`);
      },
    };
  },
};

class Twilio {
  constructor(private sid: string, private token: string) {}
  messages = {
    async create(opts: { body: string; from: string; to: string }) {
      console.log(`  [sms] "${opts.body}" -> ${opts.to}`);
    },
  };
}

export const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(`  [slack] "${body.text}" -> ${url}`);
  return { ok: true };
};

const process = {
  env: { TWILIO_SID: "AC_mock", TWILIO_TOKEN: "token_mock", TWILIO_PHONE: "+15005550006" },
};

// ============================================================
//  ROUND 2: OCP — The Growing Switch
//  Refactor so adding WhatsApp or Push requires ZERO changes
//  to existing code.
// ============================================================

class NotificationService {
  async notify(userId: string, message: string, channel: string): Promise<void> {
    const user = await db.query(`SELECT * FROM users WHERE id = $1`, [userId]);

    switch (channel) {
      case "email":
        const transporter = nodemailer.createTransport({ host: "smtp.gmail.com", port: 587 });
        await transporter.sendMail({
          from: "noreply@app.com",
          to: user.email,
          subject: "Notification",
          html: `<p>${message}</p>`,
        });
        break;

      case "slack":
        await fetch(user.slackWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: message }),
        });
        break;

      case "sms":
        const twilio = new Twilio(process.env.TWILIO_SID!, process.env.TWILIO_TOKEN!);
        await twilio.messages.create({
          body: message,
          from: process.env.TWILIO_PHONE!,
          to: user.phone,
        });
        break;

      // TODO: push notifications
      // TODO: whatsapp
      default:
        throw new Error(`Unknown channel: ${channel}`);
    }

    await db.query(
      `INSERT INTO notification_logs (user_id, channel, message) VALUES ($1,$2,$3)`,
      [userId, channel, message],
    );
  }
}

// ============================================================
//  USAGE
// ============================================================

const service = new NotificationService();

await service.notify("user-abc", "Your order shipped!", "email");
await service.notify("user-abc", "Your order shipped!", "slack");
await service.notify("user-xyz", "Payment received", "sms");
