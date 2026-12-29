import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { mediaCache } from '../../lib/data/media-cache.ts';
import { t } from '../../lib/i18n/index.ts';
import { dataUri } from '../../lib/inbox/bubble.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { MIN_TARGET, radius, space } from '../../theme/theme.ts';
import { ThemeScope, themed, useTheme } from '../../theme/theme-context.tsx';
import { Icon } from '../ui/icon.tsx';
import { Text } from '../ui/text.tsx';

type Load = { status: 'loading' } | { status: 'ready'; uri: string } | { status: 'failed' };

// R7: a stored photo in the thread. The bytes come from the api (the same route and rules as the web), never from
// Meta, and stay in memory: nothing is written to the phone's storage. If the picture cannot load (deleted, expired
// session, offline) the bubble falls back to the typed label, with no broken box and no error to the person.
export function MessagePhoto({
  message,
  projectId,
  spoken,
  fallback,
}: {
  message: WaChatMessage;
  projectId: string;
  /** Who sent it, what it says and when: the whole bubble is read from the picture's own button. */
  spoken: string;
  fallback: React.ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { api } = useSession();
  const key = `${projectId}|${message.id}`;
  const [load, setLoad] = useState<Load>(() => {
    const hit = mediaCache.get(key);
    return hit ? { status: 'ready', uri: hit } : { status: 'loading' };
  });
  const [open, setOpen] = useState(false);
  const { chosen } = useTheme();

  useEffect(() => {
    if (mediaCache.get(key)) return;
    let live = true;
    api
      .messageMedia(projectId, message.id)
      .then((res) => {
        if (!live) return;
        const uri = dataUri(res.mediaType, res.bytes);
        mediaCache.set(key, uri);
        setLoad({ status: 'ready', uri });
      })
      .catch(() => live && setLoad({ status: 'failed' }));
    return () => {
      live = false;
    };
  }, [api, projectId, message.id, key]);

  if (load.status === 'failed') return <>{fallback}</>;
  const caption = message.text?.trim() || '';
  const label = caption || t('inbox.type.image');
  return (
    <View style={styles.wrap}>
      {load.status === 'loading' ? (
        <View
          style={styles.box}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('inbox.media.loading')}
        >
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <>
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={`${spoken}. ${t('inbox.media.openPhoto')}`}
            onPress={() => setOpen(true)}
          >
            <Image
              source={{ uri: load.uri }}
              style={styles.image}
              accessibilityIgnoresInvertColors
            />
          </Pressable>
          {/* The viewer follows the app's theme, also from our own dark bubble: the status bar icons over it do. */}
          <ThemeScope name={chosen}>
            <PhotoViewer uri={load.uri} label={label} open={open} onClose={() => setOpen(false)} />
          </ThemeScope>
        </>
      )}
      {caption ? (
        <Text importantForAccessibility="no" accessibilityElementsHidden>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

function PhotoViewer({
  uri,
  label,
  open,
  onClose,
}: {
  uri: string;
  label: string;
  open: boolean;
  onClose: () => void;
}) {
  const styles = useStyles();
  return (
    <Modal
      visible={open}
      animationType="fade"
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      <SafeAreaView style={styles.viewer}>
        <ScrollView
          maximumZoomScale={4}
          minimumZoomScale={1}
          centerContent
          contentContainerStyle={styles.viewerContent}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={{ uri }}
            style={styles.full}
            resizeMode="contain"
            accessibilityLabel={label}
            accessibilityIgnoresInvertColors
          />
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('inbox.media.closePhoto')}
          onPress={onClose}
          style={styles.close}
        >
          <Icon name="close" size={24} />
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const SIZE = 240;
const useStyles = themed((colors) =>
  StyleSheet.create({
    wrap: { gap: space[2] },
    box: {
      width: SIZE,
      height: SIZE * 0.66,
      borderRadius: radius.control,
      backgroundColor: colors.panel,
      alignItems: 'center',
      justifyContent: 'center',
    },
    image: {
      width: SIZE,
      height: SIZE,
      borderRadius: radius.control,
      backgroundColor: colors.panel,
    },
    viewer: { flex: 1, backgroundColor: colors.page },
    viewerContent: { flexGrow: 1, justifyContent: 'center' },
    full: { width: '100%', height: '100%' },
    close: {
      position: 'absolute',
      top: space[4],
      end: space[4],
      width: MIN_TARGET,
      height: MIN_TARGET,
      borderRadius: MIN_TARGET / 2,
      backgroundColor: colors.raised,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
