// Public API of the contacts module. Other modules use only what is exported here.

export { deleteContact, deleteContactTx } from './delete.ts';
export { listContacts } from './list.ts';
export { getContactProfile } from './profile.ts';
export { contactRoutes } from './routes.ts';
export {
  type ContactDetailsPatch,
  type ContactKeys,
  findOrCreateContact,
  normaliseEmail,
  updateContactDetails,
} from './service.ts';
