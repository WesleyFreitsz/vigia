import { config } from './config.js';
import { connect } from './db/database.js';
import { ensureDemo, removeDemo } from './demo.js';

const connection = await connect(config.databaseUrl);
await (config.demo ? ensureDemo(connection.db, new Date()) : removeDemo(connection.db));
await connection.close();
