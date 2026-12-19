import type { CheckoutTerms } from '../utils/marketShop';
import { AppState } from 'react-native';
import { useCallback, useRef, useState } from 'react';
import { useAccountWorkspace } from '../components/AccountWorkspace';
import useAppStore from '../store/useAppStore';
import { getCoolifySessionUid } from '../services/coolifyAccount';
import { requestCoolifyMarketplace } from '../services/coolifyMarketplace';

interface InventoryItem {
  id: string;
  has_photo?: boolean;
  harvest_cycle_id?: string;
  farmer_id: string;
  name: string;
  description: string | null;
  category: string;
  quantity: number;
  unit: string;
  price_per_unit: number;
  currency: string;
  is_listed: boolean;
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

interface MarketListing {
  exempt_hsn?: string | null;
  is_demo?: boolean;
  previous_price?: number;
  deal_until?: string;
  id: string;
  inventory_id: string | null;
  farmer_id: string | null;
  title: string;
  description: string | null;
  category: string;
  price: number;
  currency: string;
  unit: string;
  stock: number;
  image_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  farmer_name?: string;
  farmer_location?: string;
}

interface CreateInventoryData {
  name: string;
  harvest_cycle_id?: string;
  image_base64?: string;
  description?: string | null;
  category: string;
  quantity: number;
  unit: string;
  price_per_unit: number;
  image_url?: string | null;
}

const INVENTORY_COLLECTION = 'inventory';
const MARKET_LISTINGS_COLLECTION = 'market_listings';

const itemPath = (id: string) => `/inventory/${encodeURIComponent(id)}`;

export default function useInventory(itemId?: string) {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [listings, setListings] = useState<MarketListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [charges, setCharges] = useState<CheckoutTerms>();
  const workspace = useAccountWorkspace();
  const ownFarmer = useAppStore(state => state.isAuthenticated && state.user?.role === 'farmer' ? state.user.id : null);
  const owner = workspace ? (workspace.account.role === 'farmer' ? workspace.account.id : null) : ownFarmer;
  const actor = workspace?.actorId ?? owner;
  const accountId = workspace?.account.id;
  const loadedOwner = useRef<string | null>(null);
  const inventoryRequest = useRef<AbortController | null>(null);
  const marketRequest = useRef<AbortController | null>(null);

  const refreshInventory = useCallback(async () => {
    inventoryRequest.current?.abort();
    if (!owner || getCoolifySessionUid() !== actor) {
      loadedOwner.current = null;
      setInventory([]);
      setLoading(false);
      setError(owner ? 'Sign in again to load inventory.' : null);
      return;
    }
    const controller = new AbortController();
    inventoryRequest.current = controller;
    const isCurrent = () => !controller.signal.aborted && getCoolifySessionUid() === actor;
    setLoading(true);
    setError(null);
    try {
      const result = await requestCoolifyMarketplace<{ inventory: InventoryItem[] }>(itemId ? itemPath(itemId) : '/inventory', {
        authenticated: true, signal: controller.signal, accountId,
      });
      if (!isCurrent()) return;
      loadedOwner.current = owner;
      setInventory(result.inventory);
    } catch (failure) {
      if (isCurrent()) setError(failure instanceof Error ? failure.message : 'Could not load inventory.');
    } finally {
      if (isCurrent()) setLoading(false);
      if (inventoryRequest.current === controller) inventoryRequest.current = null;
    }
  }, [owner, actor, accountId, itemId]);

  const fetchInventory = useCallback(() => {
    void refreshInventory();
    return () => inventoryRequest.current?.abort();
  }, [refreshInventory]);

  const fetchMarketListings = useCallback(async (background = false) => {
    if (background && marketRequest.current) return;
    marketRequest.current?.abort();
    const controller = new AbortController();
    marketRequest.current = controller;
    if (!background) {
      setLoading(true);
      setError(null);
    }
    try {
      const result = await requestCoolifyMarketplace<{ listings: MarketListing[]; charges?: CheckoutTerms }>('/listings', { signal: controller.signal });
      if (!controller.signal.aborted) {
        setCharges(result.charges);
        setListings(result.listings.filter(listing => Number.isFinite(listing.stock) && listing.stock > 0));
        setError(null);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load market listings.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (marketRequest.current === controller) marketRequest.current = null;
    }
  }, []);

  const subscribeToMarketListings = useCallback(() => {
    void fetchMarketListings();
    const refresh = () => {
      if (AppState.currentState === 'active') void fetchMarketListings(true);
    };
    const timer = setInterval(refresh, 60_000);
    const resume = AppState.addEventListener('change', state => {
      if (state === 'active') void fetchMarketListings(true);
    });
    return () => {
      clearInterval(timer);
      resume.remove();
      marketRequest.current?.abort();
    };
  }, [fetchMarketListings]);

  function write<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
    if (!owner || getCoolifySessionUid() !== actor) throw new Error('Your sign-in session changed.');
    return requestCoolifyMarketplace<T>(path, { method, authenticated: true, body, accountId });
  }

  async function addInventoryItem(data: CreateInventoryData) {
    const { item } = await write<{ item: InventoryItem }>('/inventory', 'POST', data);
    return item;
  }

  async function updateInventoryItem(id: string, updates: Partial<CreateInventoryData>, expectedUpdatedAt?: string) {
    const { item } = await write<{ item: InventoryItem }>(itemPath(id), 'PATCH',
      { ...updates, expected_updated_at: expectedUpdatedAt });
    return item;
  }

  async function deleteInventoryItem(id: string) {
    await write(itemPath(id), 'DELETE');
  }

  async function listItemToMarket(item: InventoryItem) {
    const { listing } = await write<{ listing: MarketListing }>(itemPath(item.id) + '/listing', 'POST',
      { expected_updated_at: item.updated_at });
    return listing;
  }

  async function unlistInventoryItem(id: string) {
    await write(itemPath(id) + '/listing', 'DELETE');
  }

  return {
    inventory: loadedOwner.current === owner ? inventory : [], listings, charges, loading, error,
    fetchInventory, refreshInventory, fetchMarketListings, subscribeToMarketListings,
    addInventoryItem, updateInventoryItem, deleteInventoryItem, listItemToMarket, unlistInventoryItem,
  };
}
