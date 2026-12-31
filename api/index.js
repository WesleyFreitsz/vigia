process.env.NODE_ENV ??= 'production';
process.env.WEB_ORIGIN ??= 'https://vigia-farol.vercel.app';
process.env.TRUSTED_PROXIES ??= '1';

const { buildApp } = await import('./dist/app.js');
const { config } = await import('./dist/config.js');
const { connect } = await import('./dist/db/database.js');

const { db } = await connect(config.databaseUrl);
const app = buildApp(db, null);
await app.ready();

export default (request, response) => {
  app.server.emit('request', request, response);
};
