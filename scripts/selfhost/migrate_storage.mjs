#!/usr/bin/env node
/**
 * TITSMART / XD SAAs — MIGRATE SUPABASE STORAGE BUCKETS & OBJECTS (Cloud -> VPS)
 *
 * Biến môi trường bắt buộc:
 *   SOURCE_SUPABASE_URL      (VD: https://nvdonaaxbtqjfmxtlgzb.supabase.co)
 *   SOURCE_SERVICE_ROLE_KEY  (Cloud Service Role Key)
 *   TARGET_SUPABASE_URL      (VD: http://127.0.0.1:8000 hoặc https://api.domain.com)
 *   TARGET_SERVICE_ROLE_KEY  (VPS Service Role Key)
 *
 * Tùy chọn:
 *   DRY_RUN=true             Chỉ liệt kê số lượng & dung lượng, không upload (hoặc truyền --dry-run)
 *   BUCKETS=bucket1,bucket2  Chỉ định danh sách bucket (mặc định: toàn bộ bucket trên Source)
 *   CONCURRENCY=4            Số file tải/upload song song (mặc định: 4)
 */

import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

let createClient;
for (const candidate of [
  '@supabase/supabase-js',
  path.resolve(__dirname, '../../web-admin/node_modules/@supabase/supabase-js'),
  path.resolve(__dirname, '../../platform-admin/node_modules/@supabase/supabase-js'),
]) {
  try {
    ({ createClient } = require(candidate));
    if (createClient) break;
  } catch {
    // thử đường dẫn kế tiếp
  }
}

if (!createClient) {
  console.error(
    'Lỗi: Không tìm thấy @supabase/supabase-js. Hãy chạy `npm --prefix web-admin ci` hoặc đặt NODE_PATH.'
  );
  process.exit(1);
}

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run') || String(process.env.DRY_RUN || '').toLowerCase() === 'true';
const CONCURRENCY = Math.max(1, Math.min(12, Number(process.env.CONCURRENCY || 4)));

const SOURCE_URL = String(process.env.SOURCE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SOURCE_KEY = String(process.env.SOURCE_SERVICE_ROLE_KEY || '').trim();
const TARGET_URL = String(process.env.TARGET_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const TARGET_KEY = String(process.env.TARGET_SERVICE_ROLE_KEY || '').trim();

if (!SOURCE_URL || !SOURCE_KEY || !TARGET_URL || !TARGET_KEY) {
  console.error(
    'Thiếu biến môi trường bắt buộc: SOURCE_SUPABASE_URL, SOURCE_SERVICE_ROLE_KEY, TARGET_SUPABASE_URL, TARGET_SERVICE_ROLE_KEY'
  );
  process.exit(1);
}

const sourceClient = createClient(SOURCE_URL, SOURCE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const targetClient = createClient(TARGET_URL, TARGET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function formatMb(bytes) {
  return (bytes / (1024 * 1024)).toFixed(2);
}

async function listAllObjects(client, bucketId, prefix = '') {
  const results = [];
  let offset = 0;
  const limit = 1000;

  while (true) {
    const { data, error } = await client.storage.from(bucketId).list(prefix, {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) {
      throw new Error(`Lỗi list bucket "${bucketId}" prefix "${prefix}": ${error.message}`);
    }
    if (!data || data.length === 0) break;

    for (const entry of data) {
      if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) {
        const nested = await listAllObjects(client, bucketId, fullPath);
        results.push(...nested);
      } else {
        results.push({
          path: fullPath,
          size: Number(entry.metadata?.size || 0),
          mimetype: entry.metadata?.mimetype || 'application/octet-stream',
        });
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return results;
}

async function ensureTargetBucket(bucket) {
  const { data: existing, error: getErr } = await targetClient.storage.getBucket(bucket.id);
  if (!getErr && existing) return;

  if (DRY_RUN) {
    console.log(`  [DRY-RUN] Sẽ tạo bucket "${bucket.id}" (public=${Boolean(bucket.public)})`);
    return;
  }

  const { error: createErr } = await targetClient.storage.createBucket(bucket.id, {
    public: Boolean(bucket.public),
    fileSizeLimit: bucket.file_size_limit ?? undefined,
    allowedMimeTypes: bucket.allowed_mime_types ?? undefined,
  });
  if (createErr && !String(createErr.message || '').toLowerCase().includes('already exists')) {
    throw new Error(`Không thể tạo bucket "${bucket.id}": ${createErr.message}`);
  }
}

async function migrateWithRetry(bucketId, item, targetIndex, maxRetries = 3) {
  const existingSize = targetIndex.get(item.path);
  if (existingSize !== undefined && (item.size === 0 || existingSize === item.size)) {
    return { status: 'skipped', bytes: item.size };
  }

  if (DRY_RUN) {
    return { status: 'would_upload', bytes: item.size };
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const { data: blob, error: dlErr } = await sourceClient.storage.from(bucketId).download(item.path);
      if (dlErr || !blob) {
        throw new Error(dlErr?.message || 'Download trả về rỗng');
      }

      const arrayBuffer = await blob.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const { error: ulErr } = await targetClient.storage.from(bucketId).upload(item.path, buffer, {
        contentType: item.mimetype || blob.type || 'application/octet-stream',
        upsert: true,
        cacheControl: '31536000',
      });
      if (ulErr) {
        throw new Error(ulErr.message);
      }

      return { status: 'uploaded', bytes: buffer.length };
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
      }
    }
  }

  throw lastErr;
}

async function runPool(items, workerFn, concurrency) {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      await workerFn(items[current], current);
    }
  });
  await Promise.all(workers);
}

async function main() {
  console.log('======================================================================');
  console.log(` TITSMART STORAGE MIGRATION (${DRY_RUN ? 'DRY-RUN' : 'LIVE'})`);
  console.log(` Source: ${SOURCE_URL}`);
  console.log(` Target: ${TARGET_URL}`);
  console.log(` Concurrency: ${CONCURRENCY}`);
  console.log('======================================================================');

  const { data: buckets, error: bucketErr } = await sourceClient.storage.listBuckets();
  if (bucketErr) {
    throw new Error(`Không thể đọc danh sách bucket từ Source: ${bucketErr.message}`);
  }

  const filterList = String(process.env.BUCKETS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const selectedBuckets = (buckets || []).filter(
    (b) => filterList.length === 0 || filterList.includes(b.id)
  );

  if (selectedBuckets.length === 0) {
    console.log('Không tìm thấy bucket nào cần di chuyển.');
    return;
  }

  let totalUploaded = 0;
  let totalSkipped = 0;
  let totalFailed = 0;
  let totalBytes = 0;

  for (const bucket of selectedBuckets) {
    console.log(`\n[Bucket: ${bucket.id}] public=${Boolean(bucket.public)}`);
    await ensureTargetBucket(bucket);

    const sourceObjects = await listAllObjects(sourceClient, bucket.id);
    let targetObjects = [];
    try {
      targetObjects = await listAllObjects(targetClient, bucket.id);
    } catch {
      targetObjects = [];
    }

    const targetIndex = new Map(targetObjects.map((o) => [o.path, o.size]));
    const bucketTotalBytes = sourceObjects.reduce((acc, o) => acc + o.size, 0);
    console.log(
      `  Source objects: ${sourceObjects.length} (${formatMb(bucketTotalBytes)} MB) | Target đã có: ${targetObjects.length}`
    );

    if (sourceObjects.length === 0) continue;

    let doneCount = 0;
    await runPool(
      sourceObjects,
      async (item) => {
        try {
          const res = await migrateWithRetry(bucket.id, item, targetIndex);
          if (res.status === 'skipped') totalSkipped++;
          else if (res.status === 'uploaded' || res.status === 'would_upload') {
            totalUploaded++;
            totalBytes += res.bytes;
          }
        } catch (err) {
          totalFailed++;
          console.error(`  [ERROR] ${bucket.id}/${item.path}: ${err?.message || err}`);
        } finally {
          doneCount++;
          if (doneCount % 100 === 0 || doneCount === sourceObjects.length) {
            console.log(`  Tiến độ ${bucket.id}: ${doneCount}/${sourceObjects.length}`);
          }
        }
      },
      CONCURRENCY
    );
  }

  console.log('\n======================================================================');
  console.log(` KẾT QUẢ ${DRY_RUN ? '(DRY-RUN)' : ''}:`);
  console.log(`  - Upload / Sẽ upload: ${totalUploaded} files (${formatMb(totalBytes)} MB)`);
  console.log(`  - Bỏ qua (đã tồn tại): ${totalSkipped} files`);
  console.log(`  - Lỗi                : ${totalFailed} files`);
  console.log('======================================================================');

  if (totalFailed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Migration Storage thất bại:', err);
  process.exit(1);
});
