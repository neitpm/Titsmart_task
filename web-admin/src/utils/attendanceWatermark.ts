export interface WatermarkInfo {
  employeeName: string;
  projectName?: string;
  timestampText: string;
  lat?: number;
  lng?: number;
  address?: string;
  distanceText?: string;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Stamps project, employee, timestamp, GPS coordinates, and address onto an attendance photo.
 * Falls back to the original File on error or 4000ms timeout.
 */
export async function stampAttendanceWatermark(file: File, info: WatermarkInfo): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return file;
  }

  return new Promise<File>((resolve) => {
    let settled = false;
    const done = (result: File) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      resolve(result);
    };

    const safetyTimer = window.setTimeout(() => done(file), 4000);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          done(file);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        const padX = Math.max(14, Math.round(width * 0.025));
        const padY = Math.max(10, Math.round(height * 0.018));
        const fontSize = Math.max(13, Math.min(20, Math.round(width * 0.022)));
        const lineHeight = Math.round(fontSize * 1.38);
        const maxTextWidth = width - padX * 2;

        const gpsLine =
          info.lat !== undefined && info.lng !== undefined
            ? `GPS: ${info.lat.toFixed(5)}, ${info.lng.toFixed(5)}${info.distanceText ? ` (${info.distanceText})` : ''}`
            : 'GPS: Đang lưu vết thiết bị';

        const rawRows: Array<{ text: string; color: string; bold: boolean }> = [
          { text: `Dự án: ${info.projectName || 'Chấm công hiện trường'}`, color: '#FDE68A', bold: true },
          { text: `${info.employeeName || 'Nhân sự'}  •  ${info.timestampText}`, color: '#FFFFFF', bold: true },
          { text: gpsLine, color: '#FFFFFF', bold: false },
          { text: `Đ/c: ${info.address || 'Lưu vết theo tọa độ GPS thiết bị'}`, color: '#E2E8F0', bold: false },
        ];

        const renderedRows: Array<{ text: string; color: string; bold: boolean }> = [];
        for (const row of rawRows) {
          ctx.font = `${row.bold ? '700' : '500'} ${fontSize}px Inter, system-ui, sans-serif`;
          const wrapped = wrapTextLines(ctx, row.text, maxTextWidth);
          for (const wLine of wrapped) {
            renderedRows.push({ text: wLine, color: row.color, bold: row.bold });
          }
        }

        const boxHeight = padY * 2 + renderedRows.length * lineHeight;
        const boxTop = Math.max(0, height - boxHeight);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fillRect(0, boxTop, width, boxHeight);

        ctx.textBaseline = 'top';
        renderedRows.forEach((row, idx) => {
          ctx.font = `${row.bold ? '700' : '500'} ${fontSize}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = row.color;
          ctx.fillText(row.text, padX, boxTop + padY + idx * lineHeight);
        });

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob) {
              done(file);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'attendance';
            done(new File([blob], `${baseName}_stamped.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.82
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        done(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      done(file);
    };

    img.src = objectUrl;
  });
}
