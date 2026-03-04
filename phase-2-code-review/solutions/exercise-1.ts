// ============================================================
//  TYPES & INTERFACES
// ============================================================

interface User {
  id: string;
  email: string;
  phone: string;
  pushToken: string;
}

// ============================================================
//  INTERFACES — depend on these, never concrete classes
// ============================================================

interface NotificationChannel {
  readonly name: string;
  send(payload: NotificationPayload): Promise<void>;
}

interface NotificationPayload {
  email: string;
  phone: string;
  pushToken: string;
  message: string;
  priority: string;
}

interface NotificationLogger {
  log(
    userId: string,
    type: string,
    message: string,
    status: string,
    attempt: number,
  ): Promise<void>;
}

interface EventTracker {
  track(event: string, data: Record<string, any>): Promise<void>;
}

interface UserRepository {
  findById(userId: string): Promise<User>;
}

// ============================================================
//  DEPENDENCIES (mocked for this example)
// ============================================================

interface Twilio {
  messages: {
    create(options: { body: string; from: string; to: string }): Promise<void>;
  };
}

// Mock database
const db = {
  query: async (sql: string, params: any[]) => {
    // Mock implementation
    return {
      id: params[0],
      email: "user@example.com",
      phone: "+1234567890",
      pushToken: "token123",
    };
  },
};

// Mock Twilio client
class MockTwilio implements Twilio {
  messages = {
    create: async (options: { body: string; from: string; to: string }) => {
      // Mock SMS sending
      console.log(`SMS sent to ${options.to}: ${options.body}`);
    },
  };

  constructor(accountSid: string, authToken: string) {
    // Mock constructor - would use real credentials in production
  }
}

// ============================================================
//  IMPLEMENTATIONS
// ============================================================

// Each channel receives its dependency via constructor (DIP ✅)
// No `new Twilio()` or `require('nodemailer')` inside methods

class EmailChannel implements NotificationChannel {
  readonly name = "email";

  constructor(private transporter: any) {} // injected, not created inside

  async send(payload: NotificationPayload): Promise<void> {
    await this.transporter.sendMail({
      from: "app@example.com",
      to: payload.email,
      subject:
        payload.priority === "high" ? "🚨 " + payload.message : payload.message,
      html: `<p>${payload.message}</p>`,
    });
  }
}

class SmsChannel implements NotificationChannel {
  readonly name = "sms";

  constructor(private twilio: Twilio) {} // injected, not created inside

  async send(payload: NotificationPayload): Promise<void> {
    await this.twilio.messages.create({
      body: payload.message,
      from: process.env.TWILIO_PHONE!,
      to: payload.phone,
    });
  }
}

class PushChannel implements NotificationChannel {
  readonly name = "push";

  async send(payload: NotificationPayload): Promise<void> {
    await fetch("https://push-api.example.com/send", {
      method: "POST",
      body: JSON.stringify({
        token: payload.pushToken,
        title: "Notification",
        body: payload.message,
        priority: payload.priority,
      }),
    });
  }
}

class DbNotificationLogger implements NotificationLogger {
  async log(
    userId: string,
    type: string,
    message: string,
    status: string,
    attempt: number,
  ): Promise<void> {
    await db.query(
      "INSERT INTO notification_logs (user_id, type, message, status, attempt) VALUES ($1,$2,$3,$4,$5)",
      [userId, type, message, status, attempt],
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

class DbUserRepository implements UserRepository {
  async findById(userId: string): Promise<User> {
    return await db.query("SELECT * FROM users WHERE id = $1", [userId]);
  }
}

// ============================================================
//  SERVICE — depends ONLY on interfaces
// ============================================================

class NotificationService {
  constructor(
    private channels: Map<string, NotificationChannel>, // Map, not single strategy
    private logger: NotificationLogger, // interface, not class
    private tracker: EventTracker, // interface, not class
    private users: UserRepository, // interface, not class
    private maxRetries: number = 3,
  ) {}

  async notify(
    userId: string,
    message: string,
    channelName: string,
    priority: string,
  ): Promise<void> {
    const user = await this.users.findById(userId);

    const channel = this.channels.get(channelName);
    if (!channel) throw new Error(`Unknown channel: ${channelName}`);

    const payload: NotificationPayload = {
      email: user.email,
      phone: user.phone,
      pushToken: user.pushToken,
      message,
      priority,
    };

    // Retry logic lives here — clear and simple
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        await channel.send(payload); // ← await! always!

        await this.logger.log(userId, channelName, message, "sent", attempt);
        await this.tracker.track("notification_sent", {
          userId,
          type: channelName,
          priority,
          attempt,
        });

        return;
      } catch (error) {
        console.log(`Attempt ${attempt} failed for ${channelName}: ${error}`);

        if (attempt === this.maxRetries) {
          await this.logger.log(
            userId,
            channelName,
            message,
            "failed",
            attempt,
          );
          throw error;
        }

        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }
}

// Reporting is a SEPARATE service (SRP ✅)
class NotificationReportService {
  constructor(private logger: NotificationLogger) {}
  // In real code, logger would expose query methods via a separate ReadableLog interface
  // For brevity, using db directly here
}

// ============================================================
//  USAGE — wire everything once, reuse forever
// ============================================================

const nodemailer = require("nodemailer");

const channels = new Map<string, NotificationChannel>([
  [
    "email",
    new EmailChannel(
      nodemailer.createTransport({ host: "smtp.gmail.com", port: 587 }),
    ),
  ],
  [
    "sms",
    new SmsChannel(
      new MockTwilio(
        process.env.TWILIO_SID || "",
        process.env.TWILIO_TOKEN || "",
      ),
    ),
  ],
  ["push", new PushChannel()],
]);

export const service = new NotificationService(
  channels,
  new DbNotificationLogger(),
  new HttpEventTracker(),
  new DbUserRepository(),
);

await service.notify("user-001", "Your order shipped!", "email", "high");
await service.notify("user-002", "Verification code: 1234", "sms", "normal");
