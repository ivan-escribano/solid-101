// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface AuditEntry {
  userId: string;
  action: string;
  resource: string;
  timestamp: Date;
  allowed: boolean;
}

const mockContent: Record<string, { id: string; author_id: string; flagged: boolean }> = {
  "content-001": { id: "content-001", author_id: "u-1", flagged: false },
  "content-002": { id: "content-002", author_id: "u-2", flagged: true },
  "content-003": { id: "content-003", author_id: "u-3", flagged: false },
};

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("SELECT * FROM content")) {
      const content = mockContent[params[0]];
      console.log(`  [db] Content ${params[0]}: ${content ? `author=${content.author_id}, flagged=${content.flagged}` : "not found"}`);
      return content ?? null;
    }
    if (sql.includes("INSERT INTO audit_log")) {
      console.log(`  [audit] ${params[0]} → ${params[1]} on ${params[2]}: ${params[4] ? "ALLOWED" : "DENIED"}`);
      return {};
    }
    return { rows: [] };
  },
};

const fetch = async (url: string, opts: RequestInit) => {
  const body = JSON.parse(opts.body as string);
  console.log(`  [analytics] ${body.event}: ${body.userId} → ${body.action} (${body.allowed ? "allowed" : "denied"})`);
  return { ok: true };
};

// ============================================================
//  PR #3 — "Refactored user service — now with roles!"
//  Review this code. Find at least 5 SOLID violations.
// ============================================================

class BaseUser {
  constructor(
    public id: string,
    public name: string,
    public email: string,
    public role: string,
  ) {}

  async canAccessDashboard(): Promise<boolean> {
    return true;
  }

  async canEditContent(contentId: string): Promise<boolean> {
    const content = await db.query("SELECT * FROM content WHERE id = $1", [contentId]);
    return content.author_id === this.id;
  }

  async canDeleteContent(contentId: string): Promise<boolean> {
    return false;
  }

  async canManageUsers(): Promise<boolean> {
    return false;
  }

  async canViewAnalytics(): Promise<boolean> {
    return false;
  }

  async canModerateComments(): Promise<boolean> {
    return false;
  }

  async canAccessAPI(): Promise<boolean> {
    return true;
  }

  async canExportData(): Promise<boolean> {
    return false;
  }

  async performAction(action: string, resource: string): Promise<boolean> {
    let allowed = false;

    switch (action) {
      case "access_dashboard":
        allowed = await this.canAccessDashboard();
        break;
      case "edit_content":
        allowed = await this.canEditContent(resource);
        break;
      case "delete_content":
        allowed = await this.canDeleteContent(resource);
        break;
      case "manage_users":
        allowed = await this.canManageUsers();
        break;
      case "view_analytics":
        allowed = await this.canViewAnalytics();
        break;
      case "moderate_comments":
        allowed = await this.canModerateComments();
        break;
      case "access_api":
        allowed = await this.canAccessAPI();
        break;
      case "export_data":
        allowed = await this.canExportData();
        break;
      default:
        throw new Error(`Unknown action: ${action}`);
    }

    // Audit log
    const entry: AuditEntry = {
      userId: this.id,
      action,
      resource,
      timestamp: new Date(),
      allowed,
    };
    await db.query(
      "INSERT INTO audit_log (user_id, action, resource, timestamp, allowed) VALUES ($1,$2,$3,$4,$5)",
      [entry.userId, entry.action, entry.resource, entry.timestamp, entry.allowed],
    );

    // Analytics
    await fetch("https://analytics.example.com/events", {
      method: "POST",
      body: JSON.stringify({
        event: "permission_check",
        userId: this.id,
        action,
        resource,
        allowed,
      }),
    });

    return allowed;
  }
}

class AdminUser extends BaseUser {
  constructor(id: string, name: string, email: string) {
    super(id, name, email, "admin");
  }

  async canDeleteContent(contentId: string): Promise<boolean> {
    return true;
  }

  async canManageUsers(): Promise<boolean> {
    return true;
  }

  async canViewAnalytics(): Promise<boolean> {
    return true;
  }

  async canModerateComments(): Promise<boolean> {
    return true;
  }

  async canExportData(): Promise<boolean> {
    return true;
  }
}

class ModeratorUser extends BaseUser {
  constructor(id: string, name: string, email: string) {
    super(id, name, email, "moderator");
  }

  async canDeleteContent(contentId: string): Promise<boolean> {
    const content = await db.query("SELECT * FROM content WHERE id = $1", [contentId]);
    return content.flagged === true;
  }

  async canModerateComments(): Promise<boolean> {
    return true;
  }

  async canViewAnalytics(): Promise<boolean> {
    return true; // only moderation analytics, but returns true for ALL analytics
  }
}

class RegularUser extends BaseUser {
  constructor(id: string, name: string, email: string) {
    super(id, name, email, "regular");
  }
}

// Usage
function createUser(id: string, name: string, email: string, role: string): BaseUser {
  switch (role) {
    case "admin":
      return new AdminUser(id, name, email);
    case "moderator":
      return new ModeratorUser(id, name, email);
    case "regular":
      return new RegularUser(id, name, email);
    // TODO: content_creator
    // TODO: premium_user
    default:
      throw new Error(`Unknown role: ${role}`);
  }
}

// ============================================================
//  USAGE
// ============================================================

const alice = createUser("u-1", "Alice", "alice@example.com", "admin");
const bob = createUser("u-2", "Bob", "bob@example.com", "moderator");
const carol = createUser("u-3", "Carol", "carol@example.com", "regular");

// Admin can do everything
await alice.performAction("delete_content", "content-001");
await alice.performAction("manage_users", "");
await alice.performAction("export_data", "");

// Moderator — can delete flagged content, moderate, view analytics
await bob.performAction("delete_content", "content-002"); // flagged → true
await bob.performAction("delete_content", "content-001"); // not flagged → false
await bob.performAction("moderate_comments", "");
await bob.performAction("view_analytics", ""); // says true but only moderation analytics...

// Regular — limited
await carol.performAction("access_dashboard", "");
await carol.performAction("edit_content", "content-003"); // own content → true
await carol.performAction("delete_content", "content-003"); // → false
await carol.performAction("manage_users", ""); // → false
