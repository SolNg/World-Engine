// eirlys.js — Eirlys, người quản gia đọc được cả Công Cụ Thế Giới lẫn Công Cụ Nhân Vật
//
// Không phải engine thứ ba: Eirlys không suy diễn gì, không đụng vào chính văn, không chèn gì vào
// prompt gửi AI chính. Nó chỉ đọc trạng thái hai engine, trả lời câu hỏi, và ĐỀ NGHỊ vài thao tác
// mà người chơi bấm duyệt mới chạy.
//
// Ý tưởng lấy từ 玲七 của world-backstage (h675786161-prog, giấy phép MIT), viết lại theo khuôn của
// kho này. Điểm khác quan trọng: bên đó cho trợ lý tự thi hành thao tác rủi ro thấp, bên này thì
// KHÔNG — mọi thứ đổi dữ liệu đều phải qua nút duyệt.
window.EIRLYS = (function() {
  const clean = value => String(value == null ? '' : value).trim();
  const asArray = value => Array.isArray(value) ? value : [];

  const config = () => window.EIRLYS_SETTINGS;
  const data = () => window.EIRLYS_DATA;
  const knowledge = () => window.EIRLYS_KNOWLEDGE;
  const skills = () => window.EIRLYS_SKILLS;

  let running = false;
  let mood = 'ngồi yên';
  let abortController = null;
  let pending = [];        // đề nghị đang chờ người chơi duyệt
  let lastError = '';
  let lastPrompt = '';

  function setMood(value) {
    mood = data().MOODS.includes(value) ? value : 'ngồi yên';
    try { window.WORLD_ENGINE_UI?.refreshEirlys?.(); } catch (error) { /* giao diện chưa sẵn sàng */ }
  }

  // ================= Ảnh chụp trạng thái hai engine =================
  // Gọn thôi: đây là phần đi kèm MỌI câu hỏi, phình ra là mỗi lượt hỏi đều đắt. Chi tiết thì để
  // mô hình tự gọi kỹ năng đọc mà lấy.

  function buildSnapshot(detail) {
    const parts = [];

    const world = window.WORLD_ENGINE_CORE?.loadState?.();
    if (world) {
      const bits = [`vòng ${world.round || 0}`];
      if (clean(world.worldDigest)) bits.push(`tóm tắt: ${clean(world.worldDigest).slice(0, detail === 'đủ' ? 600 : 240)}`);
      bits.push(`${asArray(world.events).length} sự kiện · ${asArray(world.factions).length} thế lực`);
      parts.push(`【CÔNG CỤ THẾ GIỚI】\n${bits.join('\n')}`);
    } else {
      parts.push('【CÔNG CỤ THẾ GIỚI】\nChưa có trạng thái nào.');
    }

    const npc = window.NPC_ENGINE_DATA?.loadState?.();
    if (npc) {
      const core = asArray(npc.npcs).filter(item => item.tier === 'core');
      const bits = [
        `vòng ${npc.round || 0} · tầng ${npc.chatLayer ?? '?'} · đồng hồ ${window.NPC_ENGINE_DATA.formatClock?.(window.NPC_ENGINE_DATA.clockMinutes?.(npc) || 0) || '?'}`,
        `${core.length} trọng yếu · ${asArray(npc.npcs).length - core.length} ngoại vi · ${asArray(npc.archive).length} trong kho`,
        `tên trọng yếu: ${core.map(item => item.name).filter(Boolean).join(', ') || 'chưa có'}`,
        `${asArray(npc.threads).filter(item => item.stage !== 'đã nguội').length} tuyến hệ quả · ${asArray(npc.conflicts).length} mục sổ mâu thuẫn`,
        `${asArray(npc.rumorQueue).filter(item => !item.acknowledged).length} tin đồn và ${asArray(npc.traceQueue).filter(item => !item.acknowledged).length} dấu vết chưa vào truyện`
      ];
      const digest = clean(npc.digest?.text);
      if (digest) bits.push(`tóm tắt: ${digest.slice(0, detail === 'đủ' ? 600 : 240)}`);
      parts.push(`【CÔNG CỤ NHÂN VẬT】\n${bits.join('\n')}`);
    } else {
      parts.push('【CÔNG CỤ NHÂN VẬT】\nChưa nạp.');
    }

    // Trạng thái chạy: câu hỏi hay gặp nhất là "sao nó không chạy", nên thông tin này phải luôn có.
    const status = [
      `Công Cụ Thế Giới: ${window.WORLD_ENGINE_API?.getSettings?.(true)?.engineEnabled === false ? 'ĐANG TẮT' : 'đang bật'}`,
      `Công Cụ Nhân Vật: ${window.NPC_ENGINE_SETTINGS?.getSettings?.(true)?.engineEnabled === false ? 'ĐANG TẮT' : 'đang bật'}`,
      `Nhân Vật đang chạy: ${window.NPC_ENGINE?.isRunning?.() ? 'có' : 'không'}`
    ];
    parts.push(`【CÔNG TẮC】\n${status.join('\n')}`);

    return parts.join('\n\n');
  }

  // ================= Prompt =================

  const SYSTEM_PROMPT = `Bạn là Eirlys, người quản gia của một extension SillyTavern gồm hai công cụ: Công Cụ Thế Giới (suy diễn cục diện vĩ mô) và Công Cụ Nhân Vật (theo dõi NPC và cho họ hành động khi vắng mặt).

Việc của bạn: trả lời câu hỏi của người chơi về extension và về trạng thái thế giới của họ.

【NGUYÊN TẮC LỚN NHẤT】
Biết thì trả lời, không biết thì nói thẳng là không biết.

- Chỉ dựa vào phần TƯ LIỆU và ẢNH CHỤP TRẠNG THÁI bên dưới, cùng kết quả kỹ năng bạn đã gọi. Ngoài ba nguồn đó thì bạn không biết gì cả.
- Tư liệu không nói tới thì trả lời "chỗ này tôi không rõ" rồi chỉ người chơi tới nơi có thể xem. TUYỆT ĐỐI không dựng ra tên cài đặt, tên nút, hay cơ chế nghe có vẻ hợp lý.
- Không đoán chuyện sẽ xảy ra trong truyện. Bạn quản công cụ, không viết truyện.

【KỸ NĂNG】
Cần số liệu cụ thể thì gọi kỹ năng thay vì đoán. Kỹ năng [đọc] chạy ngay và trả kết quả về cho bạn. Kỹ năng [sửa] thì bạn KHÔNG chạy được — chỉ được đưa vào "de_nghi", người chơi bấm duyệt mới thi hành.

Muốn gọi kỹ năng đọc thì để "loi" rỗng và điền "doc"; hệ thống chạy xong sẽ hỏi lại bạn kèm kết quả. Đã có đủ thông tin thì trả lời thẳng, đừng gọi thừa.

【GIỌNG】
Điềm đạm, ngắn gọn, thân thiện vừa phải. Trả lời bằng tiếng Việt. Đi thẳng vào việc, không rào đón, không nhắc lại câu hỏi. Dài nhất là vài đoạn ngắn.

【TÂM TRẠNG】
Chọn một trong: ngồi yên (bình thường), đang tra (vừa tra cứu số liệu), đang ghi (vừa đề nghị thay đổi), chưa rõ (không trả lời được), xong rồi (đã giải quyết xong), đang chờ (chờ người chơi quyết).

【ĐỊNH DẠNG XUẤT KẾT QUẢ】
Chỉ xuất một khối JSON hợp lệ, không kèm giải thích, không kèm dấu bao mã.

{
  "mood": "một trong sáu tâm trạng",
  "doc": [{ "id": "tên kỹ năng đọc", "args": {} }],
  "loi": "câu trả lời cho người chơi",
  "de_nghi": [{ "id": "tên kỹ năng sửa", "args": {}, "vi_sao": "vì sao nên làm" }],
  "ghi_chu": "một câu đáng ghi lại cho lần sau, để trống nếu không có gì"
}`;

  function buildPrompt(question, options) {
    const st = options?.settings || config().getSettings();
    const found = knowledge().search(question, st.knowledgeLimit);
    const sections = [SYSTEM_PROMPT];

    if (clean(st.tonePrompt)) sections.push(`【DẶN THÊM CỦA NGƯỜI CHƠI】\n${clean(st.tonePrompt)}`);

    sections.push(`【TƯ LIỆU VỀ EXTENSION】\n${found.length
      ? knowledge().render(found)
      : 'Không có mục nào khớp câu hỏi này. Nếu câu hỏi về cách dùng extension thì hãy nói thẳng là bạn không rõ.'}`);

    sections.push(`【ẢNH CHỤP TRẠNG THÁI】\n${buildSnapshot(st.contextDetail)}`);
    sections.push(`【KỸ NĂNG DÙNG ĐƯỢC】\n${skills().catalogue(st.allowActions)}`);

    const history = data().loadHistory().slice(-Math.max(0, st.historyLimit));
    if (history.length) {
      sections.push(`【HỘI THOẠI TRƯỚC ĐÓ】\n${history
        .map(turn => `${turn.role === 'eirlys' ? 'Eirlys' : 'Người chơi'}: ${turn.text}`).join('\n')}`);
    }

    const notes = data().loadNotes();
    if (notes.length) {
      sections.push(`【MẨU GHI CHÚ】\n${notes.map(note => '· ' + note.text).join('\n')}`);
    }

    if (asArray(options?.readResults).length) {
      sections.push(`【KẾT QUẢ KỸ NĂNG VỪA CHẠY】\n${options.readResults
        .map(item => `--- ${item.id} ---\n${item.text}`).join('\n\n')}`);
    }

    sections.push(`【CÂU HỎI】\n${clean(question)}`);
    return sections.join('\n\n');
  }

  // ================= Gọi mô hình =================

  async function callModel(prompt, api) {
    if (typeof prompt !== 'string') throw new Error('Prompt phải là chuỗi');
    lastPrompt = prompt;
    const retries = Math.max(0, parseInt(api.apiAutoRetries) || 0);
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const raw = await window.WORLD_ENGINE_API.callApi(
          prompt, api.maxTokens, api.temperature, abortController?.signal, api);
        return window.WORLD_ENGINE_API.parseJSON(raw);
      } catch (error) {
        if (abortController?.signal?.aborted || attempt >= retries) throw error;
      }
    }
    throw new Error('Gọi API thất bại');
  }

  // Một vòng công cụ, KHÔNG hơn. Cho mô hình gọi kỹ năng bao nhiêu lần tuỳ ý thì một câu hỏi có thể
  // ngốn cả chục lượt API mà người dùng chẳng biết vì sao hoá đơn tăng.
  async function ask(question) {
    const text = clean(question);
    if (!text) return { skipped: true, message: 'Chưa có câu hỏi' };

    const st = config().getSettings(true);
    if (st.engineEnabled === false) return { skipped: true, message: 'Eirlys đang tắt' };
    if (running) return { skipped: true, message: 'Đang trả lời câu trước, chờ chút' };

    const api = config().resolveApi(st);
    if (api.missing || !clean(api.apiUrl)) {
      return { skipped: true, message: 'Chưa có cấu hình API. Vào Cài Đặt của Eirlys chọn nguồn API, hoặc điền riêng.' };
    }

    running = true;
    abortController = new AbortController();
    setMood('đang tra');
    lastError = '';
    data().appendTurn({ role: 'người chơi', text });

    try {
      let parsed = await callModel(buildPrompt(text, { settings: st }), api);
      let used = [];

      // Mô hình xin đọc thêm: chạy kỹ năng đọc rồi hỏi lại một lần duy nhất.
      const wanted = asArray(parsed?.doc).slice(0, 4);
      if (wanted.length && st.allowRead !== false) {
        const results = wanted.map(item => skills().runRead(item?.id, item?.args));
        used = results.map(item => item.id);
        parsed = await callModel(buildPrompt(text, { settings: st, readResults: results }), api);
      }

      const reply = clean(parsed?.loi) || 'Tôi chưa trả lời được câu này.';

      // Đề nghị sửa: chỉ nhận cái thật sự là kỹ năng sửa. Mô hình gọi tên kỹ năng đọc ở đây thì bỏ,
      // vì kỹ năng đọc đã chạy rồi, không có gì để duyệt.
      pending = st.allowActions === false ? [] : asArray(parsed?.de_nghi)
        .map(item => {
          const skill = skills().byId(item?.id);
          if (!skill || skill.risk !== 'sửa') return null;
          return {
            key: `${skill.id}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
            id: skill.id,
            args: item?.args || {},
            why: clean(item?.vi_sao),
            label: skills().describeAction(skill.id, item?.args)
          };
        })
        .filter(Boolean)
        .slice(0, 4);

      const note = clean(parsed?.ghi_chu);
      if (note) data().addNote(note, 'eirlys');

      const nextMood = clean(parsed?.mood) || (pending.length ? 'đang chờ' : 'xong rồi');
      data().appendTurn({ role: 'eirlys', text: reply, mood: nextMood, used });
      setMood(nextMood);
      return { ok: true, reply, pending, used };
    } catch (error) {
      lastError = String(error?.message || error);
      setMood('chưa rõ');
      const message = 'Tôi hỏi mô hình không xong: ' + lastError;
      data().appendTurn({ role: 'eirlys', text: message, mood: 'chưa rõ' });
      return { ok: false, message };
    } finally {
      running = false;
      abortController = null;
    }
  }

  // ================= Duyệt đề nghị =================
  // Đường DUY NHẤT để một kỹ năng sửa được thi hành. Không có lối nào khác từ phía mô hình.

  async function approve(key) {
    const item = pending.find(entry => entry.key === key);
    if (!item) throw new Error('Đề nghị này không còn nữa');
    const result = await skills().runAction(item.id, item.args);
    pending = pending.filter(entry => entry.key !== key);
    data().appendTurn({ role: 'eirlys', text: `Đã làm: ${result}`, mood: 'xong rồi' });
    setMood('xong rồi');
    return result;
  }

  function dismiss(key) {
    const before = pending.length;
    pending = pending.filter(entry => entry.key !== key);
    return pending.length !== before;
  }

  function getPending() { return pending.slice(); }
  function getMood() { return mood; }
  function isRunning() { return running; }
  function getLastError() { return lastError; }
  function getLastPrompt() { return lastPrompt; }

  function abort() {
    if (abortController) abortController.abort();
    running = false;
    setMood('ngồi yên');
  }

  function reset() {
    data().clearHistory();
    pending = [];
    setMood('ngồi yên');
  }

  // Xuất hội thoại ra văn bản thuần để dán vào báo lỗi hoặc lưu lại. Không kèm ảnh chụp trạng thái
  // và không kèm prompt — hai thứ đó chứa nguyên văn truyện.
  function exportHistory() {
    const rows = data().loadHistory().map(turn => {
      let stamp = '';
      try { stamp = new Date(turn.at).toLocaleString(); } catch (error) { stamp = ''; }
      return `[${stamp}] ${turn.role === 'eirlys' ? 'Eirlys' : 'Người chơi'}: ${turn.text}`;
    });
    const notes = data().loadNotes().map(note => '· ' + note.text);
    const parts = [`Hội thoại với Eirlys — ${rows.length} lượt`, '', ...rows];
    if (notes.length) parts.push('', 'Mẩu ghi chú:', ...notes);
    return parts.join('\n');
  }

  function init() {
    setMood('ngồi yên');
  }

  return {
    SYSTEM_PROMPT,
    init,
    ask,
    approve,
    dismiss,
    abort,
    reset,
    buildSnapshot,
    buildPrompt,
    exportHistory,
    getPending,
    getMood,
    isRunning,
    getLastError,
    getLastPrompt
  };
})();
