import { supabase, isCloudSupabase } from '../lib/supabase';
import { withUploadLock } from './uploadLockStore';
import { callEdgeService, isEdgeAutomationEnabled, shouldFallbackEdgeService } from '../services/serviceClient';

/**
 * Nén hình ảnh phía Client bằng HTML5 Canvas để giảm dung lượng file xuống < 300KB-500KB
 * Giúp tải lên cực nhanh qua 3G/4G và tương thích tối đa với Cloud Storage
 * Có cơ chế Timeout 4 giây phòng ngừa thiết bị di động bị đơ khi đọc file quá lớn
 */
export async function compressImage(
  file: File | Blob,
  maxWidth = 1280,
  maxHeight = 1280,
  quality = 0.75
): Promise<Blob> {
  return new Promise((resolve) => {
    // Nếu không phải ảnh (PDF, DOCX, ZIP...) thì trả về nguyên bản
    if (file.type && !file.type.startsWith('image/')) {
      resolve(file);
      return;
    }

    // Safety timeout: nếu sau 4 giây Canvas không phản hồi thì giữ nguyên file
    const timer = setTimeout(() => {
      resolve(file);
    }, 4000);

    const done = (result: Blob) => {
      clearTimeout(timer);
      resolve(result);
    };

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;

          // Tính tỉ lệ thu nhỏ nếu vượt quá maxWidth/maxHeight
          if (width > maxWidth || height > maxHeight) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            done(file);
            return;
          }

          // Vẽ ảnh lên canvas với kích thước mới
          ctx.drawImage(img, 0, 0, width, height);

          // Xuất ra Blob định dạng image/jpeg chất lượng tối ưu
          canvas.toBlob(
            (blob) => {
              if (blob && blob.size < file.size) {
                done(blob);
              } else {
                done(file);
              }
            },
            'image/jpeg',
            quality
          );
        } catch {
          done(file);
        }
      };

      img.onerror = () => {
        done(file);
      };

      img.src = event.target?.result as string;
    };

    reader.onerror = () => {
      done(file);
    };

    reader.readAsDataURL(file);
  });
}

export interface UploadResult {
  url: string;
  type: 'image' | 'file';
  name: string;
  size?: number;
}

/**
 * Tải file / ảnh lên Supabase Storage (Bucket 'titsmart-images')
 * Tự động nén ảnh trước khi tải và trả về Public URL chuẩn
 * Có cơ chế timeout 15 giây cho mạng di động 3G/4G
 */
export async function uploadAttachment(
  file: File,
  folder = 'task_attachments'
): Promise<UploadResult> {
  const isImage = file.type.startsWith('image/');
  const originalName = file.name || (isImage ? 'image.jpg' : 'document.bin');
  const fileExt = originalName.split('.').pop()?.toLowerCase() || (isImage ? 'jpg' : 'bin');

  return withUploadLock(async () => {
    try {
      let uploadData: Blob = file;

      // 1. Nén ảnh nếu là hình ảnh (tiết kiệm 75% băng thông Egress & Storage)
      if (isImage) {
        uploadData = await compressImage(file, 1280, 1280, 0.75);
      }

      // Local Supabase instances may not have the Storage bucket/policies provisioned.
      // Keep local development usable by storing a compact image data URL in the
      // engineer record; production continues to use the shared Storage bucket.
      if (!isCloudSupabase && isImage) {
        const localBlob = await compressImage(file, 800, 800, 0.6);
        return {
          url: await blobToBase64(localBlob),
          type: 'image',
          name: originalName,
          size: localBlob.size
        };
      }

      // 2. Tạo tên file duy nhất không dấu
      const safeRandom = Math.random().toString(36).substring(2, 10);
      const timestamp = Date.now();
      const finalFileName = `${timestamp}_${safeRandom}.${isImage ? 'jpg' : fileExt}`;
      const filePath = `${folder}/${finalFileName}`;

      // 3. Tải lên Supabase Storage bucket 'titsmart-images' (không ngắt timeout 15s để tải tệp lớn thoải mái)
      const { error: uploadError } = await supabase.storage
        .from('titsmart-images')
        .upload(filePath, uploadData, {
          cacheControl: '31536000',
          upsert: true,
          contentType: isImage ? 'image/jpeg' : file.type || 'application/octet-stream'
        });

      if (uploadError) {
        console.warn('[Storage] Supabase Storage upload warning, falling back to base64:', uploadError);

        // Fallback: nếu lỗi Storage bucket hoặc mạng yếu, chuyển ảnh sang base64 tối ưu để lưu được ngay
        if (isImage) {
          const lightBlob = await compressImage(file, 1000, 1000, 0.65);
          const lightBase64 = await blobToBase64(lightBlob);
          return {
            url: lightBase64,
            type: 'image',
            name: originalName,
            size: lightBlob.size
          };
        }

        throw uploadError;
      }

      // 4. Lấy Public URL
      const { data: publicUrlData } = supabase.storage
        .from('titsmart-images')
        .getPublicUrl(filePath);

      return {
        url: publicUrlData.publicUrl,
        type: isImage ? 'image' : 'file',
        name: originalName,
        size: uploadData.size
      };
    } catch (error) {
      console.error('[Storage] Error uploading file to storage:', error);
      // Graceful fallback nếu không kết nối được Storage
      if (isImage) {
        const fallbackBlob = await compressImage(file, 800, 800, 0.6);
        const base64 = await blobToBase64(fallbackBlob);
        return {
          url: base64,
          type: 'image',
          name: originalName
        };
      }
      throw error;
    }
  }, originalName);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function uploadFileToStorage(file: File, folder = 'attachments'): Promise<string> {
  const res = await uploadAttachment(file, folder);
  return res.url;
}

/**
 * Phân tích chuỗi invoiceUrl (có thể là URL đơn, mảng JSON stringified, hoặc phân cách bằng dấu phẩy)
 * thành mảng danh sách URL chuẩn.
 */
export function parseInvoiceUrls(val?: string | null): string[] {
  if (!val) return [];
  const trimmed = String(val).trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item: any) => (item ? String(item).trim() : ''))
          .filter(Boolean);
      }
    } catch {
      // Fallback nếu chuỗi JSON không hợp lệ
    }
  }
  if (trimmed.includes('\n')) {
    return trimmed.split('\n').map((s) => s.trim()).filter(Boolean);
  }
  if (trimmed.includes(',')) {
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [trimmed];
}

/**
 * Tuần tự hóa mảng URLs thành chuỗi lưu trữ vào Database (tương thích 100% với định dạng cũ)
 */
export function serializeInvoiceUrls(urls: (string | null | undefined)[]): string {
  const cleanUrls = (urls || [])
    .map((u) => (u ? String(u).trim() : ''))
    .filter(Boolean);
  if (cleanUrls.length === 0) return '';
  if (cleanUrls.length === 1) return cleanUrls[0];
  return JSON.stringify(cleanUrls);
}

/**
 * Tối ưu URL ảnh từ Supabase Storage bằng Image Transformation:
 * Chuyển /storage/v1/object/public/ sang /storage/v1/render/image/public/?width=...&quality=...
 * Giúp giảm 80-90% băng thông tải ảnh khi hiển thị thumbnail trong bảng/danh sách.
 */
export function getOptimizedImageUrl(url?: string | null, width = 600, quality = 75): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed) return '';
  // Nếu là base64 hoặc blob local thì giữ nguyên
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;

  // Supabase Storage Transformation
  if (trimmed.includes('/storage/v1/object/public/')) {
    const transformed = trimmed.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
    const separator = transformed.includes('?') ? '&' : '?';
    return `${transformed}${separator}width=${width}&quality=${quality}&resize=contain`;
  }
  return trimmed;
}

/**
 * Trích xuất đường dẫn file tương đối (object path) trong bucket 'titsmart-images' từ Public URL hoặc transformed URL
 */
export function extractStoragePath(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;

  const bucketMarker = 'titsmart-images/';
  const idx = trimmed.indexOf(bucketMarker);
  let path = '';
  if (idx !== -1) {
    path = trimmed.substring(idx + bucketMarker.length);
  } else if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && trimmed.includes('/')) {
    path = trimmed;
  } else {
    return null;
  }

  // Bỏ query parameters (?t=... &width=...) và URL fragment (#...)
  path = path.split('?')[0].split('#')[0];
  try {
    path = decodeURIComponent(path);
  } catch {}
  return path.trim() || null;
}

/**
 * Xóa một hoặc nhiều file/hình ảnh khỏi Supabase Storage bucket 'titsmart-images'
 * Tự động phân tích danh sách (hỗ trợ single URL, chuỗi JSON array, mảng URLs, relative paths)
 * Tránh làm đầy dung lượng Storage khi người dùng xóa bản ghi hoặc xóa tệp đính kèm.
 */
export async function deleteStorageFiles(urlsOrPaths: (string | null | undefined)[]): Promise<void> {
  if (!urlsOrPaths || urlsOrPaths.length === 0) return;
  const pathsToDelete: string[] = [];

  for (const item of urlsOrPaths) {
    if (!item) continue;
    const parsed = parseInvoiceUrls(item);
    for (const u of parsed) {
      const p = extractStoragePath(u);
      if (p && !pathsToDelete.includes(p)) {
        pathsToDelete.push(p);
      }
    }
  }

  if (pathsToDelete.length === 0) return;

  if (isEdgeAutomationEnabled()) {
    try {
      await callEdgeService('automation-worker', '/storage/purge-files', {
        method: 'POST',
        body: JSON.stringify({
          bucket: 'titsmart-images',
          paths: pathsToDelete,
        }),
      });
      return;
    } catch (edgeErr: any) {
      if (!shouldFallbackEdgeService(edgeErr)) {
        console.warn('[Storage] automation-worker purge warning:', edgeErr?.message || edgeErr);
        return;
      }
    }
  }

  try {
    const { error } = await supabase.storage.from('titsmart-images').remove(pathsToDelete);
    if (error) {
      console.warn('[Storage] Cảnh báo lỗi khi xóa file khỏi Storage:', error);
    } else {
      console.log('[Storage] Đã dọn dẹp file thành công khỏi Storage:', pathsToDelete);
    }
  } catch (err) {
    console.warn('[Storage] Ngoại lệ khi xóa file khỏi Storage:', err);
  }
}


