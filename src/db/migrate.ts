import { readFileSync } from 'fs';
import { join } from 'path';
import db from './index';

async function migrate() {
  console.log('🚀 Starting database migration...');

  try {
    const schemaSQL = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');

    // Execute the schema
    await db.query(schemaSQL);

    console.log('✅ Database migration completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Database migration failed:', error);
    process.exit(1);
  }
}

migrate();
