'use client';

import { useTranslations } from 'next-intl';
import { IconButton } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuSeparator } from '../ui/menu.tsx';

/**
 * The kebab of a lead (L7, staff only): Edit, then Delete in the danger colour. One menu for a table row and for the
 * drawer header. `name` is only for the accessible name of the trigger ("Actions for Omar").
 */
export function LeadActionsMenu({
  name,
  onEdit,
  onDelete,
}: {
  name: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('leads.row');
  return (
    <Menu trigger={<IconButton label={t('actions', { name })} icon="more" />} label={t('menu')}>
      <MenuItem onSelect={onEdit}>
        <Icon name="edit" size="sm" />
        {t('edit')}
      </MenuItem>
      <MenuSeparator />
      <MenuItem onSelect={onDelete} className="text-role-danger">
        <Icon name="trash" size="sm" />
        {t('delete')}
      </MenuItem>
    </Menu>
  );
}
