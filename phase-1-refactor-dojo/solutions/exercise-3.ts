// ============================================================
//  INTERFACES — permissions are DATA, not class hierarchies
// ============================================================

// Granular permissions — no ambiguity like "canViewAnalytics" that lies
type Permission =
  | "dashboard:access"
  | "content:edit_own"
  | "content:edit_all"
  | "content:delete_own"
  | "content:delete_flagged"
  | "content:delete_all"
  | "users:manage"
  | "analytics:full"
  | "analytics:moderation"
  | "comments:moderate"
  | "api:access"
  | "data:export";

interface Role {
  readonly name: string;
  readonly permissions: Set<Permission>;
}

interface AuditLogger {
  log(entry: AuditEntry): Promise<void>;
}

interface EventTracker {
  track(event: string, data: Record<string, any>): Promise<void>;
}

interface ContentRepository {
  findById(
    id: string,
  ): Promise<{ id: string; author_id: string; flagged: boolean } | null>;
}

interface AuditEntry {
  userId: string;
  action: string;
  resource: string;
  timestamp: Date;
  allowed: boolean;
}

// ============================================================
//  DEPENDENCIES
// ============================================================

const db = {
  query: async (sql: string, params: any[]) => {
    // Mock database implementation
    return { rows: [] };
  },
};

// ============================================================
//  ROLES — just data, not classes. New role = new object.
// ============================================================

const ADMIN: Role = {
  name: "admin",
  permissions: new Set([
    "dashboard:access",
    "content:edit_own",
    "content:edit_all",
    "content:delete_own",
    "content:delete_flagged",
    "content:delete_all",
    "users:manage",
    "analytics:full",
    "analytics:moderation",
    "comments:moderate",
    "api:access",
    "data:export",
  ]),
};

const MODERATOR: Role = {
  name: "moderator",
  permissions: new Set([
    "dashboard:access",
    "content:edit_own",
    "content:delete_flagged",
    "analytics:moderation",
    "comments:moderate",
    "api:access",
  ]),
};

const REGULAR: Role = {
  name: "regular",
  permissions: new Set(["dashboard:access", "content:edit_own", "api:access"]),
};

// Adding ContentCreator? One object. Zero code changes.
const CONTENT_CREATOR: Role = {
  name: "content_creator",
  permissions: new Set([
    "dashboard:access",
    "content:edit_own",
    "content:edit_all",
    "analytics:moderation",
    "comments:moderate",
    "api:access",
  ]),
};

// Adding PremiumUser? Another object. Still zero code changes.
const PREMIUM: Role = {
  name: "premium",
  permissions: new Set([
    "dashboard:access",
    "content:edit_own",
    "analytics:full",
    "api:access",
    "data:export",
  ]),
};

// Role registry — Map lookup, no switch
const ROLES = new Map<string, Role>([
  ["admin", ADMIN],
  ["moderator", MODERATOR],
  ["regular", REGULAR],
  ["content_creator", CONTENT_CREATOR],
  ["premium", PREMIUM],
]);

// ============================================================
//  IMPLEMENTATIONS
// ============================================================

class DbContentRepository implements ContentRepository {
  async findById(id: string) {
    const result = await db.query("SELECT * FROM content WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  }
}

class DbAuditLogger implements AuditLogger {
  async log(entry: AuditEntry): Promise<void> {
    await db.query(
      "INSERT INTO audit_log (user_id, action, resource, timestamp, allowed) VALUES ($1,$2,$3,$4,$5)",
      [
        entry.userId,
        entry.action,
        entry.resource,
        entry.timestamp,
        entry.allowed,
      ],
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

// ============================================================
//  USER — simple data object, no permission logic inside
// ============================================================

interface AppUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

// Factory — Map lookup, no switch
function createUser(
  id: string,
  name: string,
  email: string,
  roleName: string,
): AppUser {
  const role = ROLES.get(roleName);
  if (!role) throw new Error(`Unknown role: ${roleName}`);
  return { id, name, email, role };
}

// ============================================================
//  SERVICE — authorization logic, depends ONLY on interfaces
// ============================================================

class AuthorizationService {
  constructor(
    private content: ContentRepository, // interface, not db.query
    private audit: AuditLogger, // interface
    private tracker: EventTracker, // interface
  ) {}

  async authorize(
    user: AppUser,
    permission: Permission,
    resourceId?: string,
  ): Promise<boolean> {
    let allowed = user.role.permissions.has(permission);

    // Special cases that need resource lookup
    if (allowed && resourceId) {
      if (permission === "content:edit_own") {
        const content = await this.content.findById(resourceId);
        allowed = content?.author_id === user.id;
      }
      if (permission === "content:delete_flagged") {
        const content = await this.content.findById(resourceId);
        allowed = content?.flagged === true;
      }
    }

    // Audit & track — separate responsibilities, injected
    await this.audit.log({
      userId: user.id,
      action: permission,
      resource: resourceId ?? "",
      timestamp: new Date(),
      allowed,
    });

    await this.tracker.track("permission_check", {
      userId: user.id,
      action: permission,
      resource: resourceId ?? "",
      allowed,
    });

    return allowed;
  }
}

// ============================================================
//  USAGE
// ============================================================

export const authService = new AuthorizationService(
  new DbContentRepository(),
  new DbAuditLogger(),
  new HttpEventTracker(),
);

const alice = createUser("u-1", "Alice", "alice@example.com", "admin");
const bob = createUser("u-2", "Bob", "bob@example.com", "moderator");
const carol = createUser(
  "u-3",
  "Carol",
  "carol@example.com",
  "content_creator",
);

// Admin can do everything
await authService.authorize(alice, "content:delete_all", "content-001"); // ✅ true
await authService.authorize(alice, "users:manage"); // ✅ true

// Moderator — granular, no lies
await authService.authorize(bob, "analytics:moderation"); // ✅ true
await authService.authorize(bob, "analytics:full"); // ❌ false (honest!)
await authService.authorize(bob, "content:delete_flagged", "content-002"); // ✅ true (flagged)
await authService.authorize(bob, "content:delete_all", "content-001"); // ❌ false

// ContentCreator — mix and match, no inheritance needed
await authService.authorize(carol, "comments:moderate"); // ✅ true
await authService.authorize(carol, "content:edit_all"); // ✅ true
await authService.authorize(carol, "content:delete_all"); // ❌ false
await authService.authorize(carol, "users:manage"); // ❌ false
