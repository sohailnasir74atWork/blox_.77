import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, ScrollView, Image } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import TradeList from './Trades';
import { useHaptic } from '../Helper/HepticFeedBack';
import PrivateChatScreen from '../ChatScreen/PrivateChat/PrivateChat';
import PrivateChatHeader from '../ChatScreen/PrivateChat/PrivateChatHeader';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import config from '../Helper/Environment';
import { useGlobalState } from '../GlobelStats';
import { useNavigation } from '@react-navigation/native';
import NotifierDrawer from './Notifier';

const Stack = createNativeStackNavigator();

const HighlightedText = ({ text }) => {
  return (
    <Text style={styles.highlightedText}>{text}</Text>
  );
};

export const TradeStack = ({ selectedTheme }) => {
  const [bannedUsers, setBannedUsers] = useState([]);
  const { triggerHapticFeedback } = useHaptic();
  const { t } = useTranslation();
  const { theme } = useGlobalState();
  const isDarkMode = theme === 'dark';
  const navigation = useNavigation()
  const [isDrawerVisible, setIsDrawerVisible] = useState(false);



  const headerOptions = useMemo(
    () => ({
      headerStyle: { backgroundColor: selectedTheme.colors.background },
      headerTintColor: selectedTheme.colors.text,
      headerTitleStyle: { fontWeight: 'bold', fontSize: 24 },
      animation: 'fade',
      animationDuration: 200,
    }),
    [selectedTheme]
  );

  return (
    <>
      <Stack.Navigator screenOptions={headerOptions}>
        {/* Trade List Screen with Trade Rules Button */}
        <Stack.Screen
          name="TradeScreen"
          component={TradeList}
          initialParams={{ bannedUsers, selectedTheme }}
        />

        {/* Private Chat Screen */}
        {/* <Stack.Screen
          name="PrivateChatTrade"
          component={PrivateChatScreen}
          initialParams={{ bannedUsers }}
          options={({ route }) => {
            const { selectedUser, isOnline } = route.params;
            return {
              headerTitle: () => (
                <PrivateChatHeader
                  selectedUser={selectedUser}
                  isOnline={isOnline}
                  selectedTheme={selectedTheme}
                  bannedUsers={bannedUsers}
                  setBannedUsers={setBannedUsers}
                  triggerHapticFeedback={triggerHapticFeedback}
                />
              ),
            };
          }}
        /> */}

        <Stack.Screen
          name="PrivateChatTrade"
          options={({ route }) => ({
            headerTitle: () => (
              <PrivateChatHeader
                selectedUser={route.params?.selectedUser}
                selectedTheme={selectedTheme}
                bannedUsers={bannedUsers}
                isDrawerVisible={isDrawerVisible}
                setIsDrawerVisible={setIsDrawerVisible}
              />
            ),
          })}
        >
          {(props) => (
            <PrivateChatScreen
              {...props}
              bannedUsers={bannedUsers}
              isDrawerVisible={isDrawerVisible}
              setIsDrawerVisible={setIsDrawerVisible}
            />
          )}
        </Stack.Screen>
        <Stack.Screen
          name="Trade Notifier"
          component={NotifierDrawer}
          options={{ title: t('trade.trade_navigator.notifier_title') }}
        />
      </Stack.Navigator>

      {/* Trade Rules Modal */}
    </>
  );
};

const styles = StyleSheet.create({
  modalBackground: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  modalContainer: {
    width: '98%',
    maxHeight: '90%',
    padding: 20,
    borderRadius: 15,
    alignItems: 'center',
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },

  modalText: {
    fontSize: 14,
    textAlign: 'left',

    lineHeight: 24,
  },
  highlightedText: {
    fontWeight: 'bold',
    color: config.colors.primary,
  },
  closeButton: {
    width: '100%',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  closeButtonText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
});

export default TradeStack;
