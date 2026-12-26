// 순수 내보내기 로직: 위브키트 시트, 로어북, 채팅 기록, 씬로그 자료를 통합 목차 또는 개별 파일로 변환

export const WEAVE_FIELD_NAMES = [
    'Description',
    'Personality',
    'Scenario',
    'Example Dialogue',
    'Character System Prompt',
    'Post-History Instructions',
];

const WEAVE_CATEGORIES = ['성격', '킨크', 'NPC'];

function storedText(value) {
    return typeof value === 'string' && value.trim() ? value : '';
}

export function getMessageTexts(message) {
    const body = storedText(message?.mes);
    const display = storedText(message?.extra?.display_text);
    const savedOriginal = storedText(message?.extra?.original_mes);
    const translationMatchesSwipe = message?.extra?.cat_swipe_id == null
        || message?.swipe_id == null
        || message.extra.cat_swipe_id === message.swipe_id;

    if (!translationMatchesSwipe) return { original: body, translation: '' };
    if (savedOriginal) return { original: savedOriginal, translation: display };
    if (message?.is_user && body && display) return { original: display, translation: body };
    return { original: body, translation: display };
}

export function extractChatTranscript(chat = [], { textMode = 'translation', recentTurns = 0, includeHidden = false } = {}) {
    const list = Array.isArray(chat) ? chat.filter(msg => msg && (includeHidden || !msg.is_system)) : [];
    const sliced = Number(recentTurns) > 0 ? list.slice(-(Number(recentTurns) * 2)) : list;
    const blocks = [];

    for (const msg of sliced) {
        const speaker = String(msg.name || (msg.is_user ? 'User' : 'Character')).trim();
        const { original, translation } = getMessageTexts(msg);
        let text = '';
        if (textMode === 'original') {
            text = original || translation;
        } else if (textMode === 'both') {
            text = translation && original && translation !== original
                ? `[원문]\n${original}\n\n[번역]\n${translation}`
                : (translation || original);
        } else {
            text = translation || original;
        }
        if (!text) continue;
        blocks.push(`${speaker}\n${text}\n----------`);
    }

    return blocks.join('\n\n');
}

export function formatWeaveKitText(slot, { characterName = '' } = {}) {
    if (!slot) return '';
    const lines = [
        `캐릭터: ${characterName || '알 수 없음'}`,
        `슬롯 이름: ${slot.title || '(이름 없음)'}`,
        '',
        '[캐릭터 카드 본편]',
    ];
    WEAVE_FIELD_NAMES.forEach((label, i) => {
        const content = String(slot.fields?.[i] || '').trim();
        lines.push(`## ${label}`, content || '(비어 있음)', '');
    });

    lines.push('[분리 정보 (아웃렛)]');
    const groups = Array.isArray(slot.groups) ? slot.groups : [];
    const counters = [0, 0, 0];
    groups.forEach((group, i) => {
        const catIndex = i < 3 ? i : (Number.isInteger(group.category) ? group.category : 0);
        counters[catIndex] = (counters[catIndex] || 0) + 1;
        const label = `${WEAVE_CATEGORIES[catIndex] || '기타'} ${counters[catIndex]}`;
        const status = group.enabled === false ? '비활성' : '활성';
        const mode = group.mode === 1 ? `키워드(${group.keys || '없음'})` : '상시';
        const body = String(group.text || '').trim();
        if (!body && i < 3) return;
        lines.push(`### ${label} [${status} · ${mode}]`, body || '(비어 있음)', '');
    });

    return lines.join('\n').trim();
}

export function formatWeaveKitJson(slot, { characterName = '' } = {}) {
    if (!slot) return '';
    return JSON.stringify({
        format: 'weave-kit-slot-v1',
        characterName,
        title: slot.title || '',
        fields: Array.isArray(slot.fields) ? slot.fields : ['', '', '', '', '', ''],
        groups: Array.isArray(slot.groups) ? slot.groups : [],
    }, null, 2);
}

export function normalizeLoreEntries(rawEntries) {
    const list = Array.isArray(rawEntries)
        ? rawEntries
        : (rawEntries && typeof rawEntries === 'object' ? Object.values(rawEntries) : []);
    return list
        .filter(entry => entry && typeof entry === 'object')
        .sort((a, b) => (Number(a.order ?? 100) - Number(b.order ?? 100)));
}

export function formatLorebookText(name, rawEntries, { enabledOnly = false } = {}) {
    const entries = normalizeLoreEntries(rawEntries)
        .filter(entry => !enabledOnly || !entry.disable);
    const lines = [`로어북 이름: ${name}`, `항목 수: ${entries.length}개`, ''];
    for (const entry of entries) {
        const title = String(entry.comment || entry.uid || '항목').trim();
        const keys = Array.isArray(entry.key) ? entry.key.join(', ') : String(entry.key || '');
        const mode = entry.constant ? '상시' : `키워드(${keys || '없음'})`;
        const state = entry.disable ? '비활성' : '활성';
        lines.push(`## ${title} [${state} · ${mode}]`, String(entry.content || '').trim() || '(비어 있음)', '');
    }
    return lines.join('\n').trim();
}

export function formatLorebookJson(name, rawEntries, { enabledOnly = false } = {}) {
    const entries = normalizeLoreEntries(rawEntries)
        .filter(entry => !enabledOnly || !entry.disable);
    return JSON.stringify({
        format: 'sillytavern-lorebook-v1',
        name,
        entries,
    }, null, 2);
}

export function sanitizeFilename(name, fallback = 'export') {
    const clean = String(name || '')
        .trim()
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 80);
    return clean || fallback;
}

export function buildCombinedBundle(sections = []) {
    const active = sections.filter(section => section && section.content && String(section.content).trim());
    if (!active.length) return '';
    const toc = active.map((section, idx) => `${idx + 1}. ${section.title}`).join('\n');
    const body = active.map((section, idx) => [
        `==================================================`,
        `[${idx + 1}] ${section.title}`,
        `==================================================`,
        String(section.content).trim(),
    ].join('\n')).join('\n\n');

    return `[내보내기 목차]\n${toc}\n\n${body}\n`;
}

export function buildSeparateFiles(sections = []) {
    const active = sections.filter(section => section && section.content && String(section.content).trim());
    return active.map((section, idx) => ({
        name: `${idx + 1}_${sanitizeFilename(section.fileBase || section.title)}.${section.ext || 'txt'}`,
        content: String(section.content),
        mime: section.ext === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',
    }));
}
