import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular';
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium';
import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Sora_300Light } from '@expo-google-fonts/sora/300Light';
import { Sora_400Regular } from '@expo-google-fonts/sora/400Regular';
import { Sora_600SemiBold } from '@expo-google-fonts/sora/600SemiBold';

// Bundled TTFs (eight weights, never downloaded at runtime). Each weight is imported on its own: the package index
// would pull every weight of every family into the app. Keys are the family names used in theme.ts `fonts`.
export const fontAssets = {
  Sora_300Light,
  Sora_400Regular,
  Sora_600SemiBold,
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_700Bold,
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
};
