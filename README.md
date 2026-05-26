# 🍱 MealFlow — 단체급식 사진 기록 & 식자재 잔량 예측 관리 시스템

## 프로젝트 구조

```
mealflow/
├── src/
│   ├── App.jsx                          # React 앱 루트 (NetworkMonitor 초기화)
│   ├── db/
│   │   ├── database.js                  # IndexedDB (Dexie.js) - 로컬 DB 전체
│   │   └── networkSync.js              # 네트워크 감지 + 자동 동기화 엔진
│   ├── hooks/
│   │   └── useNetworkStatus.js          # React Hook - 네트워크/동기화 상태
│   ├── components/
│   │   ├── NetworkStatusBar.jsx         # 오프라인/동기화 상태 바 (sticky top)
│   │   ├── MealRecordForm.jsx           # 식단 사진 기록 폼 컴포넌트
│   │   └── BentoDashboard.jsx           # 메인 대시보드 (Bento Grid 레이아웃)
│   └── server/
│       ├── index.js                     # Express 서버 진입점
│       └── routes/
│           └── orderPrediction.js       # AI 발주량 예측 API (Anthropic Function Calling)
├── package.json                         # 프론트엔드 의존성
└── server-package.json                  # 백엔드 의존성
```

---

## § 1. 오프라인 우선 아키텍처

### 전체 데이터 흐름

```
[사용자 액션: 식단 기록]
        ↓ 즉시
[IndexedDB 저장 (Dexie.js)]
  - records store   → syncStatus: 'pending'
  - images store    → syncStatus: 'pending'
  - syncQueue store → status: 'queued'
        ↓ 즉시
[UX: "저장 완료 ✓" 표시]
(네트워크 상태 무관)
        ↓ 백그라운드
[NetworkMonitor]
  ├── Navigator.onLine 이벤트
  ├── window.online / window.offline
  └── Heartbeat ping (30초) → 실제 연결 검증
        ↓ Online 감지 시
[SyncWorker 가동]
  └── syncQueue FIFO 처리
      ├── 1순위: record POST → /api/records
      └── 2순위: image POST → /api/images
          └── 5MB 초과 시 → /api/images/chunk (청크 업로드)
        ↓ 성공
[syncStatus: 'synced' 업데이트]
[UI: 그린 바 "완료" 표시]
```

### IndexedDB 스키마

| Store | 주요 필드 | 역할 |
|-------|-----------|------|
| `records` | id, date, menuName, syncStatus | 식단 텍스트 레코드 |
| `images` | id, recordId, blob, syncStatus | 식단 사진 Blob |
| `syncQueue` | id, type, refId, priority, status | 동기화 작업 큐 (FIFO) |
| `inventory` | id, ingredientName, currentStock, unit | 식자재 재고 |

---

## § 2. 네트워크 상태 UX

| 상태 | UI 표시 |
|------|---------|
| 오프라인 | 🟡 옐로우 경고 바 (sticky top) + 대기 건수 표시 |
| 동기화 중 | 🟢 그린 바 + 스피너 + "N건 동기화 중..." |
| 동기화 완료 | 🟢 그린 바 "완료" → 2.5초 후 자동 페이드아웃 |
| 완전 정상 | 바 숨김 (깔끔한 UI 유지) |

---

## § 3. AI 발주량 예측 API

### 엔드포인트

```
POST /api/ai/order-prediction
Content-Type: application/json
```

### 입력 스키마 (OrderPredictionRequest)

```json
{
  "today_date": "2024-11-20",
  "today_menu_name": "된장찌개, 불고기, 콩나물무침",
  "today_serving_count": 350,
  "today_leftovers": [
    { "name": "쌀", "unit": "kg", "amount": 5.2, "originalAmount": 35 },
    { "name": "돼지고기", "unit": "g", "amount": 2300, "originalAmount": 52500 }
  ],
  "tomorrow_menu": {
    "menuName": "김치찌개, 생선구이, 시금치나물",
    "mainIngredients": ["돼지고기", "김치", "고등어", "시금치", "쌀"]
  },
  "tomorrow_expected_serving": 380
}
```

### 출력 스키마 (OrderPredictionResult)

```json
{
  "success": true,
  "data": {
    "orders": [
      {
        "ingredient_name": "고등어",
        "unit": "kg",
        "current_stock": 0,
        "required_amount": 60.8,
        "order_amount": 60.8,
        "safety_stock_buffer": 7.3,
        "confidence": "medium",
        "reason": "380명 × 160g 기준. 재고 없으므로 전량 발주. 신선도 관리 주의."
      }
    ],
    "summary": {
      "total_items": 6,
      "urgent_items": ["고등어", "시금치"],
      "estimated_cost_note": "고등어는 시세 변동 확인 후 발주 권장",
      "overall_confidence": "high"
    },
    "warnings": ["고등어는 당일 신선품 발주 권장"]
  }
}
```

### AI Function Calling 구조

```
사용자 프롬프트
    ↓
Anthropic claude-opus-4-5
    ↓ tool_use: calculate_ingredient_orders
JSON 구조화 출력 (신뢰도, 발주량, 이유 포함)
    ↓
서버 후처리 (order_amount = max(0, 필요량 - 재고))
    ↓
클라이언트 반환
```

---

## § 4. Bento Grid UI 구성

### 레이아웃 (12 컬럼 그리드)

```
┌─────────────────────────────────────────────────────┐
│  🍱 MealFlow         [날짜]  [● 동기화됨]           │  헤더 (네이비)
├─────────────────────────────────────────────────────┤
│  [오프라인/동기화 상태 바 — sticky top]              │
├────────────────┬────────────────┬────────────────────┤
│  📋 오늘의 식단  │  🏪 재고 현황  │  👥 오늘 식수      │
│  (span 5)      │  (span 4)      │  (span 3)          │
│                │                │                    │
│  [사진 미리보기] │  [재고 프로바]  │  [큰 숫자]         │
│  [메뉴 태그]    │  [5가지 재료]   │  [미니 바차트]     │
├────────────────┼────────────────┴────────────────────┤
│  🔄 동기화 큐   │  🤖 AI 발주 예측                    │
│  (span 4)      │  (span 5)                           │
│                │  [고등어 60.8kg 🚨] [시금치 22.8kg]  │
│  [완료 12]     ├─────────────────────────────────────┤
│  [대기 1]      │  📊 주간 식수 예측 (span 3)          │
│  [실패 0]      │  [바 차트 5일치]                     │
├────────────────┴─────────────────────────────────────┤
│  ⚡ 빠른 실행 (span 12)                              │
│  [📸 기록] [📦 발주서] [📊 잔반분석] [🗓 식단추천]   │
└─────────────────────────────────────────────────────┘
```

### 주방 환경 최적화 UX 원칙

| 원칙 | 적용 내용 |
|------|-----------|
| 큰 터치 영역 | 버튼 min-height 48~60px, 빠른실행 최소 100px |
| 낙관적 UI | 저장 즉시 "완료 ✓" 표시, 동기화는 백그라운드 |
| 색상 의미 체계 | 빨강=발주필요, 노랑=주의, 초록=여유 |
| 오프라인 명확화 | 옐로우 경고바로 네트워크 상태 즉시 인지 |
| 카메라 우선 | `capture="environment"` → 후면 카메라 즉시 실행 |

---

## 설치 및 실행

### 프론트엔드

```bash
cd mealflow
npm install
npm run dev
# → http://localhost:5173
```

### 백엔드

```bash
cp server-package.json package.json  # 또는 별도 server/ 폴더로 분리
npm install
# .env 파일 생성:
#   DATABASE_URL=postgresql://...
#   ANTHROPIC_API_KEY=sk-ant-...
#   PORT=3001
npm run dev
# → http://localhost:3001
```

### 환경변수 (.env)

```env
# 백엔드
DATABASE_URL=postgresql://user:password@localhost:5432/mealflow
ANTHROPIC_API_KEY=sk-ant-api03-...
PORT=3001
NODE_ENV=development
FRONTEND_URL=http://localhost:5173

# 프론트엔드 (vite)
VITE_API_BASE_URL=http://localhost:3001/api
```

---

## 핵심 기술 선택 이유

| 기술 | 선택 이유 |
|------|-----------|
| **Dexie.js** | IndexedDB 래퍼. Promise 기반, 트랜잭션 안전, 스키마 마이그레이션 지원 |
| **Navigator.onLine + Heartbeat** | onLine 단독으로는 LTE 약신호를 온라인으로 오인. 30초 실제 fetch로 검증 |
| **FIFO Queue** | 이미지보다 텍스트 우선 처리. 순서 보장으로 레코드 없이 이미지만 올라가는 오류 방지 |
| **청크 업로드** | 5MB 초과 고해상도 주방 사진 안정적 업로드 (대역폭 제한 환경 대응) |
| **Anthropic Function Calling** | 비정형 텍스트 대신 구조화된 JSON 보장. 발주량 계산 결과 파싱 오류 제거 |
| **Bento Grid (12col)** | 큰 터치 영역 + 정보 밀도 균형. 태블릿에서 한눈에 모든 상태 파악 |
