/**
 * MealFlow - Node.js Express 서버 진입점
 *
 * 라우트:
 *   GET  /api/ping               — heartbeat 체크
 *   POST /api/records            — 식단 레코드 저장
 *   POST /api/images             — 이미지 단일 업로드
 *   POST /api/images/chunk       — 이미지 청크 업로드
 *   POST /api/ai/order-prediction — AI 발주량 예측
 *   GET  /api/records            — 레코드 목록 조회
 *   GET  /api/inventory          — 재고 목록 조회
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs').promises;
const { Pool } = require('pg');

// ─── DB 연결 ──────────────────────────────────────────────────────────────────

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

// ─── 앱 초기화 ────────────────────────────────────────────────────────────────

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:5173' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── 파일 업로드 설정 ─────────────────────────────────────────────────────────

const UPLOAD_DIR = path.join(__dirname, '../uploads');
const CHUNK_TMP_DIR = path.join(__dirname, '../uploads/chunks');

// 디렉토리 생성 보장
(async () => {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.mkdir(CHUNK_TMP_DIR, { recursive: true });
})();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `meal-${uniqueSuffix}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new Error('이미지 파일만 업로드 가능합니다.'), false);
    } else {
      cb(null, true);
    }
  },
});

const chunkStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CHUNK_TMP_DIR),
  filename: (req, file, cb) => {
    const { uploadId, chunkIndex } = req.body;
    cb(null, `${uploadId}-chunk-${chunkIndex}`);
  },
});

const chunkUpload = multer({ storage: chunkStorage });

// ─── DB 초기화 ────────────────────────────────────────────────────────────────

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS meal_records (
      id            SERIAL PRIMARY KEY,
      local_id      INTEGER,
      date          DATE NOT NULL,
      meal_type     VARCHAR(20),
      menu_name     TEXT NOT NULL,
      serving_count INTEGER NOT NULL,
      ingredients   JSONB DEFAULT '[]',
      leftover_notes TEXT,
      created_at    TIMESTAMPTZ DEFAULT NOW(),
      synced_at     TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS meal_images (
      id            SERIAL PRIMARY KEY,
      record_id     INTEGER REFERENCES meal_records(id) ON DELETE CASCADE,
      local_image_id INTEGER,
      file_path     TEXT NOT NULL,
      file_name     TEXT,
      mime_type     VARCHAR(50),
      uploaded_at   TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS inventory (
      id                SERIAL PRIMARY KEY,
      ingredient_name   VARCHAR(100) UNIQUE NOT NULL,
      current_stock     NUMERIC(10,3) DEFAULT 0,
      unit              VARCHAR(20),
      updated_at        TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  console.log('✅ DB 초기화 완료');
}

// ─── 라우트 ───────────────────────────────────────────────────────────────────

// Ping (heartbeat 체크)
app.head('/api/ping', (req, res) => res.sendStatus(200));
app.get('/api/ping', (req, res) => res.json({ ok: true, timestamp: new Date().toISOString() }));

// ── 레코드 CRUD ──────────────────────────────────────────────────────────────

// 식단 레코드 저장
app.post('/api/records', async (req, res) => {
  try {
    const { date, mealType, menuName, servingCount, ingredients, leftoverNotes, localId, createdAt } = req.body;

    if (!menuName || !servingCount || !date) {
      return res.status(400).json({ error: '필수 필드 누락 (date, menuName, servingCount)' });
    }

    const result = await pool.query(
      `INSERT INTO meal_records (local_id, date, meal_type, menu_name, serving_count, ingredients, leftover_notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [localId, date, mealType, menuName, servingCount, JSON.stringify(ingredients || []), leftoverNotes, createdAt || new Date()]
    );

    res.json({ id: result.rows[0].id, success: true });
  } catch (err) {
    console.error('[records/post]', err.message);
    res.status(500).json({ error: '레코드 저장 실패' });
  }
});

// 레코드 목록 조회
app.get('/api/records', async (req, res) => {
  try {
    const { date, limit = 50 } = req.query;
    let query = 'SELECT * FROM meal_records';
    const params = [];

    if (date) {
      query += ' WHERE date = $1';
      params.push(date);
    }

    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
    params.push(Number(limit));

    const result = await pool.query(query, params);
    res.json({ records: result.rows });
  } catch (err) {
    console.error('[records/get]', err.message);
    res.status(500).json({ error: '레코드 조회 실패' });
  }
});

// ── 이미지 업로드 ──────────────────────────────────────────────────────────────

// 단일 이미지 업로드
app.post('/api/images', upload.single('file'), async (req, res) => {
  try {
    const { recordId, localImageId } = req.body;
    if (!req.file) return res.status(400).json({ error: '파일 없음' });

    await pool.query(
      `INSERT INTO meal_images (record_id, local_image_id, file_path, file_name, mime_type)
       VALUES ($1, $2, $3, $4, $5)`,
      [recordId, localImageId, req.file.path, req.file.originalname, req.file.mimetype]
    );

    res.json({ success: true, filePath: req.file.path });
  } catch (err) {
    console.error('[images/post]', err.message);
    res.status(500).json({ error: '이미지 업로드 실패' });
  }
});

// 청크 업로드 (대용량 이미지)
app.post('/api/images/chunk', chunkUpload.single('chunk'), async (req, res) => {
  try {
    const { uploadId, chunkIndex, totalChunks, recordId, fileName } = req.body;
    const chunkIdx = Number(chunkIndex);
    const total = Number(totalChunks);

    // 마지막 청크인지 확인
    if (chunkIdx === total - 1) {
      // 모든 청크를 하나로 합치기
      const finalPath = path.join(UPLOAD_DIR, `${uploadId}-final${path.extname(fileName)}`);
      const writeStream = await fs.open(finalPath, 'w');

      for (let i = 0; i < total; i++) {
        const chunkPath = path.join(CHUNK_TMP_DIR, `${uploadId}-chunk-${i}`);
        const chunkData = await fs.readFile(chunkPath);
        await writeStream.write(chunkData);
        await fs.unlink(chunkPath); // 청크 파일 삭제
      }
      await writeStream.close();

      // DB에 이미지 레코드 저장
      await pool.query(
        `INSERT INTO meal_images (record_id, file_path, file_name, mime_type)
         VALUES ($1, $2, $3, $4)`,
        [recordId, finalPath, fileName, 'image/jpeg']
      );

      return res.json({ success: true, complete: true, filePath: finalPath });
    }

    res.json({ success: true, complete: false, received: chunkIdx });
  } catch (err) {
    console.error('[images/chunk]', err.message);
    res.status(500).json({ error: '청크 업로드 실패' });
  }
});

// ── 재고 관리 ─────────────────────────────────────────────────────────────────

app.get('/api/inventory', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM inventory ORDER BY ingredient_name');
    res.json({ inventory: result.rows });
  } catch (err) {
    res.status(500).json({ error: '재고 조회 실패' });
  }
});

app.put('/api/inventory', async (req, res) => {
  try {
    const { ingredientName, currentStock, unit } = req.body;
    await pool.query(
      `INSERT INTO inventory (ingredient_name, current_stock, unit)
       VALUES ($1, $2, $3)
       ON CONFLICT (ingredient_name)
       DO UPDATE SET current_stock = $2, unit = $3, updated_at = NOW()`,
      [ingredientName, currentStock, unit]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: '재고 업데이트 실패' });
  }
});

// ── AI 발주 예측 라우터 ────────────────────────────────────────────────────────

const orderPredictionRouter = require('./routes/orderPrediction');
app.use('/api/ai', orderPredictionRouter);

// ─── 에러 핸들러 ──────────────────────────────────────────────────────────────

app.use((err, req, res, next) => {
  console.error('[Global Error]', err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: `파일 업로드 오류: ${err.message}` });
  }
  res.status(500).json({ error: '서버 내부 오류', detail: err.message });
});

// ─── 서버 시작 ────────────────────────────────────────────────────────────────

(async () => {
  try {
    await initDB();
    app.listen(PORT, () => {
      console.log(`🍱 MealFlow 서버 실행 중 → http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('서버 시작 실패:', err);
    process.exit(1);
  }
})();

module.exports = app;
