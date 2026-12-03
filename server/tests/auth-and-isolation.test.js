import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD, SUPER_ADMIN_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const env = getTestDbEnv();
const hasTestDb = Boolean(env.databaseUrl);

describe.skipIf(!hasTestDb)('Phase 2 — Authentication, Roles & Outlet Isolation', () => {
  let pool;
  let app;
  let chdOutletId;
  let mohOutletId;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;
    mohOutletId = summary.outlets.MOH;
    app = createApp({ env, dbPool: pool });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  async function loginAs(email, password = DEMO_USER_PASSWORD) {
    return request(app).post('/api/auth/login').send({ email, password });
  }

  it('authenticates seeded users, returns JWT + outlets, and never exposes password/PIN hashes', async () => {
    const res = await loginAs('ADMIN@urbanfork.in');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.token).toBe('string');

    const { user } = res.body.data;
    expect(user.email).toBe('admin@urbanfork.in');
    expect(user.role).toBe('BRAND_ADMIN');
    expect(user.outlets).toHaveLength(2);
    expect(user.passwordHash).toBeUndefined();
    expect(user.password_hash).toBeUndefined();
    expect(user.pinHash).toBeUndefined();
    expect(user.pin_hash).toBeUndefined();
    expect(user.pinCode).toBeUndefined();

    const badPass = await loginAs('admin@urbanfork.in', 'wrong-password');
    expect(badPass.status).toBe(401);
    expect(badPass.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('protects /api/auth/me and /api/auth/logout and rejects unauthenticated callers', async () => {
    const noAuth = await request(app).get('/api/auth/me');
    expect(noAuth.status).toBe(401);

    const badToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-real-jwt');
    expect(badToken.status).toBe(401);

    const loginRes = await loginAs('staff.chd@urbanfork.in');
    const token = loginRes.body.data.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.role).toBe('OUTLET_STAFF');
    expect(meRes.body.data.user.outlets).toHaveLength(1);
    expect(meRes.body.data.user.outlets[0].code).toBe('CHD');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.data.loggedOut).toBe(true);
  });

  it('verifies and updates staff lock PINs server-side without exposing PINs', async () => {
    const loginRes = await loginAs('staff.chd@urbanfork.in');
    const token = loginRes.body.data.token;

    const wrongPin = await request(app)
      .post('/api/auth/verify-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '9999' });
    expect(wrongPin.status).toBe(401);
    expect(wrongPin.body.error.code).toBe('INVALID_PIN');

    const okPin = await request(app)
      .post('/api/auth/verify-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '1111' });
    expect(okPin.status).toBe(200);
    expect(okPin.body.data.verified).toBe(true);

    const updatePin = await request(app)
      .patch('/api/auth/pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPin: '1111', newPin: '5678' });
    expect(updatePin.status).toBe(200);
    expect(updatePin.body.data.pinChangedByUser).toBe(true);

    const verifyNew = await request(app)
      .post('/api/auth/verify-pin')
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '5678' });
    expect(verifyNew.status).toBe(200);
  });

  it('enforces strict outlet isolation (returns 404 on unassigned outlets) and role boundaries', async () => {
    const chdStaffLogin = await loginAs('staff.chd@urbanfork.in');
    const chdStaffToken = chdStaffLogin.body.data.token;

    const outletsRes = await request(app)
      .get('/api/outlets')
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(outletsRes.status).toBe(200);
    expect(outletsRes.body.data.map((o) => o.id)).toEqual([chdOutletId]);

    // Cross-outlet access returns 404, not 403
    const crossOutlet = await request(app)
      .get(`/api/outlets/${mohOutletId}`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(crossOutlet.status).toBe(404);

    // Non-admin cannot reach /api/users, /api/outlets/:id/users, or /api/audit-logs
    const usersForbidden = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(usersForbidden.status).toBe(403);

    const mohKitchenLogin = await loginAs('kitchen.moh@urbanfork.in');
    const mohKitchenToken = mohKitchenLogin.body.data.token;
    const kitchenUsersForbidden = await request(app)
      .get(`/api/outlets/${mohOutletId}/users`)
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(kitchenUsersForbidden.status).toBe(403);

    const kitchenCrossOutlet = await request(app)
      .get(`/api/outlets/${chdOutletId}`)
      .set('Authorization', `Bearer ${mohKitchenToken}`);
    expect(kitchenCrossOutlet.status).toBe(404);
  });

  it('applies user outlet reassignments and deactivation immediately on existing JWTs', async () => {
    const adminLogin = await loginAs('admin@urbanfork.in');
    const adminToken = adminLogin.body.data.token;

    // Brand Admin creates a new Chandigarh staff user
    const createRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'new.staff@urbanfork.in',
        password: 'Password@123',
        fullName: 'Neha Verma',
        role: 'OUTLET_STAFF',
        assignedOutletIds: [chdOutletId],
        pin: '7788',
      });
    expect(createRes.status).toBe(201);
    const createdUserId = createRes.body.data.id;

    // New user logs in and can access CHD, not MOH
    const staffLogin = await loginAs('new.staff@urbanfork.in', 'Password@123');
    expect(staffLogin.status).toBe(200);
    const staffToken = staffLogin.body.data.token;

    expect(
      (await request(app).get(`/api/outlets/${chdOutletId}`).set('Authorization', `Bearer ${staffToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).get(`/api/outlets/${mohOutletId}`).set('Authorization', `Bearer ${staffToken}`)).status
    ).toBe(404);

    // Brand Admin reassigns user from CHD to MOH -> takes effect immediately even with existing JWT!
    const reassignRes = await request(app)
      .patch(`/api/users/${createdUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assignedOutletIds: [mohOutletId] });
    expect(reassignRes.status).toBe(200);

    expect(
      (await request(app).get(`/api/outlets/${chdOutletId}`).set('Authorization', `Bearer ${staffToken}`)).status
    ).toBe(404);
    expect(
      (await request(app).get(`/api/outlets/${mohOutletId}`).set('Authorization', `Bearer ${staffToken}`)).status
    ).toBe(200);

    // Deactivating user immediately blocks existing JWT and new logins
    const deactivateRes = await request(app)
      .patch(`/api/users/${createdUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);

    const blockedMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(blockedMe.status).toBe(401);
    expect(blockedMe.body.error.code).toBe('USER_INACTIVE');

    const blockedLogin = await loginAs('new.staff@urbanfork.in', 'Password@123');
    expect(blockedLogin.status).toBe(401);
    expect(blockedLogin.body.error.code).toBe('USER_INACTIVE');

    // Audit log captured admin actions
    const auditRes = await request(app)
      .get('/api/audit-logs?limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    const actions = auditRes.body.data.map((entry) => entry.action);
    expect(actions).toContain('USER_CREATED');
    expect(actions).toContain('USER_UPDATED');
  });

  it('allows Super Admin direct testing switch while blocking non-super-admins', async () => {
    const adminLogin = await loginAs('admin@urbanfork.in');
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.token;

    // Regular Brand Admin cannot access Super Admin test switcher endpoints
    const forbiddenList = await request(app)
      .get('/api/auth/test-accounts')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(forbiddenList.status).toBe(403);

    // Super Admin logs in with Super Admin credentials
    const saLogin = await loginAs('superadmin@urbanfork.in', SUPER_ADMIN_PASSWORD);
    expect(saLogin.status).toBe(200);
    expect(saLogin.body.data.user.role).toBe('SUPER_ADMIN');
    const saToken = saLogin.body.data.token;

    const accountsRes = await request(app)
      .get('/api/auth/test-accounts')
      .set('Authorization', `Bearer ${saToken}`);
    expect(accountsRes.status).toBe(200);
    const chdStaff = accountsRes.body.data.accounts.find((a) => a.email === 'staff.chd@urbanfork.in');
    expect(chdStaff).toBeDefined();

    // Super Admin switches directly into Chandigarh Outlet Staff session
    const impRes = await request(app)
      .post('/api/auth/impersonate')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ userId: chdStaff.id });
    expect(impRes.status).toBe(200);
    expect(impRes.body.data.user.role).toBe('OUTLET_STAFF');
    expect(impRes.body.data.user.superAdminSession?.email).toBe('superadmin@urbanfork.in');

    const switchedToken = impRes.body.data.token;
    // Switched session obeys OUTLET_STAFF permissions (blocked from admin /api/users)
    const usersBlocked = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${switchedToken}`);
    expect(usersBlocked.status).toBe(403);

    // But still retains Super Admin switch-role capability
    const canSwitchAgain = await request(app)
      .get('/api/auth/test-accounts')
      .set('Authorization', `Bearer ${switchedToken}`);
    expect(canSwitchAgain.status).toBe(200);
  });

  it('continues open orders & KOTs cleanly via peers when the creator staff account is deactivated/deleted', async () => {
    const adminLogin = await loginAs('admin@urbanfork.in');
    const adminToken = adminLogin.body.data.token;

    // Create a temporary staff user who will open an order, send KOT, and then be removed/deactivated
    const createTemp = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'temp.kot.staff@urbanfork.in',
        password: 'Password@123',
        fullName: 'Temp Waiter',
        role: 'OUTLET_STAFF',
        assignedOutletIds: [mohOutletId],
        pin: '4321',
      });
    expect(createTemp.status).toBe(201);
    const tempUserId = createTemp.body.data.id;

    const [tempLogin, peerStaffLogin, mohKitchenLogin] = await Promise.all([
      loginAs('temp.kot.staff@urbanfork.in', 'Password@123'),
      loginAs('staff.moh@urbanfork.in'),
      loginAs('kitchen.moh@urbanfork.in'),
    ]);
    const tempToken = tempLogin.body.data.token;
    const peerToken = peerStaffLogin.body.data.token;
    const mohKitchenToken = mohKitchenLogin.body.data.token;

    const { rows: [coffee] } = await pool.query("SELECT id FROM menu_item WHERE name = 'Iced Cold Coffee'");
    const orderRes = await request(app)
      .post(`/api/outlets/${mohOutletId}/orders`)
      .set('Authorization', `Bearer ${tempToken}`)
      .send({
        orderType: 'TAKEAWAY',
        customerLabel: 'Deactivated Creator Order',
        items: [{ menuItemId: coffee.id, quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;

    const kotRes = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${tempToken}`)
      .set('Idempotency-Key', 'kot-by-deactivated-staff')
      .send({ enforceStockCheck: true });
    expect(kotRes.status).toBe(201);
    const kotId = kotRes.body.data.kot.id;

    // Admin calls delete on temp user -> permanently deletes user (preserving orders/KOTs via SET NULL) & blocks temp JWT immediately
    const delUserRes = await request(app)
      .delete(`/api/users/${tempUserId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delUserRes.status).toBe(200);
    expect(delUserRes.body.data.deleted).toBe(true);
    expect(delUserRes.body.data.deactivated).toBe(false);

    const blockedTemp = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(blockedTemp.status).toBe(401);
    expect(blockedTemp.body.error.code).toBe('UNAUTHORIZED');

    // Kitchen finishes the ticket and peer outlet staff settles & closes the deactivated waiter's order seamlessly
    const prepRes = await request(app)
      .patch(`/api/kitchen/tickets/${kotId}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(prepRes.status).toBe(200);
    const readyRes = await request(app)
      .patch(`/api/kitchen/tickets/${kotId}/status`)
      .set('Authorization', `Bearer ${mohKitchenToken}`)
      .send({ status: 'READY' });
    expect(readyRes.status).toBe(200);

    const billRes = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${peerToken}`)
      .send({});
    expect(billRes.status).toBe(200);
    const payRes = await request(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${peerToken}`)
      .set('Idempotency-Key', 'pay-deactivated-staff-order')
      .send({ method: 'CASH', amount: billRes.body.data.bill.payableAmount });
    expect(payRes.status).toBe(201);
    const closeRes = await request(app)
      .post(`/api/orders/${orderId}/close`)
      .set('Authorization', `Bearer ${peerToken}`);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.status).toBe('CLOSED');
  });
});
