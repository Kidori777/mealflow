/**
 * MealFlow - Network Monitor & Background Sync Worker
 *
 * 역할:
 *   1. Navigator.onLine + window.online/offline 이벤트로 네트워크 상태 감지
 *   2. 30초 간격 heartbeat ping으로 실제 연결 품질 검증
 *   3. Online 감지 시 IndexedDB syncQueue를 순차적으로 서버에 업로드 (FIFO)
 *   4. 동시 업로드 최대 2개 제한 (대역폭 과부하 방지)
 *   5. 실패 시 최대 3회 재시도, 이후 'failed' 마킹
 */

import {
  db,
  getQueuedItems,
  updateQueueItemStatus,
  updateRecordSyncStatus,
  updateImageSyncStatus,
  getPendingCount,
} from './database';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001/api';
const MAX_RETRY = 3;
const MAX_CONCURRENT = 2; // 동시 업로드 최대 개수
const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_ENDPOINT = `${API_BASE}/ping`;

// ─── 전역 상태 ────────────────────────────────────────────────────────────────

let isActuallyOnline = navigator.onLine;
let isSyncing = false;
let heartbeatTimer = null;

// 상태 변경 구독자 (리액트 컴포넌트에서 구독)
const listeners = new Set();

export function subscribeToNetworkStatus(callback) {
  listeners.add(callback);
  // 현재 상태 즉시 전달
  callback({ isOnline: isActuallyOnline, isSyncing, pendingCount: 0 });
  return () => listeners.delete(callback);
}

async function notifyListeners() {
  const pendingCount = await getPendingCount();
  listeners.forEach((fn) => fn({ isOnline: isActuallyOnline, isSyncing, pendingCount }));
}

// ─── Heartbeat (실제 연결 검증) ───────────────────────────────────────────────

async function checkRealConnectivity() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000); // 5초 타임아웃
    const res = await fetch(HEARTBEAT_ENDPOINT, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return res.ok;
  } catch {
    return false;
  }
}

function startHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(async () => {
    const real = await checkRealConnectivity();
    if (real !== isActuallyOnline) {
      isActuallyOnline = real;
      await notifyListeners();
      if (real) {
        triggerSync();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

// ─── 네트워크 이벤트 리스너 ───────────────────────────────────────────────────

async function handleOnline() {
  const real = await checkRealConnectivity();
  isActuallyOnline = real;
  await notifyListeners();
  if (real) {
    triggerSync();
  }
  startHeartbeat();
}

async function handleOffline() {
  isActuallyOnline = false;
  await notifyListeners();
  stopHeartbeat();
}

export function initNetworkMonitor() {
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  startHeartbeat();

  // 앱 시작 시 즉시 연결 확인
  handleOnline();

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    stopHeartbeat();
  };
}

// ─── 동기화 엔진 ──────────────────────────────────────────────────────────────

/**
 * 개별 레코드를 서버에 업로드
 */
async function syncRecord(queueItem) {
  const record = await db.records.get(queueItem.refId);
  if (!record) {
    await updateQueueItemStatus(queueItem.id, 'done');
    return;
  }

  try {
    await updateQueueItemStatus(queueItem.id, 'processing');

    const response = await fetch(`${API_BASE}/records`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: record.date,
        mealType: record.mealType,
        menuName: record.menuName,
        servingCount: record.servingCount,
        ingredients: record.ingredients,
        leftoverNotes: record.leftoverNotes,
        createdAt: record.createdAt,
        localId: record.id,
      }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const { id: serverId } = await response.json();

    await updateRecordSyncStatus(record.id, 'synced', serverId);
    await updateQueueItemStatus(queueItem.id, 'done');
  } catch (err) {
    const newRetry = (record.retryCount || 0) + 1;
    if (newRetry >= MAX_RETRY) {
      await updateRecordSyncStatus(record.id, 'failed');
      await updateQueueItemStatus(queueItem.id, 'error');
    } else {
      await db.records.update(record.id, { retryCount: newRetry });
      await updateQueueItemStatus(queueItem.id, 'queued'); // 다시 큐로
    }
    throw err;
  }
}

/**
 * 개별 이미지 Blob을 서버에 업로드
 * 5MB 초과 시 청크 분할 업로드
 */
async function syncImage(queueItem) {
  const image = await db.images.get(queueItem.refId);
  if (!image) {
    await updateQueueItemStatus(queueItem.id, 'done');
    return;
  }

  // 연결된 레코드의 서버 ID 조회
  const record = await db.records.get(image.recordId);
  if (!record || !record.serverId) {
    // 레코드가 아직 동기화 안 된 경우 → 나중에 재시도
    await updateQueueItemStatus(queueItem.id, 'queued');
    return;
  }

  try {
    await updateQueueItemStatus(queueItem.id, 'processing');

    const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB

    if (image.blob.size <= CHUNK_SIZE) {
      // 단일 업로드
      const formData = new FormData();
      formData.append('file', image.blob, image.fileName);
      formData.append('recordId', String(record.serverId));
      formData.append('localImageId', String(image.id));

      const response = await fetch(`${API_BASE}/images`, {
        method: 'POST',
        body: formData,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } else {
      // 청크 업로드
      const totalChunks = Math.ceil(image.blob.size / CHUNK_SIZE);
      const uploadId = `${record.serverId}-${image.id}-${Date.now()}`;

      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, image.blob.size);
        const chunk = image.blob.slice(start, end);

        const formData = new FormData();
        formData.append('chunk', chunk);
        formData.append('uploadId', uploadId);
        formData.append('chunkIndex', String(i));
        formData.append('totalChunks', String(totalChunks));
        formData.append('recordId', String(record.serverId));
        formData.append('fileName', image.fileName);

        const response = await fetch(`${API_BASE}/images/chunk`, {
          method: 'POST',
          body: formData,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} at chunk ${i}`);
      }
    }

    await updateImageSyncStatus(image.id, 'synced');
    await updateQueueItemStatus(queueItem.id, 'done');
  } catch (err) {
    const newRetry = (image.retryCount || 0) + 1;
    if (newRetry >= MAX_RETRY) {
      await updateImageSyncStatus(image.id, 'failed');
      await updateQueueItemStatus(queueItem.id, 'error');
    } else {
      await db.images.update(image.id, { retryCount: newRetry });
      await updateQueueItemStatus(queueItem.id, 'queued');
    }
    throw err;
  }
}

/**
 * 메인 동기화 트리거
 * - 이미 실행 중이면 skip
 * - 큐에서 항목을 꺼내 최대 MAX_CONCURRENT 개 병렬 처리
 */
export async function triggerSync() {
  if (isSyncing || !isActuallyOnline) return;
  isSyncing = true;
  await notifyListeners();

  try {
    let hasMore = true;
    while (hasMore && isActuallyOnline) {
      const items = await getQueuedItems(MAX_CONCURRENT);
      if (items.length === 0) {
        hasMore = false;
        break;
      }

      // 병렬 처리 (최대 MAX_CONCURRENT)
      const batch = items.slice(0, MAX_CONCURRENT);
      await Promise.allSettled(
        batch.map((item) => {
          if (item.type === 'record') return syncRecord(item);
          if (item.type === 'image') return syncImage(item);
          return Promise.resolve();
        })
      );

      await notifyListeners(); // 진행 상황 갱신
    }
  } finally {
    isSyncing = false;
    await notifyListeners();
  }
}

export { isActuallyOnline };
