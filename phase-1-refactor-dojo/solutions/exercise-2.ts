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
      console.log(`  [db] Log saved: ${params[1]} → ${params[0]}`);
      return {};
    }
    return {};
  },
};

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

class Twilio {
  constructor(
    private sid: string,
    private token: string,
  ) {}
  messages = {
    async create(opts: { body: string; from: string; to: string }) {
      console.log(`  [sms] "${opts.body}" → ${opts.to}`);
    },
  };
}

export const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(`  [slack] "${body.text}" → ${url}`);
  return { ok: true };
};

const process = {
  env: {
    TWILIO_SID: "AC_mock",
    TWILIO_TOKEN: "token_mock",
    TWILIO_PHONE: "+15005550006",
  },
};

// ============================================================
//  INTERFACE — the contract all channels must follow
//  Adding a new channel = implement this interface, nothing else
// ============================================================

interface NotificationChannel {
  readonly name: string; // identifies the channel for logging
  send(user: User, message: string): Promise<void>; // the only job: SEND the notification
}

// ============================================================
//  CHANNELS — each class = one channel, one responsibility
//  To add WhatsApp/Push: create a new class, touch nothing else
// ============================================================

class EmailChannel implements NotificationChannel {
  readonly name = "email";

  async send(user: User, message: string): Promise<void> {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 587,
    });
    await transporter.sendMail({
      from: "noreply@app.com",
      to: user.email,
      subject: "Notification",
      html: `<p>${message}</p>`,
    });
  }
}

class SlackChannel implements NotificationChannel {
  readonly name = "slack";

  async send(user: User, message: string): Promise<void> {
    await fetch(user.slackWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message }),
    });
  }
}

class SmsChannel implements NotificationChannel {
  readonly name = "sms";

  async send(user: User, message: string): Promise<void> {
    const twilio = new Twilio(
      process.env.TWILIO_SID!,
      process.env.TWILIO_TOKEN!,
    );
    await twilio.messages.create({
      body: message,
      from: process.env.TWILIO_PHONE!,
      to: user.phone,
    });
  }
}

// New channel — zero changes to anything above
class WhatsAppChannel implements NotificationChannel {
  readonly name = "whatsapp";

  async send(user: User, message: string): Promise<void> {
    console.log(`[whatsapp] "${message}" → ${user.phone}`);
  }
}

// ============================================================
//  LOGGER — logging is its own responsibility (SRP)
//  Separated so channels only worry about SENDING
// ============================================================

class NotificationLogger {
  async log(userId: string, channel: string, message: string): Promise<void> {
    await db.query(
      `INSERT INTO notification_logs (user_id, channel, message) VALUES ($1,$2,$3)`,
      [userId, channel, message],
    );
  }
}

// ============================================================
//  SERVICE — the orchestrator
//  Closed for modification: doesn't know about email/slack/sms
//  Open for extension: accepts any NotificationChannel
//  Dependencies injected via constructor (DIP)
// ============================================================

class NotificationService {
  private channels: Map<string, NotificationChannel>;

  constructor(
    channels: NotificationChannel[], // dep: all available channels
    private logger: NotificationLogger, // dep: the logger
  ) {
    // Build a lookup map: "email" → EmailChannel, "slack" → SlackChannel, etc.
    this.channels = new Map(channels.map((ch) => [ch.name, ch]));
  }

  async notify(
    userId: string,
    message: string,
    channelName: string,
  ): Promise<void> {
    const user = await db.query(`SELECT * FROM users WHERE id = $1`, [userId]);

    const channel = this.channels.get(channelName);
    if (!channel) throw new Error(`Unknown channel: ${channelName}`);

    await channel.send(user, message); // delegate to the right channel
    await this.logger.log(userId, channel.name, message); // log after sending
  }
}

// ============================================================
//  USAGE — create once, reuse forever
// ============================================================

// 1. Wire up dependencies (once at app startup)
const service = new NotificationService(
  [
    new EmailChannel(),
    new SlackChannel(),
    new SmsChannel(),
    new WhatsAppChannel(),
  ],
  new NotificationLogger(),
);

// 2. Call it — same instance, different data each time
await service.notify("user-abc", "Your order shipped!", "email");
await service.notify("user-abc", "Your order shipped!", "slack");
await service.notify("user-xyz", "Payment received", "sms");
await service.notify("user-xyz", "Welcome!", "whatsapp");

// Output:
//   [email] "Notification" → alice@example.com
//   [db] Log saved: email → user-abc
//   [slack] "Your order shipped!" → https://hooks.slack.com/...
//   [db] Log saved: slack → user-abc
//   [sms] "Payment received" → +34600333444
//   [db] Log saved: sms → user-xyz
//   [whatsapp] "Welcome!" → +34600333444
//   [db] Log saved: whatsapp → user-xyz
