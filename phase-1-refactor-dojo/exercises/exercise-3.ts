// ============================================================
//  MOCK DATA & STUBS — do not modify this section
// ============================================================

const mockFiles: Record<string, Buffer> = {
  "reports/q1.pdf": Buffer.from("Q1 report content"),
  "reports/q2.pdf": Buffer.from("Q2 report content"),
  "invoices/jan.pdf": Buffer.from("January invoice"),
  "archive/2019/tax.pdf": Buffer.from("Tax record 2019"),
  "archive/2020/tax.pdf": Buffer.from("Tax record 2020"),
};

const fs = {
  async writeFile(path: string, content: Buffer) {
    mockFiles[path] = content;
    console.log(`  [fs] Written: ${path}`);
  },
  async readFile(path: string): Promise<Buffer> {
    if (!mockFiles[path]) throw new Error(`File not found: ${path}`);
    console.log(`  [fs] Read: ${path}`);
    return mockFiles[path];
  },
  async unlink(path: string) {
    if (!mockFiles[path]) throw new Error(`File not found: ${path}`);
    delete mockFiles[path];
    console.log(`  [fs] Deleted: ${path}`);
  },
  async readdir(prefix: string): Promise<string[]> {
    const files = Object.keys(mockFiles).filter((f) => f.startsWith(prefix));
    console.log(`  [fs] Listed ${files.length} files with prefix "${prefix}"`);
    return files;
  },
};

const s3 = {
  putObject(opts: { Bucket: string; Key: string; Body: Buffer }) {
    return {
      async promise() {
        mockFiles[`s3://${opts.Bucket}/${opts.Key}`] = opts.Body;
        console.log(`  [s3] Uploaded: s3://${opts.Bucket}/${opts.Key}`);
      },
    };
  },
  getObject(opts: { Bucket: string; Key: string }) {
    return {
      async promise() {
        const key = `s3://${opts.Bucket}/${opts.Key}`;
        if (!mockFiles[key]) throw new Error(`S3 object not found: ${key}`);
        console.log(`  [s3] Downloaded: ${key}`);
        return { Body: mockFiles[key] };
      },
    };
  },
  deleteObject(opts: { Bucket: string; Key: string }) {
    return {
      async promise() {
        const key = `s3://${opts.Bucket}/${opts.Key}`;
        delete mockFiles[key];
        console.log(`  [s3] Deleted: ${key}`);
      },
    };
  },
  listObjectsV2(opts: { Bucket: string; Prefix: string }) {
    return {
      async promise() {
        const prefix = `s3://${opts.Bucket}/${opts.Prefix}`;
        const keys = Object.keys(mockFiles).filter((f) => f.startsWith(prefix));
        console.log(`  [s3] Listed ${keys.length} objects with prefix "${opts.Prefix}"`);
        return { Contents: keys.map((k) => ({ Key: k.replace(`s3://${opts.Bucket}/`, "") })) };
      },
    };
  },
};

// ============================================================
//  ROUND 3: LSP — The Sneaky Override
//  ReadOnlyArchive extends FileStorage but LIES about its
//  capabilities. cleanupOldFiles crashes with it.
//  Refactor so the type system prevents this at compile time.
// ============================================================

class FileStorage {
  async upload(path: string, content: Buffer): Promise<string> {
    await fs.writeFile(`/storage/${path}`, content);
    return `/storage/${path}`;
  }
  async download(path: string): Promise<Buffer> {
    return fs.readFile(`/storage/${path}`);
  }
  async delete(path: string): Promise<void> {
    await fs.unlink(`/storage/${path}`);
  }
  async list(prefix: string): Promise<string[]> {
    return fs.readdir(`/storage/${prefix}`);
  }
}

class S3Storage extends FileStorage {
  async upload(path: string, content: Buffer) {
    await s3.putObject({ Bucket: "my-bucket", Key: path, Body: content }).promise();
    return `s3://my-bucket/${path}`;
  }
  async download(path: string) {
    const obj = await s3.getObject({ Bucket: "my-bucket", Key: path }).promise();
    return obj.Body as Buffer;
  }
  async delete(path: string) {
    await s3.deleteObject({ Bucket: "my-bucket", Key: path }).promise();
  }
  async list(prefix: string) {
    const res = await s3.listObjectsV2({ Bucket: "my-bucket", Prefix: prefix }).promise();
    return res.Contents?.map((o) => o.Key!) ?? [];
  }
}

class ReadOnlyArchive extends FileStorage {
  async upload(path: string, content: Buffer): Promise<string> {
    throw new Error("Operation not permitted: archive is read-only");
  }
  async delete(path: string): Promise<void> {
    throw new Error("Operation not permitted: archive is read-only");
  }
  // download and list inherited — work fine
}

// Works with any FileStorage... or does it?
async function cleanupOldFiles(storage: FileStorage, prefix: string) {
  const files = await storage.list(prefix);
  for (const file of files) {
    await storage.delete(file); // BOOM with ReadOnlyArchive
  }
  console.log(`  [cleanup] Removed ${files.length} files`);
}

// ============================================================
//  USAGE
// ============================================================

// Works fine with local storage
const local = new FileStorage();
await local.upload("reports/temp.pdf", Buffer.from("temp"));
await cleanupOldFiles(local, "reports/");

// Works fine with S3
const s3storage = new S3Storage();
await s3storage.upload("logs/old.txt", Buffer.from("old log"));
await cleanupOldFiles(s3storage, "logs/");

// CRASHES with ReadOnlyArchive
const archive = new ReadOnlyArchive();
//!ERROR await cleanupOldFiles(archive, "archive/");
// Output: Error: Operation not permitted: archive is read-only
