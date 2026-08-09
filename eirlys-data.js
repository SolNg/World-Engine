// eirlys-data.js — Hội thoại và mẩu ghi chú của Eirlys, tách riêng theo từng cuộc trò chuyện
window.EIRLYS_DATA = (function() {
  const HISTORY_PREFIX = 'eirlys_history_';
  const NOTE_PREFIX = 'eirlys_notes_';
  const VERSION = '1.0.0';

  // Trần cứng để bản lưu không phình theo thời gian. Hội thoại với quản gia là thứ dùng xong bỏ,
  // không phải hồ sơ cần giữ đời đời như trạng thái nhân vật.
  const HISTORY_LIMIT = 60;
  const NOTE_LIMIT = 40;

  const MOODS = ['ngồi yên', 'đang tra', 'đang ghi', 'chưa rõ', 'xong rồi', 'đang chờ'];

  const clean = value => String(value == null ? '' : value).trim();
  const asArray = value => Array.isArray(value) ? value : [];

  function getChatId() {
    return window.WORLD_ENGINE_CORE?.getChatId?.() || 'default';
  }

  function key(prefix) { return prefix + getChatId(); }

  function parse(raw, fallback) {
    if (!raw) return fallback;
    try {
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value : fallback;
    } catch (error) { return fallback; }
  }

  // ========== Hội thoại ==========

  function newTurn(seed) {
    const source = seed || {};
    return {
      role: source.role === 'eirlys' ? 'eirlys' : 'người chơi',
      text: clean(source.text),
      mood: MOODS.includes(source.mood) ? source.mood : '',
      // Kỹ năng đã chạy trong lượt đó, giữ lại để người chơi soi được Eirlys đã đọc những gì.
      used: asArray(source.used).map(clean).filter(Boolean),
      at: Number.isFinite(Number(source.at)) ? Number(source.at) : Date.now()
    };
  }

  function loadHistory() {
    return parse(window.WORLD_ENGINE_STORE?.getItem(key(HISTORY_PREFIX)), []).map(newTurn);
  }

  function saveHistory(list) {
    const payload = asArray(list).map(newTurn).slice(-HISTORY_LIMIT);
    window.WORLD_ENGINE_STORE?.setItem(key(HISTORY_PREFIX), JSON.stringify(payload));
    return payload;
  }

  function appendTurn(turn) {
    const history = loadHistory();
    history.push(newTurn(turn));
    return saveHistory(history);
  }

  function clearHistory() {
    window.WORLD_ENGINE_STORE?.removeItem(key(HISTORY_PREFIX));
  }

  // ========== Mẩu ghi chú ==========
  // Thứ đáng nhớ giữa các lượt hỏi đáp: người chơi dặn gì, Eirlys phát hiện gì. Tách khỏi hội thoại
  // vì hội thoại bị cắt theo trần, còn ghi chú thì người chơi tự quyết khi nào bỏ.

  function newNote(seed) {
    const source = seed || {};
    return {
      id: clean(source.id),
      text: clean(source.text),
      from: source.from === 'eirlys' ? 'eirlys' : 'người chơi',
      at: Number.isFinite(Number(source.at)) ? Number(source.at) : Date.now()
    };
  }

  function loadNotes() {
    return parse(window.WORLD_ENGINE_STORE?.getItem(key(NOTE_PREFIX)), []).map(newNote);
  }

  function saveNotes(list) {
    const payload = asArray(list).map(newNote).filter(note => note.text).slice(-NOTE_LIMIT);
    window.WORLD_ENGINE_STORE?.setItem(key(NOTE_PREFIX), JSON.stringify(payload));
    return payload;
  }

  function nextNoteId(notes) {
    const used = asArray(notes).map(note => parseInt(String(note.id).replace(/\D/g, '')) || 0);
    return 'note:' + (Math.max(0, ...used) + 1);
  }

  function addNote(text, from) {
    const body = clean(text);
    if (!body) return null;
    const notes = loadNotes();
    // Trùng nội dung thì thôi, đừng chồng đống cùng một câu.
    if (notes.some(note => note.text.toLocaleLowerCase() === body.toLocaleLowerCase())) return null;
    const note = newNote({ id: nextNoteId(notes), text: body, from });
    notes.push(note);
    saveNotes(notes);
    return note;
  }

  function removeNote(id) {
    const target = clean(id);
    const notes = loadNotes();
    const kept = notes.filter(note => note.id !== target);
    if (kept.length === notes.length) return false;
    saveNotes(kept);
    return true;
  }

  function clearNotes() {
    window.WORLD_ENGINE_STORE?.removeItem(key(NOTE_PREFIX));
  }

  return {
    VERSION,
    MOODS,
    HISTORY_LIMIT,
    NOTE_LIMIT,
    newTurn,
    loadHistory,
    saveHistory,
    appendTurn,
    clearHistory,
    newNote,
    loadNotes,
    saveNotes,
    addNote,
    removeNote,
    clearNotes
  };
})();
