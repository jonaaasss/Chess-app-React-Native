import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from './src/components/AppText';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, NativeStackScreenProps } from '@react-navigation/native-stack';
import * as SplashScreen from 'expo-splash-screen';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold
} from '@expo-google-fonts/inter';
import { ensureSeeded, resolveGroupEntry } from './src/storage';
import type { GroupId } from './src/types';
import { colors } from './src/theme';
import { OverlayHost, SnackbarLayer } from './src/overlay';
import { TutorialProvider } from './src/tutorial';
import { startBackupService } from './src/autoBackup';
import { startClaudeShareService } from './src/claudeShare';
import { HomeScreen } from './src/screens/HomeScreen';
import { RepertoiresScreen } from './src/screens/RepertoiresScreen';
import { OpeningsScreen } from './src/screens/OpeningsScreen';
import { CardsScreen } from './src/screens/CardsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';

// One param list shared by the native stack — each screen still receives
// plain callback props (via the wrappers below) so the screen components
// themselves stay untouched; only this file knows about navigation.
type RootStackParamList = {
  Home: undefined;
  Repertoires: { group: GroupId };
  Openings: { repertoireId: string };
  Cards: { openingId: string };
  Settings: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

SplashScreen.preventAutoHideAsync().catch(() => {});

function HomeRoute({ navigation }: NativeStackScreenProps<RootStackParamList, 'Home'>) {
  return (
    <HomeScreen
      onOpenGroup={async (group) => {
        // Almost nobody uses more than one repertoire per side, so skip
        // straight to the one they have unless there's genuinely a choice
        // to make (2+ repertoires, or the user asked to always see the list).
        const { skipToRepertoireId } = await resolveGroupEntry(group);
        if (skipToRepertoireId) {
          navigation.navigate('Openings', { repertoireId: skipToRepertoireId });
        } else {
          navigation.navigate('Repertoires', { group });
        }
      }}
      onOpenSettings={() => navigation.navigate('Settings')}
    />
  );
}

function RepertoiresRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Repertoires'>) {
  return (
    <RepertoiresScreen
      group={route.params.group}
      onBack={() => navigation.goBack()}
      onGoHome={() => navigation.popToTop()}
      onOpenRepertoire={(repertoireId) => navigation.navigate('Openings', { repertoireId })}
    />
  );
}

function OpeningsRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Openings'>) {
  return (
    <OpeningsScreen
      repertoireId={route.params.repertoireId}
      onBack={() => navigation.goBack()}
      onGoHome={() => navigation.popToTop()}
      onOpenGroup={(group) => navigation.popTo('Repertoires', { group })}
      onOpenOpening={(openingId) => navigation.navigate('Cards', { openingId })}
    />
  );
}

function CardsRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Cards'>) {
  return (
    <CardsScreen
      openingId={route.params.openingId}
      onBack={() => navigation.goBack()}
      onGoHome={() => navigation.popToTop()}
      onOpenGroup={(group) => navigation.popTo('Repertoires', { group })}
      onOpenRepertoire={(repertoireId) => navigation.popTo('Openings', { repertoireId })}
    />
  );
}

function SettingsRoute({ navigation }: NativeStackScreenProps<RootStackParamList, 'Settings'>) {
  return <SettingsScreen onBack={() => navigation.goBack()} />;
}

export default function App() {
  const [dataReady, setDataReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold
  });
  const ready = dataReady && fontsLoaded;

  useEffect(() => {
    ensureSeeded()
      .then(() => setDataReady(true))
      .catch((e) => setLoadError(String(e?.message ?? e)));
  }, []);

  // Automatic cloud backup (only does anything while signed in).
  useEffect(() => {
    if (!dataReady) return;
    return startBackupService();
  }, [dataReady]);

  // "Share my data with Claude" (only does anything while turned on and signed in).
  useEffect(() => {
    if (!dataReady) return;
    return startClaudeShareService();
  }, [dataReady]);

  const onLayoutRootView = useCallback(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }} onLayout={onLayoutRootView}>
        <StatusBar style="light" />
        <TutorialProvider>
        {loadError ? (
          <View style={{ flex: 1, backgroundColor: colors.bg, padding: 24, justifyContent: 'center' }}>
            <Text style={{ color: colors.textPrimary, fontSize: 16, marginBottom: 8 }}>Your data could not be loaded.</Text>
            <Text selectable style={{ color: colors.textPrimary, fontSize: 13 }}>{loadError}</Text>
          </View>
        ) : !ready ? (
          <View style={{ flex: 1, backgroundColor: colors.bg }} />
        ) : (
          <NavigationContainer
            theme={{
              dark: true,
              colors: {
                primary: colors.primary,
                background: colors.bg,
                card: colors.bg,
                text: colors.textPrimary,
                border: colors.border,
                notification: colors.danger
              },
              fonts: {
                regular: { fontFamily: 'System', fontWeight: '400' },
                medium: { fontFamily: 'System', fontWeight: '500' },
                bold: { fontFamily: 'System', fontWeight: '700' },
                heavy: { fontFamily: 'System', fontWeight: '800' }
              }
            }}
          >
            <Stack.Navigator
              screenOptions={{
                headerShown: false,
                // Native slide-from-right-to-left push (and its mirrored pop)
                // on both platforms, using each OS's real screen-transition
                // APIs rather than a hand-rolled Animated timing.
                animation: 'slide_from_right',
                contentStyle: { backgroundColor: colors.bg }
              }}
            >
              <Stack.Screen name="Home" component={HomeRoute} />
              <Stack.Screen name="Repertoires" component={RepertoiresRoute} />
              <Stack.Screen name="Openings" component={OpeningsRoute} />
              <Stack.Screen name="Cards" component={CardsRoute} />
              <Stack.Screen name="Settings" component={SettingsRoute} />
            </Stack.Navigator>
          </NavigationContainer>
        )}
        <SnackbarLayer />
        <OverlayHost />
        </TutorialProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}
