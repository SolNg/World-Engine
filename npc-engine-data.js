// npc-engine-data.js — Trạng thái và điểm lưu của Công Cụ Nhân Vật, tách biệt theo từng cuộc trò chuyện
window.NPC_ENGINE_DATA = (function() {
  const STATE_PREFIX = 'npc_engine_state_';
  const CHECKPOINT_PREFIX = 'npc_engine_checkpoint_';
  // Phiên bản khuôn dữ liệu. Không dùng làm cổng di trú — ensureShape tự vá bản lưu cũ, nên dữ
  // liệu từ 1.0.0 đọc lên vẫn chạy, chỉ là thiếu sổ mâu thuẫn và hàng chờ dấu vết cho tới lượt sau.
  const VERSION = '1.1.0';

  const TIERS = ['core', 'peripheral'];
  const KNOWLEDGE_SOURCES = ['chứng kiến', 'nghe đồn', 'suy đoán'];

  // Độ gần suy ra bằng so khớp tiền tố đường dẫn vị trí, không cần bảng khoảng cách.
  const PROXIMITY = Object.freeze({
    SAME_SPOT: 'same-spot',   // trùng hết đường dẫn
    SAME_CITY: 'same-city',   // trùng tới cấp thành, khác điểm
    SAME_REGION: 'same-region', // trùng tới cấp vùng, khác thành
    FAR: 'far'                // chỉ trùng quốc gia, hoặc không trùng gì
  });

  function getChatId() {
    return window.WORLD_ENGINE_CORE?.getChatId?.() || 'default';
  }

  function key(prefix) { return prefix + getChatId(); }
  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  const clean = value => String(value == null ? '' : value).trim();
  const normalized = value => clean(value).toLocaleLowerCase();
  const unique = values => Array.from(new Set((Array.isArray(values) ? values : [values]).map(clean).filter(Boolean)));
  const asArray = value => Array.isArray(value) ? value : [];
  // Number(null) === 0 chứ không phải NaN, nên bản cũ biến "không có tầng" thành "tầng 0".
  const asLayer = value => (value === null || value === undefined || value === '')
    ? null
    : (Number.isFinite(Number(value)) ? Number(value) : null);

  function parse(raw, fallback) {
    if (!raw) return clone(fallback);
    try { return JSON.parse(raw); } catch (error) { return clone(fallback); }
  }

  // ========== Khuôn dữ liệu ==========

  function emptyLocation() {
    // arriveAt: mốc phút truyện mà nhân vật tới nơi. etaRounds giữ lại cho dữ liệu cũ.
    return { path: [], movingTo: null, arriveAt: null, etaRounds: 0, travelMode: '', userBelievesAt: '', fogSince: null };
  }

  function newNpc(seed) {
    const source = seed || {};
    return {
      id: clean(source.id),
      name: clean(source.name),
      aliases: unique(source.aliases).filter(alias => normalized(alias) !== normalized(source.name)),
      tier: TIERS.includes(source.tier) ? source.tier : 'peripheral',
      significance: Math.min(100, Math.max(0, parseInt(source.significance) || 0)),
      pinned: source.pinned === true,
      firstSeenLayer: asLayer(source.firstSeenLayer),
      lastSeenLayer: asLayer(source.lastSeenLayer),

      // Nhân dạng: giới tính, xưng hô, chủng tộc, độ tuổi, ngoại hình cố định, thân phận xã hội.
      // Tách riêng khỏi các trục khác vì đây là thứ AI chính viết sai thì người đọc nhận ra ngay,
      // nên nó được gửi kèm vào mọi lượt thay vì chỉ nằm trong hồ sơ.
      identity: {
        gender: clean(source.identity && source.identity.gender),
        pronouns: clean(source.identity && source.identity.pronouns),
        species: clean(source.identity && source.identity.species),
        ageStage: clean(source.identity && source.identity.ageStage),
        appearance: clean(source.identity && source.identity.appearance),
        socialRole: clean(source.identity && source.identity.socialRole)
      },

      location: { ...emptyLocation(), ...(source.location || {}) },
      goals: asArray(source.goals),
      faction: source.faction || { name: '', role: '', standing: '' },
      relations: {
        user: (source.relations && source.relations.user) || { attitude: '', trust: 0, lastChangeReason: '' },
        npcs: asArray(source.relations && source.relations.npcs)
      },
      knowledge: asArray(source.knowledge),
      status: {
        condition: clean(source.status && source.status.condition) || 'khoẻ',
        resources: clean(source.status && source.status.resources),
        alive: (source.status && source.status.alive) !== false,
        archived: (source.status && source.status.archived) === true,
        archivedLayer: asLayer(source.status && source.status.archivedLayer)
      },

      offscreenLog: asArray(source.offscreenLog),
      pendingIntent: source.pendingIntent || null
    };
  }

  // ========== Tuyến hệ quả ==========
  // Việc người chơi làm phải có dư âm, nhưng dư âm mà đẻ vô tội vạ thì thành danh sách việc vặt và
  // ngốn hết ngân sách khối chèn. Nên: trần rất thấp, mỗi tuyến phải nêu rõ NGUYÊN NHÂN là hành
  // động nào của người chơi, và tuyến nào nguội quá lâu thì tự tắt.
  const THREAD_STAGES = ['chớm', 'đang tới', 'đã nổ', 'đã nguội'];

  function newThread(seed) {
    const source = seed || {};
    return {
      id: clean(source.id),
      text: clean(source.text),
      cause: clean(source.cause),
      stage: THREAD_STAGES.includes(source.stage) ? source.stage : 'chớm',
      npcName: clean(source.npcName),
      bornLayer: asLayer(source.bornLayer),
      bornMinutes: asLayer(source.bornMinutes),
      touchedMinutes: asLayer(source.touchedMinutes)
    };
  }

  function nextThreadId(state) {
    const used = asArray(state.threads).map(item => parseInt(String(item.id).replace(/\D/g, '')) || 0);
    return 'thread:' + (Math.max(0, ...used) + 1);
  }

  function addThread(state, seed, limit) {
    const text = clean(seed?.text);
    if (!state || !text) return null;
    if (!Array.isArray(state.threads)) state.threads = [];
    // Trùng nội dung thì coi như tuyến cũ được nhắc lại, không đẻ thêm.
    const existing = state.threads.find(item => normalized(item.text) === normalized(text));
    if (existing) {
      existing.touchedMinutes = asLayer(seed.touchedMinutes) ?? existing.touchedMinutes;
      return existing;
    }
    const cap = Math.max(1, parseInt(limit) || 4);
    const thread = newThread({ ...seed, id: nextThreadId(state) });
    state.threads.push(thread);
    // Vượt trần thì bỏ tuyến ĐÃ NGUỘI trước, hết mới bỏ tuyến cũ nhất.
    while (state.threads.length > cap) {
      const coldIndex = state.threads.findIndex(item => item.stage === 'đã nguội');
      state.threads.splice(coldIndex >= 0 ? coldIndex : 0, 1);
    }
    return thread;
  }

  // Tuyến không được nhắc tới suốt một khoảng dài thì nguội rồi tự rụng. Không có bước này thì
  // danh sách chỉ có phình ra, và tuyến từ hai mươi lượt trước vẫn chiếm chỗ như tuyến mới.
  function ageThreads(state, nowMinutes, coldAfterMinutes) {
    const now = Math.max(0, parseInt(nowMinutes) || 0);
    const limit = Math.max(0, parseInt(coldAfterMinutes) || 0);
    if (!limit) return [];
    const cooled = [];
    for (const thread of asArray(state.threads)) {
      if (thread.stage === 'đã nổ' || thread.stage === 'đã nguội') continue;
      const last = asLayer(thread.touchedMinutes) ?? asLayer(thread.bornMinutes) ?? 0;
      if (now - last < limit) continue;
      thread.stage = 'đã nguội';
      cooled.push(thread);
    }
    return cooled;
  }

  // Hai người vừa làm chung một việc thì có quan hệ, dù hồ sơ trước đó chưa ghi gì. Ghi hai chiều:
  // quan hệ một chiều là thứ đọc lên nghe rất lạ — A coi B là đồng hành mà B không biết A là ai.
  function linkNpcs(a, b) {
    if (!a || !b || a.id === b.id) return;
    const touch = (from, to) => {
      if (!Array.isArray(from.relations.npcs)) from.relations.npcs = [];
      const existing = from.relations.npcs.find(item => normalized(item?.name) === normalized(to.name));
      if (existing) return;
      from.relations.npcs.push({ name: to.name, type: 'quen biết', attitude: '' });
    };
    touch(a, b);
    touch(b, a);
  }

  // ========== Sổ cái phủ vùng ==========
  // Engine chọn nhân vật theo mức liên quan, mà "liên quan" gần như luôn nghĩa là ở gần người chơi.
  // Hệ quả: chỗ nào người chơi không lai vãng thì đóng băng vĩnh viễn — cả một vùng đứng im hàng
  // trăm lượt mà không ai nhận ra, vì mỗi lượt riêng lẻ đều chọn đúng.
  //
  // Sổ này ghi lần cuối mỗi vùng được ngó tới, để việc chọn còn xoay tua sang nơi lâu chưa chăm.
  // Khoá vùng lấy hai cấp đầu của đường dẫn: quốc gia › vùng. Chi tiết hơn thì mỗi quán trọ thành
  // một vùng riêng, chẳng còn ý nghĩa gì.
  function coverageKey(path) {
    const parts = asArray(path).map(clean).filter(Boolean).slice(0, 2);
    return parts.length ? parts.join(' › ') : '';
  }

  function touchCoverage(state, path, minutes) {
    const region = coverageKey(path);
    if (!state || !region) return '';
    if (!state.coverage || typeof state.coverage !== 'object') state.coverage = {};
    state.coverage[region] = Math.max(0, parseInt(minutes) || 0);
    return region;
  }

  // Bao lâu rồi vùng này chưa được ngó tới, tính bằng phút truyện. Chưa có trong sổ thì coi như
  // chưa bao giờ — trả về null để nơi gọi tự quyết, đừng ngầm hiểu thành 0.
  function coverageAge(state, path, nowMinutes) {
    const region = coverageKey(path);
    if (!region) return null;
    const last = state?.coverage?.[region];
    if (!Number.isFinite(Number(last))) return null;
    return Math.max(0, (parseInt(nowMinutes) || 0) - Number(last));
  }

  // Các vùng lâu chưa được ngó nhất, xếp từ nguội nhất. Dùng để báo cho người chơi biết engine
  // đang bỏ quên chỗ nào.
  function stalestRegions(state, nowMinutes, limit) {
    const now = Math.max(0, parseInt(nowMinutes) || 0);
    const entries = Object.entries(state?.coverage || {})
      .map(([region, last]) => ({ region, age: Math.max(0, now - (parseInt(last) || 0)) }))
      .sort((a, b) => b.age - a.age);
    return entries.slice(0, Math.max(0, parseInt(limit) || 3));
  }

  function defaultState() {
    return {
      version: VERSION,
      round: 0,
      chatLayer: null,
      npcs: [],
      archive: [],
      travelCache: {},
      rumorQueue: [],
      // Dấu vết: tầng giữa tin đồn và bí mật — không ai kể, nhưng người tới sau nhìn thấy được.
      traceQueue: [],
      // Tuyến hệ quả: chuyện CÓ THỂ tới do việc người chơi đã làm. Cố ý để trần rất thấp — đẻ nhiều
      // thì thành danh sách việc vặt, mà mỗi tuyến còn chiếm chỗ trong khối chèn.
      threads: [],
      // Tóm tắt do mô hình viết. Rỗng thì giao diện tự quay về bản dựng bằng mã — không bao giờ để trống.
      digest: { text: '', layer: null, round: 0 },
      // Sổ cái phủ vùng: lần cuối mỗi vùng được ngó tới, tính bằng phút truyện.
      coverage: {},
      // Bia mộ: những cái tên người chơi đã cố ý xoá, mô hình không được dựng lại.
      tombstones: [],
      // Cảnh hiện tại: dùng để biết ai đang có mặt, từ đó chỉ phát ràng buộc tri thức cho đúng người.
      scene: { layer: null, location: [], presentIds: [] },
      // Những chuyện "thiên hạ có thể biết". Ràng buộc tri thức là phép trừ giữa danh sách này và
      // knowledge của từng NPC — không có nó thì không thể nói "nhân vật này CHƯA biết chuyện gì".
      publicFacts: [],
      // Sổ mâu thuẫn: chỗ nào trích xuất chọi với thứ đang lưu thì ghi lại thay vì ghi đè im lặng.
      // Engine vẫn nghe theo chính văn — sổ này không chặn gì cả, nó chỉ khiến việc trôi HIỆN RA.
      conflicts: [],
      lastStoryDay: null,
      // Đồng hồ thế giới: trục thời gian duy nhất, tính bằng phút truyện kể từ đầu chat.
      clock: { minutes: 0 },
      storyTime: { label: '', day: null, elapsedDays: null, source: 'none' },
      worldLink: { lastWorldRound: 0, lastDigest: '' }
    };
  }

  // Bảo đảm mọi mảng/đối tượng đều tồn tại sau khi đọc từ dữ liệu lưu trữ cũ hoặc lỗi.
  function ensureShape(state) {
    const target = state && typeof state === 'object' ? state : {};
    const base = defaultState();
    target.version = target.version || base.version;
    target.round = Math.max(0, parseInt(target.round) || 0);
    target.chatLayer = asLayer(target.chatLayer);
    target.npcs = asArray(target.npcs).map(newNpc);
    target.archive = asArray(target.archive).map(newNpc);
    target.travelCache = (target.travelCache && typeof target.travelCache === 'object' && !Array.isArray(target.travelCache))
      ? target.travelCache : {};
    target.rumorQueue = asArray(target.rumorQueue);
    target.traceQueue = asArray(target.traceQueue);
    target.threads = asArray(target.threads).map(newThread);
    target.coverage = (target.coverage && typeof target.coverage === 'object' && !Array.isArray(target.coverage))
      ? target.coverage : {};
    target.tombstones = asArray(target.tombstones)
      .filter(item => item && clean(item.name))
      .map(item => ({ name: clean(item.name), aliases: unique(item.aliases), at: parseInt(item.at) || 0 }))
      .slice(-TOMBSTONE_LIMIT);
    const digest = target.digest && typeof target.digest === 'object' ? target.digest : {};
    target.digest = { text: clean(digest.text), layer: asLayer(digest.layer), round: Math.max(0, parseInt(digest.round) || 0) };
    target.publicFacts = asArray(target.publicFacts);
    target.conflicts = asArray(target.conflicts).slice(-CONFLICT_LIMIT);
    target.lastStoryDay = asLayer(target.lastStoryDay);
    target.clock = { minutes: Math.max(0, parseInt(target.clock?.minutes) || 0) };
    const time = target.storyTime && typeof target.storyTime === 'object' ? target.storyTime : {};
    target.storyTime = { label: clean(time.label), day: asLayer(time.day), elapsedDays: asLayer(time.elapsedDays), source: clean(time.source) || 'none' };
    const scene = target.scene && typeof target.scene === 'object' && !Array.isArray(target.scene) ? target.scene : {};
    target.scene = {
      layer: asLayer(scene.layer),
      location: asArray(scene.location),
      presentIds: asArray(scene.presentIds)
    };
    target.worldLink = target.worldLink && typeof target.worldLink === 'object' ? target.worldLink : clone(base.worldLink);
    return target;
  }

  // ========== Đọc / ghi trạng thái ==========

  function loadState() {
    return ensureShape(parse(window.WORLD_ENGINE_STORE?.getItem(key(STATE_PREFIX)), defaultState()));
  }

  function saveState(state) {
    const payload = ensureShape(clone(state));
    window.WORLD_ENGINE_STORE?.setItem(key(STATE_PREFIX), JSON.stringify(payload));
    return payload;
  }

  function clearState() {
    window.WORLD_ENGINE_STORE?.removeItem(key(STATE_PREFIX));
  }

  // ========== Điểm lưu (sao nguyên cơ chế trạng thái kép a/b của Công Cụ Thế Giới) ==========
  // a = điểm lưu, sao chép toàn bộ trạng thái mỗi khi có lượt mới; b = vùng làm việc mà giao diện hiển thị.
  // Reroll (type=swipe/regenerate) thì chèn a, để lần sinh mới không nhìn thấy hệ quả của lần sinh cũ.

  function loadCheckpoint() {
    const raw = window.WORLD_ENGINE_STORE?.getItem(key(CHECKPOINT_PREFIX));
    return raw ? ensureShape(parse(raw, null)) : null;
  }

  function saveCheckpoint(state) {
    window.WORLD_ENGINE_STORE?.setItem(key(CHECKPOINT_PREFIX), JSON.stringify(ensureShape(clone(state))));
  }

  function clearCheckpoint() {
    window.WORLD_ENGINE_STORE?.removeItem(key(CHECKPOINT_PREFIX));
  }

  // ========== Lùi tầng ==========
  // Điểm lưu chỉ sâu một cấp nên không phủ được trường hợp xoá lùi nhiều tầng. Hai trường cộng dồn
  // (knowledge, offscreenLog) đóng dấu layer để lọc bỏ trực tiếp — lọc chứ không phát lại, vì đây là
  // các bản ghi độc lập, không có gộp/khử trùng như knowledge_index của Công Cụ Ký Ức cũ.
  function rollbackToLayer(state, layer) {
    const target = asLayer(layer);
    if (target === null) return state;
    const dropped = { knowledge: 0, offscreen: 0, rumors: 0, npcs: 0, revived: 0 };

    const stripNpc = npc => {
      const knowledge = npc.knowledge.filter(item => {
        const itemLayer = asLayer(item?.layer);
        return itemLayer === null || itemLayer < target;
      });
      const offscreenLog = npc.offscreenLog.filter(item => {
        const itemLayer = asLayer(item?.layer);
        return itemLayer === null || itemLayer < target;
      });
      dropped.knowledge += npc.knowledge.length - knowledge.length;
      dropped.offscreen += npc.offscreenLog.length - offscreenLog.length;
      npc.knowledge = knowledge;
      npc.offscreenLog = offscreenLog;
      // Dự định chưa hoàn tất được sinh ra ở tầng bị bỏ thì cũng không còn hiệu lực.
      const intentLayer = asLayer(npc.pendingIntent?.layer);
      if (intentLayer !== null && intentLayer >= target) npc.pendingIntent = null;
      return npc;
    };

    // Nhân vật XUẤT HIỆN LẦN ĐẦU ở tầng bị bỏ thì phải biến mất theo. Trước đây chỗ này chỉ lọc
    // các trường cộng dồn bên trong từng nhân vật, nên reroll hay xoá lượt xong thì nhân vật của
    // lần sinh đã bỏ vẫn nằm nguyên trong hồ sơ — chỉ rỗng ruột.
    // Người có firstSeenLayer rỗng thì giữ: đó là người nhập tay hoặc từ lorebook, không thuộc tầng nào.
    const bornAtOrAfter = npc => {
      const born = asLayer(npc?.firstSeenLayer);
      return born !== null && born >= target;
    };
    const removedIds = new Set([...state.npcs, ...state.archive].filter(bornAtOrAfter).map(npc => npc.id));
    dropped.npcs = removedIds.size;

    state.npcs = state.npcs.filter(npc => !removedIds.has(npc.id)).map(stripNpc);
    state.archive = state.archive.filter(npc => !removedIds.has(npc.id)).map(stripNpc);

    // Người bị đưa vào kho ở tầng bị bỏ thì kéo trở lại: cái chết đó chưa từng xảy ra.
    const revived = state.archive.filter(npc => {
      const archivedAt = asLayer(npc?.status?.archivedLayer);
      return archivedAt !== null && archivedAt >= target;
    });
    for (const npc of revived) {
      npc.status.archived = false;
    npc.status.archivedLayer = null;
      npc.status.alive = true;
      npc.status.archivedLayer = null;
      state.archive = state.archive.filter(item => item.id !== npc.id);
      if (!state.npcs.some(item => item.id === npc.id)) state.npcs.push(npc);
    }
    dropped.revived = revived.length;

    // Gỡ luôn quan hệ trỏ tới những người vừa biến mất.
    for (const npc of [...state.npcs, ...state.archive]) {
      npc.relations.npcs = asArray(npc.relations?.npcs).filter(link => !removedIds.has(link?.id));
    }
    state.scene.presentIds = asArray(state.scene?.presentIds).filter(id => !removedIds.has(id));

    const byLayer = list => asArray(list).filter(item => {
      const itemLayer = asLayer(item?.layer);
      return itemLayer === null || itemLayer < target;
    });

    const rumors = byLayer(state.rumorQueue);
    dropped.rumors = state.rumorQueue.length - rumors.length;
    state.rumorQueue = rumors;

    const facts = byLayer(state.publicFacts);
    dropped.facts = state.publicFacts.length - facts.length;
    state.publicFacts = facts;

    // Cảnh được ghi ở tầng bị bỏ thì không còn phản ánh đúng nội dung đang hiển thị.
    if (asLayer(state.scene.layer) !== null && state.scene.layer >= target) {
      state.scene = { layer: null, location: [], presentIds: [] };
    }

    state.chatLayer = target;
    state.lastRollback = { layer: target, dropped };
    return state;
  }

  // ========== Tra cứu NPC ==========

  function findNpc(state, idOrName) {
    const needle = normalized(idOrName);
    if (!needle) return null;
    const match = list => list.find(npc =>
      normalized(npc.id) === needle ||
      normalized(npc.name) === needle ||
      npc.aliases.some(alias => normalized(alias) === needle));
    return match(state.npcs) || match(state.archive) || null;
  }

  function nextNpcId(state) {
    const used = [...state.npcs, ...state.archive]
      .map(npc => parseInt(String(npc.id).replace(/^npc:/, '')))
      .filter(Number.isFinite);
    return 'npc:' + ((used.length ? Math.max(...used) : 0) + 1);
  }

  function upsertNpc(state, seed) {
    const existing = findNpc(state, seed?.id || seed?.name);
    if (!existing) {
      const created = newNpc({ ...seed, id: clean(seed?.id) || nextNpcId(state) });
      state.npcs.push(created);
      return created;
    }
    Object.assign(existing, newNpc({ ...existing, ...seed, id: existing.id }));
    return existing;
  }

  // ========== Kho lưu trữ (NPC chết) ==========
  // Chỉ áp dụng cho bậc trọng yếu — quần chúng vốn không được lưu nên không có gì để đánh dấu.
  // NPC trong kho không sinh hoạt động ngầm và không tính vào npcCoreLimit, nhưng vẫn tra cứu được
  // và ràng buộc tri thức vẫn còn hiệu lực: người khác chưa chắc đã biết là nhân vật này đã chết.

  function archiveNpc(state, idOrName, reason, layer) {
    const npc = findNpc(state, idOrName);
    if (!npc) return null;
    npc.status.alive = false;
    npc.status.archived = true;
    npc.status.archivedLayer = asLayer(layer);
    if (clean(reason)) npc.status.condition = clean(reason);
    state.npcs = state.npcs.filter(item => item.id !== npc.id);
    if (!state.archive.some(item => item.id === npc.id)) state.archive.push(npc);
    return npc;
  }

  const IDENTITY_FIELDS = ['gender', 'pronouns', 'species', 'ageStage', 'appearance', 'socialRole'];

  // Nhân dạng đi theo chính văn: mô hình gửi giá trị mới thì ghi đè, như mọi trục khác.
  // Trách nhiệm "đừng đoán bừa" nằm ở prompt, không nằm ở khoá dữ liệu.
  //
  // Một điều KHÔNG đổi: giá trị rỗng không xoá được thứ đã có. Prompt dặn mô hình chỉ ghi phần
  // thay đổi, nên lượt nào nó im lặng về nhân dạng thì đó là "không có gì mới", không phải "xoá đi".
  // Đây đúng lớp lỗi từng làm mất điểm nhân vật chính hồi trước.
  //
  // Trả về [{ field, from, to }] chứ không chỉ tên trường: bỏ khoá rồi thì thứ duy nhất còn giữ
  // được người chơi khỏi bị trôi âm thầm là NHÌN THẤY nó trôi, mà muốn ghi vào sổ mâu thuẫn thì
  // phải biết giá trị cũ là gì.
  function mergeIdentity(npc, incoming) {
    const changed = [];
    if (!npc || !incoming || typeof incoming !== 'object') return changed;
    for (const field of IDENTITY_FIELDS) {
      const value = clean(incoming[field]);
      if (!value || normalized(npc.identity[field]) === normalized(value)) continue;
      changed.push({ field, from: clean(npc.identity[field]), to: value });
      npc.identity[field] = value;
    }
    return changed;
  }

  // ========== Sổ mâu thuẫn ==========
  // Trích xuất chọi với thứ đang lưu thì ghi lại. Engine KHÔNG chặn — chính văn vẫn thắng, đúng
  // như đã chốt. Sổ này chỉ để việc trôi hiện ra thay vì lặng lẽ, vì bỏ khoá rồi thì con mắt người
  // chơi là lớp bảo vệ duy nhất còn lại.
  const CONFLICT_LIMIT = 60;
  const CONFLICT_KINDS = Object.freeze({
    IDENTITY: 'nhân dạng',
    TELEPORT: 'nhảy vị trí',
    RESURRECT: 'người chết trở lại',
    CLOCK: 'thời gian lùi',
    WITNESS: 'chứng kiến từ xa'
  });

  function recordConflict(state, entry) {
    if (!state || !entry) return null;
    if (!Array.isArray(state.conflicts)) state.conflicts = [];
    const record = {
      kind: clean(entry.kind) || 'khác',
      npcId: clean(entry.npcId),
      npcName: clean(entry.npcName),
      field: clean(entry.field),
      from: clean(entry.from),
      to: clean(entry.to),
      note: clean(entry.note),
      layer: asLayer(entry.layer),
      atMinutes: asLayer(entry.atMinutes)
    };
    state.conflicts.push(record);
    // Sổ đầy thì bỏ mục cũ nhất. Ghi vô hạn thì bản lưu phình ra mà chẳng ai đọc tới cuối.
    if (state.conflicts.length > CONFLICT_LIMIT) {
      state.conflicts = state.conflicts.slice(-CONFLICT_LIMIT);
    }
    return record;
  }

  function clearConflicts(state) {
    if (state) state.conflicts = [];
  }

  // Mô tả nhân dạng thành một dòng, dùng cho prompt và cho ràng buộc gửi AI chính.
  function describeIdentity(npc) {
    const identity = npc?.identity || {};
    const parts = [
      clean(identity.gender),
      clean(identity.pronouns) ? `xưng hô: ${clean(identity.pronouns)}` : '',
      clean(identity.species),
      clean(identity.ageStage),
      clean(identity.socialRole),
      clean(identity.appearance)
    ].filter(Boolean);
    return parts.join(' · ');
  }

  // Xoá hẳn khỏi cả danh sách hoạt động lẫn kho. Dùng khi mô hình nhận nhầm một nhân vật không
  // có thật, hoặc gộp nhầm hai người thành một — khác với archiveNpc là "đã chết nhưng vẫn tính".
  function removeNpc(state, idOrName) {
    const npc = findNpc(state, idOrName);
    if (!npc) return null;
    state.npcs = state.npcs.filter(item => item.id !== npc.id);
    state.archive = state.archive.filter(item => item.id !== npc.id);
    state.scene.presentIds = asArray(state.scene?.presentIds).filter(id => id !== npc.id);
    // Gỡ luôn khỏi quan hệ của người khác, nếu không sẽ còn trỏ tới người không tồn tại.
    for (const other of [...state.npcs, ...state.archive]) {
      other.relations.npcs = asArray(other.relations?.npcs)
        .filter(link => normalized(link?.id) !== normalized(npc.id) && normalized(link?.name) !== normalized(npc.name));
    }
    // Bia mộ: xoá tay rồi thì lượt sau mô hình phải thôi thêm lại. Không có vế này thì "xoá hẳn"
    // chỉ có tác dụng đúng một lượt, và người dùng phải tự gõ tên vào danh sách chặn mới yên.
    addTombstone(state, npc.name, npc.aliases);
    return npc;
  }

  // ========== Bia mộ ==========
  // Ghi lại những cái tên người chơi đã CỐ Ý xoá. Khác với kho lưu trữ: kho là "người này rời sân
  // khấu", bia mộ là "đừng dựng người này lên nữa". Bỏ được bằng tay khi đổi ý.
  const TOMBSTONE_LIMIT = 60;

  function addTombstone(state, name, aliases) {
    const primary = clean(name);
    if (!state || !primary) return null;
    if (!Array.isArray(state.tombstones)) state.tombstones = [];
    const existing = state.tombstones.find(item => normalized(item.name) === normalized(primary));
    if (existing) return existing;
    const stone = { name: primary, aliases: unique(aliases), at: Date.now() };
    state.tombstones.push(stone);
    if (state.tombstones.length > TOMBSTONE_LIMIT) {
      state.tombstones = state.tombstones.slice(-TOMBSTONE_LIMIT);
    }
    return stone;
  }

  function removeTombstone(state, name) {
    const wanted = normalized(name);
    const before = asArray(state?.tombstones).length;
    if (!state) return false;
    state.tombstones = asArray(state.tombstones).filter(item => normalized(item.name) !== wanted);
    return state.tombstones.length !== before;
  }

  // Tên này có bị chặn không — xét cả biệt danh, vì mô hình hay gọi bằng tên khác ở lượt sau.
  function isTombstoned(state, name) {
    const wanted = normalized(name);
    if (!wanted) return false;
    return asArray(state?.tombstones).some(item =>
      normalized(item.name) === wanted || asArray(item.aliases).some(alias => normalized(alias) === wanted));
  }

  function reviveNpc(state, idOrName) {
    const npc = findNpc(state, idOrName);
    if (!npc) return null;
    npc.status.alive = true;
    npc.status.archived = false;
    state.archive = state.archive.filter(item => item.id !== npc.id);
    if (!state.npcs.some(item => item.id === npc.id)) state.npcs.push(npc);
    return npc;
  }

  // ========== Bộ lọc 3 bậc ==========
  // Vượt npcCoreLimit thì NPC trọng yếu lâu không xuất hiện nhất bị hạ bậc. NPC được ghim thì miễn.
  // Đây là van chặn duy nhất ngăn chi phí prompt phình ra khi truyện dài.
  function enforceCoreLimit(state, limit) {
    const max = Math.max(1, parseInt(limit) || 12);
    const core = state.npcs.filter(npc => npc.tier === 'core' && !npc.status.archived);
    if (core.length <= max) return [];

    const demotable = core.filter(npc => !npc.pinned)
      .sort((a, b) => (a.lastSeenLayer ?? -1) - (b.lastSeenLayer ?? -1));
    const overflow = core.length - max;
    const demoted = demotable.slice(0, Math.max(0, overflow));
    for (const npc of demoted) npc.tier = 'peripheral';
    return demoted.map(npc => npc.id);
  }

  // ========== Vị trí và di chuyển ==========

  function proximity(pathA, pathB) {
    const a = asArray(pathA).map(normalized).filter(Boolean);
    const b = asArray(pathB).map(normalized).filter(Boolean);
    if (!a.length || !b.length) return PROXIMITY.FAR;

    let shared = 0;
    while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared += 1;

    if (shared === a.length && shared === b.length) return PROXIMITY.SAME_SPOT;
    if (shared >= 3) return PROXIMITY.SAME_CITY;
    if (shared === 2) return PROXIMITY.SAME_REGION;
    return PROXIMITY.FAR;
  }

  const travelKey = (from, to) => `${clean(from)}→${clean(to)}`;

  function getTravel(state, from, to) {
    return state.travelCache[travelKey(from, to)] || null;
  }

  function setTravel(state, from, to, value) {
    const eta = Math.max(0, parseInt(value?.etaRounds) || 0);
    state.travelCache[travelKey(from, to)] = {
      etaRounds: eta,
      travelMode: clean(value?.travelMode),
      storyDays: Number.isFinite(Number(value?.storyDays)) ? Number(value.storyDays) : null,
      updatedRound: Math.max(0, parseInt(value?.updatedRound) || state.round || 0)
    };
    return state.travelCache[travelKey(from, to)];
  }

  // ========== Đồng hồ thế giới ==========
  // Trục thời gian duy nhất, tính bằng PHÚT truyện kể từ đầu cuộc trò chuyện. Một lượt hội thoại
  // không phải một đơn vị thời gian: nó chỉ là lúc quyết toán, còn đồng hồ nhích bao nhiêu là do
  // chính văn quyết định. Đây là chỗ khác căn bản so với bản cũ đếm bằng "còn N lượt".
  const MINUTES_PER_DAY = 24 * 60;

  function advanceClock(state, minutes) {
    const step = Math.max(0, Math.round(Number(minutes) || 0));
    state.clock = { minutes: Math.max(0, (parseInt(state.clock?.minutes) || 0) + step) };
    return state.clock.minutes;
  }

  function clockMinutes(state) {
    return Math.max(0, parseInt(state.clock?.minutes) || 0);
  }

  function formatClock(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    const day = Math.floor(total / MINUTES_PER_DAY) + 1;
    const rest = total % MINUTES_PER_DAY;
    const hour = String(Math.floor(rest / 60)).padStart(2, '0');
    const minute = String(rest % 60).padStart(2, '0');
    return `Ngày ${day}, ${hour}:${minute}`;
  }

  // Quy khoảng thời gian ra phút. Nhận cả ba đơn vị để mô hình muốn báo kiểu nào cũng được.
  function toMinutes(elapsed) {
    if (!elapsed || typeof elapsed !== 'object') return null;
    const days = Number(elapsed.days);
    const hours = Number(elapsed.hours);
    const minutes = Number(elapsed.minutes);
    const parts = [days, hours, minutes].filter(Number.isFinite);
    if (!parts.length) return null;
    return Math.max(0, Math.round(
      (Number.isFinite(days) ? days : 0) * MINUTES_PER_DAY
      + (Number.isFinite(hours) ? hours : 0) * 60
      + (Number.isFinite(minutes) ? minutes : 0)
    ));
  }

  function describeDuration(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    if (total < 1) return 'gần như chưa nhích';
    if (total < 60) return `${total} phút`;
    if (total < MINUTES_PER_DAY) {
      const hours = Math.floor(total / 60);
      const rest = total % 60;
      return rest ? `${hours} giờ ${rest} phút` : `${hours} giờ`;
    }
    const days = Math.floor(total / MINUTES_PER_DAY);
    const hours = Math.floor((total % MINUTES_PER_DAY) / 60);
    return hours ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  }

  // ========== Bốn kiểu hẹn ==========
  // Không phải việc gì cũng tiến theo cùng một cách. Rèn một thanh kiếm cần 20 giờ NGỒI RÈN, chứ
  // không phải 20 giờ trôi qua; một cuộc hẹn thì tới đúng giờ mới xảy ra; chờ hồi âm thì không có
  // hạn nào cả. Bản cũ quy tất cả về "còn N lượt" nên cái nào cũng sai theo kiểu riêng của nó.
  const SCHEDULE_MODES = ['natural', 'effort', 'scheduled', 'conditional'];

  function newSchedule(seed) {
    const source = seed || {};
    const mode = SCHEDULE_MODES.includes(source.mode) ? source.mode : 'natural';
    return {
      mode,
      dueAt: asLayer(source.dueAt),              // natural + scheduled: mốc phút truyện phải tới
      needMinutes: Math.max(0, parseInt(source.needMinutes) || 0),   // effort: tổng công cần bỏ ra
      doneMinutes: Math.max(0, parseInt(source.doneMinutes) || 0),   // effort: đã bỏ ra bao nhiêu
      condition: clean(source.condition)          // conditional: đợi điều gì
    };
  }

  // Một việc đã tới lúc phải kết chưa?
  function isScheduleDue(schedule, nowMinutes) {
    if (!schedule) return false;
    switch (schedule.mode) {
      case 'effort':
        return schedule.needMinutes > 0 && schedule.doneMinutes >= schedule.needMinutes;
      case 'conditional':
        return false;   // chỉ kết khi mô hình báo điều kiện đã xảy ra
      case 'scheduled':
      case 'natural':
      default:
        return schedule.dueAt !== null && nowMinutes >= schedule.dueAt;
    }
  }

  function describeSchedule(schedule, nowMinutes) {
    if (!schedule) return '';
    switch (schedule.mode) {
      case 'effort': {
        const left = Math.max(0, schedule.needMinutes - schedule.doneMinutes);
        // describeDuration(0) trả "gần như chưa nhích", đọc lạc nghĩa trong ngữ cảnh này.
        const done = schedule.doneMinutes > 0 ? describeDuration(schedule.doneMinutes) : 'chưa bắt đầu';
        return `cần bỏ công thêm ${describeDuration(left)} (đã làm ${done} / cần ${describeDuration(schedule.needMinutes)})`;
      }
      case 'scheduled':
        return schedule.dueAt === null ? 'hẹn giờ chưa rõ' : `hẹn lúc ${formatClock(schedule.dueAt)}`;
      case 'conditional':
        return schedule.condition ? `chờ điều kiện: ${schedule.condition}` : 'chờ điều kiện chưa rõ';
      case 'natural':
      default: {
        if (schedule.dueAt === null) return 'chưa rõ hạn';
        const left = schedule.dueAt - nowMinutes;
        return left <= 0 ? 'đã tới hạn' : `còn ${describeDuration(left)}`;
      }
    }
  }

  // ========== Dự định đang treo ==========
  // Dự định cũng phải đếm ngược như hành trình. Trước đây nó chỉ được đặt vào rồi đưa vào prompt
  // mỗi lượt mà không bao giờ trừ hay hết hạn, nên một dự định kiểu "đi ăn ngay hôm nay" vẫn được
  // nhắc lại nguyên văn sau khi truyện đã nhảy ba ngày — mô hình đọc thấy thì viết tiếp cảnh đó.
  //
  // Vòng đời: còn hạn → đến hạn (phải xử lý dứt điểm trong lượt này) → quá hạn thì bỏ.
  // Cho đúng một lượt ở trạng thái "đến hạn" để mô hình có cơ hội kết lại, không thì treo mãi.
  // Đếm theo ĐỒNG HỒ, không theo lượt. elapsedMinutes là thời gian truyện vừa trôi qua ở lượt này;
  // workedMinutes là phần trong đó nhân vật thực sự bỏ công (chỉ dùng cho kiểu 'effort').
  //
  // Đường lui: không đọc được thời gian thì elapsedMinutes null, lúc đó vẫn trừ một bước mặc định
  // để mọi thứ không đứng im vĩnh viễn — thà ước lượng thô còn hơn treo mãi.
  function tickIntents(state, elapsedMinutes, options) {
    const due = [], expired = [];
    const now = clockMinutes(state);
    // asLayer chứ không phải Number.isFinite(Number(v)): Number(null) === 0 nên bản viết thẳng sẽ
    // coi "không biết" thành "không trôi phút nào" và bước lui không bao giờ chạy.
    const reported = asLayer(elapsedMinutes);
    const elapsed = reported !== null
      ? Math.max(0, Math.round(reported))
      : Math.max(0, parseInt(options?.fallbackMinutes) || 0);

    for (const npc of state.npcs) {
      const intent = npc.pendingIntent;
      if (!intent || !clean(intent.action)) continue;
      intent.schedule = newSchedule(intent.schedule);

      // Kiểu 'effort' chỉ tiến khi nhân vật thực sự ngồi làm. Mặc định coi như họ có làm, trừ khi
      // đang đi đường — không ai vừa cưỡi ngựa vừa rèn kiếm được.
      if (intent.schedule.mode === 'effort') {
        const busyTravelling = npc.location?.movingTo && (npc.location.arriveAt ?? null) !== null;
        if (!busyTravelling) intent.schedule.doneMinutes += elapsed;
      }

      // Đã ở trạng thái đến hạn từ lượt trước mà vẫn còn đây: mô hình không kết, bỏ đi.
      if (intent.due === true) { npc.pendingIntent = null; expired.push(npc.id); continue; }

      if (isScheduleDue(intent.schedule, now)) {
        intent.due = true;
        due.push(npc.id);
        continue;
      }

      // Việc ngắn hạn mà thời gian đã trôi qua xa hơn hẳn thì lỗi thời, dù chưa tới mốc hẹn.
      // Ngưỡng một ngày: một dự định "hôm nay" mà đã sang ngày khác thì nó đã kết thúc rồi.
      const bornAt = asLayer(intent.bornAt);
      if (bornAt !== null && intent.schedule.mode !== 'conditional'
          && now - bornAt >= MINUTES_PER_DAY && !intent.due) {
        intent.due = true;
        intent.staleByTime = true;
        due.push(npc.id);
      }
    }

    return { due: unique(due), expired: unique(expired), elapsed };
  }

  // Trừ dần mỗi lượt. Engine chỉ đếm, không tự phán đoán địa lý — việc đó do AI làm một lần khi
  // hành trình bắt đầu (xem npc-engine-offscreen.js).
  // Hành trình cũng chạy theo đồng hồ: arriveAt là mốc phút truyện mà nhân vật tới nơi.
  // Giữ đường lui cho dữ liệu cũ còn dùng etaRounds — trừ dần một bước mỗi lượt như trước.
  function tickTravel(state) {
    const arrived = [];
    const now = clockMinutes(state);

    for (const npc of state.npcs) {
      const location = npc.location;
      if (!location.movingTo) continue;

      const arriveAt = asLayer(location.arriveAt);
      if (arriveAt !== null) {
        if (now < arriveAt) continue;
      } else {
        // Dữ liệu cũ: không có mốc thời gian, đếm lượt như bản trước.
        const eta = Math.max(0, parseInt(location.etaRounds) || 0);
        if (eta > 1) { location.etaRounds = eta - 1; continue; }
      }

      location.path = asArray(location.movingTo).length ? clone(location.movingTo) : location.path;
      location.movingTo = null;
      location.arriveAt = null;
      location.etaRounds = 0;
      location.travelMode = '';
      arrived.push(npc.id);
    }
    return arrived;
  }

  return {
    VERSION,
    TIERS,
    KNOWLEDGE_SOURCES,
    PROXIMITY,
    defaultState,
    ensureShape,
    newNpc,
    loadState,
    saveState,
    clearState,
    loadCheckpoint,
    saveCheckpoint,
    clearCheckpoint,
    rollbackToLayer,
    findNpc,
    nextNpcId,
    upsertNpc,
    archiveNpc,
    reviveNpc,
    removeNpc,
    mergeIdentity,
    describeIdentity,
    IDENTITY_FIELDS,
    newThread,
    addThread,
    ageThreads,
    THREAD_STAGES,
    linkNpcs,
    addTombstone,
    removeTombstone,
    isTombstoned,
    TOMBSTONE_LIMIT,
    coverageKey,
    touchCoverage,
    coverageAge,
    stalestRegions,
    recordConflict,
    clearConflicts,
    CONFLICT_KINDS,
    CONFLICT_LIMIT,
    enforceCoreLimit,
    proximity,
    travelKey,
    getTravel,
    setTravel,
    tickTravel,
    tickIntents,
    MINUTES_PER_DAY,
    SCHEDULE_MODES,
    advanceClock,
    clockMinutes,
    formatClock,
    toMinutes,
    describeDuration,
    newSchedule,
    isScheduleDue,
    describeSchedule
  };
})();
