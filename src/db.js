import { MongoClient } from 'mongodb';
import crypto from 'node:crypto';
import { logger } from './logger.js';

const DB_NAME = 'problemtracking';

let initPromise = null;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export async function getDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set.');
  }

  if (!globalThis.__fixtrackMongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
    });
    globalThis.__fixtrackMongoClientPromise = client
      .connect()
      .then((connected) => {
        logger.info('DB', 'Connected to MongoDB Atlas', { dbName: DB_NAME });
        return connected;
      })
      .catch((err) => {
        globalThis.__fixtrackMongoClientPromise = null;
        logger.error('DB', 'MongoDB connection failed', { error: err.message });
        throw err;
      });
  }

  const client = await globalThis.__fixtrackMongoClientPromise;
  const database = client.db(DB_NAME);

  if (!initPromise) {
    initPromise = ensureIndexesAndSeed(database).catch((err) => {
      initPromise = null;
      logger.warn('DB', 'Index/seed init warning', { error: err.message });
    });
  }
  await initPromise;
  return database;
}

async function ensureIndexesAndSeed(database) {
  const users = database.collection('users');
  const sessions = database.collection('sessions');
  const emailOtps = database.collection('email_otps');
  const templates = database.collection('diagnostic_templates');
  const repairLogs = database.collection('repair_logs');
  const chatMessages = database.collection('chat_messages');
  const systemLogs = database.collection('system_logs');

  await Promise.allSettled([
    users.createIndex({ email: 1 }, { unique: true }),
    sessions.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    emailOtps.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    templates.createIndex({ code: 1 }, { unique: true }),
    repairLogs.createIndex({ machine_id: 1, template_id: 1, created_at: -1 }),
    chatMessages.createIndex({ user_id: 1, created_at: 1 }),
    systemLogs.createIndex({ created_at: 1 }, { expireAfterSeconds: 7 * 24 * 3600 }),
  ]);

  // Seed demo technician account only (no sample machines, templates, or repair logs)
  let demoUser = await users.findOne({ email: 'tech@workshop.com' });
  if (!demoUser) {
    demoUser = {
      _id: 'user_demo_ahmed',
      name: 'Ahmed Technician',
      email: 'tech@workshop.com',
      password_hash: hashPassword('password123'),
      preferred_lang: 'auto',
      created_at: new Date(),
    };
    await users.insertOne(demoUser);
    logger.info('DB', 'Seeded demo technician user', { email: demoUser.email });
  }
}
