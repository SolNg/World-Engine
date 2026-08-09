// Kiểm thử Eirlys: kho tri thức, bảng kỹ năng, ranh giới quyền hạn, và một lượt hỏi đáp thật.
// Chạy: node docs/eirlys-test.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.resolve(__dirname, '..');
const storage = new Map();

global.window = global;
global.document = { getElementById: () => null };
global.SillyTavern = { getContext: () => ({ chat: [], eventSource: { on() {} }, event_types: {} }) };
global.WORLD_ENGINE_STORE = {
  getItem: k => storage.has(k) ? storage.get(k) : null,
  setItem: (k, v) => storage.set(k, v),
  removeItem: k => storage.delete(k)
};
global.WORLD_ENGINE_CORE = {
  getChatId: () => 'eirlys-test',
  getChatLayer: () => 4,
  getLastStoryDay: () => 2,
  loadState: () => ({
    round: 3,
    worldDigest: 'Kinh đô giới nghiêm sau vụ án mạng.',
    events: [{ name: 'Truy lùng thích khách', stage: 'đang diễn ra' }],
    factions: [{ name: 'Thanh Long hội', status: 'đang lên' }]
  })
};
global.WORLD_ENGINE_UI = { refresh() {}, refreshBallControls() {}, refreshEirlys() {} };
global.__WE_SetExternalStatus = () => {};

let apiCalls = [];
let apiReply = '{}';
global.WORLD_ENGINE_API = {
  callApi: async prompt => { apiCalls.push(prompt); return apiReply; },
  parseJSON: JSON.parse,
  getSettings: () => ({ engineEnabled: true, apiUrl: 'https://world.test/v1', apiKey: 'k', model: 'm-world' })
};

for (const file of ['npc-engine-settings.js', 'npc-engine-data.js', 'npc-engine-prompt.js',
                    'npc-engine-offscreen.js', 'npc-engine.js',
                    'eirlys-settings.js', 'eirlys-data.js', 'eirlys-knowledge.js',
                    'eirlys-skills.js', 'eirlys.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
}

const K = global.EIRLYS_KNOWLEDGE;
const S = global.EIRLYS_SKILLS;
const D = global.EIRLYS_DATA;
const C = global.EIRLYS_SETTINGS;
const E = global.EIRLYS;
const NPC = global.NPC_ENGINE_DATA;

let failures = 0;
function check(label, condition) {
  if (condition) return;
  failures += 1;
  console.error('  ✗ ' + label);
}

// ===== Kho tri thức =====
// Đây là thứ ngăn Eirlys bịa. Dò trượt thì mô hình tự dựng ra một cơ chế nghe rất hợp lý mà
// không tồn tại — lớp lỗi tệ nhất của một trợ lý, vì câu trả lời sai trông y hệt câu đúng.
{
  check('mọi mục đều đủ trường', K.ENTRIES.every(entry =>
    entry.id && entry.topic && Array.isArray(entry.keywords) && entry.keywords.length && entry.text));
  check('id không trùng nhau', new Set(K.ENTRIES.map(e => e.id)).size === K.ENTRIES.length);
  check('từ khoá đều viết thường', K.ENTRIES.every(entry =>
    entry.keywords.every(word => word === word.toLocaleLowerCase())));

  const cases = [
    ['sao npc engine không tự chạy vậy', 'khong-tu-chay'],
    ['nhân vật bị đổi giới tính', 'nhan-dang'],
    ['preset của tôi có sự kiện song song', 'preset-loc'],
    ['dấu vết với tin đồn khác nhau chỗ nào', 'ba-tang-do-lo'],
    ['tuyến hệ quả là gì', 'tuyen-he-qua'],
    ['engine chạy theo thứ tự nào', 'tong-quan'],
    ['mandatory prompts exceed the context size', 'khoi-chen'],
    ['reroll xong còn sót npc', 'diem-luu-reroll']
  ];
  for (const [question, wanted] of cases) {
    const found = K.search(question, 6);
    check(`"${question}" → dò ra mục ${wanted}`, found.some(entry => entry.id === wanted));
  }

  check('câu hỏi rỗng thì không trả về gì', K.search('', 6).length === 0);
  // Không khớp gì thì phải trả rỗng, để prompt còn dặn mô hình nói thẳng là không rõ.
  check('câu hoàn toàn lạc đề thì trả rỗng', K.search('zzzqqq', 6).length === 0);
  check('có giới hạn số mục trả về', K.search('nhân vật', 2).length <= 2);
  check('render ra chuỗi có tiêu đề', K.render(K.search('tuyến hệ quả', 1)).includes('###'));
}

// ===== Bảng kỹ năng: ranh giới quyền hạn =====
// Điểm mấu chốt của cả Eirlys. Mô hình KHÔNG có đường nào tự sửa dữ liệu.
{
  check('có cả hai loại kỹ năng', S.READ_SKILLS.length > 0 && S.ACTION_SKILLS.length > 0);
  check('kỹ năng đọc đều gắn nhãn đọc', S.READ_SKILLS.every(skill => skill.risk === 'đọc'));
  check('kỹ năng sửa đều gắn nhãn sửa', S.ACTION_SKILLS.every(skill => skill.risk === 'sửa'));
  check('id kỹ năng không trùng',
    new Set([...S.READ_SKILLS, ...S.ACTION_SKILLS].map(s => s.id)).size === S.READ_SKILLS.length + S.ACTION_SKILLS.length);
  check('kỹ năng sửa đều mô tả được cho người duyệt đọc',
    S.ACTION_SKILLS.every(skill => typeof skill.describe === 'function'));

  // Chốt chặn ở TẦNG THI HÀNH, không phải ở prompt: mô hình gọi tên kỹ năng sửa qua đường đọc
  // thì vẫn không chạy được. Không tin vào việc nó nghe lời phân loại trong prompt.
  const blocked = S.runRead('xoa_so_mau_thuan', {});
  check('gọi kỹ năng sửa qua đường đọc thì bị chặn', blocked.ok === false);
  check('bị chặn thì nói rõ lý do', blocked.text.includes('duyệt'));

  const unknown = S.runRead('kỹ năng không có thật', {});
  check('kỹ năng lạ thì báo không có', unknown.ok === false);

  // Chiều ngược lại cũng phải chặn.
  let threw = '';
  S.runAction('xem_nhan_vat', {}).catch(error => { threw = String(error?.message || error); });

  check('danh mục nêu rõ mức rủi ro', S.catalogue(true).includes('[đọc]') && S.catalogue(true).includes('[sửa]'));
  check('tắt quyền đề nghị thì danh mục bỏ hẳn kỹ năng sửa', !S.catalogue(false).includes('[sửa]'));
}

// ===== Kỹ năng đọc chạy thật trên dữ liệu thật =====
{
  storage.clear();
  const state = NPC.defaultState();
  const npc = NPC.upsertNpc(state, { name: 'Lý Mộ Bạch', tier: 'core', significance: 88 });
  npc.location.path = ['Đại Chu', 'Quan Trung', 'Trường An'];
  npc.identity.gender = 'nam';
  npc.pendingIntent = { action: 'Chiêu mộ tử sĩ' };
  NPC.addThread(state, { text: 'Nhà họ Lý sẽ đòi lại kiếm', cause: 'người chơi lấy kiếm', bornMinutes: 0 }, 4);
  NPC.recordConflict(state, { kind: NPC.CONFLICT_KINDS.IDENTITY, npcName: 'Lý Mộ Bạch', field: 'gender', from: 'nữ', to: 'nam' });
  NPC.saveState(state);

  const profile = S.runRead('xem_nhan_vat', { ten: 'Lý Mộ Bạch' });
  check('đọc được hồ sơ nhân vật', profile.ok && profile.text.includes('Trường An'));
  check('hồ sơ kèm nhân dạng', profile.text.includes('nam'));
  check('hồ sơ kèm dự định', profile.text.includes('Chiêu mộ tử sĩ'));

  // Tra tên gần đúng vẫn phải ra: người dùng gõ tắt là chuyện thường.
  check('tra được bằng tên rút gọn', S.runRead('xem_nhan_vat', { ten: 'Lý Mộ' }).text.includes('Lý Mộ Bạch'));
  check('tên không có thì nói không có', S.runRead('xem_nhan_vat', { ten: 'Không Tồn Tại' }).text.includes('Không có ai'));

  check('liệt kê được nhân vật', S.runRead('liet_ke_nhan_vat', {}).text.includes('Lý Mộ Bạch'));
  check('đọc được tuyến hệ quả', S.runRead('xem_tuyen_he_qua', {}).text.includes('đòi lại kiếm'));
  check('đọc được sổ mâu thuẫn', S.runRead('xem_so_mau_thuan', {}).text.includes('nữ'));
  check('đọc được trạng thái Công Cụ Thế Giới',
    S.runRead('xem_the_gioi', {}).text.includes('Thanh Long hội'));

  // Khoá API tuyệt đối không được đọc ra, kể cả khi mô hình hỏi thẳng.
  const key = S.runRead('xem_cai_dat', { engine: 'nhan-vat', khoa: 'apiKey' });
  check('không đọc khoá API', !key.text.includes('=') || key.text.includes('không đọc'));
}

// ===== Kỹ năng sửa: chỉ chạy qua đường duyệt =====
{
  const before = NPC.loadState();
  check('trước khi duyệt thì sổ mâu thuẫn còn nguyên', before.conflicts.length === 1);

  return (async () => {
    await S.runAction('xoa_so_mau_thuan', {});
    check('duyệt rồi thì mới thi hành', NPC.loadState().conflicts.length === 0);

    // ===== Ảnh chụp trạng thái =====
    const snapshot = E.buildSnapshot('gọn');
    check('ảnh chụp nêu cả hai engine',
      snapshot.includes('CÔNG CỤ THẾ GIỚI') && snapshot.includes('CÔNG CỤ NHÂN VẬT'));
    check('ảnh chụp nêu tên nhân vật trọng yếu', snapshot.includes('Lý Mộ Bạch'));
    check('ảnh chụp nêu trạng thái công tắc', snapshot.includes('CÔNG TẮC'));

    // ===== Prompt =====
    const prompt = E.buildPrompt('vì sao npc engine không tự chạy?', { settings: C.getSettings(true) });
    check('prompt kèm tư liệu đúng chủ đề', prompt.includes('công tắc engine ở đầu bảng'));
    check('prompt kèm ảnh chụp trạng thái', prompt.includes('ẢNH CHỤP TRẠNG THÁI'));
    check('prompt kèm danh mục kỹ năng', prompt.includes('KỸ NĂNG DÙNG ĐƯỢC'));
    check('prompt dặn không biết thì nói không biết', prompt.includes('không biết thì nói thẳng'));
    check('prompt cấm dựng ra tên cài đặt', prompt.includes('TUYỆT ĐỐI không dựng ra tên cài đặt'));

    // ===== Một lượt hỏi đáp thật =====
    storage.delete('eirlys_history_eirlys-test');
    C.saveSettings({ ...C.DEFAULTS, engineEnabled: true, apiSource: 'world' });

    apiCalls = [];
    apiReply = JSON.stringify({
      mood: 'xong rồi',
      loi: 'Công tắc engine đang bật, nhưng chế độ vận hành để thủ công.',
      de_nghi: [{ id: 'doi_cai_dat', args: { engine: 'nhan-vat', khoa: 'npcCoreLimit', gia_tri: 20 }, vi_sao: 'hồ sơ đang chạm trần' }],
      ghi_chu: 'Người chơi hay quên chế độ thủ công'
    });
    const answer = await E.ask('vì sao npc engine không tự chạy?');

    check('trả lời được', answer.ok === true && answer.reply.includes('thủ công'));
    check('gọi API đúng một lần khi không cần tra thêm', apiCalls.length === 1);
    check('đề nghị được đưa vào hàng chờ', E.getPending().length === 1);
    check('đề nghị có nhãn đọc được', E.getPending()[0].label.includes('npcCoreLimit'));
    check('ghi chú được lưu lại', D.loadNotes().some(note => note.text.includes('thủ công')));
    check('hội thoại lưu cả hai lượt', D.loadHistory().length === 2);
    check('tâm trạng đổi theo câu trả lời', E.getMood() === 'xong rồi');

    // Đề nghị KHÔNG được tự chạy — cấu hình phải còn nguyên cho tới khi người chơi bấm.
    check('đề nghị chưa chạy thì cấu hình chưa đổi',
      global.NPC_ENGINE_SETTINGS.getSettings(true).npcCoreLimit === 12);

    const key = E.getPending()[0].key;
    await E.approve(key);
    check('duyệt rồi thì cấu hình mới đổi',
      global.NPC_ENGINE_SETTINGS.getSettings(true).npcCoreLimit === 20);
    check('duyệt xong thì rời hàng chờ', E.getPending().length === 0);

    // ===== Vòng công cụ: chỉ MỘT vòng, không hơn =====
    // Cho mô hình gọi kỹ năng bao nhiêu lần tuỳ ý thì một câu hỏi ngốn cả chục lượt API mà người
    // dùng chẳng biết vì sao hoá đơn tăng.
    storage.delete('eirlys_history_eirlys-test');
    apiCalls = [];
    apiReply = JSON.stringify({ mood: 'đang tra', doc: [{ id: 'xem_nhan_vat', args: { ten: 'Lý Mộ Bạch' } }], loi: '' });
    await E.ask('Lý Mộ Bạch đang ở đâu?');
    check('xin tra thêm thì gọi API đúng hai lần, không hơn', apiCalls.length === 2);
    check('vòng hai có kèm kết quả kỹ năng', apiCalls[1].includes('KẾT QUẢ KỸ NĂNG VỪA CHẠY'));
    check('kết quả kỹ năng là dữ liệu thật', apiCalls[1].includes('Trường An'));

    // ===== Cách ly lỗi =====
    storage.delete('eirlys_history_eirlys-test');
    global.WORLD_ENGINE_API.callApi = async () => { throw new Error('mạng hỏng'); };
    const failed = await E.ask('câu gì đó');
    check('API hỏng thì báo lỗi tử tế chứ không ném ra ngoài', failed.ok === false);
    check('API hỏng thì tâm trạng thành chưa rõ', E.getMood() === 'chưa rõ');
    global.WORLD_ENGINE_API.callApi = async prompt => { apiCalls.push(prompt); return apiReply; };

    // Tắt thì không gọi API lần nào.
    C.patchSettings({ engineEnabled: false });
    apiCalls = [];
    const off = await E.ask('còn đó không?');
    check('tắt thì bỏ qua', off.skipped === true);
    check('tắt thì không gọi API', apiCalls.length === 0);
    C.patchSettings({ engineEnabled: true });

    // Thiếu cấu hình API thì phải nói rõ, đừng để người dùng ngồi đoán.
    C.patchSettings({ apiSource: 'own', apiUrl: '' });
    const noApi = await E.ask('thử xem');
    check('thiếu API thì báo rõ', noApi.skipped === true && noApi.message.includes('API'));

    // ===== Mượn cấu hình API =====
    C.patchSettings({ apiSource: 'world' });
    check('mượn được API của Công Cụ Thế Giới', C.resolveApi().model === 'm-world');
    C.patchSettings({ apiSource: 'npc' });
    global.NPC_ENGINE_SETTINGS.patchSettings({ apiUrl: 'https://npc.test/v1', model: 'm-npc' });
    check('mượn được API của Công Cụ Nhân Vật', C.resolveApi().model === 'm-npc');

    // ===== Lưu trữ =====
    D.clearHistory();
    for (let i = 0; i < D.HISTORY_LIMIT + 10; i++) D.appendTurn({ role: 'người chơi', text: 'câu ' + i });
    check('hội thoại có trần', D.loadHistory().length === D.HISTORY_LIMIT);
    check('giữ lượt mới nhất',
      D.loadHistory()[D.loadHistory().length - 1].text === 'câu ' + (D.HISTORY_LIMIT + 9));

    D.clearNotes();
    D.addNote('ghi chú thử', 'eirlys');
    check('trùng nội dung thì không thêm ghi chú mới', D.addNote('ghi chú thử', 'eirlys') === null);
    check('bỏ được ghi chú', D.removeNote(D.loadNotes()[0].id) === true);

    // ===== Giao diện: lối vào và ranh giới =====
    const ui = fs.readFileSync(path.join(root, 'world-engine-ui.js'), 'utf8');
    const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
    const loader = fs.readFileSync(path.join(root, 'world-engine.js'), 'utf8');

    check('co nut goi Eirlys o goc bang', ui.includes('we-btn-eirlys') && ui.includes('toggleEirlys()'));
    check('co lop phu Eirlys', ui.includes('we-eirlys-layer') && ui.includes('function renderEirlysLayer'));
    check('xuat refreshEirlys cho engine goi vao', ui.includes('refreshEirlys,'));
    check('sau tu the deu co mat', D.MOODS.every(m => ui.includes("'" + m + "'")));
    check('de nghi hien nut duyet va nut thoi',
      ui.includes('we-eirlys-yes') && ui.includes('we-eirlys-no'));
    check('moi lop we-eirlys-* deu co CSS', (() => {
      const used = new Set();
      for (const attr of ui.match(/class="[^"]*"/g) || []) {
        for (const cls of attr.match(/we-eirlys-[a-z-]+/g) || []) used.add(cls);
      }
      const hooks = new Set(['we-eirlys-ask', 'we-eirlys-yes', 'we-eirlys-no', 'we-eirlys-clear',
        'we-eirlys-reset', 'we-eirlys-copy', 'we-eirlys-note-drop', 'we-eirlys-close',
        'we-eirlys-settings-btn']);
      const missing = [...used].filter(c =>
        !hooks.has(c) && !c.startsWith('we-eirlys-f-') && !css.includes('.' + c));
      if (missing.length) console.error('    thieu CSS: ' + missing.join(', '));
      return missing.length === 0;
    })());

    // Eirlys nam o tang dung chung, KHONG phai nhom engine thu ba: no khong suy dien gi va khong
    // chen gi vao prompt gui AI chinh, nen khong co cho trong vong xoay qua cau.
    check('nap o tang dung chung', /SHARED_UI_MODULES = \[[\s\S]*?'eirlys\.js'/.test(loader));
    check('KHONG phai nhom engine', !/ENGINE_MODULE_GROUPS[\s\S]*?id: 'eirlys'/.test(loader));
    check('KHONG dang ky lam mat engine', !ui.includes("id: 'eirlys', label"));
    // Khe uoc cung thieu mot ham la chan khoi tao ca hai engine. Eirlys chi tra loi cau hoi --
    // no hong thi mat mot tien ich, mat luon hai engine moi la tham hoa.
    const sharedBlock = (loader.match(/SHARED_UI_CONTRACTS = \{[\s\S]*?\n  \};/) || [''])[0];
    check('khe uoc cung co ton tai de ma xet', sharedBlock.includes('WORLD_ENGINE_UI'));
    check('khong nam trong khe uoc cung cua tang dung chung', !sharedBlock.includes('EIRLYS'));
    check('co kiem rieng, thieu thi di tiep', loader.includes('function checkEirlys'));

    if (failures > 0) {
      console.error(`eirlys tests FAILED (${failures} lỗi)`);
      process.exit(1);
    }
    console.log('eirlys tests passed');
  })().catch(error => {
    console.error('eirlys tests FAILED:', error);
    process.exit(1);
  });
}
