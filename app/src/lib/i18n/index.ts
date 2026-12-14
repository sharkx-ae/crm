import account from '../../../messages/en/account.json';
import auth from '../../../messages/en/auth.json';
import common from '../../../messages/en/common.json';
import leads from '../../../messages/en/leads.json';
import shell from '../../../messages/en/shell.json';
import states from '../../../messages/en/states.json';
import { createTranslator } from './translator.ts';

// English only in v1 (M1 spec D8). AR / FR arrive with M6: add messages/<locale>/ and a locale switch here.
export const t = createTranslator({ common, shell, states, account, auth, leads });
