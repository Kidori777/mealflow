/**
 * MealFlow - AI 식자재 발주량 예측 API
 * Node.js / Express 기반
 *
 * POST /api/ai/order-prediction
 *
 * 입력: 오늘 메뉴 + 당일 잔량 + 내일 메뉴 + 내일 예상 식수
 * 출력: 식자재별 발주량 (kg/g 단위), 신뢰도, 이유
 *
 * Anthropic Function Calling API 사용
 */

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const router = express.Router();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ─── 입력 데이터 스키마 정의 ──────────────────────────────────────────────────
/**
 * @typedef {Object} IngredientLeftover
 * @property {string} name - 식자재명
 * @property {number} amount - 잔량 (숫자)
 * @property {string} unit - 단위 (kg, g, 개 등)
 * @property {number} [originalAmount] - 당일 초기 사용량 (있으면 소비율 계산 가능)
 */

/**
 * @typedef {Object} TomorrowMenu
 * @property {string} menuName - 내일 메뉴명
 * @property {string[]} mainIngredients - 주요 식자재 목록
 */

/**
 * @typedef {Object} OrderPredictionRequest
 * @property {string} today_date - 오늘 날짜 (YYYY-MM-DD)
 * @property {string} today_menu_name - 오늘 메뉴명
 * @property {number} today_serving_count - 오늘 실제 식수
 * @property {IngredientLeftover[]} today_leftovers - 오늘 식자재 잔량 목록
 * @property {TomorrowMenu} tomorrow_menu - 내일 예정 메뉴
 * @property {number} tomorrow_expected_serving - 내일 예상 식수
 * @property {Object} [historical_data] - (선택) 과거 유사 메뉴 평균 소비량 데이터
 */

// ─── Function Calling 도구 정의 ────────────────────────────────────────────────
const ORDER_PREDICTION_TOOL = {
  name: 'calculate_ingredient_orders',
  description:
    '내일 단체급식 식단에 필요한 식자재 발주량을 계산한다. ' +
    '오늘 잔량, 내일 식수, 메뉴 특성을 고려하여 각 식자재의 필요 발주량과 신뢰도를 반환한다.',
  input_schema: {
    type: 'object',
    required: ['orders', 'summary', 'warnings'],
    properties: {
      orders: {
        type: 'array',
        description: '식자재별 발주 계획 목록',
        items: {
          type: 'object',
          required: ['ingredient_name', 'unit', 'current_stock', 'required_amount', 'order_amount', 'confidence', 'reason'],
          properties: {
            ingredient_name: {
              type: 'string',
              description: '식자재명',
            },
            unit: {
              type: 'string',
              description: '단위 (kg, g, 개, L 등)',
            },
            current_stock: {
              type: 'number',
              description: '현재 남은 재고량 (잔량)',
            },
            required_amount: {
              type: 'number',
              description: '내일 메뉴 제조에 필요한 총량',
            },
            order_amount: {
              type: 'number',
              description: '발주해야 할 수량 (= 필요량 - 현재 재고, 최소 0)',
            },
            safety_stock_buffer: {
              type: 'number',
              description: '안전재고 버퍼 (필요량의 10~15% 권장)',
            },
            confidence: {
              type: 'string',
              enum: ['high', 'medium', 'low'],
              description: '예측 신뢰도',
            },
            reason: {
              type: 'string',
              description: '발주량 산정 근거 (한국어, 1~2문장)',
            },
          },
        },
      },
      summary: {
        type: 'object',
        description: '전체 발주 요약',
        required: ['total_items', 'urgent_items', 'estimated_cost_note'],
        properties: {
          total_items: {
            type: 'number',
            description: '발주 필요 식자재 총 항목 수',
          },
          urgent_items: {
            type: 'array',
            items: { type: 'string' },
            description: '즉시 발주 필요한 식자재 목록 (재고가 필요량의 20% 미만)',
          },
          estimated_cost_note: {
            type: 'string',
            description: '비용 관련 메모 (한국어)',
          },
          overall_confidence: {
            type: 'string',
            enum: ['high', 'medium', 'low'],
          },
        },
      },
      warnings: {
        type: 'array',
        items: { type: 'string' },
        description: '주의사항 및 고려사항 목록 (한국어)',
      },
    },
  },
};

// ─── 프롬프트 템플릿 생성 함수 ────────────────────────────────────────────────
/**
 * @param {OrderPredictionRequest} data
 * @returns {string} 시스템 프롬프트
 */
function buildSystemPrompt() {
  return `당신은 단체급식 및 위탁급식 전문 영양사 AI 어시스턴트입니다.
매일 수백 명 분량의 식단을 관리하는 급식소의 식자재 발주량을 정밀하게 예측합니다.

발주량 계산 원칙:
1. 1인분 기준 표준 사용량을 메뉴 유형별로 추정합니다.
   - 주식(밥류): 쌀 90~100g/인
   - 탕/찌개류: 주재료 60~80g/인, 채소류 30~50g/인
   - 구이/볶음류: 주재료 100~150g/인
   - 반찬류: 재료별 30~60g/인

2. 오늘 잔량을 내일 재고로 활용 가능하지 않는 재료(부패 가능성 높은 신선재료)는
   보수적으로 계산합니다.

3. 안전재고 버퍼: 예측 필요량의 10~15% 추가 발주를 권장합니다.

4. 데이터가 부족한 항목은 confidence를 'low'로 표시하고 경고를 추가하세요.

항상 실용적이고, 급식소 현장에서 즉시 활용 가능한 수치를 제공하세요.`;
}

/**
 * @param {OrderPredictionRequest} data
 * @returns {string} 사용자 프롬프트
 */
function buildUserPrompt(data) {
  const leftoversText = data.today_leftovers
    .map((item) => {
      const consumption = item.originalAmount
        ? ` (오늘 소비율: ${Math.round(((item.originalAmount - item.amount) / item.originalAmount) * 100)}%)`
        : '';
      return `  - ${item.name}: 잔량 ${item.amount}${item.unit}${consumption}`;
    })
    .join('\n');

  const tomorrowIngredientsText = data.tomorrow_menu.mainIngredients.length > 0
    ? `예상 주요 식자재: ${data.tomorrow_menu.mainIngredients.join(', ')}`
    : '(주요 식자재 미지정 - AI가 메뉴명에서 추정)';

  const historicalText = data.historical_data
    ? `\n[과거 유사 메뉴 평균 데이터]\n${JSON.stringify(data.historical_data, null, 2)}`
    : '';

  return `[오늘 식단 정보]
날짜: ${data.today_date}
메뉴: ${data.today_menu_name}
실제 식수: ${data.today_serving_count}명

[오늘 식자재 잔량]
${leftoversText}

[내일 예정 메뉴]
메뉴명: ${data.tomorrow_menu.menuName}
예상 식수: ${data.tomorrow_expected_serving}명
${tomorrowIngredientsText}
${historicalText}

위 데이터를 기반으로 내일 필요한 식자재 발주량을 계산해 주세요.
잔량 재고를 최대한 활용하되, 신선도가 중요한 재료는 당일 발주를 권장해 주세요.`;
}

// ─── API 라우트 ────────────────────────────────────────────────────────────────

/**
 * POST /api/ai/order-prediction
 *
 * Request Body: OrderPredictionRequest
 * Response: { success: true, data: OrderPredictionResult }
 */
router.post('/order-prediction', async (req, res) => {
  try {
    const requestData = req.body;

    // 기본 입력 검증
    if (
      !requestData.today_menu_name ||
      !requestData.today_serving_count ||
      !requestData.tomorrow_menu ||
      !requestData.tomorrow_expected_serving
    ) {
      return res.status(400).json({
        success: false,
        error: '필수 입력값이 누락되었습니다 (today_menu_name, today_serving_count, tomorrow_menu, tomorrow_expected_serving).',
      });
    }

    if (!requestData.today_leftovers || requestData.today_leftovers.length === 0) {
      return res.status(400).json({
        success: false,
        error: '오늘 식자재 잔량 데이터(today_leftovers)가 필요합니다.',
      });
    }

    const systemPrompt = buildSystemPrompt();
    const userPrompt = buildUserPrompt(requestData);

    // Anthropic API 호출 (Function Calling)
    const response = await client.messages.create({
      model: 'claude-opus-4-5',
      max_tokens: 4096,
      system: systemPrompt,
      tools: [ORDER_PREDICTION_TOOL],
      tool_choice: { type: 'auto' },
      messages: [
        {
          role: 'user',
          content: userPrompt,
        },
      ],
    });

    // Function Call 결과 추출
    const toolUseBlock = response.content.find((block) => block.type === 'tool_use');
    if (!toolUseBlock || toolUseBlock.name !== 'calculate_ingredient_orders') {
      // 도구 호출이 없는 경우 텍스트 응답 반환
      const textBlock = response.content.find((block) => block.type === 'text');
      return res.json({
        success: true,
        data: null,
        rawText: textBlock?.text || '예측 결과를 생성할 수 없습니다.',
      });
    }

    const predictionResult = toolUseBlock.input;

    // 발주량이 0 이하인 항목 필터링 및 정제
    predictionResult.orders = predictionResult.orders.map((order) => ({
      ...order,
      order_amount: Math.max(0, order.order_amount),
      safety_stock_buffer: order.safety_stock_buffer || Math.round(order.required_amount * 0.12),
    }));

    return res.json({
      success: true,
      data: predictionResult,
      meta: {
        model: response.model,
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        generated_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('[OrderPrediction] 오류:', err);
    return res.status(500).json({
      success: false,
      error: '발주량 예측 중 서버 오류가 발생했습니다.',
      detail: process.env.NODE_ENV === 'development' ? err.message : undefined,
    });
  }
});

module.exports = router;

// ─── 입출력 스키마 예시 (문서화용) ────────────────────────────────────────────
/*

[REQUEST BODY 예시]
{
  "today_date": "2024-11-20",
  "today_menu_name": "된장찌개, 불고기, 콩나물무침, 깍두기",
  "today_serving_count": 350,
  "today_leftovers": [
    { "name": "쌀", "unit": "kg", "amount": 5.2, "originalAmount": 35 },
    { "name": "돼지고기", "unit": "g", "amount": 2300, "originalAmount": 52500 },
    { "name": "두부", "unit": "g", "amount": 1500, "originalAmount": 10000 },
    { "name": "배추", "unit": "kg", "amount": 0.8, "originalAmount": 6 },
    { "name": "콩나물", "unit": "g", "amount": 3200, "originalAmount": 7000 },
    { "name": "간장", "unit": "L", "amount": 2.1, "originalAmount": 3 },
    { "name": "된장", "unit": "kg", "amount": 0.6, "originalAmount": 2.5 }
  ],
  "tomorrow_menu": {
    "menuName": "김치찌개, 생선구이, 시금치나물, 깍두기",
    "mainIngredients": ["돼지고기", "김치", "고등어", "시금치", "쌀"]
  },
  "tomorrow_expected_serving": 380
}

[RESPONSE 예시]
{
  "success": true,
  "data": {
    "orders": [
      {
        "ingredient_name": "쌀",
        "unit": "kg",
        "current_stock": 5.2,
        "required_amount": 34.2,
        "order_amount": 29,
        "safety_stock_buffer": 4.1,
        "confidence": "high",
        "reason": "380명 기준 1인당 90g 소비 예상, 현재 재고 5.2kg 차감 후 29kg 발주 권장."
      },
      {
        "ingredient_name": "돼지고기(김치찌개용)",
        "unit": "g",
        "current_stock": 2300,
        "required_amount": 57000,
        "order_amount": 54700,
        "safety_stock_buffer": 6840,
        "confidence": "high",
        "reason": "김치찌개 1인당 150g 기준 380명분 57kg 필요. 잔여 2.3kg 활용 후 54.7kg 발주."
      },
      {
        "ingredient_name": "고등어",
        "unit": "g",
        "current_stock": 0,
        "required_amount": 60800,
        "order_amount": 60800,
        "safety_stock_buffer": 7296,
        "confidence": "medium",
        "reason": "생선구이용 고등어 1인당 160g 기준. 재고 없으므로 전량 발주 필요. 신선도 관리 주의."
      }
    ],
    "summary": {
      "total_items": 8,
      "urgent_items": ["고등어", "시금치"],
      "estimated_cost_note": "고등어, 시금치는 시세 변동이 크므로 당일 시장가 확인 후 발주 권장",
      "overall_confidence": "high"
    },
    "warnings": [
      "고등어는 당일 신선품으로 발주하고 냉동 보관 시 해동 절차를 준수하세요.",
      "오늘 돼지고기 잔량 2.3kg은 냉장 보관 가능하나 48시간 내 사용을 권장합니다.",
      "시금치는 잎채소로 부패 속도가 빠릅니다. 발주 후 즉일 입고 및 냉장 보관하세요."
    ]
  }
}

*/
