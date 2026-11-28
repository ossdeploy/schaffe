import { buildApp } from './app.js';
import { EnvError, loadEnv } from './env.js';

let env;
try {
  env = loadEnv();
} catch (err) {
  if (err instanceof EnvError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const app = await buildApp(env);
if (env.AUTH_MODE === 'mock' && env.NODE_ENV === 'production') {
  app.log.warn('AUTH_MODE=mock with NODE_ENV=production: anyone can log in as a demo user. Use AUTH_MODE=oidc for real deployments.');
}

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received, shutting down`);
  try {
    await app.close();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'shutdown failed');
    process.exit(1);
  }
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info(`Schaffe backend (AUTH_MODE=${env.AUTH_MODE}) — API docs at http://localhost:${env.PORT}/api/docs`);
} catch (err) {
  app.log.error({ err }, 'failed to start');
  process.exit(1);
}
