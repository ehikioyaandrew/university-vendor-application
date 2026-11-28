import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing.component';
import { SignupComponent } from './pages/signup.component';
import { LoginComponent } from './pages/login.component';
import { MarketComponent } from './pages/market.component';
import { ItemComponent } from './pages/item.component';
import { StoreComponent } from './pages/store.component';
import { CartComponent } from './pages/cart.component';
import { BuyerOrdersComponent } from './pages/buyer-orders.component';
import { DashboardComponent } from './pages/dashboard.component';
import { DashHomeComponent } from './pages/dash/home.component';
import { DashItemsComponent } from './pages/dash/items.component';
import { DashOrdersComponent } from './pages/dash/orders.component';
import { DashShopComponent } from './pages/dash/shop.component';
import { DashNotificationsComponent } from './pages/dash/notifications.component';
import { AdminLoginComponent } from './pages/admin/admin-login.component';
import { AdminShellComponent } from './pages/admin/admin-shell.component';
import { AdminHomeComponent } from './pages/admin/admin-home.component';
import { AdminNotificationsComponent } from './pages/admin/admin-notifications.component';
import { AdminSettingsComponent } from './pages/admin/admin-settings.component';
import { AdminCatalogComponent } from './pages/admin/admin-catalog.component';
import { AdminMessagesComponent } from './pages/admin/admin-messages.component';
import { AdminFeesComponent } from './pages/admin/admin-fees.component';
import { AdminAuditComponent } from './pages/admin/admin-audit.component';
import { AdminPeekComponent } from './pages/admin/admin-peek.component';
import { AdminAiComponent } from './pages/admin/admin-ai.component';

export const routes: Routes = [
  { path: '', component: LandingComponent },
  { path: 'signup', component: SignupComponent },
  { path: 'login', component: LoginComponent },
  { path: 'market', component: MarketComponent },
  { path: 'items/:id', component: ItemComponent },
  { path: 'shops/:id', component: StoreComponent },
  { path: 'cart', component: CartComponent },
  { path: 'orders', component: BuyerOrdersComponent },
  { path: 'admin/login', component: AdminLoginComponent },
  {
    path: 'admin',
    component: AdminShellComponent,
    children: [
      { path: '', component: AdminHomeComponent },
      { path: 'fees', component: AdminFeesComponent },
      { path: 'notifications', component: AdminNotificationsComponent },
      { path: 'messages', component: AdminMessagesComponent },
      { path: 'audit', component: AdminAuditComponent },
      { path: 'peek/:id', component: AdminPeekComponent },
      { path: 'settings', component: AdminSettingsComponent },
      { path: 'catalog', component: AdminCatalogComponent },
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
      { path: 'notifications', component: DashNotificationsComponent },
      { path: 'settings', component: DashShopComponent },
      { path: 'shop', redirectTo: 'settings', pathMatch: 'full' },
    ],
  },
  { path: '**', redirectTo: '' },
];
