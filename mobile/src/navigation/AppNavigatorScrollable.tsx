/**
 * Phiên bản AppNavigator với Tab Bar cuộn ngang
 * Dùng khi muốn hiển thị tất cả tab mà không nén chúng
 */
import React, { useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { View, StyleSheet } from 'react-native';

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
import { ScrollableTabBar } from '../components/ScrollableTabBar';
import { TAB_ICONS, TAB_LABELS } from '../utils/iconMapping';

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

const SCREEN_ORDER: ScreenName[] = [
  'Dashboard',
  'Projects',
  'Tasks',
  'OfficeCosts',
  'Materials',
  'Field',
  'Personnel',
  'ActivityLog',
  'Account',
];

const MainTabsScrollable = () => {
  const [activeTab, setActiveTab] = useState<ScreenName>('Dashboard');

  const tabs = SCREEN_ORDER.map(screenName => ({
    name: screenName,
    label: TAB_LABELS[screenName],
    icon: TAB_ICONS[screenName],
  }));

  const ActiveComponent = SCREEN_MAP[activeTab];

  return (
    <View style={styles.container}>
      <ScrollableTabBar
        tabs={tabs}
        activeTab={activeTab}
        onTabPress={(tabName) => setActiveTab(tabName as ScreenName)}
      />
      <View style={styles.screenContainer}>
        <ActiveComponent />
      </View>
    </View>
  );
};

export const AppNavigatorScrollable = () => {
  const user = useAuthStore(state => state.user);

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {user ? (
        <Stack.Screen name="MainTabs" component={MainTabsScrollable} />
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
});
