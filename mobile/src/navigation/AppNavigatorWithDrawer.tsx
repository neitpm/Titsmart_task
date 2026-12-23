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
import { AttendanceOverviewScreen } from '../screens/AttendanceOverviewScreen';
import { PersonnelScreen } from '../screens/PersonnelScreen';
import { OfficeCostsScreen } from '../screens/OfficeCostsScreen';
import { ActivityLogScreen } from '../screens/ActivityLogScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { useAuthStore } from '../services/authStore';
import { DrawerMenu } from '../components/DrawerMenu';

const Stack = createNativeStackNavigator();

type ScreenName = 'Dashboard' | 'Projects' | 'Tasks' | 'OfficeCosts' | 'Materials' | 'AttendanceOverview' | 'Field' | 'Personnel' | 'ActivityLog' | 'Account';

const SCREEN_MAP: Record<ScreenName, React.ComponentType<any>> = {
  Dashboard: DashboardScreen,
  Projects: ProjectsScreen,
  Tasks: TasksScreen,
  OfficeCosts: OfficeCostsScreen,
  Materials: MaterialsScreen,
  AttendanceOverview: AttendanceOverviewScreen,
  Field: FieldScreen,
  Personnel: PersonnelScreen,
  ActivityLog: ActivityLogScreen,
  Account: AccountScreen,
};

const PRIMARY_TABS: ScreenName[] = ['Dashboard', 'Tasks', 'Field', 'Projects', 'Account'];
const SECONDARY_TABS: ScreenName[] = ['OfficeCosts', 'Materials', 'AttendanceOverview', 'Personnel', 'ActivityLog'];

const MainTabsWithDrawer = () => {
  const [activeTab, setActiveTab] = useState<ScreenName>('Dashboard');
  const [drawerVisible, setDrawerVisible] = useState(false);

  const ActiveComponent = SCREEN_MAP[activeTab];

  return (
    <View style={styles.container}>
      {/* Screen Content */}
      <View style={styles.screenContainer}>
        <ActiveComponent />
      </View>

      {/* Nút menu nổi (thay cho bottom tab bar) */}
      <TouchableOpacity
        style={styles.menuFab}
        onPress={() => setDrawerVisible(true)}
        activeOpacity={0.8}
      >
        <Text style={styles.menuFabIcon}>☰</Text>
      </TouchableOpacity>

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
  menuFab: {
    position: 'absolute',
    right: 16,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#00236f',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  menuFabIcon: {
    fontSize: 24,
    color: '#ffffff',
  },
});
