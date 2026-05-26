/**
 * MealFlow - useNetworkStatus React Hook
 * 네트워크 상태 + 동기화 상태를 리액트 컴포넌트에 제공
 */

import { useState, useEffect, useCallback } from 'react';
import { subscribeToNetworkStatus, triggerSync } from '../db/networkSync';

/**
 * @returns {{
 *   isOnline: boolean,
 *   isSyncing: boolean,
 *   pendingCount: number,
 *   manualSync: () => void
 * }}
 */
export function useNetworkStatus() {
  const [state, setState] = useState({
    isOnline: navigator.onLine,
    isSyncing: false,
    pendingCount: 0,
  });

  useEffect(() => {
    const unsubscribe = subscribeToNetworkStatus((newState) => {
      setState(newState);
    });
    return unsubscribe;
  }, []);

  const manualSync = useCallback(() => {
    triggerSync();
  }, []);

  return { ...state, manualSync };
}
