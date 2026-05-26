/**
 * MealFlow - MealRecordForm Component
 *
 * 기능:
 *   - 식단 사진 촬영/업로드 (카메라 우선, 갤러리 폴백)
 *   - 메뉴명, 식수(인원수), 식자재 잔량 입력
 *   - 오프라인 무관하게 즉시 IndexedDB에 저장
 *   - 저장 성공 즉시 "저장 완료 ✓" UX 피드백
 */

import React, { useState, useRef, useCallback } from 'react';
import { saveRecord, saveImage } from '../db/database';

const MEAL_TYPES = ['조식', '중식', '석식', '간식'];

const INGREDIENT_TEMPLATES = [
  { name: '쌀', unit: 'kg' },
  { name: '닭고기', unit: 'g' },
  { name: '돼지고기', unit: 'g' },
  { name: '두부', unit: 'g' },
  { name: '배추', unit: 'kg' },
  { name: '당근', unit: 'g' },
  { name: '양파', unit: 'g' },
  { name: '감자', unit: 'g' },
];

function IngredientRow({ ingredient, index, onChange, onRemove }) {
  return (
    <div
      style={{
        display: 'flex',
        gap: '8px',
        alignItems: 'center',
        padding: '8px',
        background: '#F9FAFB',
        borderRadius: '8px',
        marginBottom: '6px',
      }}
    >
      <input
        type="text"
        value={ingredient.name}
        onChange={(e) => onChange(index, 'name', e.target.value)}
        placeholder="식자재명"
        style={{
          flex: 2,
          padding: '10px 12px',
          fontSize: '15px',
          border: '1.5px solid #E5E7EB',
          borderRadius: '8px',
          background: '#fff',
          minHeight: '48px',
        }}
      />
      <input
        type="number"
        value={ingredient.leftoverAmount}
        onChange={(e) => onChange(index, 'leftoverAmount', e.target.value)}
        placeholder="잔량"
        min="0"
        style={{
          flex: 1,
          padding: '10px 8px',
          fontSize: '15px',
          border: '1.5px solid #E5E7EB',
          borderRadius: '8px',
          background: '#fff',
          minHeight: '48px',
          textAlign: 'right',
        }}
      />
      <span style={{ fontSize: '13px', color: '#6B7280', minWidth: '28px' }}>
        {ingredient.unit}
      </span>
      <button
        type="button"
        onClick={() => onRemove(index)}
        style={{
          width: '36px',
          height: '36px',
          borderRadius: '8px',
          border: 'none',
          background: '#FEE2E2',
          color: '#EF4444',
          fontSize: '18px',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
        aria-label="식자재 삭제"
      >
        ×
      </button>
    </div>
  );
}

export function MealRecordForm({ onSaved }) {
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const [imagePreview, setImagePreview] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [mealType, setMealType] = useState('중식');
  const [menuName, setMenuName] = useState('');
  const [servingCount, setServingCount] = useState('');
  const [leftoverNotes, setLeftoverNotes] = useState('');
  const [ingredients, setIngredients] = useState([
    { name: '쌀', unit: 'kg', leftoverAmount: '' },
    { name: '주재료', unit: 'g', leftoverAmount: '' },
  ]);

  const [status, setStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [errorMsg, setErrorMsg] = useState('');

  // ── 이미지 처리 ──────────────────────────────────────────────────────────

  const handleImageChange = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 10MB 제한
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('이미지 크기는 10MB 이하여야 합니다.');
      return;
    }

    setImageFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setImagePreview(reader.result);
    reader.readAsDataURL(file);
    setErrorMsg('');
  }, []);

  const removeImage = useCallback(() => {
    setImagePreview(null);
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  }, []);

  // ── 식자재 관리 ──────────────────────────────────────────────────────────

  const addIngredient = useCallback(() => {
    setIngredients((prev) => [...prev, { name: '', unit: 'g', leftoverAmount: '' }]);
  }, []);

  const removeIngredient = useCallback((index) => {
    setIngredients((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const updateIngredient = useCallback((index, field, value) => {
    setIngredients((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  }, []);

  const applyTemplate = useCallback((template) => {
    setIngredients((prev) => {
      const exists = prev.find((i) => i.name === template.name);
      if (exists) return prev;
      return [...prev, { name: template.name, unit: template.unit, leftoverAmount: '' }];
    });
  }, []);

  // ── 저장 ─────────────────────────────────────────────────────────────────

  const handleSubmit = useCallback(async () => {
    if (!menuName.trim()) {
      setErrorMsg('메뉴명을 입력해 주세요.');
      return;
    }
    if (!servingCount || Number(servingCount) <= 0) {
      setErrorMsg('식수(인원수)를 올바르게 입력해 주세요.');
      return;
    }

    setStatus('saving');
    setErrorMsg('');

    try {
      const today = new Date().toISOString().split('T')[0];

      // 1. 레코드 저장 (즉시 IndexedDB)
      const recordId = await saveRecord({
        date: today,
        mealType,
        menuName: menuName.trim(),
        servingCount: Number(servingCount),
        ingredients: ingredients.filter((i) => i.name.trim()),
        leftoverNotes: leftoverNotes.trim(),
      });

      // 2. 이미지 저장 (있을 경우)
      if (imageFile) {
        await saveImage(recordId, imageFile, imageFile.name);
      }

      // 3. 즉시 "저장 완료" 피드백 (네트워크 무관)
      setStatus('saved');

      // 4. 폼 리셋
      setTimeout(() => {
        setStatus('idle');
        setMenuName('');
        setServingCount('');
        setLeftoverNotes('');
        setIngredients([
          { name: '쌀', unit: 'kg', leftoverAmount: '' },
          { name: '주재료', unit: 'g', leftoverAmount: '' },
        ]);
        removeImage();
        onSaved?.();
      }, 1800);
    } catch (err) {
      console.error('저장 실패:', err);
      setStatus('error');
      setErrorMsg('저장 중 오류가 발생했습니다. 다시 시도해 주세요.');
    }
  }, [menuName, servingCount, mealType, ingredients, leftoverNotes, imageFile, removeImage, onSaved]);

  // ─────────────────────────────────────────────────────────────────────────

  const isSaving = status === 'saving';
  const isSaved = status === 'saved';

  return (
    <div
      style={{
        maxWidth: '680px',
        margin: '0 auto',
        background: '#FFFFFF',
        borderRadius: '16px',
        border: '1px solid #E5E7EB',
        overflow: 'hidden',
      }}
    >
      {/* 헤더 */}
      <div
        style={{
          padding: '20px 24px 16px',
          borderBottom: '1px solid #F3F4F6',
          background: 'linear-gradient(135deg, #1E3A5F 0%, #2563EB 100%)',
        }}
      >
        <h2 style={{ margin: 0, color: '#fff', fontSize: '18px', fontWeight: 700 }}>
          🍽 오늘의 식단 기록
        </h2>
        <p style={{ margin: '4px 0 0', color: '#93C5FD', fontSize: '13px' }}>
          {new Date().toLocaleDateString('ko-KR', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            weekday: 'short',
          })}
        </p>
      </div>

      <div style={{ padding: '20px 24px' }}>
        {/* 식사 유형 탭 */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
          {MEAL_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setMealType(type)}
              style={{
                flex: 1,
                minWidth: '64px',
                padding: '12px 8px',
                borderRadius: '10px',
                border: mealType === type ? '2px solid #2563EB' : '1.5px solid #E5E7EB',
                background: mealType === type ? '#EFF6FF' : '#F9FAFB',
                color: mealType === type ? '#1D4ED8' : '#6B7280',
                fontWeight: mealType === type ? 700 : 400,
                fontSize: '15px',
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              {type}
            </button>
          ))}
        </div>

        {/* 사진 업로드 영역 */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px', color: '#374151' }}>
            식단 사진
          </label>

          {imagePreview ? (
            <div style={{ position: 'relative', borderRadius: '12px', overflow: 'hidden' }}>
              <img
                src={imagePreview}
                alt="식단 미리보기"
                style={{ width: '100%', maxHeight: '220px', objectFit: 'cover', display: 'block' }}
              />
              <button
                type="button"
                onClick={removeImage}
                style={{
                  position: 'absolute',
                  top: '8px',
                  right: '8px',
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(0,0,0,0.6)',
                  color: '#fff',
                  fontSize: '18px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                aria-label="사진 삭제"
              >
                ×
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '10px' }}>
              {/* 카메라 촬영 */}
              <label
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '24px 16px',
                  border: '2px dashed #93C5FD',
                  borderRadius: '12px',
                  background: '#EFF6FF',
                  cursor: 'pointer',
                  minHeight: '100px',
                }}
              >
                <span style={{ fontSize: '32px' }}>📷</span>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#2563EB' }}>카메라 촬영</span>
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageChange}
                  style={{ display: 'none' }}
                />
              </label>

              {/* 갤러리 선택 */}
              <label
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '24px 16px',
                  border: '2px dashed #D1D5DB',
                  borderRadius: '12px',
                  background: '#F9FAFB',
                  cursor: 'pointer',
                  minHeight: '100px',
                }}
              >
                <span style={{ fontSize: '32px' }}>🖼</span>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#6B7280' }}>갤러리 선택</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageChange}
                  style={{ display: 'none' }}
                />
              </label>
            </div>
          )}
        </div>

        {/* 메뉴명 */}
        <div style={{ marginBottom: '16px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px', color: '#374151' }}>
            메뉴명 <span style={{ color: '#EF4444' }}>*</span>
          </label>
          <input
            type="text"
            value={menuName}
            onChange={(e) => setMenuName(e.target.value)}
            placeholder="예: 된장찌개, 불고기, 잡채 등"
            style={{
              width: '100%',
              padding: '14px 16px',
              fontSize: '16px',
              border: '1.5px solid #E5E7EB',
              borderRadius: '10px',
              background: '#fff',
              boxSizing: 'border-box',
              minHeight: '52px',
            }}
          />
        </div>

        {/* 식수 */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px', color: '#374151' }}>
            오늘 식수(인원수) <span style={{ color: '#EF4444' }}>*</span>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="number"
              value={servingCount}
              onChange={(e) => setServingCount(e.target.value)}
              placeholder="0"
              min="1"
              style={{
                flex: 1,
                padding: '14px 16px',
                fontSize: '22px',
                fontWeight: 700,
                border: '1.5px solid #E5E7EB',
                borderRadius: '10px',
                background: '#fff',
                textAlign: 'center',
                minHeight: '56px',
              }}
            />
            <span style={{ fontSize: '16px', color: '#6B7280', fontWeight: 500 }}>명</span>
          </div>
        </div>

        {/* 식자재 잔량 */}
        <div style={{ marginBottom: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <label style={{ fontWeight: 600, fontSize: '14px', color: '#374151' }}>
              식자재 잔량 기록
            </label>
            <button
              type="button"
              onClick={addIngredient}
              style={{
                padding: '6px 14px',
                fontSize: '13px',
                fontWeight: 600,
                color: '#2563EB',
                background: '#EFF6FF',
                border: '1.5px solid #BFDBFE',
                borderRadius: '8px',
                cursor: 'pointer',
              }}
            >
              + 추가
            </button>
          </div>

          {/* 빠른 추가 템플릿 */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
            {INGREDIENT_TEMPLATES.map((tmpl) => (
              <button
                key={tmpl.name}
                type="button"
                onClick={() => applyTemplate(tmpl)}
                style={{
                  padding: '5px 12px',
                  fontSize: '12px',
                  color: '#374151',
                  background: '#F3F4F6',
                  border: '1px solid #E5E7EB',
                  borderRadius: '20px',
                  cursor: 'pointer',
                }}
              >
                {tmpl.name}
              </button>
            ))}
          </div>

          {ingredients.map((ing, idx) => (
            <IngredientRow
              key={idx}
              ingredient={ing}
              index={idx}
              onChange={updateIngredient}
              onRemove={removeIngredient}
            />
          ))}
        </div>

        {/* 잔반 메모 */}
        <div style={{ marginBottom: '24px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '14px', color: '#374151' }}>
            잔반 특이사항 (선택)
          </label>
          <textarea
            value={leftoverNotes}
            onChange={(e) => setLeftoverNotes(e.target.value)}
            placeholder="예: 김치찌개 잔반 많음, 고등어구이 인기"
            rows={3}
            style={{
              width: '100%',
              padding: '12px 16px',
              fontSize: '15px',
              border: '1.5px solid #E5E7EB',
              borderRadius: '10px',
              background: '#fff',
              resize: 'vertical',
              boxSizing: 'border-box',
              fontFamily: 'inherit',
              lineHeight: '1.5',
            }}
          />
        </div>

        {/* 에러 메시지 */}
        {errorMsg && (
          <div
            style={{
              padding: '12px 16px',
              marginBottom: '16px',
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              borderRadius: '10px',
              color: '#DC2626',
              fontSize: '14px',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* 저장 버튼 */}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSaving || isSaved}
          style={{
            width: '100%',
            padding: '18px',
            fontSize: '17px',
            fontWeight: 700,
            color: '#fff',
            background: isSaved
              ? 'linear-gradient(135deg, #059669, #10B981)'
              : isSaving
              ? '#93C5FD'
              : 'linear-gradient(135deg, #1E3A5F, #2563EB)',
            border: 'none',
            borderRadius: '12px',
            cursor: isSaving || isSaved ? 'default' : 'pointer',
            minHeight: '60px',
            transition: 'all 0.2s',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
          }}
        >
          {isSaved ? (
            <>
              <span style={{ fontSize: '20px' }}>✓</span>
              저장 완료
            </>
          ) : isSaving ? (
            <>
              <span
                style={{
                  display: 'inline-block',
                  width: '18px',
                  height: '18px',
                  border: '3px solid rgba(255,255,255,0.3)',
                  borderTopColor: '#fff',
                  borderRadius: '50%',
                  animation: 'spin 0.7s linear infinite',
                }}
              />
              저장 중...
            </>
          ) : (
            '저장하기'
          )}
        </button>

        <p style={{ textAlign: 'center', fontSize: '12px', color: '#9CA3AF', marginTop: '10px' }}>
          오프라인 상태에서도 기기에 안전하게 저장됩니다
        </p>
      </div>

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
