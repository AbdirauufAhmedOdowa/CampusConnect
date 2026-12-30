// Included by build.mjs. All mutation groups use one D1 batch (one transaction).
function logChange(db, actor, kind, target, action, reason) {
  return db
    .prepare('INSERT INTO audit(actor,kind,target,action,reason) SELECT ?,?,?,?,? WHERE changes()>0')
    .bind(actor, kind, String(target), action, reason);
}
async function photoBytes(file) {
  if (!file?.size) return null;
  if (file.type !== 'image/jpeg' || file.size > 800000) throw new RangeError('Choose a smaller JPEG.');
  const jpeg = jpegLib.default;
  const { width, height, data } = jpeg.decode(new Uint8Array(await file.arrayBuffer()), {
    useTArray: true,
    maxResolutionInMP: 1,
    maxMemoryUsageInMB: 32,
    tolerantDecoding: false,
  });
  if (Math.min(width, height) < 160 || Math.max(width, height) > 1200)
    throw new RangeError('Check image dimensions.');
  // Re-encode pixels only. Strip GPS metadata and trailing content.
  const bytes = jpeg.encode({ width, height, data }, 78).data;
  if (bytes.length > 600000) throw new RangeError('Choose a smaller JPEG.');
  return Uint8Array.from(bytes).buffer;
}
async function expire(db) {
  const day = 86400000;
  const a = new Date(Date.now() - day).toISOString(),
    b = new Date(Date.now() - 3 * day).toISOString();
  await db
    .prepare(
      `UPDATE deals SET status='Expired',closedAt=?,actor='system',reason='Pickup window ended'
 WHERE status='Pending' AND ((accepted=0 AND coalesce(legacyWindow,created)<=?) OR (accepted=1 AND coalesce(acceptedAt,legacyWindow)<=?))`,
    )
    .bind(now(), a, b)
    .run();
}

async function recover(db, m, request) {
  const f = await request.formData(),
    pass = String(f.get('password') || '');
  if (f.get('action') === 'issue') {
    if (!m) return error('Sign in again.', 403);
    const u = await db.prepare('SELECT salt,password_hash FROM members WHERE id=?').bind(m.id).first();
    if (!pass || pass.length > 128 || (await hashPassword(pass, u.salt)) !== u.password_hash)
      return error('Check your current password.', 403);
    const code = random();
    const [r] = await db.batch([
      db
        .prepare('UPDATE members SET recovery=? WHERE id=? AND salt=?')
        .bind(await digest(code), m.id, u.salt),
      logChange(db, m.id, 'user', m.id, 'recovery', 'Recovery code issued'),
    ]);
    return r.meta.changes ? response({ code }) : error('Sign in again.', 403);
  }
  const hash = await digest(String(f.get('code') || '').trim());
  const u = await db
    .prepare('SELECT id FROM members WHERE email=? AND recovery=? AND active=1 AND temporary_until=0')
    .bind(String(f.get('email') || '').trim(), hash)
    .first();
  if (!u) return error('Invalid or used recovery code.', 403);
  if (pass.length < 12 || pass.length > 128 || !/[a-z]/i.test(pass) || !/[0-9]/.test(pass))
    return error('Use 12–128 characters with letters and numbers.');
  const salt = random();
  const [r] = await db.batch([
    db
      .prepare(
        "UPDATE members SET salt=?,password_hash=?,recovery='' WHERE id=? AND recovery=? AND active=1 AND temporary_until=0",
      )
      .bind(salt, await hashPassword(pass, salt), u.id, hash),
    logChange(db, u.id, 'user', u.id, 'reset', 'Recovery code redeemed'),
    db
      .prepare('DELETE FROM sessions WHERE owner=? AND EXISTS(SELECT 1 FROM members WHERE salt=?)')
      .bind(u.id, salt),
  ]);
  return r.meta.changes ? ok() : error('Code already used.', 409);
}

async function fileReport(db, m, request) {
  const f = await request.formData();
  let kind = f.get('kind'),
    target = String(f.get('target') || '');
  const level = f.get('severity'),
    reason = String(f.get('reason') || '').trim();
  if (!['High', 'Medium', 'Low'].includes(level) || reason.length < 8 || reason.length > 500)
    return error('Choose severity and describe the issue in 8–500 characters.');
  let row;
  if (kind === 'listing') {
    if (!/^\d+$/.test(target)) return error('Unknown record.', 404);
    row = await db
      .prepare(
        "SELECT id+100 AS target FROM listings WHERE id=? AND owner<>? AND hidden=0 AND moderation='Active' AND owner NOT IN (SELECT owner FROM removed_shops)",
      )
      .bind(Number(target) - 100, m.id)
      .first();
  } else if (kind === 'shop') {
    row = await db
      .prepare(
        'SELECT owner AS target FROM shops WHERE id=? AND owner<>? AND owner NOT IN (SELECT owner FROM removed_shops)',
      )
      .bind(target, m.id)
      .first();
    kind = 'user';
  } else if (kind === 'order') {
    row = await db
      .prepare(
        'SELECT CASE WHEN buyer=? THEN seller ELSE buyer END AS target FROM deals WHERE id=? AND (buyer=? OR seller=?)',
      )
      .bind(m.id, target, m.id, m.id)
      .first();
    kind = 'user';
  } else if (kind === 'support') row = { target: m.id };
  if (!row) return error('Unknown record.', 404);
  const [r] = await db.batch([
    db
      .prepare('INSERT OR IGNORE INTO reports(reporter,kind,target,severity,reason,date) VALUES(?,?,?,?,?,?)')
      .bind(m.id, kind, String(row.target), level, reason, now()),
    db
      .prepare(
        "INSERT INTO audit(actor,kind,target,action,reason) SELECT ?,'report',last_insert_rowid(),'filed',? WHERE changes()>0",
      )
      .bind(m.id, 'New ' + kind + ' report'),
  ]);
  return r.meta.changes ? ok() : error('You already have an open report for this record.', 409);
}

async function manage(db, m, kind, key, action, request) {
  if (!m.admin) return error('Marketplace owner access required.', 403);
  const f = await request.formData(),
    reason = String(f.get('reason') || '').trim();
  if (reason.length < 5 || reason.length > 500) return error('Enter a reason of 5–500 characters.');
  const batch = [],
    follow = [];
  const cancel = (where, ...args) =>
    db
      .prepare(
        "UPDATE deals SET status='Cancelled',closedAt=?,actor=?,reason=? WHERE status='Pending' AND " + where,
      )
      .bind(now(), m.id, reason, ...args);
  if (kind === 'shop' && ['remove', 'restore'].includes(action)) {
    const target = Object.hasOwn(sampleGroups, key)
      ? key
      : (
          await db
            .prepare(
              `SELECT owner FROM shops WHERE id=? UNION ALL SELECT owner FROM listings WHERE owner NOT IN (SELECT owner FROM shops) GROUP BY owner HAVING 'legacy-' || MIN(id)=? LIMIT 1`,
            )
            .bind(key, key)
            .first()
        )?.owner;
    if (!target) return error('Shop not found.', 404);
    if (action === 'remove') {
      batch.push(
        db.prepare('INSERT OR IGNORE INTO removed_shops(owner,removed_at) VALUES(?,?)').bind(target, now()),
      );
      follow.push(cancel('seller=?', target));
    } else
      batch.push(
        db
          .prepare(
            'DELETE FROM removed_shops WHERE owner=? AND owner NOT IN (SELECT id FROM members WHERE erased=1)',
          )
          .bind(target),
      );
  } else if (kind === 'user') {
    const update = (fields, ...args) =>
      db.prepare('UPDATE members SET ' + fields + ' WHERE id=? AND admin=0 AND erased=0').bind(...args, key);
    if (action === 'verify')
      batch.push(
        db
          .prepare(
            "UPDATE members SET verified=1 WHERE id=? AND admin=0 AND erased=0 AND university<>'' AND university=?",
          )
          .bind(key, String(f.get('university') || '')),
      );
    else if (action === 'anonymize') {
      if (f.get('confirm') !== 'ANONYMIZE') return error('Type ANONYMIZE to confirm.');
      batch.push(
        update(
          "active=0,restricted=1,erased=1,verified=0,name='Former member',email=?,salt=?,password_hash='',recovery='',whatsapp='',university=''",
          random() + '@closed.invalid',
          random(),
        ),
      );
      const guard = ' AND owner IN (SELECT id FROM members WHERE erased=1)';
      follow.push(
        db
          .prepare("UPDATE shops SET name=?,description='',campus='',avatar=NULL WHERE owner=?" + guard)
          .bind('Closed ' + random().slice(0, 24), key),
        db
          .prepare(
            'INSERT OR IGNORE INTO removed_shops(owner,removed_at) SELECT id,? FROM members WHERE id=? AND erased=1',
          )
          .bind(now(), key),
        db
          .prepare(
            "UPDATE listings SET moderation='Removed',description='',title='Removed listing',pickup='',whatsapp='',photo=X'',extra1=NULL,extra2=NULL WHERE owner=?" +
              guard,
          )
          .bind(key),
        db.prepare('DELETE FROM favorites WHERE owner=?' + guard).bind(key),
      );
    } else {
      const fields = {
        unverify: 'verified=0',
        suspend: 'active=0',
        reactivate: 'active=1',
        restrict: 'restricted=1',
        allow: 'restricted=0',
      };
      if (!Object.hasOwn(fields, action)) return error('Unknown action.');
      batch.push(update(fields[action]));
    }
    if (['suspend', 'anonymize'].includes(action)) {
      follow.push(
        db
          .prepare(
            'DELETE FROM sessions WHERE owner=? AND owner IN (SELECT id FROM members WHERE active=0 AND admin=0)',
          )
          .bind(key),
        cancel(
          '(seller=? OR buyer=?) AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=0 AND admin=0)',
          key,
          key,
          key,
        ),
      );
    } else if (action === 'restrict')
      follow.push(
        cancel('seller=? AND seller IN (SELECT id FROM members WHERE restricted=1 AND admin=0)', key),
      );
  } else if (kind === 'listing' && ['hide', 'remove', 'restore'].includes(action) && /^\d+$/.test(key)) {
    const id = Number(key) - 100;
    batch.push(
      db
        .prepare(
          "UPDATE listings SET moderation=? WHERE id=? AND length(photo)>0 AND NOT (moderation='Removed' AND ?='hide')",
        )
        .bind({ hide: 'Hidden', remove: 'Removed', restore: 'Active' }[action], id, action),
    );
    if (action !== 'restore')
      follow.push(
        cancel("listing=? AND listing IN (SELECT id FROM listings WHERE moderation<>'Active')", id),
      );
  } else if (kind === 'report' && ['investigate', 'resolve', 'dismiss'].includes(action)) {
    batch.push(
      db
        .prepare("UPDATE reports SET status=? WHERE id=? AND status IN ('Open','Investigating')")
        .bind({ investigate: 'Investigating', resolve: 'Resolved', dismiss: 'Dismissed' }[action], key),
    );
  } else if (kind === 'order' && action === 'cancel') batch.push(cancel('id=?', key));
  else return error('Unsupported action.');
  if (kind !== 'order') batch.push(logChange(db, m.id, kind, key, action, reason));
  const [r] = await db.batch([...batch, ...follow]);
  return r.meta.changes ? ok() : error('Protected record or status changed. Refresh and try again.', 409);
}
