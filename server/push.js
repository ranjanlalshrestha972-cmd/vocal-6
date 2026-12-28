import * as webpush from "web-push";

const CATEGORY_KEYS = [
  "newTournaments",
  "registrationOpening",
  "announcements",
  "tournamentUpdates"
];

const BATCH_SIZE = 25;

export function createPushService({ pool, origin }) {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(process.env.VAPID_SUBJECT || "mailto:admin@vocal6.vercel.app").trim();

  let configured = false;

  if (publicKey && privateKey) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      configured = true;
    } catch (error) {
      console.error(
        "Push notification configuration failed:",
        error?.message || "Invalid VAPID configuration"
      );
      configured = false;
    }
  }


  function siteOrigin() {
    return String(origin || process.env.SITE_ORIGIN || "https://vocal6.vercel.app").replace(/\/$/, "");
  }

  function tokenHash(raw) {
    const value = String(raw || "").trim();
    if (value.length < 16) return "";
    return crypto.createHash("sha256").update(value).digest("hex");
  }

  function safeNotificationUrl(input) {
    const raw = String(input || "/").trim();
    let target;
    if (raw.startsWith("/") && !raw.startsWith("//")) {
      target = new URL(raw, siteOrigin());
    } else {
      target = new URL(raw);
    }
    if (!["http:", "https:"].includes(target.protocol)) throw new Error("Invalid notification URL.");
    const allowed = new Set([siteOrigin()]);
    if (process.env.NODE_ENV !== "production") {
      allowed.add("http://localhost:3456");
      allowed.add("http://localhost:3000");
      allowed.add("http://localhost:3100");
      allowed.add("http://127.0.0.1:3100");
    }
    if (!allowed.has(target.origin)) throw new Error("Notification URL must be on the Vocal 6 website.");
    return target.toString();
  }

  function normalizePreferences(input) {
    const source = input && typeof input === "object" ? input : {};
    return Object.fromEntries(
      CATEGORY_KEYS.map(key => [key, source[key] === undefined ? true : Boolean(source[key])])
    );
  }

  function validateSubscription(sub) {
    if (!sub || typeof sub !== "object") return "Missing push subscription.";
    if (!/^https?:\/\//.test(String(sub.endpoint || ""))) return "Invalid subscription endpoint.";
    const keys = sub.keys || {};
    if (typeof keys.p256dh !== "string" || keys.p256dh.length < 20) return "Invalid subscription key.";
    if (typeof keys.auth !== "string" || keys.auth.length < 10) return "Invalid subscription auth.";
    return null;
  }

  async function resolveRegistration(code) {
    const cleanCode = String(code || "").trim().toUpperCase().slice(0, 30);
    if (!/^V6-[A-F0-9]{8}$/.test(cleanCode)) return null;
    const result = await pool.query(
      "SELECT id FROM v6.registrations WHERE registration_code=$1",
      [cleanCode]
    );
    return result.rows[0] || null;
  }

  function ownerClause(tokenHashValue, registrationId, offset = 0) {
    const clauses = [];
    const params = [];
    if (tokenHashValue) {
      params.push(tokenHashValue);
      clauses.push(`subscriber_token=$${offset + params.length}`);
    }
    if (registrationId) {
      params.push(registrationId);
      clauses.push(`registration_id=$${offset + params.length}`);
    }
    if (!clauses.length) return { sql: "FALSE", params };
    return { sql: `(${clauses.join(" OR ")})`, params };
  }

  async function status({ token, registrationCode }) {
    const hashed = tokenHash(token);
    const registration = await resolveRegistration(registrationCode);
    const owner = ownerClause(hashed, registration?.id || null);
    const result = await pool.query(
      `SELECT COUNT(*)::int AS devices,
              COALESCE(BOOL_AND(muted = FALSE), FALSE) AS any_unmuted,
              COALESCE(BOOL_OR(muted), FALSE) AS any_muted,
              (ARRAY_AGG(preferences ORDER BY updated_at DESC))[1] AS preferences
       FROM v6.push_subscriptions
       WHERE enabled=TRUE AND ${owner.sql}`,
      owner.params
    );
    const row = result.rows[0];
    const devices = Number(row.devices || 0);
    return {
      configured,
      subscribed: configured && devices > 0,
      muted: devices > 0 ? !row.any_unmuted : false,
      devices,
      preferences: normalizePreferences(row.preferences)
    };
  }

  async function hasActiveSubscription(token) {
    const hashed = tokenHash(token);
    if (!hashed || !configured) return false;
    const result = await pool.query(
      "SELECT 1 FROM v6.push_subscriptions WHERE subscriber_token=$1 AND enabled=TRUE LIMIT 1",
      [hashed]
    );
    return result.rowCount > 0;
  }

  async function subscribe({ token, registrationCode, subscription, preferences, userAgent }) {
    if (!configured) throw new Error("Push notifications are not configured on this server.");
    const hashed = tokenHash(token);
    if (!hashed) {
      const err = new Error("Session not initialized. Reload the page and try again.");
      err.status = 400;
      throw err;
    }
    const error = validateSubscription(subscription);
    if (error) throw new Error(error);

    const registration = await resolveRegistration(registrationCode);

    const existing = await pool.query(
      "SELECT registration_id, subscriber_token FROM v6.push_subscriptions WHERE endpoint=$1",
      [subscription.endpoint]
    );
    if (existing.rowCount) {
      const prev = existing.rows[0];
      const belongsToSession = prev.subscriber_token === hashed;
      const belongsToRegistration = registration && Number(prev.registration_id) === Number(registration.id);
      if (!belongsToSession && !belongsToRegistration) {
        const err = new Error("This browser subscription belongs to another user.");
        err.status = 409;
        throw err;
      }
    }

    const prefs = normalizePreferences(preferences);
    const result = await pool.query(
      `INSERT INTO v6.push_subscriptions
       (registration_id, subscriber_token, endpoint, p256dh, auth, enabled, muted, preferences, user_agent, last_error, last_error_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,TRUE,FALSE,$6::jsonb,$7,NULL,NULL,NOW())
       ON CONFLICT (endpoint) DO UPDATE SET
         subscriber_token=EXCLUDED.subscriber_token,
         registration_id=COALESCE(EXCLUDED.registration_id, v6.push_subscriptions.registration_id),
         p256dh=EXCLUDED.p256dh,
         auth=EXCLUDED.auth,
         enabled=TRUE,
         preferences=EXCLUDED.preferences,
         user_agent=EXCLUDED.user_agent,
         last_error=NULL,
         last_error_at=NULL,
         updated_at=NOW()
       RETURNING id`,
      [
        registration?.id || null,
        hashed,
        String(subscription.endpoint).slice(0, 1000),
        subscription.keys.p256dh.slice(0, 300),
        subscription.keys.auth.slice(0, 300),
        JSON.stringify(prefs),
        String(userAgent || "").slice(0, 300)
      ]
    );

    return { id: result.rows[0].id, ...(await status({ token, registrationCode })) };
  }

  async function unsubscribe({ token, registrationCode, endpoint }) {
    const hashed = tokenHash(token);
    const registration = await resolveRegistration(registrationCode);
    const owner = ownerClause(hashed, registration?.id || null);
    const sql = endpoint
      ? `UPDATE v6.push_subscriptions SET enabled=FALSE, updated_at=NOW() WHERE ${owner.sql} AND endpoint=$` + (owner.params.length + 1)
      : `UPDATE v6.push_subscriptions SET enabled=FALSE, updated_at=NOW() WHERE ${owner.sql}`;
    const result = await pool.query(sql, endpoint ? [...owner.params, String(endpoint).slice(0, 1000)] : owner.params);
    return { disabled: result.rowCount };
  }

  async function setMuted({ token, registrationCode, muted }) {
    const hashed = tokenHash(token);
    const registration = await resolveRegistration(registrationCode);
    const owner = ownerClause(hashed, registration?.id || null, 1);
    const result = await pool.query(
      `UPDATE v6.push_subscriptions SET muted=$1, updated_at=NOW() WHERE enabled=TRUE AND ${owner.sql}`,
      [Boolean(muted), ...owner.params]
    );
    if (!result.rowCount) {
      const err = new Error("No active push subscription found for this user.");
      err.status = 404;
      throw err;
    }
    return { muted: Boolean(muted), updated: result.rowCount, ...(await status({ token, registrationCode })) };
  }

  async function getPreferences({ token, registrationCode }) {
    const hashed = tokenHash(token);
    const registration = await resolveRegistration(registrationCode);
    const owner = ownerClause(hashed, registration?.id || null);
    const result = await pool.query(
      `SELECT preferences, muted FROM v6.push_subscriptions
       WHERE enabled=TRUE AND ${owner.sql} ORDER BY updated_at DESC LIMIT 1`,
      owner.params
    );
    if (!result.rowCount) return null;
    return { muted: result.rows[0].muted, preferences: normalizePreferences(result.rows[0].preferences) };
  }

  async function updatePreferences({ token, registrationCode, preferences }) {
    const hashed = tokenHash(token);
    const registration = await resolveRegistration(registrationCode);
    const owner = ownerClause(hashed, registration?.id || null, 1);
    const prefs = normalizePreferences(preferences);
    const result = await pool.query(
      `UPDATE v6.push_subscriptions SET preferences=$1::jsonb, updated_at=NOW() WHERE enabled=TRUE AND ${owner.sql}`,
      [JSON.stringify(prefs), ...owner.params]
    );
    return { updated: result.rowCount, preferences: prefs };
  }

  async function linkToRegistration({ token, registrationId }) {
    const hashed = tokenHash(token);
    if (!hashed || !registrationId) return 0;
    const result = await pool.query(
      `UPDATE v6.push_subscriptions SET registration_id=$1, updated_at=NOW()
       WHERE subscriber_token=$2 AND registration_id IS NULL`,
      [registrationId, hashed]
    );
    return result.rowCount;
  }

  async function sendRegistrationConfirmation({ token, registrationId, registrationCode, tournamentTitle }) {
    if (!configured) return { configured: false, sent: false, reason: "VAPID keys not configured" };
    const hashed = tokenHash(token);
    if (!hashed) return { configured: true, sent: false, reason: "No subscriber session" };

    const eventKey = `registration-confirmation:${registrationId}`;
    const inserted = await pool.query(
      `INSERT INTO v6.notification_events (event_key, tournament_id, category, title, body, url)
       VALUES ($1, NULL, 'announcements', $2, $3, '/check-registration.html')
       ON CONFLICT (event_key) DO NOTHING RETURNING id`,
      [
        eventKey,
        "Vocal 6 Registration Received",
        `Your registration code is ${String(registrationCode).slice(0, 30)}. Keep it safe to check ${String(tournamentTitle || "your tournament")} status.`
      ]
    );
    if (!inserted.rowCount) return { configured: true, sent: false, reason: "duplicate" };

    const subs = await pool.query(
      `SELECT id, endpoint, p256dh, auth FROM v6.push_subscriptions
       WHERE subscriber_token=$1 AND enabled=TRUE AND muted=FALSE`,
      [hashed]
    );
    if (!subs.rowCount) return { configured: true, sent: false, reason: "muted_or_no_subscription" };

    const payload = JSON.stringify({
      title: "Vocal 6 Registration Received",
      body: `Your registration code is ${String(registrationCode).slice(0, 30)}. Save it to check your status.`,
      url: "/check-registration.html",
      category: "announcements"
    });
    let sent = false;
    for (const row of subs.rows) {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 60 * 60 * 24, urgency: "normal" }
        );
        sent = true;
      } catch (error) {
        const status = Number(error?.statusCode);
        if (status === 404 || status === 410) {
          await pool.query("DELETE FROM v6.push_subscriptions WHERE id=$1", [row.id]);
        } else {
          await pool.query(
            "UPDATE v6.push_subscriptions SET last_error=$1,last_error_at=NOW() WHERE id=$2",
            [String(error?.message || "Delivery failed").slice(0, 240), row.id]
          );
        }
      }
    }
    await pool.query(
      "UPDATE v6.notification_events SET sent_count=$1 WHERE id=$2",
      [sent ? 1 : 0, inserted.rows[0].id]
    );
    return { configured: true, sent };
  }

  async function sendEvent({ eventKey, tournamentId = null, category = "tournamentUpdates", title, body, url }) {
    if (!configured) return { configured: false, sent: 0, reason: "VAPID keys not configured" };
    if (!CATEGORY_KEYS.includes(category)) throw new Error("Invalid notification category.");
    const cleanTitle = String(title || "").trim().slice(0, 120);
    const cleanBody = String(body || "").trim().slice(0, 240);
    if (!cleanTitle || !cleanBody) throw new Error("Notification title and body are required.");
    const safeUrl = safeNotificationUrl(url);

    const inserted = await pool.query(
      `INSERT INTO v6.notification_events (event_key, tournament_id, category, title, body, url)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (event_key) DO NOTHING RETURNING id`,
      [String(eventKey).slice(0, 160), tournamentId, category, cleanTitle, cleanBody, safeUrl]
    );
    if (!inserted.rowCount) return { configured: true, sent: 0, reason: "duplicate" };

    const eventId = inserted.rows[0].id;
    const subs = await pool.query(
      `SELECT id, endpoint, p256dh, auth FROM v6.push_subscriptions
       WHERE enabled=TRUE AND muted=FALSE AND preferences->>$1 = 'true'`,
      [category]
    );

    const payload = JSON.stringify({ title: cleanTitle, body: cleanBody, url: safeUrl, category });
    let sent = 0;

    for (let i = 0; i < subs.rows.length; i += BATCH_SIZE) {
      const batch = subs.rows.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map(row => webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 60 * 60 * 24, urgency: "normal" }
        ))
      );
      for (let j = 0; j < results.length; j++) {
        const row = batch[j];
        const res = results[j];
        if (res.status === "fulfilled") {
          sent++;
          continue;
        }
        const status = res.reason && Number(res.reason.statusCode);
        const msg = String((res.reason && res.reason.message) || "Delivery failed").slice(0, 240);
        if (status === 404 || status === 410) {
          await pool.query("DELETE FROM v6.push_subscriptions WHERE id=$1", [row.id]);
        } else {
          await pool.query(
            `UPDATE v6.push_subscriptions
             SET last_error=$1, last_error_at=NOW(), enabled=$2, updated_at=NOW()
             WHERE id=$3`,
            [msg, [400, 401, 403].includes(status) ? false : true, row.id]
          );
        }
      }
    }

    await pool.query("UPDATE v6.notification_events SET sent_count=$1 WHERE id=$2", [sent, eventId]);
    return { configured: true, sent, subscribers: subs.rows.length };
  }

  async function tournamentOpened(tournament) {
    const id = Number(tournament.id);
    return sendEvent({
      eventKey: `tournament-open:${id}`,
      tournamentId: id,
      category: "registrationOpening",
      title: "New Tournament Registration Open!",
      body: `${tournament.game} Tournament "${tournament.title}" registration is now open. Join Vocal 6 now!`,
      url: "/#tournaments"
    });
  }

  async function tournamentPublished(tournament) {
    const id = Number(tournament.id);
    return sendEvent({
      eventKey: `tournament-published:${id}`,
      tournamentId: id,
      category: "newTournaments",
      title: "New Vocal 6 Tournament!",
      body: `${tournament.game} — ${tournament.title} has been added. Check the schedule now!`,
      url: "/#tournaments"
    });
  }

  async function overview() {
    if (!configured) return { configured: false, subscribers: 0, muted: 0, events: 0 };
    const result = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM v6.push_subscriptions WHERE enabled=TRUE) AS subscribers,
         (SELECT COUNT(*)::int FROM v6.push_subscriptions WHERE enabled=TRUE AND muted=TRUE) AS muted,
         (SELECT COUNT(*)::int FROM v6.notification_events) AS events`
    );
    return { configured: true, ...result.rows[0] };
  }

  return {
    configured,
    publicKey,
    CATEGORY_KEYS,
    safeNotificationUrl,
    status,
    hasActiveSubscription,
    subscribe,
    unsubscribe,
    setMuted,
    getPreferences,
    updatePreferences,
    linkToRegistration,
    sendRegistrationConfirmation,
    sendEvent,
    tournamentOpened,
    tournamentPublished,
    overview
  };
}
