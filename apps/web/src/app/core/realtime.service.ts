import { Injectable, inject } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../environments/environment';
import { SessionService } from './session.service';

type PulseHandler = (payload?: { reason?: string; at?: number; productId?: string }) => void;

@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly session = inject(SessionService);
  private socket: Socket | null = null;
  private stallHandlers = new Set<PulseHandler>();
  private orderHandlers = new Set<PulseHandler>();
  private shelfHandlers = new Set<PulseHandler>();
  private stallDebounce: ReturnType<typeof setTimeout> | null = null;
  private orderDebounce: ReturnType<typeof setTimeout> | null = null;
  private shelfDebounce: ReturnType<typeof setTimeout> | null = null;
  private listeners = 0;
  private mode: 'off' | 'guest' | 'auth' = 'off';

  /**
   * Connect for Ada's market shelf (works logged out) and seller desk when JWT present.
   * Guests still get `shelf:refresh` so sold-out / restock updates land for everyone.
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

  /** Drop one page listener; socket stays up until the last consumer leaves (or logout). */
  release() {
    this.listeners = Math.max(0, this.listeners - 1);
    if (this.listeners === 0) this.disconnect();
  }

  disconnect() {
    this.listeners = 0;
    if (this.stallDebounce) clearTimeout(this.stallDebounce);
    if (this.orderDebounce) clearTimeout(this.orderDebounce);
    if (this.shelfDebounce) clearTimeout(this.shelfDebounce);
    this.stallDebounce = null;
    this.orderDebounce = null;
    this.shelfDebounce = null;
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
    socket.on('order:created', () => {
      this.queueStall('order:created');
      this.queueOrders('order:created');
    });
    socket.on('order:updated', () => {
      this.queueStall('order:updated');
      this.queueOrders('order:updated');
    });
    socket.on('order:paid', () => {
      this.queueStall('order:paid');
      this.queueOrders('order:paid');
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

  private queueOrders(reason: string) {
    if (this.orderDebounce) clearTimeout(this.orderDebounce);
    this.orderDebounce = setTimeout(() => {
      this.orderDebounce = null;
      for (const handler of this.orderHandlers) handler({ reason });
    }, 120);
  }

  private queueShelf(reason: string, productId?: string) {
    if (this.shelfDebounce) clearTimeout(this.shelfDebounce);
    this.shelfDebounce = setTimeout(() => {
      this.shelfDebounce = null;
      for (const handler of this.shelfHandlers) handler({ reason, productId });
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

  /** Landing / market: Ada shelf — stock & sold-out for everyone. */
  onShelfRefresh(handler: PulseHandler): () => void {
    this.shelfHandlers.add(handler);
    return () => this.shelfHandlers.delete(handler);
  }

  get connected() {
    return !!this.socket?.connected;
  }
}
