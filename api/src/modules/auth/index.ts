// Public API of the auth module. Other modules (and app.ts) use only what is exported here.
export { can } from '../../contracts/session.ts';
export type { Actor } from '../audit/index.ts';
export { actorOf, maskEmail } from './actor.ts';
export { type DevLoginAs, devLogin } from './dev-login.ts';
export { authRoutes } from './routes.ts';
export { getMe, login, logout, resendCode, verifyCode } from './service.ts';
export { type ResolvedSession, resolveSession } from './sessions.ts';
export {
  chargeInviteLimits,
  deleteClientUser,
  inviteUser,
  inviteUserTx,
  listUsers,
  lockClientUsersTx,
  removeClientUsersTx,
  resendInvite,
  setUserStatus,
} from './users.ts';
