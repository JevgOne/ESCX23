import { createClient, type Client } from '@libsql/client';

declare global {
  // eslint-disable-next-line no-var
  var __libsql_client: Client | undefined;
  // eslint-disable-next-line no-var
  var __db_migrated: boolean | undefined;
}

function buildClient(): Client {
  const url =
    process.env.TURSO_DATABASE_URL ||
    process.env.DATABASE_URL ||
    'file:./data/app.db';
  const authToken = process.env.TURSO_AUTH_TOKEN;

  return createClient({
    url,
    ...(authToken ? { authToken } : {}),
  });
}

export const db: Client = global.__libsql_client ?? buildClient();

if (process.env.NODE_ENV !== 'production') {
  global.__libsql_client = db;
}

/** Run once per process — adds missing columns to tables. Errors on existing columns are silently ignored. */
async function runMigrations(client: Client) {
  if (global.__db_migrated) return;
  global.__db_migrated = true;

  const migrations = [
    'ALTER TABLE reviews ADD COLUMN recommends INTEGER DEFAULT 1',
    'ALTER TABLE reviews ADD COLUMN reply TEXT',
    'ALTER TABLE reviews ADD COLUMN reply_at TEXT',
    'ALTER TABLE reviews ADD COLUMN reply_by TEXT',
    'ALTER TABLE girl_applications ADD COLUMN bust_natural INTEGER',
    'ALTER TABLE girl_applications ADD COLUMN style_wardrobe TEXT',
    'ALTER TABLE girl_applications ADD COLUMN converted_to_girl_id INTEGER',
    'ALTER TABLE girl_applications ADD COLUMN tattoo_percentage INTEGER DEFAULT 0',
    'ALTER TABLE girl_applications ADD COLUMN nationality TEXT',
    'ALTER TABLE girl_photos ADD COLUMN is_secondary INTEGER DEFAULT 0',
    'ALTER TABLE girls ADD COLUMN ethnicity TEXT DEFAULT NULL',
    'ALTER TABLE girl_schedules ADD COLUMN effective_from DATE DEFAULT NULL',
    'ALTER TABLE girls ADD COLUMN style_wardrobe TEXT DEFAULT NULL',
    'ALTER TABLE pricing_plans ADD COLUMN night_price INTEGER DEFAULT NULL',
    // Per-girl booking rules (Task #24 — Emily individual booking config)
    'ALTER TABLE girls ADD COLUMN booking_start_offset INTEGER DEFAULT NULL',
    'ALTER TABLE girls ADD COLUMN booking_allowed_durations TEXT DEFAULT NULL',
    'ALTER TABLE girls ADD COLUMN booking_break_minutes INTEGER DEFAULT NULL',
    // Booking code — human-readable identifier (LG-YYYYMMDD-XXXX)
    'ALTER TABLE bookings_v2 ADD COLUMN booking_code TEXT',
    // P0 encryption: booking_clients.telegram_id
    'ALTER TABLE booking_clients ADD COLUMN telegram_id_encrypted TEXT',
    'ALTER TABLE booking_clients ADD COLUMN telegram_id_hmac TEXT',
    // P0 encryption: telegram_users
    'ALTER TABLE telegram_users ADD COLUMN telegram_user_id_encrypted TEXT',
    'ALTER TABLE telegram_users ADD COLUMN telegram_user_id_hmac TEXT',
    'ALTER TABLE telegram_users ADD COLUMN telegram_name_encrypted TEXT',
    'ALTER TABLE telegram_users ADD COLUMN chat_id_encrypted TEXT',
    'ALTER TABLE telegram_users ADD COLUMN chat_id_hmac TEXT',
    // P0 encryption: girl_applications contacts
    'ALTER TABLE girl_applications ADD COLUMN phone_encrypted TEXT',
    'ALTER TABLE girl_applications ADD COLUMN email_encrypted TEXT',
    'ALTER TABLE girl_applications ADD COLUMN telegram_encrypted TEXT',
    'ALTER TABLE girl_applications ADD COLUMN name_encrypted TEXT',
    // P1 encryption: bookings_v2 notes
    'ALTER TABLE bookings_v2 ADD COLUMN notes_encrypted TEXT',
    'ALTER TABLE bookings_v2 ADD COLUMN girl_notes_encrypted TEXT',
    // P1 encryption: telegram_messages content
    'ALTER TABLE telegram_messages ADD COLUMN content_encrypted TEXT',
    'ALTER TABLE telegram_messages ADD COLUMN content_hmac TEXT',
    // P1 encryption: client_contacts.telegram_username
    'ALTER TABLE client_contacts ADD COLUMN telegram_username_encrypted TEXT',
    // Seniority: audit rank at submission time + admin override tracking
    'ALTER TABLE shift_requests ADD COLUMN seniority_rank INTEGER',
    'ALTER TABLE shift_requests ADD COLUMN override_by INTEGER',
    'ALTER TABLE shift_requests ADD COLUMN override_reason TEXT',
    // Capacity: max girls per shift per location (default 3)
    'ALTER TABLE locations ADD COLUMN max_girls_per_shift INTEGER DEFAULT 3',
    // P2 encryption: bookings_v2 program_id + extras + reasons, shift_requests reject_reason
    'ALTER TABLE bookings_v2 ADD COLUMN program_id_encrypted TEXT',
    'ALTER TABLE bookings_v2 ADD COLUMN extras_encrypted TEXT',
    'ALTER TABLE bookings_v2 ADD COLUMN decline_reason_encrypted TEXT',
    'ALTER TABLE bookings_v2 ADD COLUMN cancel_reason_encrypted TEXT',
    'ALTER TABLE shift_requests ADD COLUMN reject_reason_encrypted TEXT',
    // Location status: active / reconstruction / closed
    "ALTER TABLE locations ADD COLUMN status TEXT DEFAULT 'active'",
    // Escort-only girls: apartment / escort_only / both
    "ALTER TABLE girls ADD COLUMN girl_type TEXT DEFAULT 'apartment'",
    "ALTER TABLE girl_applications ADD COLUMN girl_type TEXT DEFAULT 'apartment'",
    // Trust score (anti-fraud, default 100, range 0-200)
    'ALTER TABLE booking_clients ADD COLUMN trust_score INTEGER DEFAULT 100',
    // Cancellation reason from client (separate from operator cancel_reason)
    'ALTER TABLE bookings_v2 ADD COLUMN cancellation_reason_by_client TEXT',
    'ALTER TABLE bookings_v2 ADD COLUMN cancellation_reason_encrypted_by_client TEXT',
  ];

  // Migrate shift_requests CHECK constraint to include 'activated' status
  try {
    await client.execute(`CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY)`);
    const srDone = await client.execute({ sql: `SELECT 1 FROM _migrations WHERE name = 'shift_requests_activated' LIMIT 1`, args: [] });
    if (srDone.rows.length === 0) {
      // Recreate table with updated CHECK (preserving data)
      await client.execute(`ALTER TABLE shift_requests RENAME TO shift_requests_old`);
      await client.execute(`
        CREATE TABLE shift_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          girl_id INTEGER NOT NULL,
          week_start TEXT NOT NULL,
          day_of_week INTEGER NOT NULL,
          shift_type TEXT NOT NULL CHECK (shift_type IN ('morning', 'afternoon', 'fullday', 'custom')),
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          location_id INTEGER,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'activated')),
          approved_by INTEGER,
          approved_at DATETIME,
          reject_reason TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (girl_id) REFERENCES girls(id),
          FOREIGN KEY (approved_by) REFERENCES users(id),
          UNIQUE(girl_id, week_start, day_of_week)
        )
      `);
      await client.execute(`INSERT INTO shift_requests SELECT * FROM shift_requests_old`);
      await client.execute(`DROP TABLE shift_requests_old`);
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['shift_requests_activated'] });
    }
  } catch { /* table may not exist yet */ }

  // Migrate shift_requests CHECK constraint to include 'custom' for escort-only girls
  try {
    const srCustomDone = await client.execute({ sql: `SELECT 1 FROM _migrations WHERE name = 'shift_requests_custom' LIMIT 1`, args: [] });
    if (srCustomDone.rows.length === 0) {
      await client.execute(`ALTER TABLE shift_requests RENAME TO shift_requests_old2`);
      await client.execute(`
        CREATE TABLE shift_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          girl_id INTEGER NOT NULL,
          week_start TEXT NOT NULL,
          day_of_week INTEGER NOT NULL,
          shift_type TEXT NOT NULL CHECK (shift_type IN ('morning', 'afternoon', 'fullday', 'custom')),
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          location_id INTEGER,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'activated')),
          approved_by INTEGER,
          approved_at DATETIME,
          reject_reason TEXT,
          reject_reason_encrypted TEXT,
          seniority_rank INTEGER,
          override_by INTEGER,
          override_reason TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (girl_id) REFERENCES girls(id),
          FOREIGN KEY (approved_by) REFERENCES users(id),
          UNIQUE(girl_id, week_start, day_of_week)
        )
      `);
      await client.execute(`INSERT INTO shift_requests (id, girl_id, week_start, day_of_week, shift_type, start_time, end_time, location_id, status, approved_by, approved_at, reject_reason, reject_reason_encrypted, seniority_rank, override_by, override_reason, created_at) SELECT id, girl_id, week_start, day_of_week, shift_type, start_time, end_time, location_id, status, approved_by, approved_at, reject_reason, reject_reason_encrypted, seniority_rank, override_by, override_reason, created_at FROM shift_requests_old2`);
      await client.execute(`DROP TABLE shift_requests_old2`);
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['shift_requests_custom'] });
    }
  } catch { /* table may not exist yet */ }

  // One-time fix: clear future effective_from that hid schedules from public page
  try {
    await client.execute("UPDATE girl_schedules SET effective_from = NULL WHERE effective_from > date('now')");
  } catch {
    // OK
  }

  // One-time fix: assign primary location to schedules missing location_id
  // GUARD: skip escort-only girls who intentionally have NULL location_id
  try {
    await client.execute(`
      UPDATE girl_schedules
      SET location_id = (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1)
      WHERE location_id IS NULL
        AND (SELECT id FROM locations WHERE is_primary = 1 LIMIT 1) IS NOT NULL
        AND girl_id NOT IN (SELECT id FROM girls WHERE girl_type IN ('escort_only', 'both'))
    `);
  } catch {
    // OK
  }

  // One-time fix: migrate day_of_week from JS convention (0=Sun..6=Sat) to
  // app convention (0=Mon..6=Sun). The admin schedule editor writes 0=Mon,
  // but the original Secretstory import used 0=Sun. Uses a flag table to
  // ensure this runs only once.
  try {
    await client.execute(`CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY)`);
    const done = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['dow_js_to_mon'],
    });
    if (done.rows.length === 0) {
      await client.execute(`
        UPDATE girl_schedules
        SET day_of_week = CASE WHEN day_of_week = 0 THEN 6 ELSE day_of_week - 1 END
      `);
      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['dow_js_to_mon'],
      });
      console.log('[db] Migrated girl_schedules day_of_week from JS(0=Sun) to app(0=Mon) convention');
    }
  } catch (e) {
    console.error('[db] day_of_week migration error:', e);
  }

  // REVERT: dow_js_to_mon was wrong — data was already in Mon=0 convention.
  // The -1 shift moved all schedules back by one day (Mon→Sun etc.).
  // This +1 shift restores the correct values.
  try {
    const reverted = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['dow_revert_shift'],
    });
    if (reverted.rows.length === 0) {
      await client.execute(`
        UPDATE girl_schedules
        SET day_of_week = CASE WHEN day_of_week = 6 THEN 0 ELSE day_of_week + 1 END
      `);
      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['dow_revert_shift'],
      });
      console.log('[db] Reverted day_of_week shift (+1) — data was already in Mon=0 convention');
    }
  } catch (e) {
    console.error('[db] dow_revert_shift migration error:', e);
  }

  for (const sql of migrations) {
    try {
      await client.execute(sql);
    } catch {
      // Column already exists — OK
    }
  }

  // Seed night prices for existing plans (idempotent — only updates NULL values)
  const nightPrices: [number, number][] = [
    [30, 2500],
    [45, 2700],
    [60, 3000],
    [90, 4500],
    [120, 5500],
  ];
  for (const [duration, nightPrice] of nightPrices) {
    try {
      await client.execute({
        sql: 'UPDATE pricing_plans SET night_price = ? WHERE duration = ? AND night_price IS NULL',
        args: [nightPrice, duration],
      });
    } catch {
      // OK — table may not exist yet
    }
  }

  // Emily (id=28) — individual booking rules: start 30min after shift, only 60min duration
  try {
    await client.execute({
      sql: `UPDATE girls SET booking_start_offset = 30, booking_allowed_durations = '[60]'
            WHERE id = 28 AND booking_start_offset IS NULL`,
      args: [],
    });
  } catch {
    // OK — girls table may not exist yet
  }

  // Create admin_notifications table if it doesn't exist
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS admin_notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        link TEXT,
        read INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch {
    // Table already exists — OK
  }

  // CHECK constraint on girls.status already fixed to include 'archived' — migration removed

  // Apartment reviews table
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS apartment_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        location_id INTEGER NOT NULL,
        author_name TEXT NOT NULL,
        rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
        content TEXT NOT NULL,
        cleanliness INTEGER CHECK (cleanliness >= 1 AND cleanliness <= 5),
        discretion INTEGER CHECK (discretion >= 1 AND discretion <= 5),
        comfort INTEGER CHECK (comfort >= 1 AND comfort <= 5),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        approved_by INTEGER,
        approved_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        ip_address TEXT,
        FOREIGN KEY (location_id) REFERENCES locations(id)
      )
    `);
  } catch {
    // Table already exists — OK
  }

  // Telegram bot — girl linking table
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS telegram_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        girl_id INTEGER NOT NULL UNIQUE,
        chat_id TEXT NOT NULL,
        username TEXT,
        linked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        is_active INTEGER DEFAULT 1,
        FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
      )
    `);
  } catch {
    // Table already exists — OK
  }

  // Add telegram_lang to telegram_links for per-girl notification language
  try {
    await client.execute('ALTER TABLE telegram_links ADD COLUMN telegram_lang TEXT DEFAULT NULL');
  } catch {
    // Column already exists — OK
  }

  // Expand users.role CHECK constraint to include 'operator'
  // SQLite can't ALTER CHECK — recreate table with new constraint
  try {
    // Check if the migration already ran by seeing if operator role works
    const testResult = await client.execute(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'"
    );
    const tableSql = String(testResult.rows[0]?.sql ?? '');
    if (tableSql.includes("'operator'") === false && tableSql.includes('role')) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'manager', 'operator', 'girl')),
          girl_id INTEGER,
          display_name TEXT,
          is_active INTEGER DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await client.execute(`
        INSERT INTO users_new (id, email, password_hash, role, girl_id, display_name, is_active, created_at, updated_at)
        SELECT id, email, password_hash, role, girl_id, display_name, is_active, created_at, updated_at FROM users
      `);
      await client.execute('DROP TABLE users');
      await client.execute('ALTER TABLE users_new RENAME TO users');
    }
  } catch {
    // Migration may fail if columns don't exist yet — OK, will retry on next startup
  }

  // Add telegram_chat_id to users for operator/manager notifications
  try {
    await client.execute('ALTER TABLE users ADD COLUMN telegram_chat_id TEXT');
  } catch { /* OK — column already exists */ }

  // Booking notifications (bot bookings → operator/manager in-app alerts)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS booking_notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        booking_id INTEGER,
        link TEXT,
        is_read INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (booking_id) REFERENCES bookings_v2(id)
      )
    `);
  } catch { /* OK */ }

  // Schedule reminders — clients want to be notified when new week schedule is published
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS schedule_reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_telegram_id TEXT NOT NULL,
        girl_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(client_telegram_id, girl_id),
        FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
      )
    `);
  } catch {
    // Table already exists — OK
  }

  // Review listing queries do correlated subqueries on reviews per row — index the lookup.
  try {
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_reviews_girl_status ON reviews(girl_id, status)'
    );
  } catch {
    // OK
  }

  // Security audit log — tracks PII access, auth events, booking changes
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS security_audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        user_role TEXT,
        action TEXT NOT NULL,
        entity_type TEXT,
        entity_id INTEGER,
        ip_hash TEXT,
        user_agent TEXT,
        details TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch {
    // Table already exists — OK
  }

  try {
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_audit_action ON security_audit_log(action, created_at)'
    );
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_audit_user ON security_audit_log(user_id, created_at)'
    );
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_audit_entity ON security_audit_log(entity_type, entity_id)'
    );
  } catch {
    // OK
  }

  // Girl notifications table (for studio PWA)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS girl_notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        girl_id INTEGER NOT NULL,
        type TEXT NOT NULL DEFAULT 'default',
        message TEXT NOT NULL,
        is_read INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
      )
    `);
  } catch {
    // Table already exists — OK
  }

  try {
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_girl_notifs ON girl_notifications(girl_id, is_read, created_at)'
    );
  } catch {
    // OK
  }

  // Discount codes (promo codes for Telegram booking flow)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS discount_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('percentage', 'fixed')),
        value INTEGER NOT NULL,
        min_duration INTEGER DEFAULT NULL,
        valid_from DATETIME DEFAULT CURRENT_TIMESTAMP,
        valid_until DATETIME DEFAULT NULL,
        max_uses INTEGER DEFAULT NULL,
        current_uses INTEGER DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }

  // Tracks slugs of girls removed (deleted or archived) from the public site, so their
  // old profile URLs can 308-redirect instead of 404ing — Google keeps crawling them
  // long after the profile is gone.
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS removed_girl_slugs (
        slug TEXT PRIMARY KEY,
        removed_at TEXT DEFAULT CURRENT_TIMESTAMP,
        reason TEXT
      )
    `);
  } catch {
    // Table already exists — OK
  }

  // Telegram AI — conversation message history
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS telegram_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool_use', 'tool_result')),
        content TEXT NOT NULL,
        tool_name TEXT,
        tool_use_id TEXT,
        tokens_in INTEGER DEFAULT 0,
        tokens_out INTEGER DEFAULT 0,
        model TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch {
    // Table already exists — OK
  }

  try {
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_tm_chat ON telegram_messages(chat_id)'
    );
    await client.execute(
      'CREATE INDEX IF NOT EXISTS idx_tm_chat_created ON telegram_messages(chat_id, created_at)'
    );
  } catch {
    // OK
  }

  // Telegram AI — rate limiting sliding windows
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS telegram_rate_limits (
        chat_id TEXT NOT NULL,
        window_start DATETIME NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (chat_id, window_start)
      )
    `);
  } catch {
    // Table already exists — OK
  }

  // ----- STUDIOFLOW Booking System tables -----

  // Booking clients (encrypted PII)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS booking_clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_number TEXT NOT NULL UNIQUE,
        nickname TEXT NOT NULL,
        phone_encrypted TEXT,
        phone_hmac TEXT,
        name_encrypted TEXT,
        surname_encrypted TEXT,
        email_encrypted TEXT,
        telegram_id TEXT,
        source TEXT NOT NULL DEFAULT 'phone'
          CHECK (source IN ('phone', 'telegram', 'whatsapp', 'walkin', 'web', 'gcal_import', 'google_contacts')),
        trust_level TEXT NOT NULL DEFAULT 'new'
          CHECK (trust_level IN ('new', 'verified', 'regular', 'vip')),
        total_visits INTEGER NOT NULL DEFAULT 0,
        total_spent INTEGER NOT NULL DEFAULT 0,
        total_points INTEGER NOT NULL DEFAULT 0,
        no_show_count INTEGER NOT NULL DEFAULT 0,
        is_banned INTEGER NOT NULL DEFAULT 0,
        ban_reason TEXT,
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }

  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bc_phone_hmac ON booking_clients(phone_hmac)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bc_telegram ON booking_clients(telegram_id)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bc_trust ON booking_clients(trust_level)');
  } catch { /* OK */ }

  // i18n: language preference for Telegram bot (cs/en/uk)
  try {
    await client.execute("ALTER TABLE booking_clients ADD COLUMN language TEXT DEFAULT 'cs'");
  } catch { /* column already exists */ }

  // Deep-link token for Telegram bot activation
  try {
    await client.execute('ALTER TABLE booking_clients ADD COLUMN deep_link_token TEXT');
  } catch { /* column already exists */ }
  try {
    await client.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_bc_deeplink ON booking_clients(deep_link_token)');
  } catch { /* OK */ }

  // Normalized nickname for dedup matching (lowercase, no diacritics, no spaces)
  try {
    await client.execute('ALTER TABLE booking_clients ADD COLUMN nickname_normalized TEXT');
  } catch { /* column already exists */ }
  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bc_nick_norm ON booking_clients(nickname_normalized)');
  } catch { /* OK */ }

  // Backfill nickname_normalized for existing rows
  try {
    const nnDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['nickname_normalized_backfill'],
    });
    if (nnDone.rows.length === 0) {
      // SQLite doesn't have full Unicode normalization, so we do it in JS
      const allClients = await client.execute('SELECT id, nickname FROM booking_clients WHERE nickname_normalized IS NULL');
      for (const row of allClients.rows) {
        const normalized = String(row.nickname)
          .toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/\s+/g, '')
          .trim();
        await client.execute({
          sql: 'UPDATE booking_clients SET nickname_normalized = ? WHERE id = ?',
          args: [normalized, Number(row.id)],
        });
      }
      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['nickname_normalized_backfill'],
      });
      console.log(`[db] Backfilled nickname_normalized for ${allClients.rows.length} clients`);
    }
  } catch (e) {
    console.error('[db] nickname_normalized backfill error:', e);
  }

  // Bookings V2 (main reservation table)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS bookings_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id INTEGER NOT NULL,
        girl_id INTEGER NOT NULL,
        location_id INTEGER,
        date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        program_id INTEGER,
        extras TEXT DEFAULT '[]',
        price INTEGER,
        points_earned INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('draft', 'pending', 'confirmed', 'in_progress', 'completed',
                             'no_show', 'declined', 'expired',
                             'cancelled_client', 'cancelled_girl',
                             'rescheduled', 'reassigned')),
        channel TEXT NOT NULL DEFAULT 'phone'
          CHECK (channel IN ('phone', 'telegram', 'whatsapp', 'admin', 'sms')),
        source TEXT,
        notes TEXT,
        girl_notes TEXT,
        decline_reason TEXT,
        cancel_reason TEXT,
        no_show_level INTEGER,
        confirmed_at DATETIME,
        arrived_at DATETIME,
        completed_at DATETIME,
        cancelled_at DATETIME,
        created_by INTEGER,
        updated_by INTEGER,
        slot_version INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (client_id) REFERENCES booking_clients(id)
      )
    `);
  } catch { /* OK */ }

  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bv2_girl_date ON bookings_v2(girl_id, date)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bv2_client ON bookings_v2(client_id)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bv2_status ON bookings_v2(status)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bv2_slot ON bookings_v2(girl_id, date, start_time, status)');
  } catch { /* OK */ }

  // New client confirmation columns
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN needs_confirmation INTEGER NOT NULL DEFAULT 0');
  } catch { /* OK — column already exists */ }
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN confirmation_due_at DATETIME');
  } catch { /* OK — column already exists */ }
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN confirmation_sent_at DATETIME');
  } catch { /* OK — column already exists */ }
  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bv2_confirmation ON bookings_v2(needs_confirmation, confirmation_due_at) WHERE needs_confirmation = 1');
  } catch { /* OK */ }
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN arrival_reminder_sent INTEGER NOT NULL DEFAULT 0');
  } catch { /* OK — column already exists */ }
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN confirmation_reminder_count INTEGER NOT NULL DEFAULT 0');
  } catch { /* OK — column already exists */ }
  // confirmation_step: 0=none, 1=2h reminder sent, 2=first confirm OK, 3=1h reminder sent, 4=fully confirmed
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN confirmation_step INTEGER NOT NULL DEFAULT 0');
  } catch { /* OK — column already exists */ }
  // girl_arrival_sent: 0=not sent, 1=TG msg sent to girl asking if client arrived
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN girl_arrival_sent INTEGER NOT NULL DEFAULT 0');
  } catch { /* OK — column already exists */ }
  // girl_confirmed_arrival: null=not yet, 1=arrived, 0=no-show (confirmed by girl via TG)
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN girl_confirmed_arrival INTEGER');
  } catch { /* OK — column already exists */ }
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN girl_confirmed_arrival_at DATETIME');
  } catch { /* OK — column already exists */ }

  // Google Calendar event ID — links booking to GCal event for two-way sync
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN google_event_id TEXT');
  } catch { /* OK — column already exists */ }

  // Google Calendar ID — which calendar the event was pushed to (for correct deletion)
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN google_calendar_id TEXT');
  } catch { /* OK — column already exists */ }

  // Google Calendar ID per girl (assigned from shared Google account)
  try {
    await client.execute('ALTER TABLE girls ADD COLUMN gcal_calendar_id TEXT');
  } catch { /* OK — column already exists */ }

  // Google Calendar OAuth tokens — per-girl or shared account tokens
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS google_calendar_tokens (
        girl_id INTEGER NOT NULL UNIQUE,
        user_id INTEGER,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL,
        token_type TEXT DEFAULT 'Bearer',
        expires_at DATETIME NOT NULL,
        scope TEXT,
        calendar_id TEXT DEFAULT 'primary',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }
  // Add user_id column if table was created before shared-account flow
  try {
    await client.execute('ALTER TABLE google_calendar_tokens ADD COLUMN user_id INTEGER');
  } catch { /* OK — column already exists */ }

  // OAuth state storage for Google Calendar auth flow
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        girl_id INTEGER NOT NULL,
        redirect_to TEXT DEFAULT '/booking/settings',
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }
  // Older production table may lack these columns
  try { await client.execute(`ALTER TABLE oauth_states ADD COLUMN girl_id INTEGER DEFAULT 0`); } catch { /* exists */ }
  try { await client.execute(`ALTER TABLE oauth_states ADD COLUMN redirect_to TEXT DEFAULT '/booking/settings'`); } catch { /* exists */ }

  // Shared Google Calendar token (no FK to girls — avoids constraint issues)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS gcal_shared_token (
        id INTEGER PRIMARY KEY DEFAULT 1,
        user_id INTEGER,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        token_type TEXT DEFAULT 'Bearer',
        expires_at DATETIME NOT NULL,
        scope TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }

  // Google Calendar sync tokens — for incremental sync per girl
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS gcal_sync_state (
        girl_id INTEGER NOT NULL UNIQUE,
        sync_token TEXT,
        watch_channel_id TEXT,
        watch_resource_id TEXT,
        watch_expires_at DATETIME,
        last_sync_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
      )
    `);
  } catch { /* OK */ }
  // Add watch columns if table already exists
  try {
    await client.execute('ALTER TABLE gcal_sync_state ADD COLUMN watch_channel_id TEXT');
  } catch { /* OK */ }
  try {
    await client.execute('ALTER TABLE gcal_sync_state ADD COLUMN watch_resource_id TEXT');
  } catch { /* OK */ }
  try {
    await client.execute('ALTER TABLE gcal_sync_state ADD COLUMN watch_expires_at DATETIME');
  } catch { /* OK */ }

  // Girl daily shift summary — tracks if morning TG summary was sent
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS girl_daily_summary (
        girl_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (girl_id, date),
        FOREIGN KEY (girl_id) REFERENCES girls(id) ON DELETE CASCADE
      )
    `);
  } catch { /* OK */ }

  // Booking drafts (real-time bot → calendar sync)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS booking_drafts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id INTEGER,
        telegram_chat_id TEXT,
        girl_id INTEGER,
        date TEXT,
        start_time TEXT,
        end_time TEXT,
        duration_minutes INTEGER,
        channel TEXT NOT NULL DEFAULT 'telegram'
          CHECK (channel IN ('telegram', 'whatsapp')),
        session_id TEXT NOT NULL UNIQUE,
        step TEXT NOT NULL DEFAULT 'select_girl'
          CHECK (step IN ('select_girl', 'select_day', 'select_time', 'select_duration', 'confirm', 'enter_promo')),
        expires_at DATETIME NOT NULL,
        is_converted INTEGER NOT NULL DEFAULT 0,
        converted_to_id INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (client_id) REFERENCES booking_clients(id)
      )
    `);
  } catch { /* OK */ }

  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bd_girl_slot ON booking_drafts(girl_id, date, start_time)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bd_expires ON booking_drafts(expires_at)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bd_chat ON booking_drafts(telegram_chat_id)');
  } catch { /* OK */ }

  // Add discount_code_id + expand step CHECK to include 'enter_promo'
  try {
    await client.execute('ALTER TABLE booking_drafts ADD COLUMN discount_code_id INTEGER');
  } catch { /* OK — column already exists */ }
  // Recreate table to expand CHECK constraint (SQLite can't ALTER CHECK)
  try {
    const checkSql = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='booking_drafts'");
    const tableDef = String(checkSql.rows[0]?.sql ?? '');
    if (!tableDef.includes("'enter_promo'")) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS booking_drafts_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id INTEGER,
          telegram_chat_id TEXT,
          girl_id INTEGER,
          date TEXT,
          start_time TEXT,
          end_time TEXT,
          duration_minutes INTEGER,
          channel TEXT NOT NULL DEFAULT 'telegram' CHECK (channel IN ('telegram', 'whatsapp')),
          session_id TEXT NOT NULL UNIQUE,
          step TEXT NOT NULL DEFAULT 'select_girl'
            CHECK (step IN ('select_girl', 'select_day', 'select_time', 'select_duration', 'confirm', 'enter_promo', 'awaiting_name')),
          discount_code_id INTEGER,
          expires_at DATETIME NOT NULL,
          is_converted INTEGER NOT NULL DEFAULT 0,
          converted_to_id INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (client_id) REFERENCES booking_clients(id)
        )
      `);
      await client.execute(`INSERT INTO booking_drafts_new
        SELECT id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes,
               channel, session_id, step, discount_code_id, expires_at, is_converted, converted_to_id, created_at, updated_at
        FROM booking_drafts`).catch(() => {
        // If discount_code_id doesn't exist yet in old table, copy without it
        return client.execute(`INSERT INTO booking_drafts_new
          (id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes,
           channel, session_id, step, expires_at, is_converted, converted_to_id, created_at, updated_at)
          SELECT id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes,
                 channel, session_id, step, expires_at, is_converted, converted_to_id, created_at, updated_at
          FROM booking_drafts`);
      });
      await client.execute('DROP TABLE booking_drafts');
      await client.execute('ALTER TABLE booking_drafts_new RENAME TO booking_drafts');
    }
  } catch (e) {
    console.error('[db] booking_drafts migration error:', e);
  }

  // Expand booking_drafts CHECK to include 'awaiting_name' (for unregistered client registration flow)
  try {
    const awDone = await client.execute({ sql: `SELECT 1 FROM _migrations WHERE name = 'booking_drafts_awaiting_name' LIMIT 1`, args: [] });
    if (awDone.rows.length === 0) {
      const checkSql2 = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='booking_drafts'");
      const tableDef2 = String(checkSql2.rows[0]?.sql ?? '');
      if (!tableDef2.includes("'awaiting_name'")) {
        await client.execute(`ALTER TABLE booking_drafts RENAME TO booking_drafts_old3`);
        await client.execute(`
          CREATE TABLE booking_drafts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id INTEGER,
            telegram_chat_id TEXT,
            girl_id INTEGER,
            date TEXT,
            start_time TEXT,
            end_time TEXT,
            duration_minutes INTEGER,
            channel TEXT NOT NULL DEFAULT 'telegram' CHECK (channel IN ('telegram', 'whatsapp')),
            session_id TEXT NOT NULL UNIQUE,
            step TEXT NOT NULL DEFAULT 'select_girl'
              CHECK (step IN ('select_girl', 'select_day', 'select_time', 'select_duration', 'confirm', 'enter_promo', 'awaiting_name')),
            discount_code_id INTEGER,
            expires_at DATETIME NOT NULL,
            is_converted INTEGER NOT NULL DEFAULT 0,
            converted_to_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (client_id) REFERENCES booking_clients(id)
          )
        `);
        await client.execute(`INSERT INTO booking_drafts (id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes, channel, session_id, step, discount_code_id, expires_at, is_converted, converted_to_id, created_at, updated_at) SELECT id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes, channel, session_id, step, discount_code_id, expires_at, is_converted, converted_to_id, created_at, updated_at FROM booking_drafts_old3`);
        await client.execute(`DROP TABLE booking_drafts_old3`);
      }
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['booking_drafts_awaiting_name'] });
    }
  } catch (e) {
    console.error('[db] booking_drafts_awaiting_name migration error:', e);
  }

  // Expand booking_drafts CHECK to include 'awaiting_phone' (phone collection after name)
  try {
    const awpDone = await client.execute({ sql: `SELECT 1 FROM _migrations WHERE name = 'booking_drafts_awaiting_phone' LIMIT 1`, args: [] });
    if (awpDone.rows.length === 0) {
      const checkSql3 = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='booking_drafts'");
      const tableDef3 = String(checkSql3.rows[0]?.sql ?? '');
      if (!tableDef3.includes("'awaiting_phone'")) {
        await client.execute(`ALTER TABLE booking_drafts RENAME TO booking_drafts_old4`);
        await client.execute(`
          CREATE TABLE booking_drafts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id INTEGER,
            telegram_chat_id TEXT,
            girl_id INTEGER,
            date TEXT,
            start_time TEXT,
            end_time TEXT,
            duration_minutes INTEGER,
            channel TEXT NOT NULL DEFAULT 'telegram' CHECK (channel IN ('telegram', 'whatsapp')),
            session_id TEXT NOT NULL UNIQUE,
            step TEXT NOT NULL DEFAULT 'select_girl'
              CHECK (step IN ('select_girl', 'select_day', 'select_time', 'select_duration', 'confirm', 'enter_promo', 'awaiting_name', 'awaiting_phone')),
            discount_code_id INTEGER,
            expires_at DATETIME NOT NULL,
            is_converted INTEGER NOT NULL DEFAULT 0,
            converted_to_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (client_id) REFERENCES booking_clients(id)
          )
        `);
        await client.execute(`INSERT INTO booking_drafts (id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes, channel, session_id, step, discount_code_id, expires_at, is_converted, converted_to_id, created_at, updated_at) SELECT id, client_id, telegram_chat_id, girl_id, date, start_time, end_time, duration_minutes, channel, session_id, step, discount_code_id, expires_at, is_converted, converted_to_id, created_at, updated_at FROM booking_drafts_old4`);
        await client.execute(`DROP TABLE booking_drafts_old4`);
      }
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['booking_drafts_awaiting_phone'] });
    }
  } catch (e) {
    console.error('[db] booking_drafts_awaiting_phone migration error:', e);
  }

  // Add discount columns to bookings_v2
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN discount_code_id INTEGER');
  } catch { /* OK */ }
  try {
    await client.execute('ALTER TABLE bookings_v2 ADD COLUMN discount_amount INTEGER DEFAULT 0');
  } catch { /* OK */ }
  try {
    await client.execute("ALTER TABLE bookings_v2 ADD COLUMN discount_reason TEXT DEFAULT NULL");
  } catch { /* OK */ }

  // Break/pause booking type
  try {
    await client.execute("ALTER TABLE bookings_v2 ADD COLUMN booking_type TEXT NOT NULL DEFAULT 'booking'");
  } catch { /* OK — column already exists */ }

  // System client for breaks (no real client needed)
  try {
    await client.execute(`
      INSERT OR IGNORE INTO booking_clients (id, client_number, nickname, source, trust_level, total_visits, total_spent, total_points, no_show_count)
      VALUES (0, 'SYSTEM', 'SYSTEM', 'phone', 'verified', 0, 0, 0, 0)
    `);
  } catch { /* OK */ }

  // Telegram users (bot deep-link activation)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS telegram_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_user_id TEXT NOT NULL UNIQUE,
        telegram_name TEXT,
        client_id INTEGER NOT NULL UNIQUE,
        chat_id TEXT,
        activation_token TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        activated_at DATETIME,
        last_interaction DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (client_id) REFERENCES booking_clients(id)
      )
    `);
  } catch { /* OK */ }

  // Booking audit log (immutable — INSERT only)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS booking_audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER,
        user_id INTEGER,
        action TEXT NOT NULL,
        actor_type TEXT NOT NULL DEFAULT 'user'
          CHECK (actor_type IN ('user', 'bot', 'system', 'cron')),
        entity_type TEXT,
        entity_id INTEGER,
        details TEXT DEFAULT '{}',
        ip_hash TEXT,
        user_agent TEXT,
        severity TEXT NOT NULL DEFAULT 'info'
          CHECK (severity IN ('info', 'warn', 'critical')),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }

  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bal_booking ON booking_audit_log(booking_id)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bal_user ON booking_audit_log(user_id)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bal_action ON booking_audit_log(action)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bal_created ON booking_audit_log(created_at)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bal_severity ON booking_audit_log(severity)');
  } catch { /* OK */ }

  // Slot locks (race condition prevention)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS slot_locks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        girl_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        locked_by TEXT NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(girl_id, date, start_time, end_time)
      )
    `);
  } catch { /* OK */ }

  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_sl_expires ON slot_locks(expires_at)');
  } catch { /* OK */ }

  // Booking interest — tracks who showed interest in a girl/date for last-minute offers
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS booking_interest (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_chat_id TEXT NOT NULL,
        girl_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch { /* OK */ }
  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bi_girl_date ON booking_interest(girl_id, date)');
  } catch { /* OK */ }

  // Legacy slugs confirmed 404ing in production (GSC export, /Users/lunagroup/Downloads/
  // lovelygirls-3/Tabulka.csv, cross-checked against production with curl) from before
  // this table existed.
  const legacyRemovedSlugs = [
    'rebeca', 'anhel', 'anna', 'diana', 'ema', 'christina', 'jessica',
    'karin', 'lara', 'lucka', 'marie', 'nikol', 'niky', 'sammy', 'sophie',
    // Found via the /girls/{slug} and /girls-cz/{slug} legacy pattern (docs/TASKS-404.md #2)
    'linda', 'samantha', 'bibi', 'jennifer',
  ];
  for (const slug of legacyRemovedSlugs) {
    try {
      await client.execute({
        sql: "INSERT OR IGNORE INTO removed_girl_slugs (slug, reason) VALUES (?, 'legacy')",
        args: [slug],
      });
    } catch {
      // OK
    }
  }

  // Auto-sync: any archived girl whose slug is NOT in removed_girl_slugs gets added.
  // Prevents 404s when a girl is archived outside the admin UI (direct DB edit, etc).
  try {
    await client.execute(`
      INSERT OR IGNORE INTO removed_girl_slugs (slug, reason)
      SELECT slug, 'archived' FROM girls
      WHERE status = 'archived' AND slug NOT IN (SELECT slug FROM removed_girl_slugs)
    `);
  } catch { /* OK */ }

  // Force password change flag for girls
  try {
    await client.execute('ALTER TABLE users ADD COLUMN force_password_change INTEGER NOT NULL DEFAULT 0');
  } catch { /* OK — column already exists */ }

  // One-time import: 17 Google Calendar bookings (week 21.9.-27.9.2026)
  try {
    const icsImported = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['ics_import_sep2026'],
    });
    if (icsImported.rows.length === 0) {
      // Girl ID mapping
      const girlMap: Record<string, number> = {
        'Kim': 46, 'Caty': 31, 'Emily': 28, 'Nika': 25, 'Viktoria': 50,
      };

      // Duration prices (from pricing_plans)
      const priceMap: Record<number, number> = {
        30: 1500, 45: 2000, 60: 2500, 90: 3500, 120: 4500,
      };

      // Bookings data: [girl, date, startTime, endTime, durationMin, clientNickname]
      const bookings: [string, string, string, string, number, string][] = [
        ['Kim',      '2026-09-21', '12:30', '13:30', 60, 'mila12'],
        ['Kim',      '2026-09-21', '14:30', '16:00', 90, 'Vojtech Salomoun'],
        ['Caty',     '2026-09-21', '16:30', '17:30', 60, 'Henry2109'],
        ['Emily',    '2026-09-22', '10:30', '11:30', 60, 'Cizinec140301'],
        ['Emily',    '2026-09-22', '11:40', '12:40', 60, 'Klient23071'],
        ['Emily',    '2026-09-22', '12:45', '13:45', 60, 'HynekSvoboda'],
        ['Emily',    '2026-09-22', '14:00', '15:00', 60, 'Lukas01/26b'],
        ['Emily',    '2026-09-22', '15:15', '16:15', 60, 'Belkacem0402'],
        ['Kim',      '2026-09-22', '16:30', '17:30', 60, 'David 2309'],
        ['Viktoria', '2026-09-22', '16:30', '17:15', 45, 'Nov0412'],
        ['Nika',     '2026-09-23', '10:00', '11:00', 60, 'Kl0711'],
        ['Nika',     '2026-09-23', '15:00', '16:00', 60, 'Tcr 2109'],
        ['Emily',    '2026-09-24', '10:30', '12:30', 120, 'N0172 HIGH SOCKS'],
        ['Emily',    '2026-09-24', '14:00', '15:00', 60, 'NO1108'],
        ['Emily',    '2026-09-24', '15:15', '16:15', 60, 'Novy999'],
        ['Nika',     '2026-09-25', '10:00', '11:00', 60, 'Pepicek1007'],
        ['Viktoria', '2026-09-26', '20:00', '21:00', 60, 'Vojtech2109'],
      ];

      // Create clients + insert bookings
      for (const [girl, date, startTime, endTime, dur, nickname] of bookings) {
        const girlId = girlMap[girl];
        if (!girlId) continue;

        // Find or create client by nickname
        let clientId: number;
        const existing = await client.execute({
          sql: 'SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1',
          args: [nickname],
        });
        if (existing.rows.length > 0) {
          clientId = Number(existing.rows[0].id);
        } else {
          const maxRes = await client.execute(
            "SELECT MAX(CAST(REPLACE(client_number, 'ICS-', '') AS INTEGER)) AS mx FROM booking_clients WHERE client_number LIKE 'ICS-%'",
          );
          const maxNum = Number(maxRes.rows[0]?.mx ?? 0);
          const clientNumber = `ICS-${maxNum + 1}`;
          const ins = await client.execute({
            sql: `INSERT INTO booking_clients (client_number, nickname, source, trust_level, total_visits, created_at, updated_at)
                  VALUES (?, ?, 'phone', 'verified', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            args: [clientNumber, nickname],
          });
          clientId = Number(ins.lastInsertRowid);
        }

        // Skip if booking already exists (girl_id + date + start_time)
        const dup = await client.execute({
          sql: `SELECT id FROM bookings_v2 WHERE girl_id = ? AND date = ? AND start_time = ?
                AND status NOT IN ('cancelled_client', 'cancelled_girl', 'declined', 'expired') LIMIT 1`,
          args: [girlId, date, startTime],
        });
        if (dup.rows.length > 0) continue;

        const price = priceMap[dur] ?? 2500;
        await client.execute({
          sql: `INSERT INTO bookings_v2 (
                  client_id, girl_id, date, start_time, end_time, duration_minutes,
                  price, points_earned, status, channel, source, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 'phone', 'ics_import', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          args: [clientId, girlId, date, startTime, endTime, dur, price, price],
        });
      }

      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['ics_import_sep2026'],
      });
      console.log('[db] Imported 17 Google Calendar bookings (Sep 21-27, 2026)');
    }
  } catch (e) {
    console.error('[db] ICS import migration error:', e);
  }

  // Cleanup: delete ICS-imported bookings before this week (user sees stale data in calendar)
  try {
    await client.execute(`DELETE FROM bookings_v2 WHERE source = 'ics_import' AND date < '2026-09-21'`);
  } catch { /* OK */ }

  // Re-import ICS bookings — previous migration registered in _migrations but data not inserted
  try {
    const reimportDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['ics_reimport_sep2026_v2'],
    });
    if (reimportDone.rows.length === 0) {
      const existingIcs = await client.execute({
        sql: `SELECT COUNT(*) AS cnt FROM bookings_v2 WHERE source = 'ics_import' AND date BETWEEN '2026-09-21' AND '2026-09-27'`,
        args: [],
      });
      const existingCount = Number(existingIcs.rows[0]?.cnt ?? 0);

      if (existingCount < 17) {
        // Clean partial data — delete bookings only (not clients, FK constraint)
        await client.execute(`DELETE FROM bookings_v2 WHERE source IN ('ics_import', 'gcal_import') AND date BETWEEN '2026-09-21' AND '2026-09-27'`);

        const gMap: Record<string, number> = {
          'Kim': 46, 'Caty': 31, 'Emily': 28, 'Nika': 25, 'Viktoria': 50,
        };
        const pMap: Record<number, number> = {
          30: 1500, 45: 2000, 60: 2500, 90: 3500, 120: 4500,
        };
        const bkData: [string, string, string, string, number, string][] = [
          ['Kim',      '2026-09-21', '12:30', '13:30', 60, 'mila12'],
          ['Kim',      '2026-09-21', '14:30', '16:00', 90, 'Vojtech Salomoun'],
          ['Caty',     '2026-09-21', '16:30', '17:30', 60, 'Henry2109'],
          ['Emily',    '2026-09-22', '10:30', '11:30', 60, 'Cizinec140301'],
          ['Emily',    '2026-09-22', '11:40', '12:40', 60, 'Klient23071'],
          ['Emily',    '2026-09-22', '12:45', '13:45', 60, 'HynekSvoboda'],
          ['Emily',    '2026-09-22', '14:00', '15:00', 60, 'Lukas01/26b'],
          ['Emily',    '2026-09-22', '15:15', '16:15', 60, 'Belkacem0402'],
          ['Kim',      '2026-09-22', '16:30', '17:30', 60, 'David 2309'],
          ['Viktoria', '2026-09-22', '16:30', '17:15', 45, 'Nov0412'],
          ['Nika',     '2026-09-23', '10:00', '11:00', 60, 'Kl0711'],
          ['Nika',     '2026-09-23', '15:00', '16:00', 60, 'Tcr 2109'],
          ['Emily',    '2026-09-24', '10:30', '12:30', 120, 'N0172 HIGH SOCKS'],
          ['Emily',    '2026-09-24', '14:00', '15:00', 60, 'NO1108'],
          ['Emily',    '2026-09-24', '15:15', '16:15', 60, 'Novy999'],
          ['Nika',     '2026-09-25', '10:00', '11:00', 60, 'Pepicek1007'],
          ['Viktoria', '2026-09-26', '20:00', '21:00', 60, 'Vojtech2109'],
        ];

        let insertedCount = 0;
        for (const [girl, date, startTime, endTime, dur, nickname] of bkData) {
          const girlId = gMap[girl];
          if (!girlId) continue;

          let clientId: number;
          const ex = await client.execute({
            sql: 'SELECT id FROM booking_clients WHERE nickname = ? LIMIT 1',
            args: [nickname],
          });
          if (ex.rows.length > 0) {
            clientId = Number(ex.rows[0].id);
          } else {
            const mx = await client.execute(
              "SELECT MAX(CAST(REPLACE(client_number, 'ICS-', '') AS INTEGER)) AS mx FROM booking_clients WHERE client_number LIKE 'ICS-%'",
            );
            const maxNum = Number(mx.rows[0]?.mx ?? 0);
            const ins = await client.execute({
              sql: `INSERT INTO booking_clients (client_number, nickname, source, trust_level, total_visits, created_at, updated_at)
                    VALUES (?, ?, 'phone', 'verified', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
              args: [`ICS-${maxNum + 1}`, nickname],
            });
            clientId = Number(ins.lastInsertRowid);
          }

          const price = pMap[dur] ?? 2500;
          await client.execute({
            sql: `INSERT INTO bookings_v2 (
                    client_id, girl_id, date, start_time, end_time, duration_minutes,
                    price, points_earned, status, channel, source, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 'phone', 'ics_import', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            args: [clientId, girlId, date, startTime, endTime, dur, price, price],
          });
          insertedCount++;
        }
        console.log(`[db] Re-imported ${insertedCount}/${bkData.length} ICS bookings (ics_reimport_sep2026_v2)`);
      }

      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['ics_reimport_sep2026_v2'],
      });
    }
  } catch (e) {
    console.error('[db] ICS reimport error:', e);
  }

  // Clear corrupt chat history — old messages with consecutive assistant roles crash the bot
  try {
    const clearDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['clear_corrupt_chat_history'],
    });
    if (clearDone.rows.length === 0) {
      await client.execute(`DELETE FROM telegram_messages`);
      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['clear_corrupt_chat_history'],
      });
      console.log('[db] Cleared corrupt telegram_messages history');
    }
  } catch (e) {
    console.error('[db] clear_corrupt_chat_history error:', e);
  }

  // Clear corrupt chat history v2 — new corrupt data created between v1 cleanup and loadHistory fix deploy
  try {
    const clearV2 = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['clear_corrupt_chat_history_v2'],
    });
    if (clearV2.rows.length === 0) {
      await client.execute(`DELETE FROM telegram_messages`);
      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['clear_corrupt_chat_history_v2'],
      });
      console.log('[db] Cleared corrupt telegram_messages history (v2)');
    }
  } catch (e) {
    console.error('[db] clear_corrupt_chat_history_v2 error:', e);
  }

  // Recalculate total_visits for all clients based on actual completed/confirmed bookings
  try {
    const recalcDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['recalc_client_visits'],
    });
    if (recalcDone.rows.length === 0) {
      await client.execute(`
        UPDATE booking_clients SET total_visits = (
          SELECT COUNT(*) FROM bookings_v2
          WHERE bookings_v2.client_id = booking_clients.id
            AND bookings_v2.status IN ('confirmed', 'completed', 'in_progress')
        ), updated_at = CURRENT_TIMESTAMP
      `);
      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['recalc_client_visits'],
      });
      console.log('[db] Recalculated total_visits for all booking clients');
    }
  } catch (e) {
    console.error('[db] recalc_client_visits error:', e);
  }

  // Set exact addresses + display names for locations
  try {
    await client.execute({
      sql: `UPDATE locations SET address = ? WHERE name = ? AND (address IS NULL OR address = '')`,
      args: ['Kostnické náměstí', 'praha-3'],
    });
    await client.execute({
      sql: `UPDATE locations SET address = ? WHERE name = ? AND (address IS NULL OR address = '')`,
      args: ['Karlovo náměstí', 'praha-2'],
    });
    // Fix Praha 3 display_name: Kostnické nám. instead of Žižkov
    await client.execute(`UPDATE locations SET display_name = 'Kostnické nám., Praha 3' WHERE name = 'praha-3'`);
    // Praha 5: SmíchOFF landmark
    await client.execute(`UPDATE locations SET display_name = 'SmíchOFF, Praha 5', address = 'Plzeňská' WHERE name = 'praha-5'`);
    // Mark Praha 2 as under reconstruction (Praha 5 handled by later migration)
    await client.execute(`UPDATE locations SET status = 'reconstruction' WHERE name = 'praha-2'`);
  } catch { /* OK */ }

  // Booking confirmation reminders (antispam — sent 30 min after booking creation)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS booking_reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id INTEGER NOT NULL,
        chat_id TEXT NOT NULL,
        booking_code TEXT,
        send_at DATETIME NOT NULL,
        sent INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (booking_id) REFERENCES bookings_v2(id)
      )
    `);
  } catch { /* OK */ }
  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_br_send ON booking_reminders(sent, send_at)');
  } catch { /* OK */ }

  // Push notification subscriptions
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
  } catch { /* OK */ }

  // Client contacts — multi-channel identity (TASK-020)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS client_contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id INTEGER NOT NULL,
        channel TEXT NOT NULL CHECK(channel IN ('phone', 'whatsapp', 'telegram', 'email')),
        value_encrypted TEXT,
        value_hmac TEXT,
        label TEXT,
        is_primary INTEGER DEFAULT 0,
        telegram_username TEXT,
        verified INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (client_id) REFERENCES booking_clients(id) ON DELETE CASCADE
      )
    `);
  } catch { /* OK */ }

  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_cc_client ON client_contacts(client_id)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_cc_hmac ON client_contacts(value_hmac)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_cc_channel ON client_contacts(channel)');
  } catch { /* OK */ }

  // Migrate existing contacts from booking_clients → client_contacts (one-time)
  try {
    const ccMigrated = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['client_contacts_migration'],
    });
    if (ccMigrated.rows.length === 0) {
      // Phone → client_contacts
      await client.execute(`
        INSERT INTO client_contacts (client_id, channel, value_encrypted, value_hmac, is_primary, verified)
        SELECT id, 'phone', phone_encrypted, phone_hmac, 1, 1
        FROM booking_clients
        WHERE phone_encrypted IS NOT NULL
      `);

      // Email → client_contacts
      await client.execute(`
        INSERT INTO client_contacts (client_id, channel, value_encrypted, is_primary)
        SELECT id, 'email', email_encrypted, 1
        FROM booking_clients
        WHERE email_encrypted IS NOT NULL
      `);

      // Telegram → client_contacts (with telegram_users data)
      await client.execute(`
        INSERT INTO client_contacts (client_id, channel, value_encrypted, telegram_username, is_primary, verified)
        SELECT bc.id, 'telegram', bc.telegram_id, tu.telegram_name, 1,
          CASE WHEN tu.is_active = 1 THEN 1 ELSE 0 END
        FROM booking_clients bc
        LEFT JOIN telegram_users tu ON tu.client_id = bc.id
        WHERE bc.telegram_id IS NOT NULL
      `);

      await client.execute({
        sql: `INSERT INTO _migrations (name) VALUES (?)`,
        args: ['client_contacts_migration'],
      });
      console.log('[db] Migrated existing contacts to client_contacts table');
    }
  } catch (e) {
    console.error('[db] client_contacts migration error:', e);
  }

  // Shift requests (Studio PWA — girls pick shifts, admin approves)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS shift_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        girl_id INTEGER NOT NULL,
        week_start TEXT NOT NULL,
        day_of_week INTEGER NOT NULL,
        shift_type TEXT NOT NULL CHECK (shift_type IN ('morning', 'afternoon', 'fullday', 'custom')),
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        location_id INTEGER,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'activated')),
        approved_by INTEGER,
        approved_at DATETIME,
        reject_reason TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (girl_id) REFERENCES girls(id),
        FOREIGN KEY (approved_by) REFERENCES users(id),
        UNIQUE(girl_id, week_start, day_of_week)
      )
    `);
  } catch { /* OK */ }

  // Shift closures (cleaning checklist — girl closes shift after work)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS shift_closures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        girl_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        shift_type TEXT NOT NULL CHECK (shift_type IN ('morning', 'afternoon', 'fullday', 'custom')),
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'penalty')),
        checklist_json TEXT,
        closed_at DATETIME,
        penalty_amount INTEGER DEFAULT 0,
        penalty_reason TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (girl_id) REFERENCES girls(id),
        UNIQUE(girl_id, date, shift_type)
      )
    `);
  } catch { /* OK */ }

  // Site settings (key-value store for admin config, seasonal themes, etc.)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS site_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await client.execute(
      "INSERT OR IGNORE INTO site_settings (key, value) VALUES ('seasonal_theme', 'auto')"
    );
  } catch { /* OK */ }

  // Client girl notes (per-girl, private to that girl + admin)
  try {
    await client.execute(`CREATE TABLE IF NOT EXISTS client_girl_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      girl_id INTEGER NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(client_id, girl_id)
    )`);
    await client.execute('CREATE INDEX IF NOT EXISTS idx_cgn_client ON client_girl_notes(client_id)');
    await client.execute('CREATE INDEX IF NOT EXISTS idx_cgn_girl ON client_girl_notes(client_id, girl_id)');
  } catch { /* OK */ }

  // Telegram state (pending states like awaiting_cancel_reason)
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS telegram_state (
        chat_id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        state_data TEXT,
        expires_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);
  } catch { /* OK */ }

  // Trust score index for blacklist check
  try {
    await client.execute('CREATE INDEX IF NOT EXISTS idx_bc_trust_score ON booking_clients(trust_score)');
  } catch { /* OK */ }

  // Escort v2: add "Escort" as a location + is_escort flag on locations
  try {
    const escortLocDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'escort_location_v2' LIMIT 1`,
      args: [],
    });
    if (!escortLocDone.rows.length) {
      // Add is_escort flag
      try { await client.execute(`ALTER TABLE locations ADD COLUMN is_escort INTEGER DEFAULT 0`); } catch { /* already exists */ }
      // Insert escort location if not exists
      const existing = await client.execute({ sql: `SELECT id FROM locations WHERE name = 'escort' LIMIT 1`, args: [] });
      if (!existing.rows.length) {
        await client.execute(`INSERT INTO locations (name, display_name, city, district, address, is_active, is_primary, max_girls_per_shift, status, is_escort) VALUES ('escort', 'Escort', 'Praha', NULL, NULL, 1, 0, 99, 'active', 1)`);
      } else {
        await client.execute({ sql: `UPDATE locations SET is_escort = 1 WHERE name = 'escort'`, args: [] });
      }
      // Cleanup old escort exception data
      try { await client.execute(`DELETE FROM schedule_exceptions WHERE exception_type = 'escort'`); } catch { /* OK */ }
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['escort_location_v2'] });
    }
  } catch { /* OK */ }

  // Fix booking_clients source CHECK constraint to include gcal_import + google_contacts
  try {
    const srcFixDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'bc_source_check_fix' LIMIT 1`,
      args: [],
    });
    if (!srcFixDone.rows.length) {
      try {
        await client.execute(`ALTER TABLE booking_clients RENAME TO booking_clients_old`);
        await client.execute(`
          CREATE TABLE booking_clients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_number TEXT NOT NULL UNIQUE,
            nickname TEXT NOT NULL,
            phone_encrypted TEXT,
            phone_hmac TEXT,
            name_encrypted TEXT,
            surname_encrypted TEXT,
            email_encrypted TEXT,
            telegram_id TEXT,
            source TEXT NOT NULL DEFAULT 'phone'
              CHECK (source IN ('phone', 'telegram', 'whatsapp', 'walkin', 'web', 'gcal_import', 'google_contacts')),
            trust_level TEXT NOT NULL DEFAULT 'new'
              CHECK (trust_level IN ('new', 'verified', 'regular', 'vip')),
            total_visits INTEGER NOT NULL DEFAULT 0,
            total_spent INTEGER NOT NULL DEFAULT 0,
            total_points INTEGER NOT NULL DEFAULT 0,
            no_show_count INTEGER NOT NULL DEFAULT 0,
            is_banned INTEGER NOT NULL DEFAULT 0,
            ban_reason TEXT,
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            deep_link_token TEXT,
            promo_code TEXT,
            telegram_id_encrypted TEXT,
            telegram_id_hmac TEXT,
            language TEXT DEFAULT 'cs',
            trust_score INTEGER DEFAULT 100,
            nickname_normalized TEXT
          )
        `);
        await client.execute(`INSERT INTO booking_clients SELECT * FROM booking_clients_old`);
        await client.execute(`DROP TABLE booking_clients_old`);
      } catch { /* table may already have correct constraint */ }
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['bc_source_check_fix'] });
    }
  } catch { /* OK */ }

  // One-time encryption migration: encrypt existing plaintext PII
  await migrateEncryption(client);
}

async function migrateEncryption(client: Client) {
  // Only run if encryption key is configured
  if (!process.env.BOOKING_ENCRYPTION_KEY && !process.env.ENCRYPTION_KEY) return;

  try {
    await client.execute(`CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY)`);
  } catch { /* OK */ }

  try {
    const done = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = ?`,
      args: ['encrypt_pii_p0'],
    });
    if (done.rows.length > 0) return;

    // Dynamic import to avoid circular deps
    const { encrypt, hashForSearch } = await import('./crypto');

    // 1. booking_clients.telegram_id → telegram_id_encrypted + telegram_id_hmac
    const bcRows = await client.execute(
      `SELECT id, telegram_id FROM booking_clients WHERE telegram_id IS NOT NULL AND telegram_id_encrypted IS NULL`
    );
    for (const r of bcRows.rows) {
      const tgId = String(r.telegram_id);
      await client.execute({
        sql: `UPDATE booking_clients SET telegram_id_encrypted = ?, telegram_id_hmac = ? WHERE id = ?`,
        args: [encrypt(tgId), hashForSearch(tgId), Number(r.id)],
      });
    }

    // 2. telegram_users — encrypt telegram_user_id, telegram_name, chat_id
    const tuRows = await client.execute(
      `SELECT id, telegram_user_id, telegram_name, chat_id FROM telegram_users WHERE telegram_user_id_encrypted IS NULL`
    );
    for (const r of tuRows.rows) {
      const userId = String(r.telegram_user_id);
      const name = r.telegram_name ? String(r.telegram_name) : null;
      const chatId = r.chat_id ? String(r.chat_id) : null;
      await client.execute({
        sql: `UPDATE telegram_users SET
                telegram_user_id_encrypted = ?, telegram_user_id_hmac = ?,
                telegram_name_encrypted = ?,
                chat_id_encrypted = ?, chat_id_hmac = ?
              WHERE id = ?`,
        args: [
          encrypt(userId), hashForSearch(userId),
          name ? encrypt(name) : null,
          chatId ? encrypt(chatId) : null, chatId ? hashForSearch(chatId) : null,
          Number(r.id),
        ],
      });
    }

    // 3. girl_applications — encrypt name, phone, email, telegram
    const gaRows = await client.execute(
      `SELECT id, name, phone, email, telegram FROM girl_applications WHERE phone_encrypted IS NULL AND phone IS NOT NULL`
    );
    for (const r of gaRows.rows) {
      const name = r.name ? String(r.name) : null;
      const phone = r.phone ? String(r.phone) : null;
      const email = r.email ? String(r.email) : null;
      const telegram = r.telegram ? String(r.telegram) : null;
      await client.execute({
        sql: `UPDATE girl_applications SET
                name_encrypted = ?, phone_encrypted = ?, email_encrypted = ?, telegram_encrypted = ?
              WHERE id = ?`,
        args: [
          name ? encrypt(name) : null,
          phone ? encrypt(phone) : null,
          email ? encrypt(email) : null,
          telegram ? encrypt(telegram) : null,
          Number(r.id),
        ],
      });
    }

    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['encrypt_pii_p0'],
    });
    console.log('[db] Encrypted existing PII data (P0 migration)');
  } catch (e) {
    console.error('[db] PII encryption migration error:', e);
  }

  // --- P1 migration: bookings_v2 notes, telegram_messages content, client_contacts telegram_username ---
  try {
    const doneP1 = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'encrypt_pii_p1' LIMIT 1`,
      args: [],
    });
    if (doneP1.rows.length > 0) return;

    const { encrypt: enc } = await import('./crypto');

    // 4. bookings_v2.notes → notes_encrypted
    const bkRows = await client.execute(
      `SELECT id, notes FROM bookings_v2 WHERE notes IS NOT NULL AND notes != '' AND notes_encrypted IS NULL`
    );
    for (const r of bkRows.rows) {
      await client.execute({
        sql: `UPDATE bookings_v2 SET notes_encrypted = ? WHERE id = ?`,
        args: [enc(String(r.notes)), Number(r.id)],
      });
    }

    // 5. telegram_messages.content → content_encrypted
    const tmRows = await client.execute(
      `SELECT id, content FROM telegram_messages WHERE content IS NOT NULL AND content != '' AND content_encrypted IS NULL LIMIT 500`
    );
    for (const r of tmRows.rows) {
      await client.execute({
        sql: `UPDATE telegram_messages SET content_encrypted = ? WHERE id = ?`,
        args: [enc(String(r.content)), Number(r.id)],
      });
    }

    // 6. client_contacts.telegram_username → telegram_username_encrypted
    const ccRows = await client.execute(
      `SELECT id, telegram_username FROM client_contacts WHERE telegram_username IS NOT NULL AND telegram_username_encrypted IS NULL`
    );
    for (const r of ccRows.rows) {
      await client.execute({
        sql: `UPDATE client_contacts SET telegram_username_encrypted = ? WHERE id = ?`,
        args: [enc(String(r.telegram_username)), Number(r.id)],
      });
    }

    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['encrypt_pii_p1'],
    });
    console.log('[db] Encrypted existing PII data (P1 migration)');
  } catch (e) {
    console.error('[db] PII P1 encryption migration error:', e);
  }

  // --- P2 migration: bookings_v2 program_id/extras, shift_requests reject_reason ---
  try {
    const doneP2 = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'encrypt_pii_p2' LIMIT 1`,
      args: [],
    });
    if (doneP2.rows.length > 0) return;

    const { encrypt: enc } = await import('./crypto');

    // bookings_v2.program_id → program_id_encrypted
    const progRows = await client.execute(
      `SELECT id, program_id FROM bookings_v2 WHERE program_id IS NOT NULL AND program_id_encrypted IS NULL`
    );
    for (const r of progRows.rows) {
      await client.execute({
        sql: `UPDATE bookings_v2 SET program_id_encrypted = ? WHERE id = ?`,
        args: [enc(String(r.program_id)), Number(r.id)],
      });
    }

    // bookings_v2.extras → extras_encrypted
    const extRows = await client.execute(
      `SELECT id, extras FROM bookings_v2 WHERE extras IS NOT NULL AND extras != '[]' AND extras_encrypted IS NULL`
    );
    for (const r of extRows.rows) {
      await client.execute({
        sql: `UPDATE bookings_v2 SET extras_encrypted = ? WHERE id = ?`,
        args: [enc(String(r.extras)), Number(r.id)],
      });
    }

    // shift_requests.reject_reason → reject_reason_encrypted
    const rejRows = await client.execute(
      `SELECT id, reject_reason FROM shift_requests WHERE reject_reason IS NOT NULL AND reject_reason_encrypted IS NULL`
    );
    for (const r of rejRows.rows) {
      await client.execute({
        sql: `UPDATE shift_requests SET reject_reason_encrypted = ? WHERE id = ?`,
        args: [enc(String(r.reject_reason)), Number(r.id)],
      });
    }

    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['encrypt_pii_p2'],
    });
    console.log('[db] Encrypted existing data (P2 migration: program_id, extras, reject_reason)');
  } catch (e) {
    console.error('[db] P2 encryption migration error:', e);
  }

  // --- P2b migration: bookings_v2 decline_reason + cancel_reason ---
  try {
    const doneP2b = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'encrypt_pii_p2b' LIMIT 1`,
      args: [],
    });
    if (doneP2b.rows.length > 0) return;

    const { encrypt: enc2 } = await import('./crypto');

    // bookings_v2.decline_reason → decline_reason_encrypted
    const decRows = await client.execute(
      `SELECT id, decline_reason FROM bookings_v2 WHERE decline_reason IS NOT NULL AND decline_reason_encrypted IS NULL`
    );
    for (const r of decRows.rows) {
      await client.execute({
        sql: `UPDATE bookings_v2 SET decline_reason_encrypted = ? WHERE id = ?`,
        args: [enc2(String(r.decline_reason)), Number(r.id)],
      });
    }

    // bookings_v2.cancel_reason → cancel_reason_encrypted
    const canRows = await client.execute(
      `SELECT id, cancel_reason FROM bookings_v2 WHERE cancel_reason IS NOT NULL AND cancel_reason_encrypted IS NULL`
    );
    for (const r of canRows.rows) {
      await client.execute({
        sql: `UPDATE bookings_v2 SET cancel_reason_encrypted = ? WHERE id = ?`,
        args: [enc2(String(r.cancel_reason)), Number(r.id)],
      });
    }

    await client.execute({
      sql: `INSERT INTO _migrations (name) VALUES (?)`,
      args: ['encrypt_pii_p2b'],
    });
    console.log('[db] Encrypted existing data (P2b migration: decline_reason, cancel_reason)');
  } catch (e) {
    console.error('[db] P2b encryption migration error:', e);
  }

  // Add Anděl location (Praha 5, Plzeňská) — opening 2027-02-07
  try {
    const angelDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'location_andel' LIMIT 1`,
      args: [],
    });
    if (!angelDone.rows.length) {
      const existing = await client.execute({ sql: `SELECT id FROM locations WHERE name = 'andel' LIMIT 1`, args: [] });
      if (!existing.rows.length) {
        await client.execute(`INSERT INTO locations (name, display_name, address, city, district, is_active, is_primary, opening_date, status) VALUES ('andel', 'Praha 5 - Anděl', 'Plzeňská', 'Praha', 'Praha 5', 1, 0, '2027-02-07', 'upcoming')`);
      }
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['location_andel'] });
      console.log('[db] Added Anděl location (Praha 5, Plzeňská, opening 2027-02-07)');
    }
  } catch { /* OK */ }

  // Fix Praha 3 address + display_name: Žižkov → Kostnické náměstí
  try {
    const fixDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'fix_praha3_address' LIMIT 1`,
      args: [],
    });
    if (!fixDone.rows.length) {
      await client.execute({
        sql: `UPDATE locations SET address = 'Kostnické náměstí' WHERE name = 'praha-3'`,
        args: [],
      });
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['fix_praha3_address'] });
      console.log('[db] Fixed Praha 3 address → Kostnické náměstí');
    }
  } catch { /* OK */ }

  // Merge Praha 5 + Anděl: update praha-5 with Anděl data, delete duplicate andel record
  try {
    const mergeDone = await client.execute({
      sql: `SELECT 1 FROM _migrations WHERE name = 'fix_praha5_andel' LIMIT 1`,
      args: [],
    });
    if (!mergeDone.rows.length) {
      await client.execute({
        sql: `UPDATE locations SET status = 'upcoming', opening_date = '2027-02-07', address = 'Plzeňská', display_name = 'Praha 5 - Anděl' WHERE name = 'praha-5'`,
        args: [],
      });
      // Move any companion_locations from andel → praha-5 before deleting
      const p5 = await client.execute({ sql: `SELECT id FROM locations WHERE name = 'praha-5' LIMIT 1`, args: [] });
      const andelRow = await client.execute({ sql: `SELECT id FROM locations WHERE name = 'andel' LIMIT 1`, args: [] });
      if (p5.rows.length && andelRow.rows.length) {
        const p5Id = Number(p5.rows[0].id);
        const andelId = Number(andelRow.rows[0].id);
        await client.execute({
          sql: `UPDATE OR IGNORE companion_locations SET location_id = ? WHERE location_id = ?`,
          args: [p5Id, andelId],
        });
        await client.execute({ sql: `DELETE FROM companion_locations WHERE location_id = ?`, args: [andelId] });
      }
      await client.execute({ sql: `DELETE FROM locations WHERE name = 'andel'`, args: [] });
      await client.execute({ sql: `INSERT INTO _migrations (name) VALUES (?)`, args: ['fix_praha5_andel'] });
      console.log('[db] Merged Praha 5 + Anděl: status=upcoming, opening_date=2027-02-07, deleted andel duplicate');
    }
  } catch { /* OK */ }
}

// Fire and forget on startup
runMigrations(db).catch(() => {});
