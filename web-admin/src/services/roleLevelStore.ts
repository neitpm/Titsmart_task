import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Permission } from '../types';
import { api } from './apiSupabase';

export interface CustomRoleLevel {
  level?: number;
  id: string; // e.g. 'level1', 'level2', 'level3', 'level4', etc.
  name: string; // e.g. 'Cấp 1', 'Cấp 2 - Quản lý', 'Cấp 4 - Kế toán trưởng'
  description?: string;
  defaultRoleName?: string; // Tên chức vụ gợi ý, vd: 'Giám đốc', 'Kế toán'
  permissions: Permission[];
  isBuiltin?: boolean; // Cấp mặc định của hệ thống
}

export const DEFAULT_ROLE_LEVELS: CustomRoleLevel[] = [
  {
    level: 1,
    id: 'level1',
    name: 'Cấp 1 - Ban Giám Đốc (Full quyền)',
    description: 'Thẩm quyền tối cao về nghiệp vụ, toàn quyền điều hành, tự kiểm tra/duyệt phiếu của mình và can thiệp mọi luồng duyệt',
    defaultRoleName: 'Giám đốc',
    isBuiltin: true,
    permissions: [
      'VIEW_PROJECTS', 'CREATE_PROJECTS', 'EDIT_PROJECTS', 'DELETE_PROJECTS',
      'VIEW_TASKS', 'IMPORT_TASKS', 'EDIT_TASKS', 'ASSIGN_TASKS', 'UPDATE_TASK_PROGRESS', 'APPROVE_TASKS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS', 'MANAGE_INVENTORY',
      'CREATE_PURCHASE_REQUEST', 'APPROVE_PURCHASE_ORDER',
      'VIEW_FINANCE', 'EDIT_PRICES', 'VIEW_PAYMENTS', 'EDIT_PAYMENTS', 'VIEW_EXPENSES', 'EDIT_EXPENSES',
      'CHECK_FUND_REQUEST', 'APPROVE_FUND_REQUEST', 'PROCESS_FUND_TRANSFER', 'CONFIRM_FUND_RECEIPT',
      'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_PERMISSIONS', 'MANAGE_PAYROLL', 'APPROVE_LEAVE_STEP1', 'APPROVE_LEAVE_FINAL', 'EXPORT_DATA', 'VIEW_ACTIVITY_LOG',
      'VIEW_PROJECT_DIAGRAM', 'MANAGE_PROJECT_DIAGRAM', 'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'DELETE_DOCUMENTS', 'MANAGE_DOCUMENTS'
    ]
  },
  {
    level: 2,
    id: 'level2',
    name: 'Cấp 2 - Quản lý / Trưởng phòng',
    description: 'Kế thừa đầy đủ quyền vận hành nghiệp vụ nhưng đứng dưới Cấp 1 (không tự duyệt phiếu mình, không ghi đè Cấp 1)',
    defaultRoleName: 'Quản lý dự án',
    isBuiltin: true,
    permissions: [
      'VIEW_PROJECTS', 'CREATE_PROJECTS', 'EDIT_PROJECTS', 'DELETE_PROJECTS',
      'VIEW_TASKS', 'IMPORT_TASKS', 'EDIT_TASKS', 'ASSIGN_TASKS', 'UPDATE_TASK_PROGRESS', 'APPROVE_TASKS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS', 'MANAGE_INVENTORY',
      'CREATE_PURCHASE_REQUEST', 'APPROVE_PURCHASE_ORDER',
      'VIEW_FINANCE', 'EDIT_PRICES', 'VIEW_PAYMENTS', 'EDIT_PAYMENTS', 'VIEW_EXPENSES', 'EDIT_EXPENSES',
      'CHECK_FUND_REQUEST', 'APPROVE_FUND_REQUEST', 'PROCESS_FUND_TRANSFER', 'CONFIRM_FUND_RECEIPT',
      'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_PAYROLL', 'APPROVE_LEAVE_STEP1', 'APPROVE_LEAVE_FINAL', 'EXPORT_DATA', 'VIEW_ACTIVITY_LOG',
      'VIEW_PROJECT_DIAGRAM', 'MANAGE_PROJECT_DIAGRAM', 'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'DELETE_DOCUMENTS', 'MANAGE_DOCUMENTS'
    ]
  },
  {
    level: 3,
    id: 'level3',
    name: 'Cấp 3 - Nhân viên / Kỹ sư hiện trường',
    description: 'Thực thi công việc, báo cáo tiến độ, cập nhật vật tư và nhật ký hiện trường',
    defaultRoleName: 'Nhân viên',
    isBuiltin: true,
    permissions: [
      'VIEW_PROJECTS',
      'VIEW_TASKS', 'UPDATE_TASK_PROGRESS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
      'VIEW_MATERIALS', 'UPDATE_MATERIAL_STATUS',
      'VIEW_USERS',
      'VIEW_PROJECT_DIAGRAM', 'VIEW_DOCUMENTS'
    ]
  }
];

interface RoleLevelStoreState {
  levels: CustomRoleLevel[];
  isLoading: boolean;
  fetchLevelsFromCloud: () => Promise<void>;
  saveLevelsToCloud: (levels: CustomRoleLevel[], updatedBy?: string) => Promise<void>;
  addLevel: (level: Omit<CustomRoleLevel, 'id'>, updatedBy?: string) => Promise<CustomRoleLevel>;
  updateLevel: (id: string, updates: Partial<CustomRoleLevel>, updatedBy?: string) => Promise<void>;
  deleteLevel: (id: string, updatedBy?: string) => Promise<void>;
  resetToDefault: (updatedBy?: string) => Promise<void>;
}

export const resolveNumericRoleLevel = (lvl: Partial<CustomRoleLevel> | undefined, fallbackIdx = 0): number => {
  if (!lvl) return fallbackIdx + 1;
  if (typeof lvl.level === 'number' && lvl.level > 0 && lvl.level < 99) {
    return lvl.level;
  }
  const nameMatch = String(lvl.name || '').match(/(?:cấp|cap|level)\s*(\d{1,2})/i);
  if (nameMatch) {
    const n = Number(nameMatch[1]);
    if (n > 0 && n < 99) return n;
  }
  const idMatch = String(lvl.id || '').match(/^level[_-]?(\d{1,2})$/i);
  if (idMatch) {
    const n = Number(idMatch[1]);
    if (n > 0 && n < 99) return n;
  }
  return fallbackIdx + 1;
};

export const useRoleLevelStore = create<RoleLevelStoreState>()(
  persist(
    (set, get) => ({
      levels: DEFAULT_ROLE_LEVELS,
      isLoading: false,

      fetchLevelsFromCloud: async () => {
        try {
          const cloudLevels = await api.customRoleLevels.get();
          if (Array.isArray(cloudLevels) && cloudLevels.length > 0) {
            // Đảm bảo các cấp mặc định luôn có mặt và giữ nguyên trường level số
            const mergedMap = new Map<string, CustomRoleLevel>();
            DEFAULT_ROLE_LEVELS.forEach(lvl => mergedMap.set(lvl.id, lvl));
            cloudLevels.forEach((lvl: CustomRoleLevel, idx: number) => {
              const fallback = mergedMap.get(lvl.id);
              const numericLevel =
                fallback?.level ?? resolveNumericRoleLevel(lvl, idx);
              mergedMap.set(lvl.id, {
                ...(fallback || {}),
                ...lvl,
                level: numericLevel
              });
            });
            set({ levels: Array.from(mergedMap.values()) });
          }
        } catch (err) {
          console.warn('[RoleLevelStore] Error fetching levels:', err);
        }
      },

      saveLevelsToCloud: async (levels, updatedBy) => {
        set({ levels });
        try {
          await api.customRoleLevels.save(levels, updatedBy);
        } catch (err) {
          console.error('[RoleLevelStore] Error saving levels to cloud:', err);
        }
      },

      addLevel: async (newLevel, updatedBy) => {
        const id = `level_${Date.now()}`;
        const existingLevels = get().levels;
        const resolvedLevel = resolveNumericRoleLevel({ ...newLevel, id }, existingLevels.length);
        const created: CustomRoleLevel = {
          ...newLevel,
          level: resolvedLevel,
          id,
          isBuiltin: false
        };
        const nextLevels = [...existingLevels, created];
        await get().saveLevelsToCloud(nextLevels, updatedBy);
        return created;
      },

      updateLevel: async (id, updates, updatedBy) => {
        const nextLevels = get().levels.map(lvl => {
          if (lvl.id === id) {
            return { ...lvl, ...updates };
          }
          return lvl;
        });
        await get().saveLevelsToCloud(nextLevels, updatedBy);
      },

      deleteLevel: async (id, updatedBy) => {
        // Không cho phép xóa Cấp 1, Cấp 2, Cấp 3 cốt lõi
        const target = get().levels.find(l => l.id === id);
        if (target?.isBuiltin) {
          throw new Error('Không thể xóa các cấp mặc định của hệ thống.');
        }
        const nextLevels = get().levels.filter(lvl => lvl.id !== id);
        await get().saveLevelsToCloud(nextLevels, updatedBy);
      },

      resetToDefault: async (updatedBy) => {
        await get().saveLevelsToCloud(DEFAULT_ROLE_LEVELS, updatedBy);
      }
    }),
    {
      name: 'titsmart-role-levels-config',
      partialize: (state) => ({ levels: state.levels })
    }
  )
);
