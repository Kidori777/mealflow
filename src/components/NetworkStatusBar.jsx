/**
 * MealFlow - NetworkStatusBar Component
 *
 * 오프라인: 옐로우 경고 바
 * 동기화 중: 그린 바 + "N개 데이터 동기화 중..." 메시지
 * 완료: 그린 바 페이드아웃
 */

import React, { useEffect, useState } from 'react';
import { useNetworkStatus } from '../hooks/useNetworkStatus';

export function NetworkStatusBar() {
  const { isOnline, isSyncing, pendingCount, manualSync } = useNetworkStatus();
  const [showSyncDone, setShowSyncDone] = useState(false);
  const [prevPending, setPrevPending] = useState(pendingCount);

  // 동기화 완료 감지: pending이 0으로 줄어들면 "완료" 메시지 2초 표시
  useEffect(() => {
    if (prevPending > 0 && pendingCount === 0 && isOnline && !isSyncing) {
      setShowSyncDone(true);
      const t = setTimeout(() => setShowSyncDone(false), 2500);
      return () => clearTimeout(t);
    }
    setPrevPending(pendingCount);
  }, [pendingCount, isSyncing, isOnline]);

  // 완전히 온라인이고, 대기 큐도 없고, 동기화도 안 중이면 바 숨김
  if (isOnline && !isSyncing && pendingCount === 0 && !showSyncDone) {
    return null;
  }

  // ── 오프라인 상태 ────────────────────────────────────────────────────────
  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '10px 20px',
          background: '#FEF3C7',
          borderBottom: '1.5px solid #F59E0B',
          animation: 'slideDown 0.25s ease',
        }}
      >
        <span style={{ fontSize: '18px' }}>⚠️</span>
        <div style={{ flex: 1 }}>
          <p style={{ margin: 0, fontWeight: 600, fontSize: '14px', color: '#92400E' }}>
            오프라인 모드
          </p>
          <p style={{ margin: 0, fontSize: '12px', color: '#B45309' }}>
            입력 데이터는 기기에 안전하게 저장됩니다.
            {pendingCount > 0 && ` 연결 복구 시 ${pendingCount}건이 자동 업로드됩니다.`}
          </p>
        </div>
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: '#F59E0B',
            animation: 'pulse 1.5s ease-in-out infinite',
          }}
        />
        <style>{`
          @keyframes slideDown {
            from { transform: translateY(-100%); opacity: 0; }
            to { transform: translateY(0); opacity: 1; }
          }
          @keyframes pulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.4; transform: scale(0.8); }
          }
          @keyframes spin {
            to { transform: rotate(360deg); }
          }
          @keyframes fadeOut {
            from { opacity: 1; }
            to { opacity: 0; }
          }
        `}</style>
      </div>
    );
  }

  // ── 동기화 완료 ──────────────────────────────────────────────────────────
  if (showSyncDone) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '10px 20px',
          background: '#D1FAE5',
          borderBottom: '1.5px solid #34D399',
          animation: 'fadeOut 0.8s ease 1.8s forwards',
        }}
      >
        <span style={{ fontSize: '18px' }}>✅</span>
        <p style={{ margin: 0, fontWeight: 600, fontSize: '14px', color: '#064E3B' }}>
          모든 데이터 동기화 완료
        </p>
      </div>
    );
  }

  // ── 동기화 진행 중 ───────────────────────────────────────────────────────
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        padding: '10px 20px',
        background: '#ECFDF5',
        borderBottom: '1.5px solid #34D399',
        animation: 'slideDown 0.25s ease',
      }}
    >
      {/* 스피너 */}
      <div
        style={{
          width: '16px',
          height: '16px',
          border: '2px solid #A7F3D0',
          borderTopColor: '#059669',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite',
          flexShrink: 0,
        }}
      />
      <div style={{ flex: 1 }}>
        <p style={{ margin: 0, fontWeight: 600, fontSize: '14px', color: '#064E3B' }}>
          {isSyncing
            ? `${pendingCount}건 데이터 동기화 중...`
            : `${pendingCount}건 업로드 대기 중`}
        </p>
        {!isSyncing && pendingCount > 0 && (
          <p style={{ margin: 0, fontSize: '12px', color: '#059669' }}>
            네트워크 상태를 확인 중입니다.
          </p>
        )}
      </div>
      {!isSyncing && pendingCount > 0 && (
        <button
          onClick={manualSync}
          style={{
            padding: '4px 12px',
            fontSize: '12px',
            fontWeight: 600,
            color: '#059669',
            background: 'transparent',
            border: '1.5px solid #059669',
            borderRadius: '6px',
            cursor: 'pointer',
          }}
        >
          지금 동기화
        </button>
      )}
    </div>
  );
}
