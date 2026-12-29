import { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import type { ProjectOption } from '../../contracts/projects.ts';
import { faviconCache } from '../../lib/clients/favicon.ts';
import { useSession } from '../../lib/session/session-context.tsx';
import { themed } from '../../theme/theme-context.tsx';

import { Initials } from '../ui/initials.tsx';

/** The client project's site icon, else its initials. Decorative: the name stands next to it. */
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
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUri(null);
    void faviconCache.get({ id, hasFavicon, faviconAt }, api.projectFavicon).then((next) => {
      if (live) setUri(next);
    });
    return () => {
      live = false;
    };
  }, [api, id, hasFavicon, faviconAt]);
  if (!uri) return <Initials name={project.name} seed={id} size={size} />;
  return (
    <Image
      source={{ uri }}
      onError={() => setUri(null)}
      resizeMode="contain"
      accessible={false}
      style={[styles.icon, { width: size, height: size, borderRadius: size / 4 }]}
    />
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({ icon: { backgroundColor: colors.yan.mist } }),
);
