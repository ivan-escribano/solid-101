// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

interface Content {
  id: string;
  type: string;
  title: string;
  status: "draft" | "published" | "archived";
}

interface SpellResult {
  word: string;
  suggestions: string[];
  position: number;
}

interface MetaTags {
  title: string;
  description: string;
  keywords: string[];
}

interface SEOReport {
  score: number;
  issues: string[];
}

const mockContent: Record<string, Content> = {
  "art-001": {
    id: "art-001",
    type: "article",
    title: "TypeScript Tips",
    status: "draft",
  },
  "vid-001": {
    id: "vid-001",
    type: "video",
    title: "React Tutorial",
    status: "draft",
  },
  "pod-001": {
    id: "pod-001",
    type: "podcast",
    title: "Tech Talk #42",
    status: "draft",
  },
};

const db = {
  async query(sql: string, params: any[]): Promise<any> {
    if (sql.includes("UPDATE content SET status")) {
      const content = mockContent[params[1]];
      if (content) content.status = params[0];
      console.log(`  [db] ${params[1]} status → ${params[0]}`);
      return {};
    }
    if (sql.includes("SELECT * FROM content")) {
      console.log(`  [db] Fetched content: ${params[0]}`);
      return mockContent[params[0]];
    }
    return {};
  },
};

console.log("  [spell] Checking...");
console.log("  [transcode] Converting...");
console.log("  [seo] Analyzing...");

// ============================================================
//  EXERCISE — Refactor this interface to follow ISP
//  No class should implement methods it doesn't need
// ============================================================

// ============================================================
//  INTERFACES — split by capability, no class forced to lie
// ============================================================

interface ContentLifecycle {
  create(data: any): Promise<Content>;
  publish(id: string): Promise<void>;
  archive(id: string): Promise<void>;
}

interface TextContent {
  getWordCount(id: string): Promise<number>;
  spellCheck(id: string): Promise<SpellResult[]>;
  renderHTML(id: string): Promise<string>;
}

interface Playable {
  getDuration(id: string): Promise<number>;
}

interface Transcodable {
  transcode(id: string, format: string): Promise<string>;
  getThumbnail(id: string): Promise<string>;
}

interface SEOOptimizable {
  generateMetaTags(id: string): Promise<MetaTags>;
  validateSEO(id: string): Promise<SEOReport>;
}

// ============================================================
//  CLASSES — each implements ONLY what it actually does
// ============================================================

class ArticleManager implements ContentLifecycle, TextContent, SEOOptimizable {
  async create(data: any) {
    return {
      id: "art-new",
      type: "article",
      title: data.title,
      status: "draft" as const,
    };
  }
  async publish(id: string) {
    await db.query("UPDATE content SET status = $1 WHERE id = $2", [
      "published",
      id,
    ]);
  }
  async archive(id: string) {
    await db.query("UPDATE content SET status = $1 WHERE id = $2", [
      "archived",
      id,
    ]);
  }
  async getWordCount(id: string) {
    console.log("  [article] Word count: 1,250");
    return 1250;
  }
  async spellCheck(id: string) {
    console.log("  [spell] Checking article...");
    return [];
  }
  async renderHTML(id: string) {
    return "<article><p>Content here...</p></article>";
  }
  async generateMetaTags(id: string) {
    return {
      title: "Article",
      description: "A great article",
      keywords: ["ts"],
    };
  }
  async validateSEO(id: string) {
    return { score: 85, issues: ["Missing alt text"] };
  }
  // 8 methods — all meaningful ✅
}

class VideoManager
  implements ContentLifecycle, Playable, Transcodable, SEOOptimizable
{
  async create(data: any) {
    return {
      id: "vid-new",
      type: "video",
      title: data.title,
      status: "draft" as const,
    };
  }
  async publish(id: string) {
    await db.query("UPDATE content SET status = $1 WHERE id = $2", [
      "published",
      id,
    ]);
  }
  async archive(id: string) {
    await db.query("UPDATE content SET status = $1 WHERE id = $2", [
      "archived",
      id,
    ]);
  }
  async transcode(id: string, format: string) {
    console.log(`  [transcode] ${id} → ${format}`);
    return `/videos/${id}.${format}`;
  }
  async getThumbnail(id: string) {
    return `/thumbnails/${id}.jpg`;
  }
  async getDuration(id: string) {
    console.log("  [video] Duration: 12:34");
    return 754;
  }
  async generateMetaTags(id: string) {
    return { title: "Video", description: "A tutorial", keywords: ["react"] };
  }
  async validateSEO(id: string) {
    return { score: 72, issues: ["No captions"] };
  }
  // 8 methods — all meaningful ✅
}

class PodcastManager implements ContentLifecycle, Playable {
  async create(data: any) {
    return {
      id: "pod-new",
      type: "podcast",
      title: data.title,
      status: "draft" as const,
    };
  }
  async publish(id: string) {
    await db.query("UPDATE content SET status = $1 WHERE id = $2", [
      "published",
      id,
    ]);
  }
  async archive(id: string) {
    await db.query("UPDATE content SET status = $1 WHERE id = $2", [
      "archived",
      id,
    ]);
  }
  async getDuration(id: string) {
    console.log("  [podcast] Duration: 45:00");
    return 2700;
  }
  // 4 methods — all meaningful ✅
  // No transcode, no thumbnail, no SEO, no text — zero dead code
}

// ============================================================
//  USAGE
// ============================================================

export const article: ContentLifecycle & TextContent & SEOOptimizable =
  new ArticleManager();
await article.create({ title: "My Post" });
await article.publish("art-001");
console.log(await article.getWordCount("art-001")); // ✅ 1250
// article.transcode('art-001', 'mp4');               // ❌ TS ERROR — not in interface

const video: ContentLifecycle & Playable & Transcodable & SEOOptimizable =
  new VideoManager();
await video.create({ title: "My Tutorial" });
await video.publish("vid-001");
console.log(await video.getDuration("vid-001")); // ✅ 754
// video.getWordCount('vid-001');                      // ❌ TS ERROR — not in interface

const podcast: ContentLifecycle & Playable = new PodcastManager();
await podcast.create({ title: "Tech Talk #42" });
await podcast.publish("pod-001");
console.log(await podcast.getDuration("pod-001")); // ✅ 2700
// podcast.transcode('pod-001', 'mp3');               // ❌ TS ERROR
// podcast.validateSEO('pod-001');                     // ❌ TS ERROR
