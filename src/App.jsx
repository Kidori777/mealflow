/**
 * MealFlow - App.jsx
 * React 앱 루트 컴포넌트
 * 앱 시작 시 NetworkMonitor를 초기화하고 BentoDashboard를 렌더링
 */

import React, { useEffect } from 'react';
import { BentoDashboard } from './components/BentoDashboard';
import { initNetworkMonitor } from './db/networkSync';

export default function App() {
  useEffect(() => {
    // 앱 시작 시 네트워크 모니터 & 자동 동기화 초기화
    const cleanup = initNetworkMonitor();
    return cleanup;
  }, []);

  return <BentoDashboard />;
}
