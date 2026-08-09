// eirlys-knowledge.js — Kho tri thức cục bộ về chính extension này
//
// Đây là thứ ngăn Eirlys bịa. Hỏi "vì sao nhân vật không tự sinh" mà không có kho này thì mô hình
// sẽ dựng ra một lời giải thích nghe rất hợp lý về một cơ chế không tồn tại. Có kho thì nó trả lời
// theo đúng cái engine làm thật, và khi không có mục nào khớp thì nó biết mà nói "chỗ này tôi không rõ".
window.EIRLYS_KNOWLEDGE = (function() {
  const VERSION = '1.0.0';

  const clean = value => String(value == null ? '' : value).trim();
  const normalized = value => clean(value).toLocaleLowerCase();

  // Mỗi mục: id, chủ đề, từ khoá để dò, và nội dung. Từ khoá viết thường, gồm cả cách người dùng
  // hay gọi lẫn tên kỹ thuật — người ta gõ "npc không chạy" chứ không gõ "evolveMode".
  const ENTRIES = [
    {
      id: 'tong-quan',
      topic: 'Hai công cụ và thứ tự chạy',
      keywords: ['tổng quan', 'hai engine', 'khác nhau', 'thứ tự', 'chạy trước', 'world engine', 'npc engine', 'là gì'],
      text: 'Extension có hai công cụ chạy độc lập nhưng nối với nhau. Công Cụ Thế Giới suy diễn cục diện vĩ mô: sự kiện, thế lực, kinh tế, dư luận. Công Cụ Nhân Vật theo dõi từng NPC theo sáu trục và cho họ hành động khi vắng mặt.\n'
        + 'Thứ tự mỗi lượt: AI chính viết xong → Thế Giới suy diễn (đọc chính văn) → Nhân Vật trích xuất NPC → Nhân Vật suy diễn hoạt động ngầm → viết tóm tắt → chèn ràng buộc vào prompt lượt sau.\n'
        + 'Vĩ mô đi trước vì NPC cần biết bối cảnh vừa đổi mới quyết định được. Chiều ngược lại: trạng thái NPC trọng yếu được gửi vào prompt suy diễn của Thế Giới ở lượt sau.'
    },
    {
      id: 'sau-truc',
      topic: 'Sáu trục theo dõi nhân vật',
      keywords: ['sáu trục', 'trục', 'theo dõi gì', 'hồ sơ nhân vật', 'vị trí', 'mục tiêu', 'thế lực', 'quan hệ', 'tri thức', 'trạng thái'],
      text: 'Mỗi NPC được theo dõi theo sáu trục: vị trí (đường dẫn phân cấp quốc gia › vùng › thành › địa điểm), mục tiêu (kèm tiến triển), thế lực (tên, vai trò, đang lên hay xuống), quan hệ (thái độ với người chơi kèm điểm tin cậy, và quan hệ với NPC khác), tri thức (biết gì, biết qua đường nào: chứng kiến / nghe đồn / suy đoán), trạng thái (thân thể, tài nguyên, còn sống hay không).\n'
        + 'Ngoài sáu trục còn có khối nhân dạng riêng: giới tính, xưng hô, chủng tộc, độ tuổi, ngoại hình cố định, thân phận xã hội.'
    },
    {
      id: 'bac-nhan-vat',
      topic: 'Bậc nhân vật và điểm thiết yếu',
      keywords: ['bậc', 'trọng yếu', 'ngoại vi', 'core', 'peripheral', 'điểm', 'significance', 'thiết yếu', 'trần nhân vật', 'ghim'],
      text: 'Nhân vật chia hai bậc: trọng yếu (có tên riêng, có động cơ, có tác động tới cục diện) và ngoại vi (có tên nhưng động cơ chưa rõ). Quần chúng không tên thì không lưu.\n'
        + 'Điểm thiết yếu 0-100 do mô hình chấm lại mỗi lượt theo toàn bộ những gì đã biết, không chỉ theo lượt vừa rồi. Chỉ nhân vật trọng yếu mới được sinh hoạt động ngầm và mới đi vào khối chèn.\n'
        + 'Trần nhân vật trọng yếu mặc định 12. Vượt trần thì người điểm thấp nhất bị hạ xuống ngoại vi, trừ người đã ghim. Ghim tay thì mô hình không đổi bậc được.'
    },
    {
      id: 'hoat-dong-ngam',
      topic: 'Hoạt động ngầm',
      keywords: ['hoạt động ngầm', 'vắng mặt', 'offscreen', 'npc làm gì', 'nền', 'sau màn'],
      text: 'Mỗi lượt, engine chọn ra một số NPC trọng yếu đang VẮNG MẶT khỏi cảnh và cho họ hành động. Số lượng tối đa mỗi lượt chỉnh được (mặc định 3), mức chủ động chỉnh bằng thanh 0-1.\n'
        + 'Engine tự chấm điểm chọn ai theo mức liên quan: dự định đến hạn, vừa được nhắc tới, đang đi đường, ở gần cảnh của người chơi, cộng phần thưởng cho người lâu chưa có diễn biến. Số còn lại giữ nguyên trạng thái chứ không bịa hoạt động.\n'
        + 'Kết quả có thể sinh ra: hành động, di chuyển, dự định mới, tri thức thu được, tin đồn, dấu vết.'
    },
    {
      id: 'dong-ho',
      topic: 'Đồng hồ thế giới và bốn kiểu hẹn',
      keywords: ['thời gian', 'đồng hồ', 'ngày', 'phút truyện', 'lượt', 'hẹn', 'dự định', 'eta', 'bao lâu', 'kiểu hẹn'],
      text: 'Trạng thái đếm bằng PHÚT TRUYỆN, không đếm lượt. Mỗi lượt mô hình đọc từ chính văn xem đã trôi qua bao lâu ("sáng hôm sau" = 1 ngày, "nửa giờ sau" = 30 phút). Không đọc được thì nhích một bước mặc định (chỉnh được, mặc định 20 phút).\n'
        + 'Bốn kiểu hẹn theo bản chất công việc: trôi tự nhiên (đi đường, chờ đợi — cứ tới giờ là xong), giờ công hiệu lực (rèn đồ, nghiên cứu — chỉ tiến khi nhân vật thực sự ngồi làm), hẹn giờ cố định (cuộc họp, hạn chót), chờ điều kiện (chờ hồi âm, chờ nguyên liệu).\n'
        + 'Đồng hồ không bao giờ bị kéo lùi. Nếu bộ đọc ngày báo lùi thì engine kẹp lại và ghi vào Sổ Mâu Thuẫn.'
    },
    {
      id: 'suong-mu',
      topic: 'Sương mù vị trí',
      keywords: ['sương mù', 'che vị trí', 'fog', 'vị trí thật', 'người chơi tưởng', 'giấu vị trí'],
      text: 'Vị trí có hai giá trị: nơi nhân vật THẬT SỰ đang ở, và nơi người chơi TƯỞNG họ đang ở. Ba nấc che: tắt (AI biết vị trí thật), sương mù (AI chỉ biết chỗ người chơi tưởng, kèm gợi ý mơ hồ), nghiêm ngặt (AI mù hoàn toàn về người vắng mặt).\n'
        + 'Nhân vật xuất hiện trước mặt người chơi thì hai giá trị khớp lại, sương mù tan.'
    },
    {
      id: 'rang-buoc-tri-thuc',
      topic: 'Ràng buộc tri thức',
      keywords: ['tri thức', 'chưa biết', 'không được biết', 'ràng buộc', 'nhân vật biết gì', 'rò rỉ'],
      text: 'Đây là trục quan trọng nhất. Engine gửi cho AI chính danh sách những gì mỗi nhân vật trong cảnh CHƯA biết, để họ không nhắc tới chuyện chưa từng tới tai mình — kể cả cái chết của người khác.\n'
        + 'Phạm vi chỉnh được: chỉ người trong cảnh (mặc định), tất cả, hoặc tắt. Đây là trục tốn token nhất nhưng cũng tạo cảm giác thế giới sống mạnh nhất.'
    },
    {
      id: 'ba-tang-do-lo',
      topic: 'Ba tầng độ lộ: tin đồn, dấu vết, bí mật',
      keywords: ['tin đồn', 'dấu vết', 'bí mật', 'độ lộ', 'lan truyền', 'hậu trường', 'chưa ai kể'],
      text: 'Chuyện xảy ra lúc người chơi vắng mặt có ba đường rò: tin đồn (qua miệng người, luôn vào prompt như chất liệu), dấu vết (qua vật để lại — then cửa bị cạy, bùn còn ướt; CHỈ vào prompt khi người chơi đứng đúng chỗ đó), và bí mật (không rò gì cả).\n'
        + 'Dấu vết bị giới hạn theo vị trí là có chủ đích: dấu ở thành khác mà lọt vào prompt thì chính nó thành đường tiết lộ chuyện đang giấu.\n'
        + 'Chuyện engine suy diễn ra ở hậu trường CHƯA tồn tại trong truyện cho tới khi AI chính thật sự kể ra. Trước đó nó không lọt vào ràng buộc tri thức.'
    },
    {
      id: 'tuyen-he-qua',
      topic: 'Tuyến hệ quả',
      keywords: ['tuyến hệ quả', 'hệ quả', 'dư âm', 'hậu quả', 'thread', 'nguội'],
      text: 'Việc người chơi làm để lại dư âm. Engine mỗi lượt gieo NHIỀU NHẤT MỘT tuyến, và chỉ khi người chơi làm chuyện có sức nặng: đắc tội ai đó, hứa hẹn điều gì, để lộ thân phận, lấy đi thứ có chủ.\n'
        + 'Mỗi tuyến bắt buộc nêu hành động nào của người chơi dẫn tới nó; không nêu được thì bị bỏ, vì đó là tình tiết bịa chứ không phải hệ quả. Trần mặc định 4 tuyến. Tuyến ba ngày truyện không ai nhắc thì tự nguội và rời khỏi khối chèn.\n'
        + 'Gửi cho AI dưới dạng chất liệu, không phải mệnh lệnh — không bắt buộc phải nổ ra lượt nào. Người chơi có nút Cho nguội và Bỏ hẳn.'
    },
    {
      id: 'so-mau-thuan',
      topic: 'Sổ mâu thuẫn',
      keywords: ['mâu thuẫn', 'sổ mâu thuẫn', 'conflict', 'trôi', 'sai lệch', 'ghi đè'],
      text: 'Ghi lại chỗ chính văn nói khác với hồ sơ đang lưu, bốn loại: nhân dạng đổi, nhân vật nhảy vị trí không qua đường đi, người chết trở lại, đồng hồ bị kéo lùi.\n'
        + 'Engine VẪN nghe theo chính văn — sổ không chặn gì cả. Nó chỉ khiến việc trôi hiện ra để người chơi thấy mà sửa tay nếu thấy sai. Trần 60 mục, vượt thì bỏ mục cũ nhất.'
    },
    {
      id: 'nhan-dang',
      topic: 'Nhân dạng bám chính văn',
      keywords: ['nhân dạng', 'giới tính', 'đổi giới tính', 'chủng tộc', 'độ tuổi', 'xưng hô', 'identity'],
      text: 'Nhân dạng KHÔNG bị khoá: chính văn tiết lộ khác thì hồ sơ đổi theo, như mọi trục khác. Lượt nào chính văn không đả động tới thì hệ thống giữ nguyên giá trị cũ, nên nó không nhảy qua nhảy lại.\n'
        + 'Chốt chặn nằm ở prompt: cấm suy giới tính từ ngoại hình, y phục, thân thể hay chủng tộc — đó mới là chỗ hở khiến nhân vật trôi giới tính. Mọi lần đổi đều được ghi vào Sổ Mâu Thuẫn.\n'
        + 'Sửa tay trong trình soạn thì ghi thẳng vào hồ sơ, kể cả xoá trắng một ô.'
    },
    {
      id: 'preset-loc',
      topic: 'Preset sinh khối trạng thái và cách cắt',
      keywords: ['preset', 'sự kiện song song', 'khối trạng thái', 'regex', 'nhãn', 'lọc', 'báo cáo vận hành', 'bảng eta'],
      text: 'Nếu preset của bạn sinh khối trạng thái kẹp trong chính văn ("Sự kiện song song", "Báo cáo vận hành thế giới", "Hành động tiềm năng của NPC ở hiệp sau"), phải cắt bỏ trước khi engine đọc.\n'
        + 'Khối đó là BẢNG do AI chính bịa ra, không phải chuyện đã xảy ra. Engine đọc vào là dựng hồ sơ theo lời bịa, mà engine cũng chèn trạng thái nhân vật vào prompt — nên cái nó đọc lại chính là cái nó vừa viết ra, và sai lệch tự khuếch đại qua từng lượt.\n'
        + 'Cách cắt: tab Nâng Cao → Bộ Lọc Nhân Vật → ô "Cắt Khối Theo Nhãn", gõ tên khối, mỗi dòng một nhãn. Engine tự dựng regex, nhận cả [Nhãn] 【Nhãn】 〔Nhãn〕 <Nhãn>.\n'
        + 'ĐỪNG cắt đoạn tự sự kể chuyện xảy ra ở nơi khác (POV khác) — đó là chính văn thật, engine cần đọc. Cũng đừng cắt dòng ghi ngày giờ, nó là mốc thời gian tốt nhất engine có.'
    },
    {
      id: 'khoi-chen',
      topic: 'Khối chèn vào prompt và trần độ dài',
      keywords: ['khối chèn', 'inject', 'prompt', 'trần', 'ngữ cảnh', 'context', 'quá dài', 'mandatory prompts'],
      text: 'Engine không kể lể nhật ký vào prompt, chỉ đưa ràng buộc cứng. Thứ tự ưu tiên: neo thời gian → nhân dạng → vị trí → tri thức → dấu vết → tuyến hệ quả → tin đồn.\n'
        + 'Có trần độ dài (mặc định 2500 ký tự). Vượt trần thì cắt từ DƯỚI lên: tin đồn rụng trước, ràng buộc vị trí giữ tới cùng. Cắt theo ranh giới dòng, và cắt xong là dừng hẳn chứ không nhảy sang khối sau.\n'
        + 'Báo "Mandatory prompts exceed the context size" thì hạ trần này xuống, hoặc tắt bớt trục trong tab Nâng Cao.'
    },
    {
      id: 'diem-luu-reroll',
      topic: 'Điểm lưu, reroll, xoá lượt',
      keywords: ['reroll', 'swipe', 'xoá lượt', 'điểm lưu', 'checkpoint', 'rollback', 'diễn biến lại', 'còn sót npc'],
      text: 'Trạng thái lưu theo từng cuộc trò chuyện, kèm điểm lưu theo tầng hội thoại. Reroll (swipe/regenerate) thì engine dựng lại từ điểm lưu, để lần sinh mới không chồng lên lần sinh cũ.\n'
        + 'Xoá lượt lùi về tầng cũ thì nhân vật mới sinh ở tầng bị bỏ sẽ bị gỡ, và người đã vào kho ở tầng đó được đưa trở lại. Mỗi bản ghi đều đóng dấu tầng nên lùi được nhiều lớp.\n'
        + 'Nút "Diễn Biến Lại" trên quả cầu chạy lại lượt hiện tại từ điểm lưu.'
    },
    {
      id: 'khong-tu-chay',
      topic: 'Engine không tự chạy',
      keywords: ['không chạy', 'không tự động', 'phải bấm', 'đứng im', 'không sinh', 'không tạo', 'lỗi'],
      text: 'Kiểm theo thứ tự: (1) công tắc engine ở đầu bảng có bật không; (2) đã điền API URL và model chưa — thiếu là engine bỏ qua lặng lẽ; (3) chế độ vận hành có đang để thủ công không; (4) Công Cụ Thế Giới có đang chạy không — Nhân Vật chờ nó xong rồi mới tới lượt, vì hoạt động ngầm cần tóm tắt thế giới của lượt đó.\n'
        + 'Quả cầu nổi phản ánh trạng thái thật: đang xoay là đang chạy, nút đỏ là dừng được. Không thấy gì động nghĩa là nó chưa được gọi.\n'
        + 'Tab Gỡ Lỗi có nút chép chẩn đoán, đã bỏ khoá API và bỏ nguyên văn truyện, dán thẳng vào báo lỗi được.'
    },
    {
      id: 'diem-tut-ve-khong',
      topic: 'Điểm nhân vật tụt hoặc dữ liệu mất',
      keywords: ['điểm tụt', 'về 0', 'mất dữ liệu', 'mất tri thức', 'sai điểm', 'trùng nhân vật'],
      text: 'Prompt dặn mô hình chỉ ghi phần THAY ĐỔI, nên trường nào nó không nhắc tới thì engine giữ nguyên giá trị cũ chứ không xoá. Riêng tên, bậc và điểm thiết yếu thì mô hình phải ghi lại đầy đủ mỗi lượt vì ba trường đó dùng để xếp bậc.\n'
        + 'Tri thức và biệt danh là trường cộng dồn, chỉ nối thêm chứ không ghi đè.\n'
        + 'Nếu hồ sơ lệch so với chat: tab Lưu Trữ có Đối Soát Lịch Sử (lùi hồ sơ về khớp số tầng thật) và Chữa Dữ Liệu (gỡ liên kết hỏng).'
    },
    {
      id: 'dien-lai',
      topic: 'Điền lại hàng loạt',
      keywords: ['điền lại', 'backfill', 'cài giữa chừng', 'quá khứ', 'dựng lại từ đầu'],
      text: 'Dùng khi mới cài extension giữa chừng một cuộc trò chuyện dài. Engine quét từ tầng AI đầu tiên tới tầng bạn chỉ định, theo từng đợt, dựng hồ sơ cho phần quá khứ.\n'
        + 'Chỉnh được: tầng kết thúc, số tầng mỗi đợt, số lần thử lại. Chạy lâu và tốn token vì mỗi đợt là một lượt gọi API. Dừng giữa chừng được.'
    },
    {
      id: 'worldbook',
      topic: 'Sổ Tay Thế Giới (worldbook / lorebook)',
      keywords: ['worldbook', 'lorebook', 'sổ tay', 'tư liệu', 'thiết lập'],
      text: 'Engine đọc được lorebook của cuộc trò chuyện hiện tại và đưa tư liệu vào prompt, để hành động của nhân vật đúng thế lực, đúng địa lý, đúng luật lệ của thế giới đó.\n'
        + 'Mặc định TẮT. Bật ở tab Worldbook, chọn từng mục muốn dùng. Mục kiểu từ khoá chỉ bật khi văn bản quét có nhắc tới — pha trích xuất quét theo hội thoại, pha hoạt động ngầm quét theo hồ sơ nhân vật vắng mặt.'
    },
    {
      id: 'tom-tat',
      topic: 'Tóm tắt tình hình nhân vật',
      keywords: ['tóm tắt', 'digest', 'tình hình nhân vật', 'trang chủ'],
      text: 'Đoạn văn ở trang chủ mặt Nhân Vật. Mặc định do mô hình viết (thêm một lượt gọi API ngắn mỗi lượt), prompt chỉ cho nó diễn đạt lại bản kê engine đưa vào, cấm thêm nhân vật hay sự việc.\n'
        + 'Tắt được ở tab Nâng Cao; tắt thì engine tự dựng bản danh sách có nhãn bằng mã, không tốn token. Đoạn tóm tắt KHÔNG đi vào prompt nào cả, nó chỉ để người chơi đọc.\n'
        + 'Nút xoay ở góc khung viết lại thủ công.'
    },
    {
      id: 'khoa-nhan-cach',
      topic: 'Nút "Đang làm gì?" và khoá nhân cách',
      keywords: ['đang làm gì', 'xem tại chỗ', 'quan sát', 'peek', 'nội tâm', 'ngôi thứ nhất', 'nhân cách'],
      text: 'Nút "Đang làm gì?" trên thẻ nhân vật sinh một đoạn tự sự ngôi thứ nhất. Nó CHỈ ĐỂ ĐỌC: không gửi vào chat, không đổi trạng thái, không tiến thời gian, không tốn lượt hoạt động ngầm.\n'
        + 'Đoạn văn bị khoá theo ba thứ: trạng thái đã chốt (ghi trọng thương thì không nhảy nhót), nhận thức (chỉ nghĩ được về điều họ đã biết — prompt gửi kèm danh sách tri thức của chính họ, KHÔNG gửi tóm tắt thế giới), và năng lực biểu đạt (trẻ con, nông phu và học giả nghĩ bằng vốn từ khác nhau).\n'
        + 'Prompt cũng dặn rằng nhạt nhẽo, chờ đợi, nghỉ ngơi đều là trạng thái hợp lệ — nhân vật không xoay quanh người chơi.'
    },
    {
      id: 'ba-chuoi-tri-thuc',
      topic: 'Ba đường tri thức tới tai nhân vật',
      keywords: ['ba đường', 'chuỗi', 'làm sao biết', 'vì sao biết', 'via', 'lan truyền tri thức', 'chứng kiến từ xa'],
      text: 'Chuyện công khai KHÔNG có nghĩa là mọi người tự động biết. Mỗi mục tri thức thu được phải đi qua một trong ba đường, và mô hình phải ghi rõ đường nào:\n'
        + '1. Đường vật lý — có mặt tại đó hoặc thấy dấu vết tận mắt. Nguồn ghi "chứng kiến".\n'
        + '2. Đường thông tin — có người kể, có thư từ, có cáo thị. Nguồn ghi "nghe đồn".\n'
        + '3. Đường nhân quả — suy ra từ điều đã biết. Nguồn ghi "suy đoán".\n'
        + 'Engine kiểm được đường vật lý: nhân vật đang trên đường mà khai "chứng kiến" thì bị hạ xuống "nghe đồn" và ghi vào Sổ Mâu Thuẫn. Hai đường kia chỉ prompt ràng buộc được, vì engine không biết ai vừa kể cho ai nghe.'
    },
    {
      id: 'so-phu-vung',
      topic: 'Sổ phủ vùng và vùng bị bỏ quên',
      keywords: ['vùng', 'bỏ quên', 'đóng băng', 'nguội', 'phủ vùng', 'coverage', 'chỗ xa', 'không ai ngó'],
      text: 'Engine chọn nhân vật cho hoạt động ngầm theo mức liên quan, mà "liên quan" gần như luôn nghĩa là ở gần người chơi. Hệ quả: chỗ nào người chơi không lai vãng thì đóng băng — mỗi lượt riêng lẻ đều chọn đúng, gộp lại mới thấy cả một vùng đã đứng im.\n'
        + 'Sổ phủ vùng ghi lần cuối mỗi vùng (hai cấp đầu đường dẫn: quốc gia › vùng) được ngó tới. Nhân vật ở vùng nguội được cộng điểm khi chọn, cộng nhiều hơn theo số ngày truyện đã nguội. Vùng chưa từng có tên trong sổ được cộng cao nhất.\n'
        + 'Tóm tắt trang chủ có dòng "Lâu chưa ngó" khi có vùng nguội quá hai ngày truyện.'
    },
    {
      id: 'viec-chung',
      topic: 'Hai nhân vật cùng làm một việc',
      keywords: ['cùng nhau', 'việc chung', 'đi cùng', 'rủ nhau', 'nhóm', 'hai người', 'đối xứng'],
      text: 'Hành động có người khác tham gia thì mô hình phải ghi tên họ vào trường "with", và engine đồng bộ hai chiều: cả hai cùng được ghi nhật ký, cùng đóng một dấu việc chung, vị trí kéo về cùng nhau, quan hệ được nối hai chiều.\n'
        + 'Không có cơ chế này thì A rủ B đi ăn sẽ ra hai hành động chẳng ăn nhập nhau, và ràng buộc vị trí gửi cho AI chính tự mâu thuẫn với chính nó — cùng một lúc B vừa ở quán ăn vừa ở thành khác.\n'
        + 'Chỉ người CÓ trong hồ sơ mới được đồng bộ. Người ngoài thì chỉ nhắc trong câu mô tả.'
    },
    {
      id: 'bia-mo',
      topic: 'Bia mộ — chặn mô hình dựng lại nhân vật đã xoá',
      keywords: ['bia mộ', 'xoá hẳn', 'xoá nhân vật', 'thêm lại', 'dựng lại', 'chặn tên', 'nhận nhầm'],
      text: 'Xoá hẳn một nhân vật thì tên họ (kèm biệt danh) vào danh sách bia mộ, và lượt sau mô hình không thêm lại được nữa. Không có cơ chế này thì "xoá hẳn" chỉ có tác dụng đúng một lượt.\n'
        + 'Xem và bỏ chặn ở tab Lưu Trữ → Bảo Trì. Khác với Đưa Vào Kho: kho là "người này rời sân khấu", bia mộ là "đừng dựng người này lên nữa".\n'
        + 'Trạng thái lượt chạy sẽ báo "n bị bia mộ chặn" khi có tên bị chặn.'
    },
    {
      id: 'tran-token',
      topic: 'Trần token riêng từng pha',
      keywords: ['token', 'giới hạn đầu ra', 'max tokens', 'json bị cắt', 'tốn token', 'đắt'],
      text: 'Ba pha có nhu cầu khác hẳn nhau: trích xuất trả về hồ sơ nhiều nhân vật nên cần rộng, hoạt động ngầm trả vài hành động, còn tóm tắt và xem tại chỗ chỉ vài trăm chữ.\n'
        + 'Tab API Riêng có bốn ô giới hạn riêng cho từng pha. Để 0 là dùng chung giới hạn tổng ở trên. Mặc định: hai pha đầu dùng chung, tóm tắt 1200, xem tại chỗ 800.\n'
        + 'JSON bị cắt giữa chừng thường là do giới hạn đầu ra quá thấp so với số nhân vật đang theo dõi.'
    },
    {
      id: 'cham-chua-xem',
      topic: 'Chấm vàng trên quả cầu',
      keywords: ['chấm vàng', 'chấm', 'chưa xem', 'thông báo', 'quả cầu', 'dấu hiệu'],
      text: 'Chấm vàng ở góc quả cầu nghĩa là có engine đã chạy xong mà bạn chưa mở ra xem. Nó ghi nhớ vòng cuối cùng bạn ĐÃ MỞ RA, và sáng lên khi engine đã đi xa hơn.\n'
        + 'Sáng cho bất kỳ mặt nào có diễn biến mới, kể cả mặt đang không hiển thị. Mở bảng hoặc lật sang mặt đó là tắt. Vẫn thấy được khi quả cầu đã nép vào cạnh màn hình — đó chính là lúc cần nó nhất.\n'
        + 'Mới cài thì chấm không sáng, vì chưa từng xem lần nào không có nghĩa là có gì mới.'
    },
    {
      id: 'phuong-an-tavern',
      topic: 'Chép cấu hình từ phương án đã lưu của SillyTavern',
      keywords: ['phương án', 'connection manager', 'tavern', 'khỏi gõ lại', 'chép cấu hình', 'profile'],
      text: 'Tab API Riêng có mục đọc danh sách Connection Manager của SillyTavern và chép URL cùng tên model xuống, khỏi gõ lại lần thứ ba.\n'
        + 'KHOÁ API thì Tavern giữ riêng và không đưa ra ngoài, nên phần đó vẫn phải tự điền. Bản Tavern cũ không có Connection Manager thì mục này tự ẩn đi.'
    },
    {
      id: 'eirlys',
      topic: 'Eirlys là ai và làm được gì',
      keywords: ['eirlys', 'quản gia', 'trợ lý', 'bạn là ai', 'hỏi đáp', 'kỹ năng'],
      text: 'Eirlys là người quản gia của extension, mở bằng nút biểu tượng trò chuyện ở góc bảng, dùng được từ cả hai mặt engine. Nó không suy diễn gì, không đụng chính văn, không chèn gì vào prompt gửi AI chính.\n'
        + 'Kỹ năng ĐỌC chạy ngay: tra hồ sơ nhân vật, liệt kê nhân vật, tuyến hệ quả, sổ mâu thuẫn, tin đồn và dấu vết, ràng buộc đang gửi cho AI, cấu hình, trạng thái Công Cụ Thế Giới, vùng nguội, bảng điểm chọn, tóm tắt, chẩn đoán.\n'
        + 'Kỹ năng SỬA thì Eirlys KHÔNG bao giờ tự thi hành — nó chỉ đề nghị, người chơi bấm duyệt mới chạy. Đổi cấu hình, ghim nhân vật, đổi bậc, cho tuyến nguội, xoá sổ mâu thuẫn, viết lại tóm tắt.\n'
        + 'Eirlys mượn cấu hình API của engine khác, không cần khai riêng. Nó hỏng thì hai engine không bị ảnh hưởng.'
    },
    {
      id: 'the-gioi-suy-dien',
      topic: 'Công Cụ Thế Giới suy diễn gì',
      keywords: ['thế giới', 'world engine', 'sự kiện', 'phe phái', 'kinh tế', 'dư luận', 'đại thế', 'suy diễn'],
      text: 'Công Cụ Thế Giới theo dõi cục diện vĩ mô: chuỗi sự kiện có giai đoạn, thế lực và quan hệ giữa chúng, danh tiếng người chơi, kinh tế, dư luận, quan hệ đối địch, biến cố khu vực, và khối thông tin chưa công khai.\n'
        + 'Nó sinh ra Tóm Tắt Thế Giới mỗi lượt và chèn vào prompt gửi AI chính. Trạng thái NPC trọng yếu từ Công Cụ Nhân Vật cũng được đưa vào prompt suy diễn của nó.'
    }
  ];

  // Dò theo từ khoá, chấm điểm thô. Không cần tinh vi: kho chỉ vài chục mục, và chấm sai thì hậu quả
  // chỉ là gửi thừa một mục — rẻ hơn nhiều so với bỏ sót mục đúng rồi để mô hình tự bịa.
  function search(question, limit) {
    const query = normalized(question);
    if (!query) return [];
    const words = query.split(/[\s,.;:!?()[\]"'`]+/).filter(word => word.length >= 2);

    const scored = ENTRIES.map(entry => {
      let score = 0;
      for (const keyword of entry.keywords) {
        if (query.includes(keyword)) score += keyword.length >= 6 ? 3 : 2;
      }
      // Từ lẻ khớp một phần: bắt được "npc engine ko chạy" khi từ khoá là "không chạy".
      for (const word of words) {
        if (entry.keywords.some(keyword => keyword.includes(word))) score += 1;
        if (normalized(entry.topic).includes(word)) score += 1;
      }
      return { entry, score };
    }).filter(item => item.score > 0);

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, Math.max(0, parseInt(limit) || 6)).map(item => item.entry);
  }

  function render(entries) {
    return (Array.isArray(entries) ? entries : [])
      .map(entry => `### ${entry.topic}\n${entry.text}`)
      .join('\n\n');
  }

  function byId(id) {
    return ENTRIES.find(entry => entry.id === clean(id)) || null;
  }

  function listTopics() {
    return ENTRIES.map(entry => ({ id: entry.id, topic: entry.topic }));
  }

  return { VERSION, ENTRIES, search, render, byId, listTopics };
})();
