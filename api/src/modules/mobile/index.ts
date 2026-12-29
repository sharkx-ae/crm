// Public API of the mobile module (the phone's /m/v1 route group). app.ts registers it; nothing else imports it.

export { mobileCsvImportRoutes } from './csv-import-routes.ts';
export { mobileIntegrationRoutes } from './integrations-routes.ts';
export { mobileRoutes } from './routes.ts';
