/**
 * MealFlow - BentoDashboard React Component
 * 주방 최적화 대시보드 (Bento Grid 레이아웃)
 *
 * 구성 요소:
 *   - NetworkStatusBar (오프라인/동기화 상태 바)
 *   - TodayMealCard (오늘의 식단 숏컷)
 *   - StockAlertCard (재고/발주 알림창)
 *   - ServingCountCard (식수 현황)
 *   - SyncStatusCard (오프라인 동기화 큐 상태)
 *   - AiOrderCard (AI 발주 예측)
 *   - ServingGraphCard (식수 예측 그래프)
 *   - QuickActions (빠른 실행)
 */

import React, { useState, useEffect, useCallback } from 'react';
import { getTodayRecords, getAllInventory } from '../db/database';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { NetworkStatusBar } from './NetworkStatusBar';
import { MealRecordForm } from './MealRecordForm';

// ─── 상수 ─────────────────────────────────────────────────────────────────────

const MEAL_TYPE_LABELS = { breakfast: '조식', lunch: '중식', dinner: '석식', snack: '간식' };

const STOCK_STATUS = {
  danger: { label: '발주필요', bg: '#FEE2E2', color: '#DC2626' },
  warning: { label: '주의', bg: '#FEF3C7', color: '#B45309' },
  ok: { label: '여유', bg: '#D1FAE5', color: '#065F46' },
};

function getStockLevel(amount, maxAmount) {
  const ratio = amount / maxAmount;
  if (ratio <= 0.15) return 'danger';
  if (ratio <= 0.35) return 'warning';
  return 'ok';
}

// ─── Sub-Components ───────────────────────────────────────────────────────────

function StockBar({ amount, maxAmount }) {
  const pct = Math.min(100, Math.round((amount / maxAmount) * 100));
  const level = getStockLevel(amount, maxAmount);
  const colors = { danger: '#DC2626', warning: '#D97706', ok: '#059669' };
  return (
    <div style={{ flex: 1.5, height: '6px', background: '#E5E7EB', borderRadius: '3px', overflow: 'hidden' }}>
      <div
        style={{
          height: '100%',
          width: `${pct}%`,
          background: colors[level],
          borderRadius: '3px',
          transition: 'width 0.5s ease',
        }}
      />
    </div>
  );
}

function StatusBadge({ level }) {
  const s = STOCK_STATUS[level];
  return (
    <span
      style={{
        padding: '2px 8px',
        borderRadius: '12px',
        fontSize: '10px',
        fontWeight: 700,
        background: s.bg,
        color: s.color,
        whiteSpace: 'nowrap',
      }}
    >
      {s.label}
    </span>
  );
}

// ── 오늘의 식단 카드 ─────────────────────────────────────────────────────────

function TodayMealCard({ records, onAddRecord }) {
  const latestRecord = records[0];

  return (
    <div style={cardStyle('span 5')}>
      <div style={labelStyle}>📋 오늘의 식단</div>

      {latestRecord ? (
        <>
          {/* 사진 영역 */}
          <div style={photoBgStyle}>
            {latestRecord.images?.[0] ? (
              <img
                src={URL.createObjectURL(latestRecord.images[0].blob)}
                alt="오늘 식단"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <span style={{ fontSize: '40px' }}>🍽</span>
            )}
            <div style={photoBadgeStyle}>
              {latestRecord.syncStatus === 'synced' ? '✓ 동기화됨' :
               latestRecord.syncStatus === 'pending' ? '🕐 업로드 대기' : '저장됨'}
            </div>
          </div>

          <div style={{ fontWeight: 700, fontSize: '16px', color: 'var(--color-text-primary)', margin: '10px 0 6px' }}>
            {latestRecord.menuName}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
            {latestRecord.ingredients?.slice(0, 4).map((ing, i) => (
              <span key={i} style={menuTagStyle(i === 0)}>
                {ing.name}
              </span>
            ))}
          </div>

          <div style={infoRowStyle('#F0FDF4', '#065F46')}>
            <span>📸 사진 {latestRecord.images?.length || 0}장</span>
            <span style={{ marginLeft: 'auto', fontSize: '11px', color: '#6B7280' }}>
              {new Date(latestRecord.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        </>
      ) : (
        <div
          onClick={onAddRecord}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: '160px',
            border: '2.5px dashed #BFDBFE',
            borderRadius: '12px',
            background: '#EFF6FF',
            cursor: 'pointer',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '36px' }}>📷</span>
          <span style={{ fontSize: '14px', fontWeight: 600, color: '#2563EB' }}>
            오늘 식단 기록하기
          </span>
          <span style={{ fontSize: '12px', color: '#93C5FD' }}>탭하여 사진 촬영 또는 입력</span>
        </div>
      )}
    </div>
  );
}

// ── 재고/발주 알림 카드 ──────────────────────────────────────────────────────

function StockAlertCard({ inventory }) {
  // 데모용 기본값 (IndexedDB 데이터 없을 때)
  const displayItems = inventory.length > 0 ? inventory : [
    { ingredientName: '쌀', currentStock: 5.2, unit: 'kg', maxStock: 40 },
    { ingredientName: '돼지고기', currentStock: 2.3, unit: 'kg', maxStock: 60 },
    { ingredientName: '고등어', currentStock: 0, unit: 'kg', maxStock: 60 },
    { ingredientName: '두부', currentStock: 1.5, unit: 'kg', maxStock: 10 },
    { ingredientName: '시금치', currentStock: 0.4, unit: 'kg', maxStock: 10 },
  ];

  const urgentCount = displayItems.filter(
    (item) => getStockLevel(item.currentStock, item.maxStock || 60) === 'danger'
  ).length;

  return (
    <div style={cardStyle('span 4')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div style={labelStyle}>🏪 재고 현황</div>
        {urgentCount > 0 && (
          <span style={{ padding: '3px 10px', background: '#FEE2E2', color: '#DC2626', borderRadius: '12px', fontSize: '11px', fontWeight: 700 }}>
            🚨 {urgentCount}건 긴급
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        {displayItems.map((item, idx) => {
          const level = getStockLevel(item.currentStock, item.maxStock || 60);
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', background: '#F9FAFB', borderRadius: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, flex: 1, color: 'var(--color-text-primary)' }}>
                {item.ingredientName}
              </span>
              <StockBar amount={item.currentStock} maxAmount={item.maxStock || 60} />
              <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)', minWidth: '52px', textAlign: 'right' }}>
                {item.currentStock} {item.unit}
              </span>
              <StatusBadge level={level} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── 식수 현황 카드 ────────────────────────────────────────────────────────────

function ServingCountCard({ records }) {
  const todayTotal = records.reduce((sum, r) => sum + (r.servingCount || 0), 0);
  const displayCount = todayTotal || 350; // 데모값

  const weekData = [
    { label: '월', value: 324, isToday: false, isPred: false },
    { label: '화', value: 338, isToday: false, isPred: false },
    { label: '수', value: displayCount, isToday: true, isPred: false },
    { label: '목', value: 380, isToday: false, isPred: true },
    { label: '금', value: 330, isToday: false, isPred: true },
  ];
  const maxVal = Math.max(...weekData.map((d) => d.value));

  return (
    <div style={cardStyle('span 3')}>
      <div style={labelStyle}>👥 오늘 식수</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', marginTop: '2px' }}>
        <span style={{ fontSize: '42px', fontWeight: 800, color: '#1B4FD8', lineHeight: 1 }}>
          {displayCount.toLocaleString()}
        </span>
        <span style={{ fontSize: '14px', color: 'var(--color-text-secondary)' }}>명</span>
      </div>
      <div style={{ fontSize: '11px', color: '#059669', fontWeight: 700, marginTop: '4px' }}>
        ▲ 8% 전주 대비
      </div>

      {/* 바 차트 */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '5px', height: '60px', marginTop: '12px', padding: '0 2px' }}>
        {weekData.map((d) => (
          <div key={d.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
            <div
              style={{
                width: '100%',
                height: `${Math.round((d.value / maxVal) * 52)}px`,
                borderRadius: '4px 4px 0 0',
                background: d.isToday
                  ? '#1B4FD8'
                  : d.isPred
                  ? 'repeating-linear-gradient(45deg,#93C5FD 0px,#93C5FD 3px,#BFDBFE 3px,#BFDBFE 6px)'
                  : '#BFDBFE',
                transition: 'height 0.5s ease',
              }}
            />
            <span style={{ fontSize: '9px', color: d.isToday ? '#1B4FD8' : 'var(--color-text-secondary)', fontWeight: d.isToday ? 700 : 400 }}>
              {d.label}
            </span>
          </div>
        ))}
      </div>

      <div style={infoRowStyle('#EFF6FF', '#1D4ED8')}>
        내일 예측: <strong style={{ marginLeft: '4px' }}>380명</strong>
      </div>
    </div>
  );
}

// ── 동기화 큐 상태 카드 ──────────────────────────────────────────────────────

function SyncStatusCard({ pendingCount, isSyncing, isOnline }) {
  const queueItems = [
    { label: '오늘 중식 레코드', status: 'synced', sub: '완료' },
    { label: '식단 사진 3장', status: 'synced', sub: '완료' },
    {
      label: '재고 업데이트',
      status: !isOnline ? 'pending' : isSyncing ? 'syncing' : pendingCount > 0 ? 'pending' : 'synced',
      sub: !isOnline ? '오프라인 대기' : isSyncing ? '업로드 중...' : pendingCount > 0 ? '대기 중' : '완료',
    },
  ];

  const statusColors = {
    synced:  { bg: '#D1FAE5', dot: '#059669', text: '#065F46' },
    pending: { bg: '#FEF9C3', dot: '#D97706', text: '#78350F' },
    syncing: { bg: '#DBEAFE', dot: '#2563EB', text: '#1D4ED8' },
    failed:  { bg: '#FEE2E2', dot: '#DC2626', text: '#7F1D1D' },
  };

  return (
    <div style={cardStyle('span 4')}>
      <div style={labelStyle}>🔄 동기화 큐 상태</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {queueItems.map((item, idx) => {
          const c = statusColors[item.status];
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', background: c.bg, borderRadius: '8px' }}>
              <div
                style={{
                  width: '8px', height: '8px', borderRadius: '50%', background: c.dot, flexShrink: 0,
                  animation: item.status === 'syncing' ? 'pulse 1s infinite' : 'none',
                }}
              />
              <span style={{ flex: 1, fontSize: '13px', fontWeight: 600, color: c.text }}>{item.label}</span>
              <span style={{ fontSize: '11px', color: c.text, opacity: 0.8 }}>{item.sub}</span>
            </div>
          );
        })}
      </div>

      {/* 통계 */}
      <div style={{ marginTop: '10px', padding: '10px', background: '#F8FAFC', borderRadius: '8px', display: 'flex', gap: '8px' }}>
        {[
          { label: '완료', value: 12, color: '#059669' },
          { label: '대기', value: pendingCount, color: '#D97706' },
          { label: '실패', value: 0, color: '#DC2626' },
        ].map((stat) => (
          <div key={stat.label} style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: '20px', fontWeight: 800, color: stat.color }}>{stat.value}</div>
            <div style={{ fontSize: '10px', color: 'var(--color-text-secondary)' }}>{stat.label}</div>
          </div>
        ))}
      </div>

      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.3} }`}</style>
    </div>
  );
}

// ── AI 발주 예측 카드 ─────────────────────────────────────────────────────────

function AiOrderCard({ prediction, onRequestPrediction, isLoading }) {
  const demoOrders = prediction?.orders || [
    { ingredient_name: '쌀', order_amount: 29, unit: 'kg', confidence: 'high' },
    { ingredient_name: '돼지고기', order_amount: 54.7, unit: 'kg', confidence: 'high' },
    { ingredient_name: '고등어 🚨', order_amount: 60.8, unit: 'kg', confidence: 'medium' },
    { ingredient_name: '시금치 🚨', order_amount: 22.8, unit: 'kg', confidence: 'high' },
  ];

  const confColors = {
    high:   { bg: '#D1FAE5', color: '#065F46', label: '높음' },
    medium: { bg: '#FEF3C7', color: '#92400E', label: '보통' },
    low:    { bg: '#FEE2E2', color: '#991B1B', label: '낮음' },
  };

  return (
    <div style={cardStyle('span 5')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <div style={labelStyle}>🤖 AI 발주 예측 — 내일</div>
        <button
          onClick={onRequestPrediction}
          disabled={isLoading}
          style={{
            padding: '4px 12px', fontSize: '11px', fontWeight: 700,
            color: '#4338CA', background: '#EEF2FF', border: '1px solid #C7D2FE',
            borderRadius: '8px', cursor: 'pointer',
          }}
        >
          {isLoading ? '분석 중...' : '🔄 재분석'}
        </button>
      </div>

      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: '4px',
        padding: '3px 10px', background: 'linear-gradient(90deg,#EEF2FF,#E0F2FE)',
        border: '1px solid #C7D2FE', borderRadius: '20px',
        fontSize: '11px', color: '#3730A3', fontWeight: 700, marginBottom: '8px',
      }}>
        ✨ AI 예측 · 신뢰도 높음
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {demoOrders.map((order, idx) => {
          const isUrgent = order.ingredient_name.includes('🚨') || order.confidence === 'low';
          const conf = confColors[order.confidence] || confColors.medium;
          return (
            <div
              key={idx}
              style={{
                display: 'flex', alignItems: 'center', gap: '10px',
                padding: '9px 12px', borderRadius: '10px',
                background: isUrgent ? '#FFF5F5' : '#F8FAFC',
                border: `0.5px solid ${isUrgent ? '#FCA5A5' : '#E2E8F0'}`,
              }}
            >
              <span style={{ flex: 1.2, fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                {order.ingredient_name}
              </span>
              <span style={{ fontSize: '16px', fontWeight: 800, color: isUrgent ? '#DC2626' : '#0F2347', minWidth: '55px', textAlign: 'right' }}>
                {order.order_amount}
              </span>
              <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)', minWidth: '20px' }}>
                {order.unit}
              </span>
              <span style={{ padding: '2px 8px', borderRadius: '12px', fontSize: '10px', fontWeight: 700, background: conf.bg, color: conf.color }}>
                {conf.label}
              </span>
            </div>
          );
        })}
      </div>

      {prediction?.summary?.warnings && (
        <div style={{ marginTop: '10px', padding: '9px 12px', background: '#FFF7ED', border: '1px solid #FED7AA', borderRadius: '8px', fontSize: '12px', color: '#C2410C' }}>
          ⚠️ {prediction.summary.warnings[0]}
        </div>
      )}

      <button
        onClick={() => console.log('발주서 생성')}
        style={{
          width: '100%', marginTop: '10px', padding: '11px',
          border: '1.5px solid #C7D2FE', borderRadius: '9px',
          background: '#F5F3FF', color: '#4338CA',
          fontSize: '13px', fontWeight: 700, cursor: 'pointer',
        }}
      >
        📋 상세 발주서 생성하기
      </button>
    </div>
  );
}

// ── 식수 예측 그래프 카드 ─────────────────────────────────────────────────────

function ServingGraphCard() {
  const weekData = [
    { label: '월', value: 324, isPred: false, isToday: false },
    { label: '화', value: 338, isPred: false, isToday: false },
    { label: '수', value: 350, isPred: false, isToday: true },
    { label: '목', value: 380, isPred: true, isToday: false },
    { label: '금', value: 330, isPred: true, isToday: false },
  ];
  const maxVal = 420;

  return (
    <div style={cardStyle('span 3')}>
      <div style={labelStyle}>📊 주간 식수 예측</div>

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '80px', padding: '0 2px', marginTop: '6px' }}>
        {weekData.map((d) => (
          <div key={d.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
            <div
              style={{
                width: '100%',
                height: `${Math.round((d.value / maxVal) * 72)}px`,
                borderRadius: '4px 4px 0 0',
                background: d.isToday
                  ? '#1B4FD8'
                  : d.isPred
                  ? 'repeating-linear-gradient(45deg,#93C5FD 0px,#93C5FD 3px,#BFDBFE 3px,#BFDBFE 6px)'
                  : '#BFDBFE',
                transition: 'height 0.5s',
              }}
            />
            <span style={{ fontSize: '9px', color: d.isToday ? '#1B4FD8' : 'var(--color-text-secondary)', fontWeight: d.isToday ? 700 : 400 }}>
              {d.label}<br />{d.value}{d.isPred ? '↗' : ''}
            </span>
          </div>
        ))}
      </div>

      {/* 범례 */}
      <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
        {[
          { color: '#1B4FD8', label: '실적' },
          { label: '예측', gradient: true },
        ].map((item) => (
          <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10px', color: 'var(--color-text-secondary)' }}>
            <div style={{
              width: '10px', height: '10px', borderRadius: '2px',
              background: item.gradient
                ? 'repeating-linear-gradient(45deg,#93C5FD 0px,#93C5FD 2px,#BFDBFE 2px,#BFDBFE 4px)'
                : item.color,
            }} />
            {item.label}
          </div>
        ))}
      </div>

      <div style={infoRowStyle('#FEF9C3', '#78350F')}>
        ⚡ 목요일 이벤트로 +30명 예상
      </div>
    </div>
  );
}

// ── 빠른 실행 ─────────────────────────────────────────────────────────────────

function QuickActions({ onAddRecord }) {
  const actions = [
    { icon: '📸', label: '식단 사진 기록', sub: '탭하여 촬영', onClick: onAddRecord },
    { icon: '📦', label: '발주서 생성', sub: '2건 긴급 발주', onClick: () => console.log('발주서') },
    { icon: '📊', label: '잔반 분석', sub: '주간 리포트', onClick: () => console.log('잔반') },
    { icon: '🗓', label: '식단 추천', sub: 'AI 메뉴 제안', onClick: () => console.log('식단추천') },
  ];

  return (
    <div style={cardStyle('span 12')}>
      <div style={labelStyle}>⚡ 빠른 실행</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
        {actions.map((action) => (
          <button
            key={action.label}
            onClick={action.onClick}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px',
              padding: '14px 8px',
              border: '1.5px solid #E5E7EB', borderRadius: '12px',
              background: 'var(--color-background-primary)',
              cursor: 'pointer', transition: 'all 0.15s',
              fontFamily: 'inherit',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = '#2563EB';
              e.currentTarget.style.background = '#EFF6FF';
              e.currentTarget.style.transform = 'translateY(-2px)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = '#E5E7EB';
              e.currentTarget.style.background = 'var(--color-background-primary)';
              e.currentTarget.style.transform = 'translateY(0)';
            }}
          >
            <span style={{ fontSize: '26px' }}>{action.icon}</span>
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-primary)' }}>{action.label}</span>
            <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>{action.sub}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── 스타일 헬퍼 ──────────────────────────────────────────────────────────────

function cardStyle(gridColumn) {
  return {
    gridColumn,
    background: 'var(--color-background-primary)',
    borderRadius: '14px',
    border: '0.5px solid var(--color-border-tertiary)',
    padding: '14px 16px',
    overflow: 'hidden',
  };
}

const labelStyle = {
  fontSize: '11px',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: 'var(--color-text-secondary)',
  marginBottom: '8px',
};

const photoBgStyle = {
  width: '100%',
  height: '110px',
  background: 'linear-gradient(135deg, #1B4FD8 0%, #0F9E8A 100%)',
  borderRadius: '10px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '40px',
  position: 'relative',
  overflow: 'hidden',
};

const photoBadgeStyle = {
  position: 'absolute',
  top: '8px',
  right: '8px',
  padding: '3px 9px',
  background: 'rgba(0,0,0,0.45)',
  borderRadius: '20px',
  fontSize: '11px',
  color: '#fff',
  fontWeight: 600,
};

function menuTagStyle(isMain) {
  return {
    padding: '4px 10px',
    borderRadius: '20px',
    fontSize: '12px',
    fontWeight: 500,
    background: isMain ? '#FEF3C7' : '#EFF6FF',
    color: isMain ? '#92400E' : '#1D4ED8',
    border: `1px solid ${isMain ? '#FDE68A' : '#BFDBFE'}`,
  };
}

function infoRowStyle(bg, color) {
  return {
    marginTop: '10px',
    padding: '7px 10px',
    background: bg,
    borderRadius: '8px',
    fontSize: '12px',
    fontWeight: 600,
    color,
    display: 'flex',
    alignItems: 'center',
  };
}

// ─── 메인 대시보드 ────────────────────────────────────────────────────────────

export function BentoDashboard() {
  const { isOnline, isSyncing, pendingCount } = useNetworkStatus();
  const [records, setRecords] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [showRecordForm, setShowRecordForm] = useState(false);
  const [aiPrediction, setAiPrediction] = useState(null);
  const [isAiLoading, setIsAiLoading] = useState(false);

  const loadData = useCallback(async () => {
    const [todayRecs, inv] = await Promise.all([getTodayRecords(), getAllInventory()]);
    setRecords(todayRecs);
    setInventory(inv);
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 30_000); // 30초마다 갱신
    return () => clearInterval(interval);
  }, [loadData]);

  const handleAiPrediction = useCallback(async () => {
    if (isAiLoading) return;
    setIsAiLoading(true);
    try {
      const latestRecord = records[0];
      const requestBody = {
        today_date: new Date().toISOString().split('T')[0],
        today_menu_name: latestRecord?.menuName || '오늘 메뉴',
        today_serving_count: latestRecord?.servingCount || 350,
        today_leftovers: inventory.map((inv) => ({
          name: inv.ingredientName,
          unit: inv.unit,
          amount: inv.currentStock,
        })),
        tomorrow_menu: {
          menuName: '김치찌개, 생선구이, 시금치나물',
          mainIngredients: ['돼지고기', '김치', '고등어', '시금치', '쌀'],
        },
        tomorrow_expected_serving: 380,
      };

      const response = await fetch('/api/ai/order-prediction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const result = await response.json();
      if (result.success) {
        setAiPrediction(result.data);
      }
    } catch (err) {
      console.error('AI 예측 실패:', err);
    } finally {
      setIsAiLoading(false);
    }
  }, [records, inventory, isAiLoading]);

  const today = new Date().toLocaleDateString('ko-KR', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
  });

  return (
    <div style={{ minHeight: '100vh', background: '#F1F0EB', fontFamily: "-apple-system, 'Noto Sans KR', sans-serif" }}>

      {/* 네트워크 상태 바 */}
      <NetworkStatusBar />

      {/* 앱 헤더 */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 16px',
        background: '#0F2347',
      }}>
        <div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#fff' }}>🍱 MealFlow</div>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>단체급식 관리 시스템</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ padding: '5px 12px', background: 'rgba(255,255,255,0.1)', borderRadius: '20px', fontSize: '12px', color: '#CBD5E1' }}>
            {today}
          </div>
          <div style={{
            display: 'flex', alignItems: 'center', gap: '5px',
            padding: '5px 12px',
            background: isOnline ? 'rgba(5,150,105,0.25)' : 'rgba(245,158,11,0.2)',
            border: `1px solid ${isOnline ? 'rgba(5,150,105,0.5)' : 'rgba(245,158,11,0.5)'}`,
            borderRadius: '20px', fontSize: '12px',
            color: isOnline ? '#34D399' : '#FCD34D',
          }}>
            <div style={{
              width: '7px', height: '7px', borderRadius: '50%',
              background: isOnline ? '#34D399' : '#F59E0B',
              animation: 'blink 1.8s ease-in-out infinite',
            }} />
            {isSyncing ? '동기화 중' : isOnline ? '동기화됨' : '오프라인'}
          </div>
        </div>
      </div>

      {/* 대시보드 컨텐츠 */}
      <div style={{ padding: '12px', maxWidth: '1200px', margin: '0 auto' }}>
        {showRecordForm ? (
          <div>
            <button
              onClick={() => setShowRecordForm(false)}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                marginBottom: '12px', padding: '8px 14px',
                background: 'transparent', border: '1.5px solid #E5E7EB',
                borderRadius: '8px', fontSize: '14px', cursor: 'pointer',
                color: 'var(--color-text-primary)', fontFamily: 'inherit',
              }}
            >
              ← 대시보드로 돌아가기
            </button>
            <MealRecordForm onSaved={() => { loadData(); setShowRecordForm(false); }} />
          </div>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(12, 1fr)',
            gap: '10px',
          }}>
            <TodayMealCard records={records} onAddRecord={() => setShowRecordForm(true)} />
            <StockAlertCard inventory={inventory} />
            <ServingCountCard records={records} />
            <SyncStatusCard pendingCount={pendingCount} isSyncing={isSyncing} isOnline={isOnline} />
            <AiOrderCard prediction={aiPrediction} onRequestPrediction={handleAiPrediction} isLoading={isAiLoading} />
            <ServingGraphCard />
            <QuickActions onAddRecord={() => setShowRecordForm(true)} />
          </div>
        )}
      </div>

      <style>{`
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.3} }
        @media (max-width: 768px) {
          .bento-cell { grid-column: span 12 !important; }
        }
      `}</style>
    </div>
  );
}
