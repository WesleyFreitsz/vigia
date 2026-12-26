import { buildApp } from './app.js';
import { config } from './config.js';
import { connect } from './db/database.js';
import { ensureDemo, removeDemo } from './demo.js';
import { Live } from './live/live.js';
import { Scheduler } from './monitor/scheduler.js';

const connection = await connect(config.databaseUrl);
const { db } = connection;
await (config.demo ? ensureDemo(db, new Date()) : removeDemo(db));

const app = buildApp(db, await Live.open(connection));
const scheduler = new Scheduler(db);
await app.listen({ port: config.port, host: config.production ? '0.0.0.0' : 'localhost' });
scheduler.start();
console.log(`API em http://localhost:${config.port}/api`);

let closing = false;
async function shutDown(): Promise<void> {
  if (closing) return;
  closing = true;
  await scheduler.stop();
  await app.close();
  await connection.close();
}
process.on('SIGINT', () => void shutDown());
process.on('SIGTERM', () => void shutDown());
