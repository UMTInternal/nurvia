import {
  Activity, Ambulance, BadgeCheck, Bike, Bot, Boxes, Building2, CalendarClock, CalendarHeart, CheckSquare, ChevronDown,
  ClipboardList, Code2, CreditCard, FileSpreadsheet, FileText, FlaskConical, GalleryHorizontal, Gift, HardHat,
  HeartPulse, Landmark, Layers, LayoutDashboard, LifeBuoy, Map as MapIcon, MapPinned, Megaphone, MessageCircle,
  MessageSquareText, Nfc, Package, PawPrint, Percent, ReceiptText, RefreshCw, ScrollText, Search, Settings2, Shapes,
  ShieldCheck, ShoppingBag, Siren, Sliders, Sparkles, Store, Tags, TicketPercent, TrendingUp, Truck, Undo2,
  UserCog, Users, UsersRound, UserX, Wallet, Warehouse, X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { NurviaMark } from './icons.jsx';
import { useSession } from './session.jsx';
import Topbar from './Topbar.jsx';
import { ErrorNote, useApi } from './ui.jsx';

const lazyNamed = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));

// Existing core pages
const Announcements = lazy(() => import('./pages/Announcements.jsx'));
const AuditLog = lazy(() => import('./pages/AuditLog.jsx'));
const Banners = lazy(() => import('./pages/Banners.jsx'));
const BookingDetail = lazy(() => import('./pages/BookingDetail.jsx'));
const Bookings = lazy(() => import('./pages/Bookings.jsx'));
const Categories = lazy(() => import('./pages/Categories.jsx'));
const Coupons = lazy(() => import('./pages/Coupons.jsx'));
const Customers = lazy(() => import('./pages/Customers.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Moderation = lazy(() => import('./pages/Moderation.jsx'));
const Overview = lazy(() => import('./pages/Overview.jsx'));
const Plans = lazy(() => import('./pages/Plans.jsx'));
const Platform = lazy(() => import('./pages/Platform.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const VendorDetail = lazy(() => import('./pages/VendorDetail.jsx'));
const Vendors = lazy(() => import('./pages/Vendors.jsx'));
const CustomerDetail = lazy(() => import('./pages/CustomerDetail.jsx'));
const Delivery = lazy(() => import('./pages/Delivery.jsx'));
const Inventory = lazy(() => import('./pages/Inventory.jsx'));
const MessageTemplates = lazy(() => import('./pages/MessageTemplates.jsx'));
const Staff = lazy(() => import('./pages/Staff.jsx'));
const SupportInbox = lazy(() => import('./pages/SupportInbox.jsx'));
const SupportTicket = lazy(() => import('./pages/SupportTicket.jsx'));
const Tenants = lazy(() => import('./pages/Tenants.jsx'));
const Verticals = lazy(() => import('./pages/Verticals.jsx'));
const Workers = lazy(() => import('./pages/Workers.jsx'));
const Zones = lazy(() => import('./pages/Zones.jsx'));
const AiKnowledge = lazy(() => import('./pages/AiKnowledge.jsx'));
const Community = lazy(() => import('./pages/Community.jsx'));
const NfcTags = lazy(() => import('./pages/NfcTags.jsx'));
const Pets = lazy(() => import('./pages/Pets.jsx'));
const Rescue = lazy(() => import('./pages/Rescue.jsx'));
const Sos = lazy(() => import('./pages/Sos.jsx'));
const SellerDetail = lazy(() => import('./pages/SellerDetail.jsx'));
const Sellers = lazy(() => import('./pages/Sellers.jsx'));
const ShopOrderDetail = lazy(() => import('./pages/ShopOrderDetail.jsx'));
const ShopOrders = lazy(() => import('./pages/ShopOrders.jsx'));
const ShopProducts = lazy(() => import('./pages/ShopProducts.jsx'));
const ShopReturns = lazy(() => import('./pages/ShopReturns.jsx'));
const Commissions = lazy(() => import('./pages/Commissions.jsx'));
const FinanceReports = lazy(() => import('./pages/FinanceReports.jsx'));
const Loyalty = lazy(() => import('./pages/Loyalty.jsx'));
const Payments = lazy(() => import('./pages/Payments.jsx'));
const SettlementDetail = lazy(() => import('./pages/SettlementDetail.jsx'));
const Settlements = lazy(() => import('./pages/Settlements.jsx'));

// Master parity pages
const loadMaster = () => import('./pages/MasterParityPages.jsx');
const EcosystemDetailPage = lazyNamed(loadMaster, 'EcosystemDetailPage');
const ScopeRegisterPage = lazyNamed(loadMaster, 'ScopeRegisterPage');
const ApiCoveragePage = lazyNamed(loadMaster, 'ApiCoveragePage');
const ServiceBuilderPage = lazyNamed(loadMaster, 'ServiceBuilderPage');
const VendorAppsPage = lazyNamed(loadMaster, 'VendorAppsPage');
const BusinessRulesPage = lazyNamed(loadMaster, 'BusinessRulesPage');
const LandingContentPage = lazyNamed(loadMaster, 'LandingContentPage');
const DeletionRequestsPage = lazyNamed(loadMaster, 'DeletionRequestsPage');
const NotificationLogPage = lazyNamed(loadMaster, 'NotificationLogPage');
const WhatsappSettingsPage = lazyNamed(loadMaster, 'WhatsappSettingsPage');

// Services parity pages
const loadServices = () => import('./pages/ServicesParityPages.jsx');
const ServiceCommandPage = lazyNamed(loadServices, 'ServiceCommandPage');
const ServiceCalendarPage = lazyNamed(loadServices, 'ServiceCalendarPage');
const BookingTrackingPage = lazyNamed(loadServices, 'BookingTrackingPage');
const ServiceCatalogPage = lazyNamed(loadServices, 'ServiceCatalogPage');
const AvailabilityPage = lazyNamed(loadServices, 'AvailabilityPage');
const PackagesPage = lazyNamed(loadServices, 'PackagesPage');
const ServiceInvoicesPage = lazyNamed(loadServices, 'ServiceInvoicesPage');
const FollowupsPage = lazyNamed(loadServices, 'FollowupsPage');
const VerticalWorkspacePage = lazyNamed(loadServices, 'VerticalWorkspacePage');

// Market parity pages
const loadMarket = () => import('./pages/MarketParityPages.jsx');
const MarketCommandPage = lazyNamed(loadMarket, 'MarketCommandPage');
const LiveStatusPage = lazyNamed(loadMarket, 'LiveStatusPage');
const InventorySyncPage = lazyNamed(loadMarket, 'InventorySyncPage');
const ProductApprovalsPage = lazyNamed(loadMarket, 'ProductApprovalsPage');
const ProductAddonsPage = lazyNamed(loadMarket, 'ProductAddonsPage');
const BulkPriceAdjustmentPage = lazyNamed(loadMarket, 'BulkPriceAdjustmentPage');
const SellerOffersPage = lazyNamed(loadMarket, 'SellerOffersPage');
const SellerReviewsPage = lazyNamed(loadMarket, 'SellerReviewsPage');
const OfflinePaymentsPage = lazyNamed(loadMarket, 'OfflinePaymentsPage');
const CustomerExperienceReportPage = lazyNamed(loadMarket, 'CustomerExperienceReportPage');
const DeliveryHelpPage = lazyNamed(loadMarket, 'DeliveryHelpPage');
const DeliveryInstructionsPage = lazyNamed(loadMarket, 'DeliveryInstructionsPage');

// User App parity pages
const loadUserApp = () => import('./pages/UserAppParityPages.jsx');
const CommunityReviewInboxPage = lazyNamed(loadUserApp, 'CommunityReviewInboxPage');
const CustomerAnalyticsPage = lazyNamed(loadUserApp, 'CustomerAnalyticsPage');
const PassportProfilesPage = lazyNamed(loadUserApp, 'PassportProfilesPage');
const HealthRecordsPage = lazyNamed(loadUserApp, 'HealthRecordsPage');
const RemindersManagerPage = lazyNamed(loadUserApp, 'RemindersManagerPage');

// SaaS parity pages
const loadSaas = () => import('./pages/SaasParityPages.jsx');
const SaasCommandPage = lazyNamed(loadSaas, 'SaasCommandPage');
const StorePosPage = lazyNamed(loadSaas, 'StorePosPage');
const StockBatchesPage = lazyNamed(loadSaas, 'StockBatchesPage');
const StoreSuppliersPage = lazyNamed(loadSaas, 'StoreSuppliersPage');
const StorefrontsPage = lazyNamed(loadSaas, 'StorefrontsPage');
const CustomerCrmPage = lazyNamed(loadSaas, 'CustomerCrmPage');

const WORKSPACES = [
  { id: 'master', label: 'Master' },
  { id: 'user_app', label: 'User App' },
  { id: 'services', label: 'Services' },
  { id: 'market', label: 'Market' },
  { id: 'saas', label: 'SaaS' },
];

const WORKSPACE_NAVS = {
  master: [
    { section: 'Ecosystem' },
    { to: '/', label: 'Overview', icon: LayoutDashboard, permission: 'analytics.read', element: <Overview /> },
    { to: '/master-command', label: 'Ecosystem command', icon: Sparkles, permission: 'analytics.read', element: <Overview /> },
    { to: '/ecosystem-detail', label: 'Detailed overview', icon: Activity, permission: 'analytics.read', element: <EcosystemDetailPage /> },
    { to: '/analytics', label: 'Analytics', icon: TrendingUp, permission: 'analytics.read', element: <Dashboard /> },
    { to: '/scope-register', label: 'Scope register', icon: ClipboardList, permission: 'analytics.read', element: <ScopeRegisterPage /> },
    { section: 'Packaging & rules' },
    { to: '/service-builder', label: 'Service & app builder', icon: Sliders, permission: 'platform.configure', element: <ServiceBuilderPage /> },
    { to: '/vendor-apps', label: 'Vendor apps & plans', icon: Layers, permission: 'plans.manage', element: <VendorAppsPage /> },
    { to: '/business-rules', label: 'Business rules', icon: Settings2, permission: 'platform.configure', element: <BusinessRulesPage /> },
    { to: '/landing-content', label: 'Landing & social', icon: GalleryHorizontal, permission: 'marketing.manage', element: <LandingContentPage /> },
    { section: 'Cities & zones' },
    { to: '/platform', label: 'Cities & features', icon: MapPinned, permission: 'analytics.read', element: <Platform /> },
    { to: '/zones', label: 'Zones & map', icon: MapIcon, permission: 'platform.configure', element: <Zones /> },
    { to: '/categories', label: 'Categories', icon: Shapes, permission: 'vendors.read', element: <Categories /> },
    { section: 'Finance & reporting' },
    { to: '/payments', label: 'Payments', icon: Wallet, permission: 'payments.read', element: <Payments /> },
    { to: '/commissions', label: 'Commissions', icon: Percent, permission: 'finance.manage', element: <Commissions /> },
    { to: '/settlements', label: 'Settlements', icon: Landmark, permission: 'finance.manage', element: <Settlements /> },
    { to: '/finance-reports', label: 'Finance reports', icon: FileSpreadsheet, permissions: ['finance.manage', 'orders.read', 'bookings.read', 'users.read', 'tenants.manage'], element: <FinanceReports /> },
    { to: '/audit', label: 'System audit log', icon: ScrollText, permission: 'audit.read', element: <AuditLog /> },
    { section: 'Growth, safety & support' },
    { to: '/announcements', label: 'Announcements', icon: Megaphone, permission: 'announcements.send', element: <Announcements /> },
    { to: '/notification-log', label: 'Notification log', icon: MessageSquareText, permission: 'analytics.read', element: <NotificationLogPage /> },
    { to: '/coupons', label: 'Discounts & coupons', icon: TicketPercent, permission: 'marketing.manage', element: <Coupons /> },
    { to: '/message-templates', label: 'Message templates', icon: MessageSquareText, permission: 'platform.configure', element: <MessageTemplates /> },
    { to: '/deletion-requests', label: 'Deletion requests', icon: UserX, permission: 'users.read', element: <DeletionRequestsPage /> },
    { to: '/reports', label: 'Safety reports', icon: Siren, permission: 'reports.manage', element: <Reports />, count: (d) => d.reports.open, tone: 'crit' },
    { to: '/coverage', label: 'API handover', icon: Code2, permission: 'analytics.read', element: <ApiCoveragePage /> },
    { to: '/support', label: 'Support inbox', icon: LifeBuoy, permission: 'support.manage', element: <SupportInbox /> },
    { to: '/whatsapp-support', label: 'WhatsApp support', icon: MessageCircle, permission: 'support.manage', element: <WhatsappSettingsPage /> },
    { to: '/vendor-whatsapp', label: 'Vendor WhatsApp', icon: MessageCircle, permission: 'support.manage', element: <WhatsappSettingsPage /> },
    { section: 'Access' },
    { to: '/staff', label: 'Staff & admins', icon: UserCog, permission: 'staff.manage', element: <Staff /> },
    { to: '/tenants', label: 'Tenants', icon: Building2, permission: 'tenants.manage', element: <Tenants /> },
  ],
  user_app: [
    { section: 'User app' },
    { to: '/community-review', label: 'Review inbox', icon: CheckSquare, permission: 'content.moderate', element: <CommunityReviewInboxPage /> },
    { to: '/moderation', label: 'Moderation & dogs', icon: ShieldCheck, permission: 'content.moderate', element: <Moderation />, count: (d) => d.adoption.awaitingReview, tone: 'warn' },
    { section: 'Pet parents' },
    { to: '/customers', label: 'Customers', icon: Users, permission: 'users.read', element: <Customers /> },
    { to: '/user-analytics', label: 'Customer analytics', icon: TrendingUp, permission: 'analytics.read', element: <CustomerAnalyticsPage /> },
    { to: '/deletion-requests', label: 'Deletion requests', icon: UserX, permission: 'users.read', element: <DeletionRequestsPage /> },
    { section: 'Passport & health' },
    { to: '/pets', label: 'Pets', icon: PawPrint, permission: 'users.read', element: <Pets /> },
    { to: '/passport-profiles', label: 'Passport profiles', icon: FileText, permission: 'users.read', element: <PassportProfilesPage /> },
    { to: '/health-records', label: 'Health records', icon: HeartPulse, permission: 'users.read', element: <HealthRecordsPage /> },
    { to: '/reminders', label: 'Smart reminders', icon: CalendarClock, permission: 'users.read', element: <RemindersManagerPage /> },
    { section: 'Community & rescue' },
    { to: '/community', label: 'Community & groups', icon: UsersRound, permission: 'content.moderate', element: <Community /> },
    { to: '/nfc', label: 'NFC tags & scans', icon: Nfc, permission: 'nfc.manage', element: <NfcTags /> },
    { to: '/sos', label: 'SOS', icon: Siren, permission: 'content.moderate', element: <Sos /> },
    { to: '/rescue', label: 'Rescue & foster', icon: Ambulance, permission: 'content.moderate', element: <Rescue /> },
    { to: '/rescue-coordination', label: 'Foster coordination', icon: Ambulance, permission: 'content.moderate', element: <Rescue defaultTab="foster" /> },
    { section: 'AI & safety' },
    { to: '/ai', label: 'AI content', icon: Bot, permission: 'content.moderate', element: <AiKnowledge /> },
    { to: '/reports', label: 'Safety reports', icon: Siren, permission: 'reports.manage', element: <Reports />, count: (d) => d.reports.open, tone: 'crit' },
    { to: '/notification-log', label: 'Notification log', icon: MessageSquareText, permission: 'analytics.read', element: <NotificationLogPage /> },
    { to: '/support', label: 'Support inbox', icon: LifeBuoy, permission: 'support.manage', element: <SupportInbox /> },
  ],
  services: [
    { section: 'Shared operations' },
    { to: '/service-command', label: 'Service command', icon: LayoutDashboard, permission: 'bookings.read', element: <ServiceCommandPage /> },
    { to: '/bookings', label: 'Bookings & payments', icon: CalendarHeart, permission: 'bookings.read', element: <Bookings /> },
    { to: '/service-calendar', label: 'Service calendar', icon: CalendarClock, permission: 'bookings.read', element: <ServiceCalendarPage /> },
    { to: '/booking-tracking', label: 'Booking tracking', icon: MapPinned, permission: 'bookings.read', element: <BookingTrackingPage /> },
    { to: '/vendors', label: 'Vendors & KYC', icon: Store, permission: 'vendors.read', element: <Vendors />, count: (d) => d.vendors.awaitingApproval, tone: 'warn' },
    { to: '/workers', label: 'Workers', icon: HardHat, permission: 'vendors.read', element: <Workers /> },
    { to: '/verticals', label: 'Verticals summary', icon: Layers, permission: 'analytics.read', element: <Verticals /> },
    { to: '/service-catalog', label: 'Service catalog', icon: ClipboardList, permission: 'bookings.read', element: <ServiceCatalogPage /> },
    { to: '/availability', label: 'Hours & blocked slots', icon: CalendarClock, permission: 'bookings.read', element: <AvailabilityPage /> },
    { to: '/packages', label: 'Packages', icon: Package, permission: 'bookings.read', element: <PackagesPage /> },
    { to: '/service-invoices', label: 'Service invoices', icon: ReceiptText, permission: 'bookings.read', element: <ServiceInvoicesPage /> },
    { to: '/followups', label: 'Follow-ups', icon: RefreshCw, permission: 'bookings.read', element: <FollowupsPage /> },
    { section: 'Grooming vertical' },
    { to: '/grooming-intake', label: 'Grooming intake', icon: ClipboardList, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="grooming" subView="intake" /> },
    { to: '/grooming', label: 'Grooming sessions', icon: Sparkles, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="grooming" subView="sessions" /> },
    { to: '/grooming-checklist', label: 'Grooming checklist', icon: CheckSquare, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="grooming" subView="checklist" /> },
    { section: 'Vet / clinic vertical' },
    { to: '/clinic-consultations', label: 'Consultations', icon: HeartPulse, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="vet" subView="consultations" /> },
    { to: '/vet-clinic', label: 'Vet clinic', icon: HeartPulse, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="vet" subView="clinic" /> },
    { to: '/prescriptions', label: 'Prescriptions', icon: FileText, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="vet" subView="prescriptions" /> },
    { to: '/clinical-tests', label: 'Clinical tests', icon: FlaskConical, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="vet" subView="tests" /> },
    { section: 'Walking & training' },
    { to: '/walk-plans', label: 'Walk plans', icon: MapPinned, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="walking" subView="plans" /> },
    { to: '/walking', label: 'Walking sessions', icon: PawPrint, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="walking" subView="walks" /> },
    { to: '/walk-incidents', label: 'Walk incidents', icon: Siren, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="walking" subView="incidents" /> },
    { to: '/training-assessments', label: 'Training assessments', icon: ClipboardList, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="training" subView="assessments" /> },
    { to: '/training', label: 'Training sessions', icon: PawPrint, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="training" subView="sessions" /> },
    { to: '/training-attendance', label: 'Training attendance', icon: CheckSquare, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="training" subView="attendance" /> },
    { section: 'Boarding & sitting' },
    { to: '/boarding', label: 'Boarding', icon: Building2, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="boarding" subView="boarding" /> },
    { to: '/boarding-care', label: 'Boarding care', icon: HeartPulse, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="boarding" subView="care" /> },
    { to: '/pet-sitting', label: 'Pet sitting', icon: UsersRound, permission: 'bookings.read', element: <VerticalWorkspacePage vertical="boarding" subView="sitting" /> },
  ],
  market: [
    { section: 'Home & status' },
    { to: '/market-command', label: 'Market command', icon: LayoutDashboard, permission: 'orders.read', element: <MarketCommandPage /> },
    { to: '/live-status', label: 'Live status', icon: Activity, permission: 'orders.read', element: <LiveStatusPage /> },
    { section: 'Inventory & catalog' },
    { to: '/inventory', label: 'Stock & inventory', icon: Boxes, permission: 'orders.read', element: <Inventory /> },
    { to: '/inventory-sync', label: 'Inventory sync', icon: RefreshCw, permission: 'orders.read', element: <InventorySyncPage /> },
    { to: '/product-approvals', label: 'Product approvals', icon: CheckSquare, permission: 'orders.read', element: <ProductApprovalsPage /> },
    { to: '/shop/products', label: 'Products & variants', icon: Package, permission: 'orders.read', element: <ShopProducts /> },
    { to: '/addons', label: 'Product add-ons', icon: Tags, permission: 'orders.read', element: <ProductAddonsPage /> },
    { to: '/price-adjustment', label: 'Bulk price adjust', icon: Percent, permission: 'orders.read', element: <BulkPriceAdjustmentPage /> },
    { section: 'Sellers' },
    { to: '/sellers', label: 'Sellers', icon: BadgeCheck, permission: 'vendors.read', element: <Sellers />, count: (d) => d.sellers?.awaitingReview, tone: 'warn' },
    { to: '/seller-offers', label: 'Seller offers', icon: TicketPercent, permission: 'orders.read', element: <SellerOffersPage /> },
    { to: '/seller-reviews', label: 'Seller reviews', icon: MessageSquareText, permission: 'orders.read', element: <SellerReviewsPage /> },
    { section: 'Order queues' },
    { to: '/shop/orders', label: 'Shop orders', icon: ShoppingBag, permission: 'orders.read', element: <ShopOrders /> },
    { to: '/orders-all', label: 'All orders', icon: ShoppingBag, permission: 'orders.read', element: <ShopOrders defaultQueue="all" /> },
    { to: '/orders-scheduled', label: 'Scheduled orders', icon: CalendarClock, permission: 'orders.read', element: <ShopOrders defaultQueue="scheduled" /> },
    { to: '/orders-pending', label: 'Pending orders', icon: CalendarClock, permission: 'orders.read', element: <ShopOrders defaultQueue="pending" /> },
    { to: '/orders-accepted', label: 'Accepted orders', icon: CheckSquare, permission: 'orders.read', element: <ShopOrders defaultQueue="accepted" /> },
    { to: '/orders-processing', label: 'Processing orders', icon: Package, permission: 'orders.read', element: <ShopOrders defaultQueue="processing" /> },
    { to: '/orders-transit', label: 'In transit', icon: Truck, permission: 'orders.read', element: <ShopOrders defaultQueue="transit" /> },
    { to: '/orders-delivered', label: 'Delivered', icon: BadgeCheck, permission: 'orders.read', element: <ShopOrders defaultQueue="delivered" /> },
    { to: '/orders-cancelled', label: 'Cancelled', icon: Undo2, permission: 'orders.read', element: <ShopOrders defaultQueue="cancelled" /> },
    { to: '/orders-seller-cancelled', label: 'Seller cancelled', icon: Undo2, permission: 'orders.read', element: <ShopOrders defaultQueue="seller_cancelled" /> },
    { to: '/orders-failed', label: 'Failed orders', icon: Siren, permission: 'orders.read', element: <ShopOrders defaultQueue="failed" /> },
    { to: '/orders-refunded', label: 'Refunded orders', icon: Wallet, permission: 'orders.read', element: <ShopOrders defaultQueue="refunded" /> },
    { to: '/offline-payments', label: 'Offline payments', icon: ReceiptText, permission: 'orders.read', element: <OfflinePaymentsPage /> },
    { to: '/shop/returns', label: 'Shop returns', icon: Undo2, permission: 'orders.read', element: <ShopReturns />, count: (d) => d.shopReturns?.awaitingAction, tone: 'warn' },
    { section: 'Delivery & growth' },
    { to: '/delivery', label: 'Delivery partners', icon: Bike, permissions: ['orders.read', 'finance.manage'], element: <Delivery /> },
    { to: '/emergency-help', label: 'Delivery help', icon: Siren, permission: 'orders.read', element: <DeliveryHelpPage /> },
    { to: '/delivery-instructions', label: 'Delivery instructions', icon: ClipboardList, permission: 'orders.read', element: <DeliveryInstructionsPage /> },
    { to: '/banners', label: 'Banners', icon: GalleryHorizontal, permission: 'marketing.manage', element: <Banners /> },
    { to: '/loyalty', label: 'Loyalty & referrals', icon: Gift, permission: 'marketing.manage', element: <Loyalty /> },
    { to: '/customer-report', label: 'CX report', icon: FileSpreadsheet, permission: 'orders.read', element: <CustomerExperienceReportPage /> },
  ],
  saas: [
    { section: 'Tenant workspace' },
    { to: '/saas-command', label: 'SaaS overview', icon: LayoutDashboard, permission: 'tenants.manage', element: <SaasCommandPage /> },
    { to: '/tenants', label: 'Tenants', icon: Building2, permission: 'tenants.manage', element: <Tenants /> },
    { to: '/plans', label: 'Plans & subscriptions', icon: CreditCard, permission: 'plans.manage', element: <Plans /> },
    { to: '/crm', label: 'Customer CRM & pets', icon: Users, permission: 'tenants.manage', element: <CustomerCrmPage /> },
    { section: 'Pet-store operations' },
    { to: '/store-pos', label: 'Store POS counter', icon: Store, permission: 'tenants.manage', element: <StorePosPage /> },
    { to: '/stock-batches', label: 'Stock batches', icon: Warehouse, permission: 'tenants.manage', element: <StockBatchesPage /> },
    { to: '/store-suppliers', label: 'Suppliers & POs', icon: Truck, permission: 'tenants.manage', element: <StoreSuppliersPage /> },
    { section: 'White-label' },
    { to: '/storefronts', label: 'Storefronts', icon: GalleryHorizontal, permission: 'tenants.manage', element: <StorefrontsPage /> },
  ],
};

function findWorkspaceForPath(pathname) {
  for (const [wsId, entries] of Object.entries(WORKSPACE_NAVS)) {
    if (entries.some((e) => e.to === pathname)) return wsId;
  }
  return null;
}

// Which API instance and database this panel is talking to.
function InstanceCard() {
  const { data } = useApi('/admin/system/status');
  if (!data) return null;
  const db = data.database;
  return (
    <div className="instance small">
      <div className="instance-head">
        <span>Instance node</span>
        <span className="mono">{data.node}</span>
      </div>
      <div>
        Database:{' '}
        <strong className={db.status === 'ok' ? '' : 'ov-crit'}>{db.status === 'ok' ? `${db.name} · ${db.replicaSet ? 'replica set' : 'standalone'}` : 'unreachable'}</strong>
      </div>
      <div>
        Environment: <strong>{data.environment}</strong>
      </div>
      <div className="instance-foot">Release {data.release}</div>
    </div>
  );
}

function Sidebar({ open, onClose, workspace, onSelectWorkspace }) {
  const { can } = useSession();
  const { pathname } = useLocation();
  const [filter, setFilter] = useState('');
  const [collapsed, setCollapsed] = useState({});
  // Refreshed on navigation so badges drop as soon as a queue item is handled.
  const { data: counts } = useApi('/admin/badges', { _: pathname }, { enabled: can('analytics.read') });
  const allow = (n) => (n.permissions ? n.permissions.some(can) : can(n.permission));
  const query = filter.trim().toLowerCase();

  const entries = query ? Object.values(WORKSPACE_NAVS).flat() : WORKSPACE_NAVS[workspace] ?? WORKSPACE_NAVS.master;
  const seen = new Set();
  const groups = [];
  for (const entry of entries) {
    if (entry.section) {
      groups.push({ title: entry.section, items: [] });
    } else if (allow(entry)) {
      if (query) {
        if (seen.has(entry.to)) continue;
        seen.add(entry.to);
      }
      if (!query || entry.label.toLowerCase().includes(query)) {
        if (!groups.length) groups.push({ title: 'Navigation', items: [] });
        groups[groups.length - 1].items.push(entry);
      }
    }
  }
  const visibleGroups = groups.filter((g) => g.items.length > 0);
  const toggleGroup = (title) => setCollapsed((c) => ({ ...c, [title]: !c[title] }));

  return (
    <>
      {open && <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />}
      <nav className={`sidebar ${open ? 'open' : 'closed'}`} aria-label="Main">
        <div className="drawer-head">
          <span className="eyebrow">Navigation</span>
          <button type="button" className="side-btn drawer-close" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>
        <div className="ws-switcher" role="tablist" aria-label="Workspace switcher">
          {WORKSPACES.map((w) => (
            <button
              key={w.id}
              type="button"
              role="tab"
              aria-selected={workspace === w.id}
              className={`ws-btn ${workspace === w.id ? 'active' : ''}`}
              onClick={() => onSelectWorkspace(w.id)}
            >
              {w.label}
            </button>
          ))}
        </div>
        <div className="drawer-search">
          <Search size={14} />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter menu…"
            aria-label="Filter navigation menu"
          />
        </div>
        {visibleGroups.map((g) => {
          const isOpen = query ? true : !collapsed[g.title];
          return (
            <div key={g.title} className="nav-group">
              <button type="button" className="nav-section-btn" onClick={() => toggleGroup(g.title)} aria-expanded={isOpen}>
                <span>{g.title}</span>
                <ChevronDown size={13} className={isOpen ? 'rot' : ''} />
              </button>
              {isOpen &&
                g.items.map((n) => (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={n.to === '/'}
                    onClick={() => {
                      if (window.innerWidth <= 960) onClose();
                    }}
                    className={`nav-link ${n.tone === 'crit' ? 'crit' : ''}`}
                  >
                    <n.icon size={18} strokeWidth={1.8} />
                    {n.label}
                    {counts && n.count?.(counts) > 0 && <span className={`count ${n.tone ?? ''}`}>{n.count(counts)}</span>}
                  </NavLink>
                ))}
            </div>
          );
        })}
        <div className="sidebar-foot">{can('analytics.read') && <InstanceCard />}</div>
      </nav>
    </>
  );
}

export default function App() {
  const { session, can } = useSession();
  const [navOpen, setNavOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth > 960 : true));
  const [workspace, setWorkspace] = useState('master');
  const { pathname } = useLocation();

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth <= 960) setNavOpen(false);
    const detected = findWorkspaceForPath(pathname);
    if (detected) setWorkspace(detected);
  }, [pathname]);

  const allNavItems = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const entries of Object.values(WORKSPACE_NAVS)) {
      for (const e of entries) {
        if (e.to && !seen.has(e.to)) {
          seen.add(e.to);
          list.push(e);
        }
      }
    }
    return list;
  }, []);

  if (session === undefined) {
    return (
      <div className="login">
        <NurviaMark size={44} />
      </div>
    );
  }
  if (session === null) return <Login />;

  const allow = (n) => (n.permissions ? n.permissions.some(can) : can(n.permission));
  const pages = allNavItems.filter(allow);
  const currentEntry = (WORKSPACE_NAVS[workspace] ?? []).find((e) => e.to === pathname) ?? allNavItems.find((e) => e.to === pathname);
  const workspaceLabel = WORKSPACES.find((w) => w.id === workspace)?.label ?? 'Master';
  const pageLabel = currentEntry?.label ?? (pathname === '/' ? 'Overview' : pathname.replace(/^\//, '').split('/')[0].replaceAll('-', ' '));

  return (
    <div className={`shell ${navOpen ? '' : 'nav-collapsed'}`}>
      <Topbar navOpen={navOpen} onToggleNav={() => setNavOpen((o) => !o)} workspaceLabel={workspaceLabel} pageLabel={pageLabel} />
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} workspace={workspace} onSelectWorkspace={setWorkspace} />
      <main className="main">
        <Suspense fallback={<div className="empty">Loading…</div>}>
          <Routes>
            {pages.map((n) => (
              <Route key={n.to} path={n.to} element={n.element} />
            ))}
            {can('vendors.read') && <Route path="/vendors/:id" element={<VendorDetail />} />}
            {can('bookings.read') && <Route path="/bookings/:id" element={<BookingDetail />} />}
            {can('users.read') && <Route path="/customers/:id" element={<CustomerDetail />} />}
            {can('support.manage') && <Route path="/support/:id" element={<SupportTicket />} />}
            {can('vendors.read') && <Route path="/sellers/:id" element={<SellerDetail />} />}
            {can('orders.read') && <Route path="/shop/orders/:id" element={<ShopOrderDetail />} />}
            {can('finance.manage') && <Route path="/settlements/:id" element={<SettlementDetail />} />}
            <Route path="*" element={<Navigate to={pages[0]?.to ?? '/'} replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}

function Login() {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err.status === 403 ? new Error('This account does not have admin access') : err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div className="row" style={{ gap: 12, marginBottom: 6 }}>
          <NurviaMark size={44} color="var(--brand)" />
          <div>
            <div className="brand-name">Nurvia Petcare</div>
            <div className="eyebrow">Admin portal</div>
          </div>
        </div>
        <h1 style={{ fontSize: 24 }}>
          Welcome <em>back</em>
        </h1>
        <label className="field">
          Email
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label className="field">
          Password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <ErrorNote error={error} />
        <button className="primary" disabled={busy} style={{ minHeight: 42 }}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
