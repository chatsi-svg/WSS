import { createZipBytes } from './zip.js';

export function getStContext() {
    return globalThis.SillyTavern?.getContext?.() || null;
}

export function getCurrentCharacterInfo(ctx = getStContext()) {
    if (!ctx) return null;
    const chid = ctx.characterId ?? globalThis.this_chid;
    const char = Array.isArray(ctx.characters) ? ctx.characters[chid] : globalThis.characters?.[chid];
    if (!char) return null;
    const data = char.data || {};
    return {
        chid,
        name: String(char.name || data.name || 'Character'),
        avatar: String(char.avatar || ''),
        original: [
            String(char.description ?? data.description ?? ''),
            String(char.personality ?? data.personality ?? ''),
            String(char.scenario ?? data.scenario ?? ''),
            String(char.mes_example ?? data.mes_example ?? ''),
            String(data.system_prompt ?? char.system_prompt ?? ''),
            String(data.post_history_instructions ?? char.post_history_instructions ?? ''),
        ],
        chatKey: String(ctx.chatId || ctx.getCurrentChatId?.() || ''),
    };
}

let worldInfoModulePromise = null;
async function getWorldInfoModule() {
    if (!worldInfoModulePromise) {
        worldInfoModulePromise = (async () => {
            for (const rel of ['../../../../world-info.js', '../../../world-info.js']) {
                try {
                    const mod = await import(rel);
                    if (mod && (mod.world_info || mod.world_names || mod.selected_world_info)) return mod;
                } catch { /* try next */ }
            }
            return null;
        })();
    }
    return worldInfoModulePromise;
}

async function fetchWorldInfoList(ctx) {
    try {
        const headers = { ...(ctx?.getRequestHeaders?.() || {}), 'Content-Type': 'application/json' };
        const res = await fetch('/api/worldinfo/list', { method: 'POST', headers, body: '{}' });
        if (!res.ok) return [];
        const data = await res.json().catch(() => null);
        return Array.isArray(data?.world_names) ? data.world_names : (Array.isArray(data) ? data : []);
    } catch {
        return [];
    }
}

export async function collectConnectedLorebooks(ctx = getStContext()) {
    if (!ctx) return [];
    const wi = await getWorldInfoModule();
    const chid = ctx.characterId ?? globalThis.this_chid;
    const char = Array.isArray(ctx.characters) ? ctx.characters[chid] : globalThis.characters?.[chid];
    const tagsByName = new Map();
    const add = (name, source) => {
        const clean = String(name || '').trim();
        if (!clean) return;
        if (!tagsByName.has(clean)) tagsByName.set(clean, new Set());
        tagsByName.get(clean).add(source);
    };

    // 1. 캐릭터 기본 로어북
    add(char?.data?.extensions?.world, '캐릭터 기본');

    // 2. 캐릭터 추가 로어북 (charLore[].name 은 보통 .png 확장자를 제외한 avatar 이름)
    const extraWorlds = char?.data?.extensions?.extra_worlds || [];
    if (Array.isArray(extraWorlds)) extraWorlds.forEach(w => add(w, '캐릭터 추가'));

    const charKey = String(char?.avatar || '').replace(/\.[^/.]+$/, '');
    const charLoreList = wi?.world_info?.charLore || ctx.worldInfoData?.charLore || globalThis.world_info?.charLore || [];
    if (Array.isArray(charLoreList) && char?.avatar) {
        const found = charLoreList.find(item => item?.name === charKey || item?.name === char.avatar || item?.name === char.name);
        if (Array.isArray(found?.extraBooks)) found.extraBooks.forEach(w => add(w, '캐릭터 추가'));
    }

    // 3. 현재 채팅 로어북
    const metaKey = wi?.METADATA_KEY || 'world_info';
    const chatMeta = ctx.chatMetadata || globalThis.chat_metadata || {};
    add(chatMeta[metaKey] || chatMeta.world_info, '현재 채팅');

    // 4. 페르소나 로어북
    const personaLore = ctx.powerUserSettings?.persona_description_lorebook
        || ctx.powerUserSettings?.persona_lorebook
        || globalThis.power_user?.persona_description_lorebook
        || globalThis.power_user?.persona_lorebook;
    add(personaLore, '페르소나');

    // 5. 전역 활성 로어북
    const globalSelected = wi?.selected_world_info || globalThis.selected_world_info || [];
    if (Array.isArray(globalSelected)) globalSelected.forEach(w => add(w, '전역 활성'));

    // 6. 전체 로어북 목록 (미연결 포함)
    let allWorldNames = Array.isArray(wi?.world_names)
        ? wi.world_names
        : (Array.isArray(globalThis.world_names) ? globalThis.world_names : []);
    if (!allWorldNames.length) allWorldNames = await fetchWorldInfoList(ctx);
    for (const w of allWorldNames) {
        if (!tagsByName.has(w)) tagsByName.set(w, new Set(['전체 목록']));
    }

    return [...tagsByName.entries()].map(([name, sources]) => ({
        name,
        sources: [...sources],
        connected: ![...sources].every(s => s === '전체 목록'),
        isWeaveVirtual: name.startsWith('위브키트_'),
    }));
}

export async function fetchWorldInfoEntries(name, ctx = getStContext()) {
    const headers = { ...(ctx?.getRequestHeaders?.() || {}), 'Content-Type': 'application/json' };
    const response = await fetch('/api/worldinfo/get', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name }),
    });
    if (!response.ok) throw new Error(`로어북(${name})을 불러오지 못했습니다 (${response.status}).`);
    const data = await response.json();
    return data?.entries || {};
}

export async function fetchWeaveKitState(ctx = getStContext()) {
    const char = getCurrentCharacterInfo(ctx);
    if (!char?.avatar) throw new Error('먼저 캐릭터 개인 채팅방을 열어 주세요.');
    const headers = { ...(ctx?.getRequestHeaders?.() || {}), 'Content-Type': 'application/json' };
    const response = await fetch('/api/plugins/weave-kit/state', {
        method: 'POST',
        headers,
        body: JSON.stringify({ avatar: char.avatar, name: char.name, original: char.original }),
    });
    if (!response.ok) throw new Error(`위브키트 상태를 불러오지 못했습니다 (${response.status}). 위브키트 플러그인을 확인해 주세요.`);
    return { state: await response.json(), char };
}

export async function saveWeaveKitState(nextState, ctx = getStContext()) {
    const char = getCurrentCharacterInfo(ctx);
    if (!char?.avatar) throw new Error('먼저 캐릭터 개인 채팅방을 열어 주세요.');
    const headers = { ...(ctx?.getRequestHeaders?.() || {}), 'Content-Type': 'application/json' };
    const response = await fetch('/api/plugins/weave-kit/save', {
        method: 'POST',
        headers,
        body: JSON.stringify({
            avatar: char.avatar,
            revision: nextState.revision,
            slots: nextState.slots,
            bindings: nextState.bindings,
        }),
    });
    if (!response.ok) {
        const msg = await response.text().catch(() => '');
        throw new Error(msg || `위브키트 저장 실패 (${response.status})`);
    }
    return await response.json();
}

export function listScenelogWorlds(ctx = getStContext()) {
    const byId = new Map();
    const addList = list => {
        if (!Array.isArray(list)) return;
        for (const w of list) {
            if (!w || typeof w !== 'object' || !w.id) continue;
            if (w.id === 'custom-general-world') continue;
            const prev = byId.get(w.id);
            if (!prev || (prev.worldStub && !w.worldStub)) byId.set(w.id, w);
        }
    };

    try {
        for (let i = 0; i < (globalThis.localStorage?.length || 0); i++) {
            const key = globalThis.localStorage.key(i);
            if (!key || !key.startsWith('scene-reader-custom-worlds-v1')) continue;
            const parsed = JSON.parse(globalThis.localStorage.getItem(key) || '[]');
            addList(parsed);
        }
    } catch { /* ignore storage parse error */ }

    addList(ctx?.extensionSettings?.sceneReader?.customWorlds);
    return [...byId.values()];
}

export async function saveScenelogCustomWorld(worldObj, ctx = getStContext()) {
    if (!ctx?.extensionSettings) throw new Error('SillyTavern 설정에 접근할 수 없습니다.');
    ctx.extensionSettings.sceneReader ||= {};
    ctx.extensionSettings.sceneReader.customWorlds ||= [];
    ctx.extensionSettings.sceneReader.customWorlds.push(worldObj);
    if (typeof ctx.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
    } else if (typeof globalThis.saveSettingsDebounced === 'function') {
        globalThis.saveSettingsDebounced();
    }
    return worldObj;
}

export function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadZipBundle(zipFilename, files) {
    const bytes = createZipBytes(files);
    const blob = new Blob([bytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = zipFilename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
}
