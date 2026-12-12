'use strict';

/* =========================================================
 * ImageCombine4 メイン処理
 * 画像の読込・並べ替え・横方向結合・ダウンロードを担当
 * ========================================================= */

// ===== 定数 =====
// Canvas の安全な上限（ブラウザ差を考慮した目安）
const MAX_CANVAS_SIDE = 32767;
const MAX_CANVAS_AREA = 268435456;

// 出力形式ごとの拡張子
const EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

// ===== 状態 =====
// 結合対象の画像リスト（並び順＝結合順）
// 各要素: { id, name, url, img, width, height }
let items = [];
let nextId = 1;
let pasteCount = 0;
// リスト内ドラッグ中の要素ID（ファイルドロップと区別するため）
let draggingId = null;
// 背景色（null の時は透明）
let bgValue = null;

// ===== DOM 参照 =====
const $ = (id) => document.getElementById(id);
const dropZone = $('dropZone');
const fileInput = $('fileInput');
const imageList = $('imageList');
const countLabel = $('countLabel');
const clearBtn = $('clearBtn');
const heightMode = $('heightMode');
const alignRow = $('alignRow');
const vAlign = $('vAlign');
const gapInput = $('gap');
const bgOptions = $('bgOptions');
const bgButtons = Array.from(bgOptions.querySelectorAll('.bg-option'));
const bgCode = $('bgCode');
const formatSelect = $('format');
const qualityRow = $('qualityRow');
const qualityInput = $('quality');
const qualityLabel = $('qualityLabel');
const canvas = $('canvas');
const sizeLabel = $('sizeLabel');
const downloadBtn = $('downloadBtn');
const message = $('message');

/* ---------------------------------------------------------
 * 画像の読込
 * --------------------------------------------------------- */

// ファイル1件を Image として読み込む（失敗時は null）
function loadImage(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ url, img });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

// 複数ファイルを選択順のままリスト末尾へ追加する
async function addFiles(fileList) {
  // 画像ファイルのみ対象
  const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
  if (files.length === 0) return;

  // 並列で読み込み、順序は元の並びを維持
  const results = await Promise.all(files.map(loadImage));
  const failed = [];

  results.forEach((res, i) => {
    const file = files[i];
    if (!res) {
      failed.push(file.name);
      return;
    }
    // クリップボード由来は名前が汎用的なので連番を付与
    const name = file.name && file.name !== 'image.png'
      ? file.name
      : `貼り付け画像 ${++pasteCount}`;
    items.push({
      id: nextId++,
      name,
      url: res.url,
      img: res.img,
      width: res.img.naturalWidth,
      height: res.img.naturalHeight,
    });
  });

  refresh();
  if (failed.length > 0) {
    showMessage(`読み込めなかった画像があります: ${failed.join(', ')}`);
  }
}

/* ---------------------------------------------------------
 * リスト操作
 * --------------------------------------------------------- */

// 指定位置の要素を移動する
function moveItem(from, to) {
  if (from === to || to < 0 || to >= items.length) return;
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  refresh();
}

// 指定IDの画像を削除する（Object URL も解放）
function removeItem(id) {
  const idx = items.findIndex((it) => it.id === id);
  if (idx < 0) return;
  URL.revokeObjectURL(items[idx].url);
  items.splice(idx, 1);
  refresh();
}

// 全画像を削除する
function clearItems() {
  items.forEach((it) => URL.revokeObjectURL(it.url));
  items = [];
  refresh();
}

// 画像リストの表示を再構築する
function renderList() {
  imageList.innerHTML = '';

  items.forEach((it, i) => {
    const li = document.createElement('li');
    li.className = 'image-item';
    li.draggable = true;
    li.dataset.id = it.id;

    // 番号・サムネイル・情報・操作ボタン
    li.innerHTML = `
      <span class="index">${i + 1}</span>
      <img alt="">
      <div class="info">
        <div class="name"></div>
        <div class="dim">${it.width} × ${it.height}</div>
      </div>
      <div class="actions">
        <button type="button" class="btn-icon" data-act="left" title="前へ">◀</button>
        <button type="button" class="btn-icon" data-act="right" title="後へ">▶</button>
        <button type="button" class="btn-icon delete" data-act="delete" title="削除">✕</button>
      </div>`;
    li.querySelector('img').src = it.url;
    // ファイル名は textContent で設定（HTML として解釈させない）
    const nameEl = li.querySelector('.name');
    nameEl.textContent = it.name;
    nameEl.title = it.name;

    // 先頭・末尾では移動ボタンを無効化
    li.querySelector('[data-act="left"]').disabled = i === 0;
    li.querySelector('[data-act="right"]').disabled = i === items.length - 1;

    imageList.appendChild(li);
  });

  countLabel.textContent = `${items.length}枚`;
  clearBtn.disabled = items.length === 0;
}

// リスト内ボタンのクリック処理（イベント委譲）
imageList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = Number(btn.closest('.image-item').dataset.id);
  const idx = items.findIndex((it) => it.id === id);

  switch (btn.dataset.act) {
    case 'left': moveItem(idx, idx - 1); break;
    case 'right': moveItem(idx, idx + 1); break;
    case 'delete': removeItem(id); break;
  }
});

/* ---------------------------------------------------------
 * リスト内ドラッグ＆ドロップによる並べ替え
 * --------------------------------------------------------- */

// ドロップ位置表示用のクラスをすべて外す
function clearDropMarkers() {
  imageList.querySelectorAll('.drop-before, .drop-after')
    .forEach((el) => el.classList.remove('drop-before', 'drop-after'));
}

// ポインタが要素の上半分か下半分かを判定
function isUpperHalf(e, el) {
  const rect = el.getBoundingClientRect();
  return e.clientY < rect.top + rect.height / 2;
}

imageList.addEventListener('dragstart', (e) => {
  const li = e.target.closest('.image-item');
  if (!li) return;
  draggingId = Number(li.dataset.id);
  li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  // Firefox ではデータ設定が必須
  e.dataTransfer.setData('text/plain', String(draggingId));
});

imageList.addEventListener('dragover', (e) => {
  if (draggingId === null) return;
  const li = e.target.closest('.image-item');
  if (!li) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  clearDropMarkers();
  li.classList.add(isUpperHalf(e, li) ? 'drop-before' : 'drop-after');
});

imageList.addEventListener('drop', (e) => {
  if (draggingId === null) return;
  const li = e.target.closest('.image-item');
  e.preventDefault();
  e.stopPropagation();
  if (!li) return;

  // 移動元・移動先インデックスを算出
  const from = items.findIndex((it) => it.id === draggingId);
  let to = items.findIndex((it) => it.id === Number(li.dataset.id));
  if (!isUpperHalf(e, li)) to += 1;
  // 自身より後ろへ移動する場合は取り除いた分を補正
  if (from < to) to -= 1;
  moveItem(from, to);
});

imageList.addEventListener('dragend', () => {
  draggingId = null;
  clearDropMarkers();
  imageList.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
});

/* ---------------------------------------------------------
 * 結合処理
 * --------------------------------------------------------- */

// 現在の設定値を取得する
function getSettings() {
  const format = formatSelect.value;
  return {
    heightMode: heightMode.value,
    vAlign: vAlign.value,
    gap: Math.max(0, Math.floor(Number(gapInput.value) || 0)),
    // JPEG は透明非対応のため、透明指定時は白で塗りつぶす
    background: bgValue ?? (format === 'image/jpeg' ? '#ffffff' : null),
    format,
    quality: Number(qualityInput.value),
  };
}

// 各画像の描画サイズ・位置と全体サイズを計算する
function computeLayout(settings) {
  const heights = items.map((it) => it.height);
  let targetH = null;
  if (settings.heightMode === 'max') targetH = Math.max(...heights);
  if (settings.heightMode === 'min') targetH = Math.min(...heights);

  // 高さ揃え時はアスペクト比を維持して拡縮
  const sizes = items.map((it) => {
    if (targetH === null) return { w: it.width, h: it.height };
    return { w: Math.max(1, Math.round(it.width * targetH / it.height)), h: targetH };
  });

  const totalH = Math.max(...sizes.map((s) => s.h));
  const totalW = sizes.reduce((sum, s) => sum + s.w, 0) + settings.gap * (items.length - 1);

  // 左から順に配置位置を決定
  let x = 0;
  const placements = sizes.map((s) => {
    let y = 0;
    if (settings.vAlign === 'center') y = Math.round((totalH - s.h) / 2);
    if (settings.vAlign === 'bottom') y = totalH - s.h;
    const p = { x, y, w: s.w, h: s.h };
    x += s.w + settings.gap;
    return p;
  });

  return { width: totalW, height: totalH, placements };
}

// 結合結果を canvas に描画する
function render() {
  message.textContent = '';

  // 画像なし時は空表示
  if (items.length === 0) {
    canvas.hidden = true;
    sizeLabel.textContent = '';
    downloadBtn.disabled = true;
    return;
  }

  const settings = getSettings();
  const layout = computeLayout(settings);
  sizeLabel.textContent = `${layout.width} × ${layout.height} px`;

  // Canvas サイズ上限チェック
  if (layout.width > MAX_CANVAS_SIDE || layout.height > MAX_CANVAS_SIDE
      || layout.width * layout.height > MAX_CANVAS_AREA) {
    canvas.hidden = true;
    downloadBtn.disabled = true;
    showMessage('出力サイズがブラウザの上限を超えています。画像数や高さ揃えの設定を見直してください。');
    return;
  }

  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';

  // 背景の塗りつぶし（透明指定時はクリアのみ）
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (settings.background) {
    ctx.fillStyle = settings.background;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }

  // 各画像を配置位置に描画
  items.forEach((it, i) => {
    const p = layout.placements[i];
    ctx.drawImage(it.img, p.x, p.y, p.w, p.h);
  });

  canvas.hidden = false;
  downloadBtn.disabled = false;
}

/* ---------------------------------------------------------
 * ダウンロード
 * --------------------------------------------------------- */

// 日時から YYYYMMDD_HHMMSS 形式の文字列を作る
function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// canvas の内容を指定形式でファイル保存する
function download() {
  const { format, quality } = getSettings();
  canvas.toBlob((blob) => {
    if (!blob) {
      showMessage('画像の生成に失敗しました。');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `combined_${timestamp()}.${EXTENSIONS[format]}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // ダウンロード開始後に URL を解放
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, format, quality);
}

/* ---------------------------------------------------------
 * 共通処理
 * --------------------------------------------------------- */

// エラーメッセージを表示する
function showMessage(text) {
  message.textContent = text;
}

// 設定項目の表示状態を現在値に合わせる
function updateSettingsUI() {
  // 縦位置は高さ揃えなしの時のみ有効
  alignRow.hidden = heightMode.value !== 'none';
  // 背景ボタンの選択状態を反映
  bgButtons.forEach((btn) => {
    btn.setAttribute('aria-pressed', String((btn.dataset.bg || null) === bgValue));
  });
  // 品質は非可逆形式の時のみ表示
  qualityRow.hidden = formatSelect.value === 'image/png';
  qualityLabel.textContent = Number(qualityInput.value).toFixed(2);
}

// リスト・設定・プレビューをまとめて更新する
function refresh() {
  updateSettingsUI();
  renderList();
  render();
}

/* ---------------------------------------------------------
 * イベント登録
 * --------------------------------------------------------- */

// ドロップエリアのクリック・キー操作でファイル選択を開く
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});

// ファイル選択後に追加（同じファイルを再選択できるよう値をリセット）
fileInput.addEventListener('change', () => {
  addFiles(fileInput.files);
  fileInput.value = '';
});

// ページ全体でファイルのドロップを受け付ける（ブラウザでファイルが開かれるのを防止）
document.addEventListener('dragover', (e) => {
  if (draggingId !== null) return;
  e.preventDefault();
  dropZone.classList.add('dragover');
});
document.addEventListener('dragleave', (e) => {
  // ウィンドウ外へ出た時のみ強調表示を解除
  if (e.relatedTarget === null) dropZone.classList.remove('dragover');
});
document.addEventListener('drop', (e) => {
  if (draggingId !== null) return;
  e.preventDefault();
  dropZone.classList.remove('dragover');
  if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
});

// クリップボードからの貼り付け
document.addEventListener('paste', (e) => {
  const files = Array.from(e.clipboardData?.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (files.length > 0) {
    e.preventDefault();
    addFiles(files);
  }
});

clearBtn.addEventListener('click', clearItems);
downloadBtn.addEventListener('click', download);

// 設定変更時は即時再描画
[heightMode, vAlign, gapInput, formatSelect, qualityInput]
  .forEach((el) => el.addEventListener('input', () => {
    updateSettingsUI();
    render();
  }));

// カラーコードを #rrggbb 形式に正規化する（不正な値は null）
function normalizeColorCode(text) {
  const m = text.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let hex = m[1].toLowerCase();
  // 3桁表記は6桁に展開
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  return `#${hex}`;
}

// 背景ボタン押下で背景色を切り替え（data-bg が空なら透明）
bgButtons.forEach((btn) => btn.addEventListener('click', () => {
  bgValue = btn.dataset.bg || null;
  // 入力欄にも選択した色を反映（透明時は空欄）
  bgCode.value = bgValue ?? '';
  bgCode.classList.remove('invalid');
  updateSettingsUI();
  render();
}));

// カラーコード入力：正しい値の時のみ背景色に反映
bgCode.addEventListener('input', () => {
  const color = normalizeColorCode(bgCode.value);
  // 空欄は未入力として赤枠にしない
  bgCode.classList.toggle('invalid', color === null && bgCode.value.trim() !== '');
  if (color === null) return;
  bgValue = color;
  updateSettingsUI();
  render();
});

// 初期表示
refresh();
