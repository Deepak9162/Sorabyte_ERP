/**
 * Phase F — Service-Level Concurrency, Rollback-Race & Security Test Suite
 *
 * Tests actual functions in backend/services/identityCardService.js using an
 * atomic in-memory store that enforces MongoDB's unique constraints:
 *   - unique tokenHash
 *   - partial unique index unique_active_card_per_subject ({ subjectType, subjectId }, status: 'active')
 *
 * SAFETY: Never connects to production or staging MongoDB.
 */

const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');

process.env.ID_VERIFY_HMAC_SECRET = crypto.randomBytes(48).toString('base64url');
process.env.IDENTITY_VERIFY_BASE_URL = 'https://verify.example.school';

const IdentityCard = require('../models/IdentityCard');
const IdentityVerificationAuditLog = require('../models/IdentityVerificationAuditLog');
const Teacher = require('../models/Teacher');
const Student = require('../models/Student');
const InstituteSettings = require('../models/InstituteSettings');

const {
  issueCard,
  reissueCard,
  revokeCard,
  verifyIdentityToken,
} = require('../services/identityCardService');
const { generateIdentityToken } = require('../utils/identityToken');

let passed = 0;
let failed = 0;

function makeQuery(resolveValue) {
  const q = {
    _sort: null,
    select() { return this; },
    sort(spec) { this._sort = spec; return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => {
      const val = typeof resolveValue === 'function' ? await resolveValue(q._sort) : resolveValue;
      return val;
    },
  };
  return q;
}

/**
 * In-memory atomic store replicating IdentityCard unique & partial-unique indexes.
 */
function createStore() {
  const docs = [];
  const audits = [];
  let failNextCreateWith = null;
  let beforeCreateHook = null;

  function enforceIndexes(doc) {
    if (docs.some((d) => d.tokenHash === doc.tokenHash)) {
      const err = new Error('E11000 duplicate key error index: tokenHash_1');
      err.code = 11000;
      throw err;
    }
    if (doc.status === 'active') {
      const dupActive = docs.some(
        (d) =>
          d.status === 'active' &&
          d.subjectType === doc.subjectType &&
          String(d.subjectId) === String(doc.subjectId)
      );
      if (dupActive) {
        const err = new Error('E11000 duplicate key error index: unique_active_card_per_subject');
        err.code = 11000;
        throw err;
      }
    }
  }

  function matches(doc, filter = {}) {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '_id' && v && typeof v === 'object' && Array.isArray(v.$in)) {
        if (!v.$in.some((id) => String(id) === String(doc._id))) return false;
      } else if (k === 'status' && v && typeof v === 'object' && Array.isArray(v.$in)) {
        if (!v.$in.includes(doc.status)) return false;
      } else if (k === '_id' || k === 'subjectId') {
        if (String(doc[k]) !== String(v)) return false;
      } else if (doc[k] !== v) {
        return false;
      }
    }
    return true;
  }

  function toCardInstance(raw) {
    return {
      ...raw,
      toJSON() {
        const copy = { ...this };
        delete copy.tokenHash;
        delete copy.toJSON;
        return copy;
      },
    };
  }

  IdentityCard.findOne = (filter) =>
    makeQuery(async (sortSpec) => {
      let list = docs.filter((d) => matches(d, filter));
      if (sortSpec && sortSpec.tokenVersion === -1) {
        list = [...list].sort((a, b) => (b.tokenVersion || 0) - (a.tokenVersion || 0));
      }
      return list[0] ? { ...list[0] } : null;
    });

  IdentityCard.findById = (id) =>
    makeQuery(async () => {
      const found = docs.find((d) => String(d._id) === String(id));
      return found ? { ...found } : null;
    });

  IdentityCard.find = (filter) =>
    makeQuery(async () => docs.filter((d) => matches(d, filter)).map((d) => ({ ...d })));

  IdentityCard.exists = async (filter) => {
    const found = docs.find((d) => matches(d, filter));
    return found ? { _id: found._id } : null;
  };

  IdentityCard.create = async (payload) => {
    if (beforeCreateHook) {
      const hook = beforeCreateHook;
      beforeCreateHook = null;
      await hook();
    }
    // Yield microtask to interleave concurrent callers
    await Promise.resolve();
    if (failNextCreateWith) {
      const err = failNextCreateWith;
      failNextCreateWith = null;
      throw err;
    }
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      ...payload,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    enforceIndexes(doc);
    docs.push(doc);
    return toCardInstance(doc);
  };

  IdentityCard.updateMany = async (filter, update) => {
    let modified = 0;
    for (const d of docs) {
      if (matches(d, filter)) {
        Object.assign(d, update.$set || {});
        d.updatedAt = new Date();
        modified += 1;
      }
    }
    return { modifiedCount: modified };
  };

  IdentityCard.findOneAndUpdate = (filter, update) =>
    makeQuery(async () => {
      const found = docs.find((d) => matches(d, filter));
      if (!found) return null;
      Object.assign(found, update.$set || {});
      found.updatedAt = new Date();
      return { ...found };
    });

  IdentityVerificationAuditLog.create = async (entry) => {
    const saved = { _id: new mongoose.Types.ObjectId(), ...entry, createdAt: new Date() };
    audits.push(saved);
    return saved;
  };

  return {
    docs,
    audits,
    setNextCreateError(err) { failNextCreateWith = err; },
    setBeforeCreateHook(fn) { beforeCreateHook = fn; },
    activeCount(subjectType, subjectId) {
      return docs.filter(
        (d) =>
          d.status === 'active' &&
          d.subjectType === subjectType &&
          String(d.subjectId) === String(subjectId)
      ).length;
    },
  };
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}: ${err.message}`);
  }
}

function tokenFromUrl(url) {
  return String(url || '').split('#')[1] || '';
}

async function run() {
  console.log('\n=== Phase F: Service-Level Concurrency, Rollback-Race & Security Tests ===\n');

  const actorId = new mongoose.Types.ObjectId();
  const teacher1 = new mongoose.Types.ObjectId();
  const teacher2 = new mongoose.Types.ObjectId();
  const student1 = new mongoose.Types.ObjectId();
  const inactiveStudent = new mongoose.Types.ObjectId();

  InstituteSettings.findOne = () =>
    makeQuery({ schoolName: 'Sorabyte Public School', address: 'City, State', website: 'www.sorabyte.in' });

  Teacher.findById = (id) => {
    if (String(id) === String(teacher1)) {
      return makeQuery({ firstName: 'Prince', lastName: 'Kumar', subject: 'Physics', isActive: true, email: 'p@x.com' });
    }
    if (String(id) === String(teacher2)) {
      return makeQuery({ firstName: 'Ananya', lastName: 'Verma', subject: 'Math', isActive: true });
    }
    return makeQuery(null);
  };

  Student.findById = (id) => {
    if (String(id) === String(student1)) {
      return makeQuery({
        fullName: 'Aarav Sharma',
        admissionNumber: 'ADM-2026-0042',
        className: 'Class 4',
        section: 'A',
        session: '2026-2027',
        status: 'Active',
      });
    }
    if (String(id) === String(inactiveStudent)) {
      return makeQuery({ fullName: 'Former Student', status: 'Inactive' });
    }
    return makeQuery(null);
  };

  const store = createStore();

  // 1. Two simultaneous issueCard requests for the same subject
  await test('1. Simultaneous issueCard for same subject allows only ONE active card (409 on loser)', async () => {
    const results = await Promise.allSettled([
      issueCard({ subjectType: 'teacher', subjectId: teacher1, actorUser: actorId }),
      issueCard({ subjectType: 'teacher', subjectId: teacher1, actorUser: actorId }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const bad = results.filter((r) => r.status === 'rejected');
    assert.strictEqual(ok.length, 1);
    assert.strictEqual(bad.length, 1);
    assert.strictEqual(bad[0].reason.statusCode, 409);
    assert.strictEqual(store.activeCount('teacher', teacher1), 1);
  });

  // 2. Two simultaneous reissueCard requests for the same subject
  await test('2. Simultaneous reissueCard allows only ONE new active card (409 on loser)', async () => {
    const active = store.docs.find((d) => d.status === 'active' && String(d.subjectId) === String(teacher1));
    const results = await Promise.allSettled([
      reissueCard({ cardId: active._id, reason: 'Race A', actorUser: actorId }),
      reissueCard({ cardId: active._id, reason: 'Race B', actorUser: actorId }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const bad = results.filter((r) => r.status === 'rejected');
    assert.strictEqual(ok.length, 1);
    assert.strictEqual(bad.length, 1);
    assert.strictEqual(bad[0].reason.statusCode, 409);
    assert.strictEqual(store.activeCount('teacher', teacher1), 1);
    assert.strictEqual(ok[0].value.card.tokenVersion, 2);
  });

  // 3. Simultaneous reissueCard and revokeCard
  await test('3. Simultaneous reissueCard and revokeCard never produces >1 active card', async () => {
    const active = store.docs.find((d) => d.status === 'active' && String(d.subjectId) === String(teacher1));
    await Promise.allSettled([
      reissueCard({ cardId: active._id, reason: 'Reissue race', actorUser: actorId }),
      revokeCard({ cardId: active._id, reason: 'Revoke race', actorUser: actorId }),
    ]);
    assert.ok(store.activeCount('teacher', teacher1) <= 1, 'At most one active card allowed');
  });

  // 4. Simultaneous revokeCard requests
  await test('4. Simultaneous revokeCard lets exactly one succeed and second return 404', async () => {
    const issued = await issueCard({ subjectType: 'student', subjectId: student1, actorUser: actorId });
    const results = await Promise.allSettled([
      revokeCard({ cardId: issued.card._id, reason: 'Lost card', actorUser: actorId }),
      revokeCard({ cardId: issued.card._id, reason: 'Duplicate revoke', actorUser: actorId }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const bad = results.filter((r) => r.status === 'rejected');
    assert.strictEqual(ok.length, 1);
    assert.strictEqual(bad.length, 1);
    assert.strictEqual(bad[0].reason.statusCode, 404);
    assert.strictEqual(store.activeCount('student', student1), 0);
  });

  // 5 & 7. Non-E11000 failure during reissue MUST fail closed (never resurrect old card, no false audit event)
  await test('5/7. Failed reissue (non-E11000) fails closed without resurrecting old card or emitting success audit', async () => {
    const issued = await issueCard({ subjectType: 'teacher', subjectId: teacher2, actorUser: actorId });
    const oldToken = tokenFromUrl(issued.verificationUrl);
    const auditBefore = store.audits.filter((a) => a.eventType === 'card_regenerated').length;

    store.setNextCreateError(new Error('Transient write failure'));
    await assert.rejects(
      () => reissueCard({ cardId: issued.card._id, reason: 'Retry test', actorUser: actorId }),
      (err) => err.code === 'REISSUE_CREATION_FAILED'
    );

    // Old card MUST remain replaced (not active!)
    assert.strictEqual(store.activeCount('teacher', teacher2), 0);
    const verifyOld = await verifyIdentityToken(oldToken);
    assert.strictEqual(verifyOld.status, 'REPLACED');

    const auditAfter = store.audits.filter((a) => a.eventType === 'card_regenerated').length;
    assert.strictEqual(auditAfter, auditBefore, 'Failed reissue must NOT emit card_regenerated audit event');
  });

  // 8. Critical TOCTOU race: newer card issued and revoked during failure window never resurrects v1
  await test('8. TOCTOU race window cannot resurrect obsolete replaced card after newer card is revoked', async () => {
    const issuedV1 = await issueCard({ subjectType: 'student', subjectId: student1, actorUser: actorId });
    const v1Token = tokenFromUrl(issuedV1.verificationUrl);
    let newerCardId = null;

    store.setBeforeCreateHook(async () => {
      // Simulate concurrent request creating v2 and immediately revoking it
      const v2 = await issueCard({ subjectType: 'student', subjectId: student1, actorUser: actorId });
      newerCardId = v2.card._id;
      await revokeCard({ cardId: newerCardId, reason: 'Compromised v2', actorUser: actorId });
    });
    store.setNextCreateError(new Error('Network write timeout'));

    await assert.rejects(
      () => reissueCard({ cardId: issuedV1.card._id, reason: 'Reissue during TOCTOU', actorUser: actorId }),
      (err) => err.code === 'REISSUE_CREATION_FAILED'
    );

    assert.strictEqual(store.activeCount('student', student1), 0, 'Obsolete v1 must NEVER be resurrected!');
    assert.strictEqual((await verifyIdentityToken(v1Token)).status, 'REPLACED');
  });

  // 9. Simultaneous requests for different subjects do not block or interfere
  await test('9. Different subjects issue concurrently without interference', async () => {
    const s2 = new mongoose.Types.ObjectId();
    const origFind = Student.findById;
    Student.findById = (id) =>
      String(id) === String(s2)
        ? makeQuery({ fullName: 'Riya Singh', admissionNumber: 'ADM-2026-0099', className: 'Class 5', section: 'B', session: '2026-2027', status: 'Active' })
        : origFind(id);

    const results = await Promise.all([
      issueCard({ subjectType: 'student', subjectId: student1, actorUser: actorId }),
      issueCard({ subjectType: 'student', subjectId: s2, actorUser: actorId }),
    ]);
    assert.strictEqual(results.length, 2);
    assert.strictEqual(store.activeCount('student', student1), 1);
    assert.strictEqual(store.activeCount('student', s2), 1);
  });

  // Audit integrity: zero raw tokens in audit logs
  await test('Audit logs contain zero raw tokens', () => {
    const rawTokens = store.docs.map((d) => d.tokenHash);
    assert.ok(store.audits.length > 0);
    const json = JSON.stringify(store.audits);
    // tokenHash is 64 chars; only <=12-char prefix allowed
    for (const h of rawTokens) {
      assert.ok(!json.includes(h), 'Full tokenHash must not appear in audit logs');
    }
    assert.ok(!json.includes('verify/id#'), 'Verification URL fragment must never appear in audit logs');
  });

  // Missing HMAC secret fails cleanly during verification
  await test('Missing HMAC secret fails securely', async () => {
    const saved = process.env.ID_VERIFY_HMAC_SECRET;
    delete process.env.ID_VERIFY_HMAC_SECRET;
    await assert.rejects(
      () => verifyIdentityToken(generateIdentityToken()),
      (err) => err.code === 'MISSING_HMAC_SECRET'
    );
    process.env.ID_VERIFY_HMAC_SECRET = saved;
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
  console.log('Note: Tests ran against an atomic in-memory index-enforcing store (local mongod 127.0.0.1:27017 unavailable in this environment).');
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Unexpected Phase F test error:', err);
  process.exit(1);
});
