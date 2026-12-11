import { Router } from 'express';
import { authenticate, requireAdminPanel, requirePermission } from '../../common/auth.js';
import { PERMISSIONS, permissionsFor } from '../../common/roles.js';
import { adminFinanceRouter, adminSellersRouter } from '../finance/finance.routes.js';
import adminFinanceReportsRouter from '../finance/reports.routes.js';
import { adminLoyaltyRouter } from '../loyalty/loyalty.routes.js';
import { adminDeliveryRouter } from '../delivery/delivery.routes.js';
import { adminCommunityExtendedRouter } from '../community/community-groups.routes.js';
import { adminAiRouter } from '../ai/ai.routes.js';
import { adminNfcRouter } from '../nfc/nfc.routes.js';
import { adminPlansRouter } from '../plans/plan.routes.js';
import { adminReturnsRouter } from '../shop/aftercare.routes.js';
import { adminBannersRouter } from '../home/home.routes.js';
import { adminSosRouter } from '../sos/sos.routes.js';
import { adminRescueRouter } from '../sos/rescue.routes.js';
import { adminMessageTemplatesRouter, adminSupportRouter } from '../support/support-admin.routes.js';
import { adminZonesRouter } from '../platform/zones.routes.js';
import management from './management.routes.js';
import { adminOpsOversightRouter } from './ops-oversight.routes.js';
import bookings from './bookings.routes.js';
import compliance from './compliance.routes.js';
import dashboard from './dashboard.routes.js';
import moderation, { reportsRouter } from './moderation.routes.js';
import overview from './overview.routes.js';
import platformConfig from './platform-config.routes.js';
import platform from './platform.routes.js';
import users from './users.routes.js';
import vendors from './vendors.routes.js';

const router = Router();
router.use(authenticate, requireAdminPanel);

// Lets the admin panel show only the screens the signed-in staff member can use.
router.get('/session', (req, res) => {
  res.json({ user: req.user, permissions: [...permissionsFor(req.user)] });
});

// Checks permissions per route, so it goes ahead of the routers that guard everything they see.
router.use('/', management);
router.use('/', adminPlansRouter);
router.use('/nfc', requirePermission(PERMISSIONS.NFC_MANAGE), adminNfcRouter);
router.use('/sos', requirePermission(PERMISSIONS.CONTENT_MODERATE), adminSosRouter);
router.use('/rescue', requirePermission(PERMISSIONS.CONTENT_MODERATE), adminRescueRouter);
router.use('/ai', requirePermission(PERMISSIONS.CONTENT_MODERATE), adminAiRouter);
router.use('/community', requirePermission(PERMISSIONS.CONTENT_MODERATE), adminCommunityExtendedRouter);
router.use('/support', requirePermission(PERMISSIONS.SUPPORT_MANAGE), adminSupportRouter);
router.use('/message-templates', requirePermission(PERMISSIONS.PLATFORM_CONFIGURE), adminMessageTemplatesRouter);
router.use('/sellers', adminSellersRouter);
// Ahead of /finance, whose router requires finance.manage for everything: the orders report needs orders.read.
router.use('/finance/reports', adminFinanceReportsRouter);
router.use('/finance', adminFinanceRouter);
router.use('/loyalty', adminLoyaltyRouter);
router.use('/delivery', adminDeliveryRouter);
router.use('/', adminOpsOversightRouter);
router.use('/shop', requirePermission(PERMISSIONS.ORDERS_READ), adminReturnsRouter);
router.use('/banners', requirePermission(PERMISSIONS.MARKETING_MANAGE), adminBannersRouter);
router.use('/users', users);
router.use('/bookings', bookings);
router.use('/moderation', moderation);
router.use('/reports', reportsRouter);
router.use('/', dashboard);
router.use('/', overview);
router.use('/', platformConfig);
router.use('/', adminZonesRouter);
router.use('/compliance', compliance);
router.use('/', vendors);
router.use('/', platform);

export default router;
