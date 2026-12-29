import { Component, type ReactNode, useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { ProjectOption } from '../../contracts/projects.ts';
import { faviconCache, type ProjectPicture } from '../../lib/clients/favicon.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { themed } from '../../theme/theme-context.tsx';

import { Initials } from '../ui/initials.tsx';

/** What a failed drawing shows instead: the initials, never an empty square. */
class OrInitials extends Component<
  { initials: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.initials : this.props.children;
  }
}

/**
 * The client project's site icon on a light square, else its initials (M19 S1, M24 S7). Used wherever the client
 * project is named with a picture. Decorative: the name stands next to it.
 */
export function ProjectIcon({
  project,
  size,
}: {
  project: Pick<ProjectOption, 'id' | 'name' | 'hasFavicon' | 'faviconAt'>;
  size: number;
}) {
  const styles = useStyles();
  const { api } = useSession();
  const { id, hasFavicon, faviconAt } = project;
  const key = `${id}|${faviconAt}`;
  // Kept with its key, so another client project's icon never shows for a moment.
  const [loaded, setLoaded] = useState<{ key: string; picture: ProjectPicture | null }>();
  useEffect(() => {
    let live = true;
    void faviconCache.get({ id, hasFavicon, faviconAt }, api.projectFavicon).then((picture) => {
      if (live) setLoaded({ key: `${id}|${faviconAt}`, picture });
    });
    return () => {
      live = false;
    };
  }, [api, id, hasFavicon, faviconAt]);
  const initials = <Initials name={project.name} seed={id} size={size} />;
  const picture = hasFavicon && loaded?.key === key ? loaded.picture : null;
  if (!picture) return initials;
  const inner = size - 4;
  return (
    <OrInitials key={key} initials={initials}>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[styles.square, { width: size, height: size, borderRadius: size / 4 }]}
      >
        {picture.kind === 'image' ? (
          <Image
            source={{ uri: picture.uri }}
            onError={() => setLoaded({ key, picture: null })}
            resizeMode="contain"
            accessible={false}
            style={{ width: inner, height: inner }}
          />
        ) : (
          <SvgXml
            xml={picture.xml}
            width={inner}
            height={inner}
            fallback={initials}
            onError={() => undefined}
          />
        )}
      </View>
    </OrInitials>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    square: {
      backgroundColor: colors.yan.mist,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
  }),
);
