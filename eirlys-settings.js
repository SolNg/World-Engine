// eirlys-settings.js — Cấu hình của Eirlys, người quản gia đọc được cả hai công cụ
window.EIRLYS_SETTINGS = (function() {
  const STORAGE_KEY = 'eirlys_settings';
  const VERSION = '1.0.0';

  // Nguồn API: Eirlys hiếm khi cần cấu hình riêng — mượn của engine nào đang dùng được là xong.
  // Bắt người dùng khai lại khoá lần thứ ba chỉ để hỏi vài câu là thừa.
  const API_SOURCES = ['npc', 'world', 'own'];
  const DETAIL_LEVELS = ['gọn', 'đủ'];

  const DEFAULTS = {
    engineEnabled: true,

    // ===== Nguồn API =====
    apiSource: 'npc',
    apiUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.7,
    maxTokens: 4000,
    apiAutoRetries: 1,

    // ===== Quyền hạn =====
    // Kỹ năng ĐỌC chạy ngay vì không đổi gì cả. Kỹ năng SỬA thì luôn phải người chơi bấm duyệt,
    // kể cả khi bật công tắc này — công tắc chỉ quyết định Eirlys có được ĐỀ NGHỊ hay không.
    allowRead: true,
    allowActions: true,

    // ===== Ngữ cảnh gửi kèm =====
    contextDetail: 'gọn',
    historyLimit: 12,
    knowledgeLimit: 6,

    // ===== Trình bày =====
    showMood: true,
    tonePrompt: ''
  };

  const clampInt = (value, min, max, fallback) => {
    const parsed = parseInt(value);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  };
  const clampFloat = (value, min, max, fallback) => {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  };
  const pick = (value, list, fallback) => list.includes(value) ? value : fallback;

  function normalizeSettings(value) {
    const merged = { ...DEFAULTS, ...(value || {}) };
    return {
      ...merged,
      apiSource: pick(merged.apiSource, API_SOURCES, DEFAULTS.apiSource),
      contextDetail: pick(merged.contextDetail, DETAIL_LEVELS, DEFAULTS.contextDetail),
      temperature: clampFloat(merged.temperature, 0, 2, DEFAULTS.temperature),
      maxTokens: clampInt(merged.maxTokens, 256, 65000, DEFAULTS.maxTokens),
      apiAutoRetries: clampInt(merged.apiAutoRetries, 0, 5, DEFAULTS.apiAutoRetries),
      historyLimit: clampInt(merged.historyLimit, 0, 50, DEFAULTS.historyLimit),
      knowledgeLimit: clampInt(merged.knowledgeLimit, 0, 20, DEFAULTS.knowledgeLimit)
    };
  }

  let cache = null;

  function getSettings(fresh) {
    if (cache && !fresh) return cache;
    let raw = null;
    try { raw = window.WORLD_ENGINE_STORE?.getItem(STORAGE_KEY); } catch (error) { raw = null; }
    let parsed = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch (error) { parsed = null; }
    cache = normalizeSettings(parsed);
    return cache;
  }

  function saveSettings(value) {
    cache = normalizeSettings(value);
    window.WORLD_ENGINE_STORE?.setItem(STORAGE_KEY, JSON.stringify(cache));
    return cache;
  }

  function patchSettings(patch) {
    return saveSettings({ ...getSettings(true), ...(patch || {}) });
  }

  function resetSettings() {
    return saveSettings({ ...DEFAULTS });
  }

  // Cấu hình API thật sự dùng để gọi. Mượn thì lấy nguyên khối của engine kia, kể cả số lần thử lại
  // và thời gian chờ — nửa mượn nửa tự khai là kiểu cấu hình khó gỡ lỗi nhất.
  function resolveApi(st) {
    const settings = st || getSettings();
    if (settings.apiSource === 'own') return { ...settings, source: 'own' };

    const borrowed = settings.apiSource === 'world'
      ? window.WORLD_ENGINE_API?.getSettings?.(true)
      : window.NPC_ENGINE_SETTINGS?.getSettings?.(true);

    if (!borrowed || !String(borrowed.apiUrl || '').trim()) {
      return { ...settings, source: settings.apiSource, missing: true };
    }
    return {
      ...settings,
      apiUrl: borrowed.apiUrl,
      apiKey: borrowed.apiKey,
      model: borrowed.model,
      apiTimeoutMs: borrowed.apiTimeoutMs,
      source: settings.apiSource
    };
  }

  return {
    VERSION,
    STORAGE_KEY,
    DEFAULTS,
    API_SOURCES,
    DETAIL_LEVELS,
    getSettings,
    saveSettings,
    patchSettings,
    resetSettings,
    normalizeSettings,
    resolveApi
  };
})();
