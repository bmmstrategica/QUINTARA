import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, createElement, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { useFonts } from 'expo-font';
import { CormorantGaramond_500Medium, CormorantGaramond_600SemiBold } from '@expo-google-fonts/cormorant-garamond';
import { Jost_400Regular, Jost_500Medium, Jost_600SemiBold } from '@expo-google-fonts/jost';
import { palettes, radius, space, THEME_STORAGE_KEY, type } from '@quintara/design-tokens';
import type { Palette, ThemeName } from '@quintara/design-tokens';

/** The system serif, shown for the moment before the brand typefaces (Cormorant Garamond and Jost) have loaded. */
const systemDisplay = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });

export interface Theme {
  name: ThemeName;
  color: Palette;
  space: typeof space;
  radius: typeof radius;
  type: typeof type;
  displayFont: string;
  /** Jost, the text face; undefined (the system face) until it has loaded. */
  textFont: string | undefined;
  /** Jost at weight 600, for buttons and labels. */
  strongFont: string | undefined;
}

interface ThemeState { name: ThemeName; setName: (name: ThemeName) => void; fonts: boolean }

const ThemeContext = createContext<ThemeState>({ name: 'dark', setName: () => undefined, fonts: false });

/** Dark is the brand look and the default. The member's choice is remembered on this device. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [name, setNameState] = useState<ThemeName>('dark');
  // The screens render at once in the system faces and switch when the brand faces are ready (or stay if they fail).
  const [fonts] = useFonts({ CormorantGaramond_500Medium, CormorantGaramond_600SemiBold, Jost_400Regular, Jost_500Medium, Jost_600SemiBold });
  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY).then((saved) => { if (saved === 'light' || saved === 'dark') setNameState(saved); }, () => undefined);
  }, []);
  const value = useMemo<ThemeState>(() => ({
    name,
    fonts,
    setName: (next) => { setNameState(next); AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => undefined); },
  }), [name, fonts]);
  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): Theme {
  const { name, fonts } = useContext(ThemeContext);
  return useMemo(() => ({
    name, color: palettes[name], space, radius, type,
    displayFont: fonts ? 'CormorantGaramond_600SemiBold' : systemDisplay!,
    textFont: fonts ? 'Jost_400Regular' : undefined,
    strongFont: fonts ? 'Jost_600SemiBold' : undefined,
  }), [name, fonts]);
}

export function useThemeChoice(): ThemeState {
  return useContext(ThemeContext);
}
