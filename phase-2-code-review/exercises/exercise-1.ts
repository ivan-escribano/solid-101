// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

const mockUsers: Record<string, { email: string; phone: string; pushToken: string }> = {
  "user-001": { email: "alice@example.com", phone: "+34600111222", pushToken: "tok_alice" },
  "user-002": { email: "bob@example.com", phone: "+34600333444", pushToken: "tok_bob" },
};

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("SELECT * FROM users")) {
      const user = mockUsers[params[0]];
      if (!user) throw new Error(`User not found: ${params[0]}`);
      console.log(`  [db] Found user ${params[0]}`);
      return user;
    }
    if (sql.includes("INSERT INTO notification_logs")) {
      console.log(`  [db] Log: ${params[1]} → ${params[0]} (${params[3]}, attempt ${params[4]})`);
      return {};
    }
    if (sql.includes("SELECT COUNT")) {
      return { rows: [{ count: 42 }] };
    }
    if (sql.includes("SELECT * FROM notification_logs")) {
      return { rows: [{ user_id: params[0], type: "email", status: "sent" }] };
    }
    return { rows: [] };
  },
};

class Twilio {
  constructor(private sid: string, private token: string) {}
  messages = {
    async create(opts: { body: string; from: string; to: string }) {
      console.log(`  [sms] "${opts.body}" → ${opts.to}`);
    },
  };
}

const nodemailer = {
  createTransport(_config: object) {
    return {
      async sendMail(opts: { from: string; to: string; subject: string; html: string }) {
        console.log(`  [email] "${opts.subject}" → ${opts.to}`);
      },
    };
  },
};

const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(`  [fetch] ${body.event ?? "request"} → ${url.slice(0, 40)}...`);
  return { ok: true };
};

const process = { env: { TWILIO_SID: "AC_mock", TWILIO_TOKEN: "tok_mock", TWILIO_PHONE: "+15005550006" } };

// ============================================================
//  PR #1 — "Quick fix for user notifications"
//  Review this code. Find at least 5 SOLID violations.
// ============================================================

class NotificationManager {
  private retryAttempts = 3;

  async sendNotification(
    userId: string,
    message: string,
    type: string,
    priority: string,
  ): Promise<void> {
    // Get user preferences
    const user = await db.query("SELECT * FROM users WHERE id = $1", [userId]);

    // Retry logic
    for (let attempt = 1; attempt <= this.retryAttempts; attempt++) {
      try {
        switch (type) {
          case "email":
            const transporter = nodemailer.createTransport({
              host: "smtp.gmail.com",
              port: 587,
            });
            await transporter.sendMail({
              from: "app@example.com",
              to: user.email,
              subject: priority === "high" ? "🚨 " + message : message,
              html: `<p>${message}</p>`,
            });
            break;

          case "sms":
            const twilio = new Twilio(
              process.env.TWILIO_SID!,
              process.env.TWILIO_TOKEN!,
            );
            await twilio.messages.create({
              body: message,
              from: process.env.TWILIO_PHONE!,
              to: user.phone,
            });
            break;

          case "push":
            await fetch("https://push-api.example.com/send", {
              method: "POST",
              body: JSON.stringify({
                token: user.pushToken,
                title: "Notification",
                body: message,
                priority,
              }),
            });
            break;

          default:
            throw new Error(`Unknown type: ${type}`);
        }

        // Log success
        await db.query(
          "INSERT INTO notification_logs (user_id, type, message, status, attempt) VALUES ($1,$2,$3,$4,$5)",
          [userId, type, message, "sent", attempt],
        );

        // Track analytics
        await fetch("https://analytics.example.com/events", {
          method: "POST",
          body: JSON.stringify({
            event: "notification_sent",
            userId,
            type,
            priority,
            attempt,
          }),
        });

        return;
      } catch (error) {
        console.log(`Attempt ${attempt} failed for ${type}: ${error}`);
        if (attempt === this.retryAttempts) {
          await db.query(
            "INSERT INTO notification_logs (user_id, type, message, status, attempt) VALUES ($1,$2,$3,$4,$5)",
            [userId, type, message, "failed", attempt],
          );
          throw error;
        }
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }

  async getUserNotificationHistory(userId: string): Promise<any[]> {
    const result = await db.query(
      "SELECT * FROM notification_logs WHERE user_id = $1 ORDER BY created_at DESC",
      [userId],
    );
    return result.rows;
  }

  async getNotificationStats(): Promise<{ total: number; failed: number; successRate: number }> {
    const total = await db.query("SELECT COUNT(*) FROM notification_logs");
    const failed = await db.query(
      "SELECT COUNT(*) FROM notification_logs WHERE status = 'failed'",
    );
    return {
      total: total.rows[0].count,
      failed: failed.rows[0].count,
      successRate: (total.rows[0].count - failed.rows[0].count) / total.rows[0].count,
    };
  }
}

// ============================================================
//  USAGE
// ============================================================

const manager = new NotificationManager();

await manager.sendNotification("user-001", "Your order shipped!", "email", "high");
await manager.sendNotification("user-002", "Verification code: 1234", "sms", "normal");
await manager.sendNotification("user-001", "New message", "push", "normal");

const history = await manager.getUserNotificationHistory("user-001");
console.log(`  History: ${history.length} entries`);

const stats = await manager.getNotificationStats();
console.log(`  Stats: ${stats.total} total, ${stats.successRate * 100}% success`);
