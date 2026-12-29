import type { Role } from '../../contracts/common.ts';
import { t } from '../i18n/index.ts';
import type { MenuKey } from './menu.ts';

/** The web's name for a row. A client user reads "Connectors" where staff read "Integrations", as on the web. */
export const menuLabel = (key: MenuKey, role: Role): string =>
  role === 'client' && key === 'integrations'
    ? t('shell.navClient.integrations')
    : t(`shell.nav.${key}`);
