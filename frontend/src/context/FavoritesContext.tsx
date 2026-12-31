// src/context/FavoritesContext.tsx
// Single source of truth for favorites — fetched once on login, shared by all components.

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { api, type FavoriteLocation } from '../api';
import { useAuth } from './AuthContext';
import { toast } from 'sonner';

interface FavoritesContextValue {
  favorites:      FavoriteLocation[];
  loading:        boolean;
  /** The list couldn't be loaded: an empty list doesn't mean "no favorites". */
  failed:         boolean;
  isFavorite:     (locationId: number | string) => boolean;
  toggleFavorite: (locationId: number) => Promise<void>;
  refresh:        () => void;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

export function FavoritesProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, isGuest } = useAuth();
  const [favorites, setFavorites] = useState<FavoriteLocation[]>([]);
  const [loading, setLoading]     = useState(false);
  const [failed, setFailed]       = useState(false);
  const pendingRef = useRef(new Set<number>());

  const fetchFavorites = useCallback(() => {
    setLoading(true);
    api.favorites.list()
      .then(list => { setFavorites(list); setFailed(false); })
      .catch(() => { setFavorites([]); setFailed(true); })
      .finally(() => setLoading(false));
  }, []);

  // Reload whenever the logged-in user changes
  useEffect(() => {
    if (!user || isGuest) { setFavorites([]); setFailed(false); return; }
    fetchFavorites();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- depend only on id to avoid infinite loops from object identity changes
  }, [user?.id, isGuest]);

  const isFavorite = useCallback(
    (locationId: number | string) =>
      favorites.some(f => String(f.location_id) === String(locationId)),
    [favorites],
  );

  const toggleFavorite = useCallback(async (locationId: number) => {
    if (!user || isGuest) return;
    if (pendingRef.current.has(locationId)) return;
    pendingRef.current.add(locationId);
    const already = isFavorite(locationId);

    if (already) {
      // Optimistic remove
      setFavorites(prev => prev.filter(f => f.location_id !== locationId));
      try {
        await api.favorites.remove(locationId);
      } catch {
        toast.error('לא הצלחנו להסיר מהמועדפים. נסו שוב.');
        fetchFavorites();
      } finally {
        pendingRef.current.delete(locationId);
      }
    } else {
      const placeholder: FavoriteLocation = {
        id: -Date.now(), user_id: Number(user.id),
        location_id: locationId, created_at: new Date().toISOString(),
      };
      setFavorites(prev => [placeholder, ...prev]);
      try {
        const { favorite } = await api.favorites.add(locationId);
        setFavorites(prev =>
          prev.map(f => f.id === placeholder.id ? favorite : f)
        );
      } catch {
        toast.error('לא הצלחנו לשמור במועדפים. נסו שוב.');
        setFavorites(prev => prev.filter(f => f.id !== placeholder.id));
      } finally {
        pendingRef.current.delete(locationId);
      }
    }
  }, [user, isGuest, isFavorite, fetchFavorites]);

  const value = useMemo(
    () => ({ favorites, loading, failed, isFavorite, toggleFavorite, refresh: fetchFavorites }),
    [favorites, loading, failed, isFavorite, toggleFavorite, fetchFavorites],
  );

  return (
    <FavoritesContext.Provider value={value}>
      {children}
    </FavoritesContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error('useFavorites must be used within FavoritesProvider');
  return ctx;
}
