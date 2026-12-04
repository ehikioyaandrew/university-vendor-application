import { Injectable, inject } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../environments/environment';
import { SessionService } from './session.service';

type PulseHandler = (payload?: {
  reason?: string;
  at?: number;
  productId?: string;
  order?: unknown;
  event?: string;
}) => void;

@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly session = inject(SessionService);
  private socket: Socket | null = null;
  private stallHandlers = new Set<PulseHandler>();
  private orderHandlers = new Set<PulseHandler>();
  private shelfHandlers = new Set<PulseHandler>();
  private heroHandlers = new Set<PulseHandler>();
  private siteHandlers = new Set<PulseHandler>();
  private adminHandlers = new Set<PulseHandler>();
  private stallDebounce: ReturnType<typeof setTimeout> | null = null;
  private orderDebounce: ReturnType<typeof setTimeout> | null = null;
  private shelfDebounce: ReturnType<typeof setTimeout> | null = null;
  private heroDebounce: ReturnType<typeof setTimeout> | null = null;
  private siteDebounce: ReturnType<typeof setTimeout> | null = null;
  private adminDebounce: ReturnType<typeof setTimeout> | null = null;
  private listeners = 0;
  private mode: 'off' | 'guest' | 'auth' = 'off';

  /**
   * Connect for Ada's market shelf (works logged out) and seller/admin when JWT present.
   */
  connect(opts?: { allowGuest?: boolean }) {
    const token = this.session.token();
    const allowGuest = opts?.allowGuest !== false;

    if (!token && !allowGuest) return;

    this.listeners += 1;

    const nextMode = token ? 'auth' : 'guest';
    const existing = this.socket as (Socket & { __ojaToken?: string; __ojaMode?: string }) | null;
    if (existing?.connected && existing.__ojaMode === nextMode && existing.__ojaToken === (token || '')) {
      return;
    }

    this.rebuild(token, nextMode);
  }

  release() {
    this.listeners = Math.max(0, this.listeners - 1);
    if (this.listeners === 0) this.disconnect();
  }

  disconnect() {
    this.listeners = 0;
    for (const timer of [
      this.stallDebounce,
      this.orderDebounce,
      this.shelfDebounce,
      this.heroDebounce,
      this.siteDebounce,
      this.adminDebounce,
    ]) {
      if (timer) clearTimeout(timer);
    }
    this.stallDebounce = null;
    this.orderDebounce = null;
    this.shelfDebounce = null;
    this.heroDebounce = null;
    this.siteDebounce = null;
    this.adminDebounce = null;
    this.mode = 'off';
    if (!this.socket) return;
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.socket = null;
  }

  private rebuild(token: string | null, nextMode: 'guest' | 'auth') {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }

    const socket = io(environment.apiUrl, {
      path: '/api/socket.io',
      auth: token ? { token } : {},
      transports: ['polling', 'websocket'],
      withCredentials: true,
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
    }) as Socket & { __ojaToken?: string; __ojaMode?: string };

    socket.__ojaToken = token || '';
    socket.__ojaMode = nextMode;
    this.mode = nextMode;

    socket.on('stall:refresh', () => this.queueStall('stall:refresh'));
    socket.on('notification:new', () => this.queueStall('notification:new'));
    socket.on('shelf:refresh', (payload?: { reason?: string; productId?: string }) => {
      this.queueShelf(payload?.reason || 'shelf:refresh', payload?.productId);
      this.queueStall(payload?.reason || 'shelf:refresh');
    });
    socket.on('hero:refresh', (payload?: { reason?: string }) => {
      this.queueHero(payload?.reason || 'hero:refresh');
      this.queueSite(payload?.reason || 'hero:refresh');
    });
    socket.on('site:refresh', (payload?: { reason?: string }) => {
      this.queueSite(payload?.reason || 'site:refresh');
      this.queueShelf(payload?.reason || 'site:refresh');
    });
    socket.on('admin:refresh', (payload?: { reason?: string }) => {
      this.queueAdmin(payload?.reason || 'admin:refresh');
    });
    socket.on('order:created', (payload?: { order?: unknown; at?: number }) => {
      this.queueStall('order:created');
      this.queueOrders('order:created', payload?.order);
    });
    socket.on('order:updated', (payload?: { order?: unknown; at?: number }) => {
      this.queueStall('order:updated');
      this.queueOrders('order:updated', payload?.order);
    });
    socket.on('order:paid', (payload?: { order?: unknown; at?: number }) => {
      this.queueStall('order:paid');
      this.queueOrders('order:paid', payload?.order);
    });

    this.socket = socket;
  }

  private queueStall(reason: string) {
    if (this.stallDebounce) clearTimeout(this.stallDebounce);
    this.stallDebounce = setTimeout(() => {
      this.stallDebounce = null;
      for (const handler of this.stallHandlers) handler({ reason });
    }, 120);
  }

  private queueOrders(reason: string, order?: unknown) {
    if (this.orderDebounce) clearTimeout(this.orderDebounce);
    this.orderDebounce = setTimeout(() => {
      this.orderDebounce = null;
      for (const handler of this.orderHandlers) handler({ reason, event: reason, order });
    }, 80);
  }

  private queueShelf(reason: string, productId?: string) {
    if (this.shelfDebounce) clearTimeout(this.shelfDebounce);
    this.shelfDebounce = setTimeout(() => {
      this.shelfDebounce = null;
      for (const handler of this.shelfHandlers) handler({ reason, productId });
    }, 120);
  }

  private queueHero(reason: string) {
    if (this.heroDebounce) clearTimeout(this.heroDebounce);
    this.heroDebounce = setTimeout(() => {
      this.heroDebounce = null;
      for (const handler of this.heroHandlers) handler({ reason });
    }, 120);
  }

  private queueSite(reason: string) {
    if (this.siteDebounce) clearTimeout(this.siteDebounce);
    this.siteDebounce = setTimeout(() => {
      this.siteDebounce = null;
      for (const handler of this.siteHandlers) handler({ reason });
    }, 120);
  }

  private queueAdmin(reason: string) {
    if (this.adminDebounce) clearTimeout(this.adminDebounce);
    this.adminDebounce = setTimeout(() => {
      this.adminDebounce = null;
      for (const handler of this.adminHandlers) handler({ reason });
    }, 120);
  }

  onStallRefresh(handler: PulseHandler): () => void {
    this.stallHandlers.add(handler);
    return () => this.stallHandlers.delete(handler);
  }

  onOrderPulse(handler: PulseHandler): () => void {
    this.orderHandlers.add(handler);
    return () => this.orderHandlers.delete(handler);
  }

  onShelfRefresh(handler: PulseHandler): () => void {
    this.shelfHandlers.add(handler);
    return () => this.shelfHandlers.delete(handler);
  }

  /** Landing hero carousel — Ada or admin slides. */
  onHeroRefresh(handler: PulseHandler): () => void {
    this.heroHandlers.add(handler);
    return () => this.heroHandlers.delete(handler);
  }

  /** Broad campus refresh (categories, stalls, etc.). */
  onSiteRefresh(handler: PulseHandler): () => void {
    this.siteHandlers.add(handler);
    return () => this.siteHandlers.delete(handler);
  }

  /** Control room tables. */
  onAdminRefresh(handler: PulseHandler): () => void {
    this.adminHandlers.add(handler);
    return () => this.adminHandlers.delete(handler);
  }

  get connected() {
    return !!this.socket?.connected;
  }
}
