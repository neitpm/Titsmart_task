import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
import * as XLSX from 'xlsx';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { MouseEvent as ReactMouseEvent } from 'react';

/**
 * Các hàm dùng chung để xuất file / in / mở liên kết.
 * - Trên trình duyệt & Electron: giữ nguyên cách cũ (tải file qua thẻ <a download>, window.print, mở tab mới).
 * - Trên app Android (Capacitor): WebView không tự tải file, không in và không mở được window.open ra ngoài,
 *   nên file được lưu vào bộ nhớ đệm rồi mở bảng chia sẻ của Android (Lưu vào Tệp, Zalo, Drive...),
 *   trang đang xem được chụp lại thành PDF, còn liên kết được mở bằng trình duyệt hệ thống.
 */

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

const sanitizeFileName = (fileName: string): string =>
  fileName.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'file';

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Lưu một Blob thành file: tải về trên web, chia sẻ/lưu trên Android. */
export const saveBlobFile = async (blob: Blob, fileName: string): Promise<void> => {
  const safeName = sanitizeFileName(fileName);

  if (!isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const data = await blobToBase64(blob);
  const { uri } = await Filesystem.writeFile({
    path: safeName,
    data,
    directory: Directory.Cache,
    recursive: true,
  });

  try {
    await Share.share({ title: safeName, files: [uri], dialogTitle: 'Lưu hoặc chia sẻ file' });
  } catch (err: any) {
    // Người dùng bấm hủy ở bảng chia sẻ thì không phải lỗi
    if (!String(err?.message || err).toLowerCase().includes('cancel')) throw err;
  }
};

/** Xuất workbook (SheetJS) ra file .xlsx hoặc .csv. */
export const saveWorkbookFile = (
  workbook: XLSX.WorkBook,
  fileName: string,
  bookType: 'xlsx' | 'csv' = 'xlsx',
): Promise<void> => {
  const blob =
    bookType === 'csv'
      ? new Blob([XLSX.write(workbook, { bookType: 'csv', type: 'string' }) as string], {
          type: 'text/csv;charset=utf-8',
        })
      : new Blob([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer], {
          type: XLSX_MIME,
        });
  return saveBlobFile(blob, fileName);
};

/** Mở liên kết ra ngoài app (tải APK, tài liệu, bản đồ...). */
export const openExternalUrl = async (url: string): Promise<void> => {
  if (isNativeApp()) {
    await Browser.open({ url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
};

/** Gắn vào thẻ <a target="_blank" download> để trên Android mở liên kết bằng trình duyệt hệ thống. */
export const openLinkNativeAware = (event: ReactMouseEvent<HTMLAnchorElement>): void => {
  if (!isNativeApp()) return;
  event.preventDefault();
  void openExternalUrl(event.currentTarget.href);
};

/**
 * Thay cho window.print(): trên web vẫn in như cũ;
 * trên Android chụp lại màn hình đang xem, ghép thành PDF A4 rồi lưu/chia sẻ.
 */
export const printCurrentView = async (baseName = 'TITSMART'): Promise<void> => {
  if (!isNativeApp()) {
    window.print();
    return;
  }

  const canvas = await html2canvas(document.body, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
  });

  const landscape = canvas.width > canvas.height;
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 5;
  const imgWidth = pageWidth - margin * 2;
  const imgHeight = (canvas.height * imgWidth) / canvas.width;
  const imgData = canvas.toDataURL('image/png');

  let heightLeft = imgHeight;
  let position = margin;
  pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
  heightLeft -= pageHeight - margin * 2;

  while (heightLeft > 0) {
    position = heightLeft - imgHeight + margin;
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
    heightLeft -= pageHeight - margin * 2;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  await saveBlobFile(pdf.output('blob'), `${baseName}_${stamp}.pdf`);
};
