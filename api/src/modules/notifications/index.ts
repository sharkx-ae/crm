// Public API of the notifications module (CONTRACTS §4 notify). Other modules use only what is exported here.
export { notificationRoutes } from './routes.ts';
export { notify, notifyTx } from './service.ts';
