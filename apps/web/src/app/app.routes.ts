import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';
import { SignupComponent } from './pages/signup/signup.component';
import { LoginComponent } from './pages/login/login.component';
import { BuyerLoginComponent } from './pages/buyer-login/buyer-login.component';
import { OnboardingComponent } from './pages/onboarding/onboarding.component';
import { RequestCampusComponent } from './pages/request-campus/request-campus.component';
import { AuthCallbackComponent } from './pages/auth-callback/auth-callback.component';
import { MarketComponent } from './pages/market/market.component';
import { ItemComponent } from './pages/item/item.component';
import { StoreComponent } from './pages/store/store.component';
import { CartComponent } from './pages/cart/cart.component';
import { BuyerOrdersComponent } from './pages/buyer-orders/buyer-orders.component';
import { OrderChatComponent } from './pages/order-chat/order-chat.component';
import { AccountComponent } from './pages/account/account.component';
import { DeliverHomeComponent } from './pages/deliver/deliver-home.component';
import { DeliverActiveComponent } from './pages/deliver/deliver-active.component';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { DashHomeComponent } from './pages/dash/home/home.component';
import { DashItemsComponent } from './pages/dash/items/items.component';
import { DashOrdersComponent } from './pages/dash/orders/orders.component';
import { DashMessagesComponent } from './pages/dash/messages/messages.component';
import { DashShopComponent } from './pages/dash/shop/shop.component';
import { DashNotificationsComponent } from './pages/dash/notifications/notifications.component';
import { DashWalletComponent } from './pages/dash/wallet/wallet.component';
import { DashPublicComponent } from './pages/dash/public/public.component';
import { AdminLoginComponent } from './pages/admin/login/admin-login.component';
import { AdminShellComponent } from './pages/admin/shell/admin-shell.component';
import { AdminHomeComponent } from './pages/admin/home/admin-home.component';
import { AdminNotificationsComponent } from './pages/admin/notifications/admin-notifications.component';
import { AdminSettingsComponent } from './pages/admin/settings/admin-settings.component';
import { AdminCatalogComponent } from './pages/admin/catalog/admin-catalog.component';
import { AdminWaitlistComponent } from './pages/admin/waitlist/admin-waitlist.component';
import { AdminHomepageComponent } from './pages/admin/homepage/admin-homepage.component';
import { AdminMessagesComponent } from './pages/admin/messages/admin-messages.component';
import { AdminFeesComponent } from './pages/admin/fees/admin-fees.component';
import { AdminAuditComponent } from './pages/admin/audit/admin-audit.component';
import { AdminPeekComponent } from './pages/admin/peek/admin-peek.component';
import { AdminAiComponent } from './pages/admin/ai/admin-ai.component';
import { AdminTicketsComponent } from './pages/admin/tickets/admin-tickets.component';
import { AdminWhatsappComponent } from './pages/admin/whatsapp/admin-whatsapp.component';
import { LegalComponent } from './pages/legal/legal.component';

export const routes: Routes = [
  { path: '', component: LandingComponent },
  { path: 'legal', pathMatch: 'full', redirectTo: 'legal/terms' },
  {
    path: 'legal/terms',
    component: LegalComponent,
    data: { slug: 'terms' },
  },
  {
    path: 'legal/privacy',
    component: LegalComponent,
    data: { slug: 'privacy' },
  },
  { path: 'terms', redirectTo: 'legal/terms', pathMatch: 'full' },
  { path: 'privacy', redirectTo: 'legal/privacy', pathMatch: 'full' },
  { path: 'legal/terms-of-service', redirectTo: 'legal/terms', pathMatch: 'full' },
  { path: 'legal/privacy-policy', redirectTo: 'legal/privacy', pathMatch: 'full' },
  {
    path: 'legal/acceptable-use',
    component: LegalComponent,
    data: { slug: 'acceptable-use' },
  },
  {
    path: 'legal/shipping',
    component: LegalComponent,
    data: { slug: 'shipping' },
  },
  {
    path: 'legal/returns',
    component: LegalComponent,
    data: { slug: 'returns' },
  },
  // Alias Paystack often expects for “Returns Policy”
  { path: 'legal/refunds', redirectTo: 'legal/returns', pathMatch: 'full' },
  { path: 'legal/fulfillment', redirectTo: 'legal/shipping', pathMatch: 'full' },
  { path: 'legal/fulfilment', redirectTo: 'legal/shipping', pathMatch: 'full' },
  { path: 'signup', component: SignupComponent },
  { path: 'login', component: LoginComponent },
  { path: 'buy', component: BuyerLoginComponent },
  { path: 'student', redirectTo: 'buy', pathMatch: 'full' },
  { path: 'onboarding', component: OnboardingComponent },
  { path: 'request-campus', component: RequestCampusComponent },
  { path: 'auth/callback', component: AuthCallbackComponent },
  { path: 'market', component: MarketComponent },
  { path: 'items/:id', component: ItemComponent },
  { path: 'shops/:id', component: StoreComponent },
  { path: 'cart', component: CartComponent },
  { path: 'orders', component: BuyerOrdersComponent },
  { path: 'orders/:id/chat', component: OrderChatComponent },
  { path: 'account', component: AccountComponent },
  { path: 'deliver', component: DeliverHomeComponent },
  { path: 'deliver/:id', component: DeliverActiveComponent },
  { path: 'me', redirectTo: 'account', pathMatch: 'full' },
  { path: 'student-desk', redirectTo: 'account', pathMatch: 'full' },
  { path: 'ops/login', component: AdminLoginComponent },
  {
    path: 'ops',
    component: AdminShellComponent,
    children: [
      { path: '', component: AdminHomeComponent },
      { path: 'fees', component: AdminFeesComponent },
      { path: 'notifications', component: AdminNotificationsComponent },
      { path: 'tickets', component: AdminTicketsComponent },
      { path: 'messages', component: AdminMessagesComponent },
      { path: 'whatsapp', component: AdminWhatsappComponent },
      { path: 'audit', component: AdminAuditComponent },
      { path: 'peek/:id', component: AdminPeekComponent },
      { path: 'settings', component: AdminSettingsComponent },
      { path: 'catalog', component: AdminCatalogComponent },
      { path: 'waitlist', component: AdminWaitlistComponent },
      { path: 'homepage', component: AdminHomepageComponent },
      { path: 'ai', component: AdminAiComponent },
    ],
  },
  {
    path: 'dashboard',
    component: DashboardComponent,
    children: [
      { path: '', component: DashHomeComponent },
      { path: 'items', component: DashItemsComponent },
      { path: 'orders', component: DashOrdersComponent },
      { path: 'messages', component: DashMessagesComponent },
      { path: 'wallet', component: DashWalletComponent },
      { path: 'plan', component: DashShopComponent, data: { tab: 'plan' } },
      { path: 'notifications', component: DashNotificationsComponent },
      { path: 'settings', component: DashShopComponent },
      { path: 'public', component: DashPublicComponent },
      { path: 'shop', redirectTo: 'settings', pathMatch: 'full' },
    ],
  },
  { path: '**', redirectTo: '' },
];
