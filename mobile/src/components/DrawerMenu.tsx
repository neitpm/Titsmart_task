import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  SafeAreaView,
} from 'react-native';
import { getIconFromMaterialName, TAB_ICONS, TAB_LABELS } from '../utils/iconMapping';

interface MenuItem {
  name: string;
  label: string;
  icon: string;
  isPrimary?: boolean; // Hiển thị ở bottom tab nếu true
}

interface DrawerMenuProps {
  visible: boolean;
  onClose: () => void;
  onSelectItem: (itemName: string) => void;
  activeItem: string;
  primaryMenuItems?: string[]; // Tab nào sẽ hiển thị ở bottom
}

const PRIMARY_TABS = ['Dashboard', 'Tasks', 'Field', 'Projects', 'Account'];
const ALL_TABS: MenuItem[] = [
  { name: 'Dashboard', label: 'Tổng quan', icon: 'dashboard', isPrimary: true },
  { name: 'Projects', label: 'Dự án', icon: 'cell_tower', isPrimary: true },
  { name: 'Tasks', label: 'Công việc', icon: 'checklist', isPrimary: true },
  { name: 'OfficeCosts', label: 'Quỹ VP', icon: 'schedule' },
  { name: 'Materials', label: 'Tổng kho', icon: 'warehouse' },
  { name: 'AttendanceOverview', label: 'Công và lương', icon: 'schedule' },
  { name: 'Field', label: 'Hiện trường', icon: 'add_a_photo', isPrimary: true },
  { name: 'Personnel', label: 'Nhân sự', icon: 'groups' },
  { name: 'ActivityLog', label: 'Nhật ký', icon: 'history' },
  { name: 'Account', label: 'Tài khoản', icon: 'person', isPrimary: true },
];

export const DrawerMenu: React.FC<DrawerMenuProps> = ({
  visible,
  onClose,
  onSelectItem,
  activeItem,
  primaryMenuItems = PRIMARY_TABS,
}) => {
  const secondaryItems = ALL_TABS.filter(item => !primaryMenuItems.includes(item.name));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {/* Backdrop */}
      <TouchableOpacity
        style={styles.backdrop}
        activeOpacity={1}
        onPress={onClose}
      >
        <SafeAreaView style={styles.drawerContainer}>
          <View style={styles.drawer}>
            {/* Header */}
            <View style={styles.drawerHeader}>
              <Text style={styles.drawerTitle}>Danh sách tính năng</Text>
              <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                <Text style={styles.closeButtonText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.menuList}>
              {/* Primary Items */}
              <View>
                <Text style={styles.sectionTitle}>Chính</Text>
                {ALL_TABS.filter(item => primaryMenuItems.includes(item.name)).map(
                  (item) => (
                    <TouchableOpacity
                      key={item.name}
                      style={[
                        styles.menuItem,
                        activeItem === item.name && styles.activeMenuItem,
                      ]}
                      onPress={() => {
                        onSelectItem(item.name);
                        onClose();
                      }}
                      activeOpacity={0.6}
                    >
                      <Text
                        style={[
                          styles.menuItemIcon,
                          activeItem === item.name && styles.activeMenuItemIcon,
                        ]}
                      >
                        {getIconFromMaterialName(item.icon)}
                      </Text>
                      <Text
                        style={[
                          styles.menuItemLabel,
                          activeItem === item.name && styles.activeMenuItemLabel,
                        ]}
                      >
                        {item.label}
                      </Text>
                      {activeItem === item.name && (
                        <View style={styles.activeIndicator} />
                      )}
                    </TouchableOpacity>
                  )
                )}
              </View>

              {/* Secondary Items */}
              {secondaryItems.length > 0 && (
                <View style={{ marginTop: 16 }}>
                  <Text style={styles.sectionTitle}>Khác</Text>
                  {secondaryItems.map((item) => (
                    <TouchableOpacity
                      key={item.name}
                      style={[
                        styles.menuItem,
                        activeItem === item.name && styles.activeMenuItem,
                      ]}
                      onPress={() => {
                        onSelectItem(item.name);
                        onClose();
                      }}
                      activeOpacity={0.6}
                    >
                      <Text
                        style={[
                          styles.menuItemIcon,
                          activeItem === item.name && styles.activeMenuItemIcon,
                        ]}
                      >
                        {getIconFromMaterialName(item.icon)}
                      </Text>
                      <Text
                        style={[
                          styles.menuItemLabel,
                          activeItem === item.name && styles.activeMenuItemLabel,
                        ]}
                      >
                        {item.label}
                      </Text>
                      {activeItem === item.name && (
                        <View style={styles.activeIndicator} />
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </SafeAreaView>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-start',
  },
  drawerContainer: {
    flex: 1,
    justifyContent: 'flex-start',
  },
  drawer: {
    width: 280,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    marginTop: 60,
    marginLeft: 16,
    maxHeight: '75%',
    shadowColor: '#000',
    shadowOffset: { width: 2, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  drawerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  closeButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {
    fontSize: 20,
    color: '#64748b',
  },
  menuList: {
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: 8,
    paddingVertical: 8,
    marginBottom: 4,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginVertical: 4,
    borderRadius: 8,
  },
  activeMenuItem: {
    backgroundColor: '#f1f5f9',
    borderLeftWidth: 3,
    borderLeftColor: '#00236f',
  },
  menuItemIcon: {
    fontSize: 20,
    marginRight: 12,
  },
  activeMenuItemIcon: {
    fontSize: 22,
  },
  menuItemLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: '#475569',
    flex: 1,
  },
  activeMenuItemLabel: {
    color: '#00236f',
    fontWeight: '600',
  },
  activeIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00236f',
    marginLeft: 8,
  },
});
