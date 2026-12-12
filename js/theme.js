'use strict';

/* =========================================================
 * テーマ切替処理
 * ライト / ダークの切替と選択状態の保存を担当
 * 描画前に適用してちらつきを防ぐため、<head> で同期読込する
 * ========================================================= */

(() => {
  // 保存キー
  const STORAGE_KEY = 'imagesider-theme';
  const root = document.documentElement;

  // 保存済みテーマを取得する（file:// 等で利用不可の場合は null）
  function loadTheme() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  // テーマを保存する（失敗しても動作は継続）
  function saveTheme(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* 保存不可の環境では何もしない */
    }
  }

  // 初期テーマ：保存値 → OS 設定 → ライト の順で決定
  function initialTheme() {
    const saved = loadTheme();
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  // ボタンの説明文を現在のテーマに合わせる（アイコンは CSS で出し分け）
  function updateButton(btn, theme) {
    const isDark = theme === 'dark';
    const label = isDark ? 'ライトテーマに切替' : 'ダークテーマに切替';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(isDark));
  }

  // 描画前にテーマを適用
  root.dataset.theme = initialTheme();

  // DOM 構築後に切替ボタンを登録
  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('themeBtn');
    if (!btn) return;
    updateButton(btn, root.dataset.theme);

    btn.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      saveTheme(next);
      updateButton(btn, next);
    });
  });
})();
