import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { getIconFromMaterialName } from '../utils/iconMapping';

interface TabItem {
  name: string;
  label: string;
  icon: string; // Material Design icon name
}

interface ScrollableTabBarProps {
  tabs: TabItem[];
  activeTab: string;
  onTabPress: (tabName: string) => void;
}

export const ScrollableTabBar: React.FC<ScrollableTabBarProps> = ({
  tabs,
  activeTab,
  onTabPress,
}) => {
  const screenWidth = Dimensions.get('window').width;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={16}
      contentContainerStyle={[
        styles.scrollContainer,
        { minWidth: screenWidth },
      ]}
      style={styles.tabBarContainer}
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.name;
        const icon = getIconFromMaterialName(tab.icon);

        return (
          <TouchableOpacity
            key={tab.name}
            onPress={() => onTabPress(tab.name)}
            style={[
              styles.tabItem,
              isActive && styles.activeTabItem,
            ]}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.tabIcon,
                isActive && styles.activeTabIcon,
              ]}
            >
              {icon}
            </Text>
            <Text
              style={[
                styles.tabLabel,
                isActive && styles.activeTabLabel,
              ]}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  tabBarContainer: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    height: 70,
  },
  scrollContainer: {
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabItem: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginHorizontal: 4,
    borderRadius: 8,
    minWidth: 70,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTabItem: {
    backgroundColor: '#f1f5f9',
    borderBottomWidth: 3,
    borderBottomColor: '#00236f',
  },
  tabIcon: {
    fontSize: 20,
    marginBottom: 4,
  },
  activeTabIcon: {
    fontSize: 22,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
    textAlign: 'center',
  },
  activeTabLabel: {
    color: '#00236f',
    fontWeight: '700',
  },
});
