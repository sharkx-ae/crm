import { createNavigation } from 'next-intl/navigation';
import { routing } from './routing.ts';

// Locale-aware Link, redirect and router: new code uses these instead of building the locale prefix by hand (withLocale in paths.ts).
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
