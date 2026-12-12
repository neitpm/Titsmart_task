/**
 * Phiên bản AppNavigator với Drawer Menu
 * Giải pháp tối ưu cho mobile: 5 tab chính ở bottom, 4 tab khác ở drawer menu
 */
import React, { useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { View, TouchableOpacity, Text, StyleSheet } from 'react-native';

import { LoginScreen } from '../screens/LoginScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import { ProjectsScreen } from '../screens/ProjectsScreen';
import { TasksScreen } from '../screens/TasksScreen';
import { FieldScreen } from '../screens/FieldScreen';
import { MaterialsScreen } from '../screens/MaterialsScreen';
import { PersonnelScreen } from '../screens/PersonnelScreen';
import { OfficeCostsScreen } from '../screens/OfficeCostsScreen';
import { ActivityLogScreen } from '../screens/ActivityLogScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { useAuthStore } from '../services/authStore';
import { DrawerMenu } from '../components/DrawerMenu';
import { getIconFromMaterialName, TAB_ICONS, TAB_LABELS } from '../utils/iconMapping';

const Stack = createNativeStackNavigator();

type ScreenName = 'Dashboard' | 'Projects' | 'Tasks' | 'OfficeCosts' | 'Materials' | 'Field' | 'Personnel' | 'ActivityLog' | 'Account';

const SCREEN_MAP: Record<ScreenName, React.ComponentType<any>> = {
  Dashboard: DashboardScreen,
  Projects: ProjectsScreen,
  Tasks: TasksScreen,
  OfficeCosts: OfficeCostsScreen,
  Materials: MaterialsScreen,
  Field: FieldScreen,
  Personnel: PersonnelScreen,
  ActivityLog: ActivityLogScreen,
  Account: AccountScreen,
};

const PRIMARY_TABS: ScreenName[] = ['Dashboard', 'Tasks', 'Field', 'Projects', 'Account'];
const SECONDARY_TABS: ScreenName[] = ['OfficeCosts', 'Materials', 'Personnel', 'ActivityLog'];

const MainTabsWithDrawer = () => {
  const [activeTab, setActiveTab] = useState<ScreenName>('Dashboard');
  const [drawerVisible, setDrawerVisible] = useState(false);

  const ActiveComponent = SCREEN_MAP[activeTab];

  const renderBottomTab = (screenName: ScreenName) => {
    const isActive = activeTab === screenName;
    const icon = getIconFromMaterialName(TAB_ICONS[screenName]);
    const label = TAB_LABELS[screenName];

    return (
      <TouchableOpacity
        key={screenName}
        style={[styles.bottomTab, isActive && styles.activeBottomTab]}
        onPress={() => setActiveTab(screenName)}
        activeOpacity={0.7}
      >
        <Text style={[styles.tabIcon, isActive && styles.activeTabIcon]}>
          {icon}
        </Text>
        <Text style={[styles.tabLabel, isActive && styles.activeTabLabel]}>
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* Screen Content */}
      <View style={styles.screenContainer}>
        <ActiveComponent />
      </View>

      {/* Bottom Tab Bar */}
      <View style={styles.bottomTabBar}>
        {PRIMARY_TABS.map(renderBottomTab)}

        {/* Menu Button */}
        <TouchableOpacity
          style={styles.bottomTab}
          onPress={() => setDrawerVisible(true)}
          activeOpacity={0.7}
        >
          <Text style={styles.tabIcon}>☰</Text>
          <Text style={styles.tabLabel}>Thêm</Text>
        </TouchableOpacity>
      </View>

      {/* Drawer Menu */}
      <DrawerMenu
        visible={drawerVisible}
        onClose={() => setDrawerVisible(false)}
        onSelectItem={(itemName) => setActiveTab(itemName as ScreenName)}
        activeItem={activeTab}
        primaryMenuItems={PRIMARY_TABS}
      />
    </View>
  );
};

export const AppNavigatorWithDrawer = () => {
  const user = useAuthStore(state => state.user);

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {user ? (
        <Stack.Screen name="MainTabs" component={MainTabsWithDrawer} />
      ) : (
        <Stack.Screen name="Login" component={LoginScreen} />
      )}
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  screenContainer: {
    flex: 1,
  },
  bottomTabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    height: 60,
    paddingBottom: 8,
    paddingTop: 6,
  },
  bottomTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  activeBottomTab: {
    backgroundColor: '#f1f5f9',
  },
  tabIcon: {
    fontSize: 20,
    marginBottom: 4,
  },
  activeTabIcon: {
    fontSize: 22,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94a3b8',
    textAlign: 'center',
  },
  activeTabLabel: {
    color: '#00236f',
    fontWeight: '700',
  },
});
