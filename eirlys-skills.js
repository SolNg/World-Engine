// eirlys-skills.js — Bảng kỹ năng của Eirlys: đọc trạng thái hai engine, và đề nghị vài thao tác
//
// Hai mức rủi ro, xử lý khác hẳn nhau:
//   'đọc'  — chạy NGAY, không đổi gì cả, kết quả đưa lại cho mô hình để nó trả lời có căn cứ.
//   'sửa'  — KHÔNG bao giờ tự chạy. Eirlys chỉ được ĐỀ NGHỊ, người chơi bấm duyệt mới thi hành.
//
// Ranh giới đó là cố ý: một quản gia đọc nhầm thì chỉ trả lời sai, sửa nhầm thì hỏng hồ sơ của
// người ta. Mô hình không có cách nào vượt qua vì tầng thi hành tự kiểm lại mức rủi ro.
window.EIRLYS_SKILLS = (function() {
  const VERSION = '1.0.0';

  const clean = value => String(value == null ? '' : value).trim();
  const normalized = value => clean(value).toLocaleLowerCase();
  const asArray = value => Array.isArray(value) ? value : [];

  const npcData = () => window.NPC_ENGINE_DATA;
  const npcConfig = () => window.NPC_ENGINE_SETTINGS;
  const core = () => window.WORLD_ENGINE_CORE;

  function requireNpc() {
    if (!npcData()?.loadState) throw new Error('Công Cụ Nhân Vật chưa nạp');
    return npcData().loadState();
  }

  function describePath(path) {
    const parts = asArray(path).map(clean).filter(Boolean);
    return parts.length ? parts.join(' › ') : 'chưa rõ';
  }

  function findNpcLoose(state, name) {
    const wanted = normalized(name);
    if (!wanted) return null;
    const pool = [...asArray(state.npcs), ...asArray(state.archive)];
    return pool.find(npc => normalized(npc.name) === wanted)
      || pool.find(npc => asArray(npc.aliases).some(alias => normalized(alias) === wanted))
      || pool.find(npc => normalized(npc.name).includes(wanted))
      || null;
  }

  // ========== Kỹ năng ĐỌC ==========

  const READ_SKILLS = [
    {
      id: 'xem_nhan_vat',
      risk: 'đọc',
      label: 'Xem hồ sơ một nhân vật',
      params: '{ "ten": "tên nhân vật" }',
      run: args => {
        const state = requireNpc();
        const npc = findNpcLoose(state, args?.ten);
        if (!npc) return `Không có ai tên "${clean(args?.ten)}" trong hồ sơ.`;

        const lines = [
          `${npc.name}${npc.aliases?.length ? ' (còn gọi: ' + npc.aliases.join(', ') + ')' : ''}`,
          `Bậc: ${npc.tier === 'core' ? 'trọng yếu' : 'ngoại vi'} · điểm ${npc.significance || 0}${npc.pinned ? ' · đã ghim' : ''}`,
          `Nhân dạng: ${npcData().describeIdentity(npc) || 'chưa rõ'}`,
          `Vị trí: ${describePath(npc.location?.path)}${npc.location?.movingTo ? ' → đang tới ' + describePath(npc.location.movingTo) : ''}`
        ];
        if (npc.location?.userBelievesAt && npc.location.userBelievesAt !== describePath(npc.location.path)) {
          lines.push(`Người chơi tưởng đang ở: ${npc.location.userBelievesAt}`);
        }
        if (npc.faction?.name) lines.push(`Thế lực: ${npc.faction.name}${npc.faction.role ? ' — ' + npc.faction.role : ''}`);
        const goals = asArray(npc.goals).map(goal => `${clean(goal.text)} (${clean(goal.progress) || 'đang tiến hành'}`.replace(/$/, ')'));
        if (goals.length) lines.push(`Mục tiêu: ${goals.join('; ')}`);
        if (npc.relations?.user?.attitude) {
          lines.push(`Với người chơi: ${npc.relations.user.attitude} (tin cậy ${npc.relations.user.trust || 0})`);
        }
        const peers = asArray(npc.relations?.npcs).filter(item => item?.name);
        if (peers.length) lines.push(`Với người khác: ${peers.map(item => `${item.name} (${item.type || 'chưa rõ'})`).join('; ')}`);
        const known = asArray(npc.knowledge).slice(-8).map(item => `${clean(item.fact)} [${clean(item.source)}]`);
        if (known.length) lines.push(`Biết: ${known.join('; ')}`);
        lines.push(`Trạng thái: ${clean(npc.status?.condition) || 'chưa rõ'}${npc.status?.resources ? ' · ' + npc.status.resources : ''}${npc.status?.alive === false ? ' · ĐÃ CHẾT' : ''}${npc.status?.archived ? ' · trong kho' : ''}`);
        if (npc.pendingIntent?.action) lines.push(`Dự định: ${npc.pendingIntent.action}`);
        const log = asArray(npc.offscreenLog).slice(-5).map(entry => clean(entry.action)).filter(Boolean);
        if (log.length) lines.push(`Việc đã làm ở hậu trường: ${log.join(' → ')}`);
        return lines.join('\n');
      }
    },
    {
      id: 'liet_ke_nhan_vat',
      risk: 'đọc',
      label: 'Liệt kê nhân vật',
      params: '{ "bac": "trọng yếu / ngoại vi / kho, để trống là tất cả" }',
      run: args => {
        const state = requireNpc();
        const want = normalized(args?.bac);
        const rows = [];
        if (!want || want.includes('trọng')) {
          rows.push(...asArray(state.npcs).filter(npc => npc.tier === 'core')
            .map(npc => `[trọng yếu ${npc.significance || 0}] ${npc.name} — ${describePath(npc.location?.path)}`));
        }
        if (!want || want.includes('ngoại')) {
          rows.push(...asArray(state.npcs).filter(npc => npc.tier !== 'core')
            .map(npc => `[ngoại vi ${npc.significance || 0}] ${npc.name}`));
        }
        if (!want || want.includes('kho')) {
          rows.push(...asArray(state.archive).map(npc => `[kho] ${npc.name}`));
        }
        return rows.length ? rows.join('\n') : 'Chưa có nhân vật nào ở mục này.';
      }
    },
    {
      id: 'xem_tuyen_he_qua',
      risk: 'đọc',
      label: 'Xem tuyến hệ quả đang treo',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const rows = asArray(state.threads).map(item =>
          `[${item.stage}] ${item.text}${item.npcName ? ' — ' + item.npcName : ''} <vì ${item.cause || 'chưa rõ'}> (id ${item.id})`);
        return rows.length ? rows.join('\n') : 'Chưa có tuyến hệ quả nào.';
      }
    },
    {
      id: 'xem_so_mau_thuan',
      risk: 'đọc',
      label: 'Xem sổ mâu thuẫn',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const rows = asArray(state.conflicts).slice(-15).map(item =>
          `tầng ${item.layer ?? '?'} · ${item.kind}${item.npcName ? ' · ' + item.npcName : ''}: ${item.field} ${item.from || '—'} → ${item.to || '—'}${item.note ? ' (' + item.note + ')' : ''}`);
        return rows.length ? rows.join('\n') : 'Sổ mâu thuẫn trống — chưa ghi nhận chỗ nào lệch.';
      }
    },
    {
      id: 'xem_tin_don_dau_vet',
      risk: 'đọc',
      label: 'Xem tin đồn và dấu vết',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const rumors = asArray(state.rumorQueue).slice(-10).map(item =>
          `[tin đồn${item.acknowledged ? ', đã vào truyện' : ', chưa ai kể'}] ${item.text}`);
        const traces = asArray(state.traceQueue).slice(-10).map(item =>
          `[dấu vết${item.acknowledged ? ', đã vào truyện' : ', chưa ai kể'}] ${item.text} @ ${describePath(item.at)}`);
        const all = [...rumors, ...traces];
        return all.length ? all.join('\n') : 'Chưa có tin đồn hay dấu vết nào.';
      }
    },
    {
      id: 'xem_bia_mo',
      risk: 'đọc',
      label: 'Xem những tên đã bị chặn dựng lại',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const rows = asArray(state.tombstones).map(stone =>
          `${stone.name}${asArray(stone.aliases).length ? ' (còn gọi: ' + stone.aliases.join(', ') + ')' : ''}`);
        return rows.length ? rows.join('\n') : 'Chưa chặn tên nào.';
      }
    },
    {
      id: 'xem_vung_nguoi',
      risk: 'đọc',
      label: 'Xem vùng nào lâu chưa được ngó tới',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const now = npcData().clockMinutes(state);
        const rows = npcData().stalestRegions(state, now, 8).map(item =>
          `${item.region} — nguội ${Math.floor(item.age / npcData().MINUTES_PER_DAY)} ngày truyện`);
        return rows.length ? rows.join('\n') : 'Sổ phủ vùng còn trống, chưa đủ dữ liệu để nói vùng nào bị bỏ quên.';
      }
    },
    {
      id: 'xem_bang_diem_chon',
      risk: 'đọc',
      label: 'Xem engine chấm điểm chọn ai cho hoạt động ngầm và vì sao',
      params: '{}',
      run: () => {
        const scored = window.NPC_ENGINE?.getLastSelection?.() || [];
        if (!scored.length) return 'Chưa có lượt chọn nào để xem.';
        return scored.map(item =>
          `${clean(item.npc?.name)} — ${item.score} điểm (${asArray(item.reasons).join(', ') || 'không có lý do nổi bật'})`).join('\n');
      }
    },
    {
      id: 'xem_tom_tat',
      risk: 'đọc',
      label: 'Xem tóm tắt tình hình nhân vật',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const digest = window.NPC_ENGINE?.getDigest?.(state);
        if (!digest?.text) return 'Chưa có tóm tắt nào.';
        return `${digest.prose ? '[mô hình viết]' : '[dựng bằng mã]'}\n${digest.text}`;
      }
    },
    {
      id: 'xem_khoi_chen',
      risk: 'đọc',
      label: 'Xem ràng buộc đang gửi cho AI chính',
      params: '{}',
      run: () => {
        const state = requireNpc();
        const st = npcConfig()?.getSettings?.(true) || {};
        const text = window.NPC_ENGINE?.buildInjectionText?.(state, st, {}) || '';
        return text ? `Dài ${text.length} ký tự:\n${text}` : 'Lượt này không chèn gì cả (có thể đã tắt, hoặc chưa có dữ liệu).';
      }
    },
    {
      id: 'xem_cai_dat',
      risk: 'đọc',
      label: 'Xem cấu hình một engine',
      params: '{ "engine": "nhan-vat / the-gioi", "khoa": "tên khoá, để trống là xem những khoá đáng chú ý" }',
      run: args => {
        const which = normalized(args?.engine);
        const settings = which.includes('the') || which.includes('thế') || which === 'world'
          ? (window.WORLD_ENGINE_API?.getSettings?.(true) || {})
          : (npcConfig()?.getSettings?.(true) || {});

        const hide = key => /key|token$/i.test(key);
        const wanted = clean(args?.khoa);
        if (wanted) {
          if (hide(wanted)) return 'Khoá API thì tôi không đọc ra đâu.';
          return `${wanted} = ${JSON.stringify(settings[wanted])}`;
        }
        const notable = ['engineEnabled', 'evolveMode', 'evolveEveryX', 'npcCoreLimit', 'significanceThreshold',
          'offscreenEnabled', 'offscreenMaxPerRound', 'offscreenAggressiveness', 'locationFogMode',
          'knowledgeInjectScope', 'injectMaxChars', 'threadLimit', 'digestEnabled', 'worldbookEnabled',
          'filterTags', 'fallbackMinutesPerTurn'];
        return notable
          .filter(key => settings[key] !== undefined)
          .map(key => `${key} = ${JSON.stringify(settings[key])}`)
          .join('\n') || 'Không đọc được cấu hình.';
      }
    },
    {
      id: 'xem_the_gioi',
      risk: 'đọc',
      label: 'Xem trạng thái Công Cụ Thế Giới',
      params: '{}',
      run: () => {
        const state = core()?.loadState?.();
        if (!state) return 'Công Cụ Thế Giới chưa có trạng thái nào.';
        const lines = [
          `Vòng ${state.round || 0}`,
          `Tóm tắt: ${clean(state.worldDigest) || 'chưa có'}`
        ];
        const events = asArray(state.events).map(item => `${clean(item.name)} (${clean(item.stage) || 'chưa rõ'})`);
        if (events.length) lines.push(`Sự kiện: ${events.join('; ')}`);
        const factions = asArray(state.factions).map(item => `${clean(item.name)}${item.status ? ' — ' + clean(item.status) : ''}`);
        if (factions.length) lines.push(`Thế lực: ${factions.join('; ')}`);
        if (state.reputation) lines.push(`Danh tiếng: ${JSON.stringify(state.reputation)}`);
        return lines.join('\n');
      }
    },
    {
      id: 'chan_doan',
      risk: 'đọc',
      label: 'Chẩn đoán nhanh',
      params: '{}',
      run: () => {
        const diag = window.WORLD_ENGINE_DIAG?.collect?.('npc');
        if (!diag) return 'Module chẩn đoán chưa nạp.';
        const redacted = window.WORLD_ENGINE_DIAG.redactProse
          ? window.WORLD_ENGINE_DIAG.redactProse(diag) : diag;
        return JSON.stringify({
          npcState: redacted.npcState,
          conflicts: redacted.conflicts,
          extraction: { isRunning: redacted.extraction?.isRunning, lastError: redacted.extraction?.lastError },
          filterRegex: redacted.filterRegex
        }, null, 1);
      }
    }
  ];

  // ========== Kỹ năng SỬA — chỉ được ĐỀ NGHỊ ==========
  // Không hàm nào ở đây được gọi từ đường chạy của mô hình. Chúng chỉ chạy khi người chơi bấm duyệt.

  const ACTION_SKILLS = [
    {
      id: 'doi_cai_dat',
      risk: 'sửa',
      label: 'Đổi một mục cấu hình',
      params: '{ "engine": "nhan-vat", "khoa": "tên khoá", "gia_tri": giá trị mới }',
      describe: args => `Đổi ${clean(args?.khoa)} của ${clean(args?.engine) || 'Công Cụ Nhân Vật'} thành ${JSON.stringify(args?.gia_tri)}`,
      run: args => {
        const key = clean(args?.khoa);
        if (!key) throw new Error('Thiếu tên khoá');
        if (/key|token$/i.test(key)) throw new Error('Không đụng tới khoá API');
        const which = normalized(args?.engine);
        if (which.includes('the') || which.includes('thế') || which === 'world') {
          throw new Error('Cấu hình Công Cụ Thế Giới phải sửa tay ở bảng của nó');
        }
        npcConfig().patchSettings({ [key]: args?.gia_tri });
        window.NPC_ENGINE?.applyInjection?.();
        return `Đã đặt ${key} = ${JSON.stringify(args?.gia_tri)}`;
      }
    },
    {
      id: 'ghim_nhan_vat',
      risk: 'sửa',
      label: 'Ghim hoặc bỏ ghim nhân vật',
      params: '{ "ten": "tên", "ghim": true }',
      describe: args => `${args?.ghim === false ? 'Bỏ ghim' : 'Ghim'} ${clean(args?.ten)}`,
      run: args => {
        const state = requireNpc();
        const npc = findNpcLoose(state, args?.ten);
        if (!npc) throw new Error(`Không có ai tên "${clean(args?.ten)}"`);
        npc.pinned = args?.ghim !== false;
        npcData().saveState(state);
        window.NPC_ENGINE?.applyInjection?.();
        return `${npc.name} ${npc.pinned ? 'đã được ghim' : 'đã bỏ ghim'}`;
      }
    },
    {
      id: 'doi_bac_nhan_vat',
      risk: 'sửa',
      label: 'Nâng hoặc hạ bậc nhân vật',
      params: '{ "ten": "tên", "bac": "trọng yếu / ngoại vi" }',
      describe: args => `Đưa ${clean(args?.ten)} sang bậc ${clean(args?.bac)}`,
      run: args => {
        const state = requireNpc();
        const npc = findNpcLoose(state, args?.ten);
        if (!npc) throw new Error(`Không có ai tên "${clean(args?.ten)}"`);
        npc.tier = normalized(args?.bac).includes('trọng') ? 'core' : 'peripheral';
        npcData().saveState(state);
        window.NPC_ENGINE?.applyInjection?.();
        return `${npc.name} giờ là ${npc.tier === 'core' ? 'trọng yếu' : 'ngoại vi'}`;
      }
    },
    {
      id: 'cho_tuyen_nguoi',
      risk: 'sửa',
      label: 'Cho một tuyến hệ quả nguội',
      params: '{ "id": "thread:1" }',
      describe: args => `Cho tuyến ${clean(args?.id)} nguội`,
      run: args => {
        const state = requireNpc();
        const thread = asArray(state.threads).find(item => item.id === clean(args?.id));
        if (!thread) throw new Error(`Không có tuyến ${clean(args?.id)}`);
        thread.stage = 'đã nguội';
        npcData().saveState(state);
        window.NPC_ENGINE?.applyInjection?.();
        return `Tuyến "${thread.text}" đã nguội`;
      }
    },
    {
      id: 'xoa_so_mau_thuan',
      risk: 'sửa',
      label: 'Xoá sổ mâu thuẫn',
      params: '{}',
      describe: () => 'Xoá toàn bộ sổ mâu thuẫn (hồ sơ nhân vật không đổi)',
      run: () => {
        const state = requireNpc();
        const count = asArray(state.conflicts).length;
        npcData().clearConflicts(state);
        npcData().saveState(state);
        return `Đã xoá ${count} mục trong sổ mâu thuẫn`;
      }
    },
    {
      id: 'viet_lai_tom_tat',
      risk: 'sửa',
      label: 'Viết lại tóm tắt tình hình nhân vật',
      params: '{}',
      describe: () => 'Gọi mô hình viết lại đoạn tóm tắt ở trang chủ',
      run: async () => {
        const state = requireNpc();
        const st = npcConfig().getSettings(true);
        const text = await window.NPC_ENGINE?.runDigest?.(state, { ...st, digestEnabled: true });
        if (!text) throw new Error('Viết tóm tắt thất bại');
        npcData().saveState(state);
        return 'Đã viết lại tóm tắt';
      }
    }
  ];

  const ALL = [...READ_SKILLS, ...ACTION_SKILLS];

  function byId(id) {
    return ALL.find(skill => skill.id === clean(id)) || null;
  }

  // Danh mục gửi cho mô hình. Nêu rõ mức rủi ro để nó biết cái nào là đề nghị, cái nào chạy được ngay.
  function catalogue(allowActions) {
    return ALL
      .filter(skill => skill.risk === 'đọc' || allowActions !== false)
      .map(skill => `- ${skill.id} [${skill.risk}] ${skill.label} · tham số: ${skill.params}`)
      .join('\n');
  }

  // Thi hành kỹ năng ĐỌC. Tầng này tự kiểm lại mức rủi ro: mô hình có gọi tên kỹ năng sửa ở đây
  // cũng không chạy được. Không tin vào việc mô hình nghe lời phân loại trong prompt.
  function runRead(id, args) {
    const skill = byId(id);
    if (!skill) return { id: clean(id), ok: false, text: 'Không có kỹ năng này' };
    if (skill.risk !== 'đọc') return { id: skill.id, ok: false, text: 'Kỹ năng này phải người chơi duyệt, không chạy thẳng được' };
    try {
      return { id: skill.id, ok: true, text: String(skill.run(args) ?? '') };
    } catch (error) {
      return { id: skill.id, ok: false, text: 'Lỗi: ' + (error?.message || error) };
    }
  }

  // Thi hành kỹ năng SỬA. CHỈ được gọi từ nút duyệt của người chơi, không từ đường chạy mô hình.
  async function runAction(id, args) {
    const skill = byId(id);
    if (!skill) throw new Error('Không có kỹ năng này');
    if (skill.risk !== 'sửa') throw new Error('Kỹ năng này không phải loại cần duyệt');
    return String(await skill.run(args) ?? '');
  }

  function describeAction(id, args) {
    const skill = byId(id);
    if (!skill || skill.risk !== 'sửa') return '';
    try { return clean(skill.describe?.(args)) || skill.label; }
    catch (error) { return skill.label; }
  }

  return {
    VERSION,
    READ_SKILLS,
    ACTION_SKILLS,
    byId,
    catalogue,
    runRead,
    runAction,
    describeAction
  };
})();
