// 순수 가져오기(업로드) 검증 및 병합 로직: 위브키트 슬롯 / 씬로그 세계관 / 씬로그 인물

const uid = () => globalThis.crypto?.randomUUID?.()
    || `wss-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function extractJsonText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) throw new Error('업로드할 내용이 비어 있습니다.');
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    return (fenced ? fenced[1] : text).trim();
}

function normalizeFields(rawFields) {
    if (Array.isArray(rawFields) && rawFields.length === 6) {
        return rawFields.map(v => String(v ?? ''));
    }
    if (rawFields && typeof rawFields === 'object' && !Array.isArray(rawFields)) {
        return [
            String(rawFields.description ?? rawFields.Description ?? ''),
            String(rawFields.personality ?? rawFields.Personality ?? ''),
            String(rawFields.scenario ?? rawFields.Scenario ?? ''),
            String(rawFields.mes_example ?? rawFields.example_dialogue ?? rawFields['Example Dialogue'] ?? ''),
            String(rawFields.system_prompt ?? rawFields['Character System Prompt'] ?? ''),
            String(rawFields.post_history_instructions ?? rawFields['Post-History Instructions'] ?? ''),
        ];
    }
    return null;
}

function categoryIndex(value) {
    if (value === 0 || value === '성격' || value === 'personality' || value === 'per') return 0;
    if (value === 1 || value === '킨크' || value === 'kink') return 1;
    if (value === 2 || value === 'NPC' || value === 'npc') return 2;
    return 0;
}

function normalizeGroups(rawGroups) {
    if (!Array.isArray(rawGroups)) return [
        { enabled: true, mode: 0, text: '', keys: '' },
        { enabled: true, mode: 0, text: '', keys: '' },
        { enabled: true, mode: 0, text: '', keys: '' },
    ];
    const normalized = rawGroups.map((g, i) => {
        const mode = (g?.mode === 1 || g?.mode === 'keyword') ? 1 : 0;
        const base = {
            enabled: g?.enabled !== false,
            mode,
            text: String(g?.text ?? g?.content ?? ''),
            keys: Array.isArray(g?.keys) ? g.keys.join(', ') : String(g?.keys ?? ''),
        };
        if (i < 3) return base;
        return {
            ...base,
            category: categoryIndex(g?.category),
            uid: Number.isSafeInteger(g?.uid) && g.uid >= 3 ? g.uid : i,
        };
    });
    while (normalized.length < 3) {
        normalized.push({ enabled: true, mode: 0, text: '', keys: '' });
    }
    // uid 중복 방지 (인덱스 3 이상)
    const usedUids = new Set([0, 1, 2]);
    let nextUid = 3;
    for (let i = 3; i < normalized.length; i++) {
        while (usedUids.has(nextUid)) nextUid++;
        const candidate = normalized[i].uid;
        if (Number.isSafeInteger(candidate) && candidate >= 3 && !usedUids.has(candidate)) {
            usedUids.add(candidate);
        } else {
            normalized[i].uid = nextUid;
            usedUids.add(nextUid);
        }
    }
    return normalized;
}

export function parseWeaveKitInput(rawText) {
    let parsed;
    try {
        parsed = JSON.parse(extractJsonText(rawText));
    } catch {
        throw new Error('위브키트 JSON 형식을 읽지 못했습니다. JSON 문법을 확인해 주세요.');
    }
    const source = Array.isArray(parsed?.slots) && parsed.slots.length ? parsed.slots[0] : parsed;
    const fields = normalizeFields(source?.fields || source);
    const groups = normalizeGroups(source?.groups || source?.entries);
    if (!fields && !Array.isArray(source?.groups) && !Array.isArray(source?.entries)) {
        throw new Error('위브키트 슬롯 데이터(fields 또는 groups)를 찾지 못했습니다.');
    }
    return {
        title: String(source?.title || source?.name || '').trim(),
        fields: fields || ['', '', '', '', '', ''],
        groups,
        extraEntries: Array.isArray(source?.extraEntries)
            ? source.extraEntries.map(g => ({
                enabled: g?.enabled !== false,
                mode: (g?.mode === 1 || g?.mode === 'keyword') ? 1 : 0,
                text: String(g?.text ?? g?.content ?? ''),
                keys: Array.isArray(g?.keys) ? g.keys.join(', ') : String(g?.keys ?? ''),
                category: categoryIndex(g?.category),
            }))
            : null,
    };
}

export function buildUpdatedWeaveState(currentState, parsedInput, {
    mode = 'new_slot',
    targetSlotId = '',
    newTitle = '',
    chatKey = '',
    bindToCurrentChat = true,
} = {}) {
    if (!currentState || !Array.isArray(currentState.slots)) {
        throw new Error('현재 캐릭터의 위브키트 상태를 먼저 불러와 주세요.');
    }
    const nextSlots = structuredClone(currentState.slots);
    const nextBindings = { ...(currentState.bindings || {}) };

    if (mode === 'append_entries') {
        const slot = nextSlots.find(s => s.id === targetSlotId);
        if (!slot) throw new Error('엔트리를 추가할 기존 위브키트 슬롯을 선택하세요.');
        const existingGroups = Array.isArray(slot.groups) ? slot.groups : [];
        let maxUid = Math.max(2, ...existingGroups.map((g, i) => Number.isSafeInteger(g?.uid) ? g.uid : i));
        const additions = parsedInput.extraEntries
            || parsedInput.groups.filter((g, i) => i >= 3 || String(g.text || '').trim());
        for (const item of additions) {
            if (!String(item.text || '').trim()) continue;
            maxUid += 1;
            existingGroups.push({
                enabled: item.enabled !== false,
                mode: item.mode === 1 ? 1 : 0,
                text: String(item.text),
                keys: String(item.keys || ''),
                category: categoryIndex(item.category),
                uid: maxUid,
            });
        }
        if (existingGroups.length > 300) throw new Error('위브키트 슬롯당 최대 300개 항목만 저장할 수 있습니다.');
        slot.groups = existingGroups;
        slot.nextGroupUid = maxUid + 1;
        return {
            state: { ...currentState, slots: nextSlots, bindings: nextBindings },
            savedSlot: slot,
        };
    }

    const title = String(newTitle || parsedInput.title || `업데이트_${new Date().toISOString().slice(0, 10)}`).trim();
    const newSlot = {
        id: uid(),
        title,
        fields: parsedInput.fields,
        groups: parsedInput.groups,
    };
    nextSlots.push(newSlot);
    if (bindToCurrentChat && chatKey) {
        nextBindings[chatKey] = newSlot.id;
    }
    return {
        state: { ...currentState, slots: nextSlots, bindings: nextBindings },
        savedSlot: newSlot,
    };
}

export function parseScenelogWorldInput(rawText, { customName = '' } = {}) {
    let parsed;
    try {
        parsed = JSON.parse(extractJsonText(rawText));
    } catch {
        throw new Error('씬로그 고급세계관 JSON 형식을 읽지 못했습니다.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('고급세계관 데이터는 JSON 객체여야 합니다.');
    }
    const records = Array.isArray(parsed.records) ? parsed.records : null;
    if (!records || !records.length) {
        throw new Error('고급세계관 JSON 안에 records 배열이 필요합니다.');
    }
    const name = String(customName || parsed.display_ko?.name || parsed.name || '').trim();
    if (!name) throw new Error('저장할 세계관 이름을 입력하세요.');

    const id = `advanced-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const stored = {
        ...structuredClone(parsed),
        id,
        kind: 'advanced',
        name: String(parsed.name || name).trim(),
        display_ko: {
            ...(parsed.display_ko || {}),
            name,
        },
        records: structuredClone(records),
    };
    return stored;
}

export function parseScenelogCharacterInput(rawText, { kindOverride = '', nameOverride = '' } = {}) {
    let parsed;
    try {
        parsed = JSON.parse(extractJsonText(rawText));
    } catch {
        throw new Error('씬로그 인물 JSON 형식을 읽지 못했습니다.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('인물 데이터는 JSON 객체여야 합니다.');
    }
    if (!Array.isArray(parsed.records) || !parsed.records.length) {
        throw new Error('인물 JSON 안에 records 배열이 필요합니다.');
    }
    const entityType = kindOverride || parsed.entity_type;
    if (!['character', 'persona', 'npc'].includes(entityType)) {
        throw new Error('인물 종류(character / persona / npc)를 확인해 주세요.');
    }
    const entityName = String(nameOverride || parsed.entity_name || '').trim();
    if (!entityName) throw new Error('저장할 인물 이름을 입력하세요.');

    return {
        ...structuredClone(parsed),
        entity_type: entityType,
        entity_name: entityName,
    };
}
