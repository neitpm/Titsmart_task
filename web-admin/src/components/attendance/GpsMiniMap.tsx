import React, { useState } from 'react';

interface GpsMiniMapProps {
  lat: number;
  lng: number;
  address?: string;
  heightClass?: string;
}

export const GpsMiniMap: React.FC<GpsMiniMapProps> = ({
  lat,
  lng,
  address,
  heightClass = 'h-52 sm:h-64',
}) => {
  const [zoom, setZoom] = useState<number>(19);
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
  const embedUrl = `https://maps.google.com/maps?q=${lat},${lng}&hl=vi&z=${zoom}&output=embed`;

  return (
    <div className="mt-2.5 border border-slate-300/80 bg-white overflow-hidden">
      <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-700 truncate">
          {address || `Vị trí hiện tại (${lat.toFixed(5)}, ${lng.toFixed(5)})`}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center border border-slate-300 bg-white">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(15, z - 1))}
              title="Thu nhỏ bản đồ"
              className="px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              −
            </button>
            <span className="px-1.5 py-0.5 text-[11px] font-sans tabular-nums text-slate-500 border-x border-slate-200">
              {zoom}x
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(21, z + 1))}
              title="Phóng to bản đồ"
              className="px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              +
            </button>
          </div>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="font-bold text-primary hover:underline inline-flex items-center gap-0.5"
          >
            <span>Mở Google Maps</span>
            <span className="material-symbols-outlined text-[13px]">open_in_new</span>
          </a>
        </div>
      </div>
      <div className={`relative w-full ${heightClass} bg-slate-100`}>
        {isOnline ? (
          <iframe
            title="Bản đồ vị trí chấm công"
            src={embedUrl}
            className="w-full h-full border-0"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-500 text-xs px-3 text-center">
            <span className="material-symbols-outlined text-lg">wifi_off</span>
            <span>Đang offline — đã ghi nhận tọa độ GPS ({lat.toFixed(5)}, {lng.toFixed(5)})</span>
          </div>
        )}
      </div>
    </div>
  );
};
