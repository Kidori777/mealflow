/**
 * MealFlow - IndexedDB Database Module
 * Dexie.js 기반 오프라인 우선 로컬 DB
 *
 * stores:
 *   records  - 식단 레코드 (메뉴명, 식수, 잔량, 동기화 상태)
 *   images   - 식단 사진 Blob
 *   syncQueue - 동기화 작업 큐 (FIFO)
 *   inventory - 식자재 재고/발주 데이터
 */

import Dexie from 'dexie';

export const db = new Dexie('MealFlowDB');

db.version(1).stores({
  records: [
    '++id',
    'date',
    'mealType',
    'menuName',
    'servingCount',
    'createdAt',
    'syncStatus',    // 'pending' | 'syncing' | 'synced' | 'failed'
    'serverId',      // 서버에서 발급된 ID (동기화 후 저장)
    'retryCount',
  ].join(', '),

  images: [
    '++id',
    'recordId',     // records 테이블의 로컬 id와 연결
    'blob',
    'mimeType',
    'fileName',
    'syncStatus',
    'retryCount',
    'createdAt',
  ].join(', '),

  syncQueue: [
    '++id',
    'type',         // 'record' | 'image'
    'refId',        // records.id 또는 images.id
    'priority',     // 낮을수록 먼저 처리
    'createdAt',
    'status',       // 'queued' | 'processing' | 'done' | 'error'
  ].join(', '),

  inventory: [
    '++id',
    'ingredientName',
    'unit',
    'currentStock',
    'updatedAt',
    'syncStatus',
  ].join(', '),
});

// ─── Records CRUD ────────────────────────────────────────────────────────────

/**
 * 식단 레코드를 로컬 DB에 저장하고 syncQueue에 등록
 * @param {Object} recordData
 * @returns {Promise<number>} 로컬 record id
 */
export async function saveRecord(recordData) {
  return await db.transaction('rw', [db.records, db.syncQueue], async () => {
    const now = new Date().toISOString();
    const recordId = await db.records.add({
      ...recordData,
      createdAt: now,
      syncStatus: 'pending',
      retryCount: 0,
      serverId: null,
    });

    // 동기화 큐에 등록
    await db.syncQueue.add({
      type: 'record',
      refId: recordId,
      priority: 1,
      createdAt: now,
      status: 'queued',
    });

    return recordId;
  });
}

/**
 * 식단 사진 Blob을 로컬 DB에 저장하고 syncQueue에 등록
 * @param {number} recordId - 연결할 레코드의 로컬 id
 * @param {Blob} blob - 사진 Blob
 * @param {string} fileName
 * @returns {Promise<number>} 로컬 image id
 */
export async function saveImage(recordId, blob, fileName) {
  return await db.transaction('rw', [db.images, db.syncQueue], async () => {
    const now = new Date().toISOString();
    const imageId = await db.images.add({
      recordId,
      blob,
      mimeType: blob.type,
      fileName,
      syncStatus: 'pending',
      retryCount: 0,
      createdAt: now,
    });

    // 이미지는 레코드보다 낮은 우선순위 (priority=2)
    await db.syncQueue.add({
      type: 'image',
      refId: imageId,
      priority: 2,
      createdAt: now,
      status: 'queued',
    });

    return imageId;
  });
}

/**
 * 오늘 날짜의 모든 식단 레코드 조회
 * @returns {Promise<Array>}
 */
export async function getTodayRecords() {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const records = await db.records
    .where('createdAt')
    .between(todayStart.toISOString(), todayEnd.toISOString())
    .reverse()
    .toArray();

  // 각 레코드에 이미지 첨부
  return await Promise.all(
    records.map(async (record) => {
      const images = await db.images.where('recordId').equals(record.id).toArray();
      return { ...record, images };
    })
  );
}

/**
 * 날짜 범위로 레코드 조회
 * @param {string} from ISO date string
 * @param {string} to ISO date string
 */
export async function getRecordsByDateRange(from, to) {
  return await db.records
    .where('date')
    .between(from, to, true, true)
    .reverse()
    .toArray();
}

/**
 * 동기화 대기 중인 큐 항목 수 반환
 */
export async function getPendingCount() {
  return await db.syncQueue.where('status').equals('queued').count();
}

/**
 * 레코드의 syncStatus 업데이트
 */
export async function updateRecordSyncStatus(localId, status, serverId = null) {
  const update = { syncStatus: status };
  if (serverId) update.serverId = serverId;
  await db.records.update(localId, update);
}

/**
 * 이미지의 syncStatus 업데이트
 */
export async function updateImageSyncStatus(localId, status) {
  await db.images.update(localId, { syncStatus: status });
}

/**
 * 큐 항목 상태 업데이트
 */
export async function updateQueueItemStatus(queueId, status) {
  await db.syncQueue.update(queueId, { status });
}

/**
 * 처리 대기 중인 큐 항목들을 우선순위 순으로 가져옴
 */
export async function getQueuedItems(limit = 10) {
  return await db.syncQueue
    .where('status')
    .equals('queued')
    .sortBy('priority');
}

/**
 * 재고 업데이트
 */
export async function updateInventory(ingredientName, currentStock, unit) {
  const existing = await db.inventory
    .where('ingredientName')
    .equals(ingredientName)
    .first();

  const now = new Date().toISOString();
  if (existing) {
    await db.inventory.update(existing.id, { currentStock, updatedAt: now, syncStatus: 'pending' });
  } else {
    await db.inventory.add({ ingredientName, currentStock, unit, updatedAt: now, syncStatus: 'pending' });
  }
}

/**
 * 전체 재고 목록 조회
 */
export async function getAllInventory() {
  return await db.inventory.orderBy('ingredientName').toArray();
}

export default db;
