import React, { useState } from 'react';
import { ProjectStation, ProjectStationInput } from '../../types';
import { getGoogleMapsLink } from '../../utils/attendanceUtils';
import { geocodeAddress, getCurrentDeviceLocation, parseCoordinateInput } from '../../utils/geocodingUtils';

const DEFAULT_STATION_RADIUS_M = 200;

/** Trạng thái một dòng trạm trên form. `id` chỉ có khi trạm đã lưu trong DB. */
export interface StationDraft {
  key: string;
  id?: string;
  name: string;
  address: string;
  lat?: number;
  lng?: number;
  radiusM: string;
  note: string;
  isActive: boolean;
}

export const toStationDraft = (st: ProjectStation): StationDraft => ({
  key: st.id,
  id: st.id,
  name: st.name,
  address: st.address || '',
  lat: st.lat,
  lng: st.lng,
  radiusM: String(st.radiusM),
  note: st.note || '',
  isActive: st.isActive,
});

/** Kiểm tra các dòng trạm trước khi lưu: trả về `error` để báo người dùng hoặc `stations` để gửi API. */
export const validateStationDrafts = (
  drafts: StationDraft[]
): { error: string } | { error: null; stations: ProjectStationInput[] } => {
  const stations: ProjectStationInput[] = [];
  for (const [idx, d] of drafts.entries()) {
    const name = d.name.trim();
    if (!name) return { error: `Trạm thứ ${idx + 1} chưa có tên.` };
    if (d.lat === undefined || d.lng === undefined) {
      return { error: `Trạm "${name}" chưa có tọa độ. Bấm "Tìm tọa độ" theo địa chỉ hoặc "Lấy vị trí hiện tại" khi đang đứng tại trạm.` };
    }
    const radiusM = Math.round(Number(d.radiusM));
    if (!(radiusM > 0)) return { error: `Bán kính của trạm "${name}" phải lớn hơn 0.` };
    stations.push({
      id: d.id,
      name,
      address: d.address.trim(),
      lat: d.lat,
      lng: d.lng,
      radiusM,
      note: d.note.trim(),
      isActive: d.isActive,
    });
  }
  return { error: null, stations };
};

interface ProjectStationsEditorProps {
  stations: StationDraft[];
  onChange: React.Dispatch<React.SetStateAction<StationDraft[]>>;
  onToast: (message: string, type: 'success' | 'warning') => void;
  status?: 'loading' | 'ready' | 'error';
}

const labelClass = 'block text-[11px] font-semibold text-slate-500 mb-1';
const inputClass =
  'w-full px-2.5 py-1.5 border border-slate-300 bg-white rounded-md text-xs font-medium text-slate-800 min-h-[30px] focus:outline-none focus:border-[#002060]';

/** Section "Điểm chấm công phụ (Trạm / Khu vực)" dùng chung cho form Tạo và Chỉnh sửa dự án. */
export const ProjectStationsEditor: React.FC<ProjectStationsEditorProps> = ({
  stations,
  onChange,
  onToast,
  status = 'ready',
}) => {
  const [locating, setLocating] = useState<{ key: string; source: 'address' | 'gps' } | null>(null);

  const patch = (key: string, changes: Partial<StationDraft>) =>
    onChange((prev) => prev.map((s) => (s.key === key ? { ...s, ...changes } : s)));

  const addStation = () =>
    onChange((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        name: '',
        address: '',
        radiusM: String(DEFAULT_STATION_RADIUS_M),
        note: '',
        isActive: true,
      },
    ]);

  const locateByAddress = async (st: StationDraft) => {
    // Không nhận tọa độ gõ tay / link bản đồ dán vào ô địa chỉ
    if (parseCoordinateInput(st.address)) {
      onToast('Vui lòng nhập địa chỉ, không nhập tay tọa độ.', 'warning');
      return;
    }
    setLocating({ key: st.key, source: 'address' });
    try {
      const res = await geocodeAddress(st.address);
      if (res) {
        patch(st.key, { lat: res.latitude, lng: res.longitude });
        onToast(`Đã tìm thấy: ${res.displayName}. Hãy kiểm tra lại trên Google Maps.`, 'success');
      } else {
        onToast('Không tìm thấy tọa độ cho địa chỉ này. Hãy đứng tại trạm và bấm "Lấy vị trí hiện tại".', 'warning');
      }
    } finally {
      setLocating(null);
    }
  };

  const locateByGps = async (st: StationDraft) => {
    setLocating({ key: st.key, source: 'gps' });
    try {
      const pos = await getCurrentDeviceLocation();
      patch(st.key, { lat: pos.latitude, lng: pos.longitude });
      onToast(`Đã lấy vị trí GPS hiện tại (sai số khoảng ${Math.round(pos.accuracy)}m).`, 'success');
    } catch {
      onToast('Không thể lấy vị trí GPS. Hãy bật định vị và cấp quyền vị trí cho ứng dụng.', 'warning');
    } finally {
      setLocating(null);
    }
  };

  return (
    <div className="rounded-none border border-slate-200 bg-slate-50/80 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-700 uppercase tracking-tight flex items-center gap-1.5">
          <span className="material-symbols-outlined text-base text-slate-500">share_location</span>
          Điểm chấm công phụ (Trạm / Khu vực)
        </span>
        {status === 'ready' && (
          <button
            type="button"
            onClick={addStation}
            className="text-[11px] font-bold text-[#002060] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[13px]">add</span>
            <span>Thêm trạm / điểm chấm công</span>
          </button>
        )}
      </div>

      {status === 'loading' && <p className="mt-2 text-[11px] text-slate-500">Đang tải danh sách trạm...</p>}
      {status === 'error' && (
        <p className="mt-2 text-[11px] text-amber-700">
          Không tải được danh sách trạm. Các trạm hiện có sẽ được giữ nguyên khi lưu dự án.
        </p>
      )}

      {status === 'ready' && stations.map((st, idx) => {
        const isLocating = locating?.key === st.key;
        const hasCoords = st.lat !== undefined && st.lng !== undefined;
        return (
          <div key={st.key} className={`mt-2.5 pt-2.5 border-t border-slate-200 space-y-2 ${st.isActive ? '' : 'opacity-60'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={labelClass}>Tên trạm *</label>
                <input
                  value={st.name}
                  onChange={(e) => patch(st.key, { name: e.target.value })}
                  placeholder="VD: Trạm A, Cổng phụ, Kho vật tư"
                  aria-label={`Tên trạm ${idx + 1}`}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Địa chỉ</label>
                <div className="flex gap-1.5">
                  <input
                    value={st.address}
                    onChange={(e) => patch(st.key, { address: e.target.value })}
                    placeholder="Nhập địa chỉ trạm..."
                    aria-label={`Địa chỉ trạm ${idx + 1}`}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    disabled={Boolean(locating) || !st.address.trim()}
                    onClick={() => locateByAddress(st)}
                    className="px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-none text-xs font-bold border border-slate-200 shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    {isLocating && locating?.source === 'address' ? 'Đang tìm...' : 'Tìm tọa độ'}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={labelClass}>Tọa độ (lat, lng) *</label>
                <div className="w-full px-2.5 py-1.5 border border-slate-200 bg-slate-100 rounded-md text-xs font-mono font-medium text-slate-700 flex items-center min-h-[30px]">
                  {hasCoords ? `${st.lat!.toFixed(5)}, ${st.lng!.toFixed(5)}` : 'Chưa có'}
                </div>
              </div>
              <div>
                <label className={labelClass}>Bán kính hợp lệ (mét)</label>
                <input
                  type="number"
                  min={1}
                  value={st.radiusM}
                  onChange={(e) => patch(st.key, { radiusM: e.target.value })}
                  aria-label={`Bán kính trạm ${idx + 1}`}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Ghi chú</label>
                <input
                  value={st.note}
                  onChange={(e) => patch(st.key, { note: e.target.value })}
                  aria-label={`Ghi chú trạm ${idx + 1}`}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={Boolean(locating)}
                  onClick={() => locateByGps(st)}
                  className="text-[11px] font-bold text-[#002060] hover:underline flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[13px]">my_location</span>
                  <span>{isLocating && locating?.source === 'gps' ? 'Đang lấy vị trí...' : 'Lấy vị trí hiện tại'}</span>
                </button>
                {hasCoords && (
                  <a
                    href={getGoogleMapsLink(st.lat, st.lng)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
                  >
                    <span>Xem trên Google Maps</span>
                    <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                  </a>
                )}
              </div>
              {st.id ? (
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={st.isActive}
                    onChange={(e) => patch(st.key, { isActive: e.target.checked })}
                    className="w-3.5 h-3.5 accent-[#002060] cursor-pointer"
                  />
                  <span>{st.isActive ? 'Đang hoạt động' : 'Đã tắt'}</span>
                </label>
              ) : (
                <button
                  type="button"
                  onClick={() => onChange((prev) => prev.filter((s) => s.key !== st.key))}
                  className="text-[11px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[13px]">delete</span>
                  <span>Xóa</span>
                </button>
              )}
            </div>
          </div>
        );
      })}

      <p className="mt-2 text-[11px] text-slate-500">
        * Nhân sự chấm công ở trạm nào cũng được tính công chung cho dự án. Trạm không dùng nữa chỉ tắt, không xóa, để giữ lịch sử chấm công.
      </p>
    </div>
  );
};
