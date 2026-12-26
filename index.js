import {
    extractChatTranscript,
    formatWeaveKitText,
    formatWeaveKitJson,
    formatLorebookText,
    formatLorebookJson,
    buildCombinedBundle,
    buildSeparateFiles,
    sanitizeFilename,
} from './src/export-core.js';
import {
    parseWeaveKitInput,
    buildUpdatedWeaveState,
    parseScenelogWorldInput,
    parseScenelogCharacterInput,
} from './src/import-core.js';
import {
    getStContext,
    getCurrentCharacterInfo,
    collectConnectedLorebooks,
    fetchWorldInfoEntries,
    fetchWeaveKitState,
    saveWeaveKitState,
    listScenelogWorlds,
    saveScenelogCustomWorld,
    downloadTextFile,
    downloadZipBundle,
    copyToClipboard,
} from './src/st-bridge.js';

const DIALOG_ID = 'wss-sync-dialog';

function notify(type, message) {
    const toastr = globalThis.toastr;
    if (toastr?.[type]) toastr[type](message, 'WSS');
    else console.log(`[WSS:${type}]`, message);
}

function buildDialogHtml() {
    return `
    <dialog id="${DIALOG_ID}" class="wss-dialog">
        <div class="wss-header">
            <div class="wss-title-wrap">
                <h2>WSS 자료 추출 · 업로드</h2>
                <span id="wss-char-badge" class="wss-badge">캐릭터 확인 중</span>
            </div>
            <div class="wss-header-actions">
                <button id="wss-refresh" type="button" class="menu_button" title="현재 방 정보 새로고침">새로고침</button>
                <button id="wss-close" type="button" class="menu_button" aria-label="닫기">✕</button>
            </div>
        </div>

        <nav class="wss-tabs" role="tablist">
            <button type="button" class="wss-tab active" data-wss-tab="export" role="tab" aria-selected="true">내보내기 (추출)</button>
            <button type="button" class="wss-tab" data-wss-tab="import" role="tab" aria-selected="false">업로드 (추가 저장)</button>
        </nav>

        <div class="wss-body">
            <!-- 내보내기 탭 -->
            <section id="wss-panel-export" class="wss-panel active">
                <div class="wss-card">
                    <div class="wss-card-head">
                        <label class="checkbox_label"><input id="wss-exp-weave-on" type="checkbox" checked><strong>1. 위브키트 시트</strong></label>
                        <select id="wss-exp-weave-fmt" class="text_pole wss-mini-select">
                            <option value="text">읽기 좋은 텍스트</option>
                            <option value="json">원본 JSON</option>
                        </select>
                    </div>
                    <label for="wss-exp-weave-slot">가져올 슬롯</label>
                    <select id="wss-exp-weave-slot" class="text_pole"></select>
                    <p id="wss-exp-weave-info" class="wss-help"></p>
                </div>

                <div class="wss-card">
                    <div class="wss-card-head">
                        <label class="checkbox_label"><input id="wss-exp-lore-on" type="checkbox" checked><strong>2. 연결된 로어북</strong></label>
                        <select id="wss-exp-lore-fmt" class="text_pole wss-mini-select">
                            <option value="text">읽기 좋은 텍스트</option>
                            <option value="json">원본 JSON</option>
                        </select>
                    </div>
                    <div class="wss-inline-opts">
                        <label class="checkbox_label"><input id="wss-exp-lore-enabled-only" type="checkbox" checked><span>활성화된 항목만</span></label>
                        <label class="checkbox_label"><input id="wss-exp-lore-show-all" type="checkbox"><span>연결 안 된 전체 로어북도 보기</span></label>
                    </div>
                    <div id="wss-exp-lore-list" class="wss-check-list"></div>
                </div>

                <div class="wss-card">
                    <div class="wss-card-head">
                        <label class="checkbox_label"><input id="wss-exp-chat-on" type="checkbox" checked><strong>3. 채팅 기록 (Chat-TXT-Export 방식)</strong></label>
                    </div>
                    <div class="wss-grid-2">
                        <div>
                            <label for="wss-exp-chat-mode">본문 기준</label>
                            <select id="wss-exp-chat-mode" class="text_pole">
                                <option value="translation">번역 우선 (없으면 원문)</option>
                                <option value="original">원문 우선</option>
                                <option value="both">원문 + 번역 모두</option>
                            </select>
                        </div>
                        <div>
                            <label for="wss-exp-chat-turns">추출 범위</label>
                            <select id="wss-exp-chat-turns" class="text_pole">
                                <option value="0">전체 채팅</option>
                                <option value="10">최근 10턴</option>
                                <option value="20">최근 20턴</option>
                                <option value="30">최근 30턴</option>
                                <option value="50">최근 50턴</option>
                                <option value="100">최근 100턴</option>
                            </select>
                        </div>
                    </div>
                </div>

                <div class="wss-card">
                    <div class="wss-card-head">
                        <label class="checkbox_label"><input id="wss-exp-world-on" type="checkbox"><strong>4. 씬로그 저장 세계관 (선택)</strong></label>
                    </div>
                    <select id="wss-exp-world-select" class="text_pole"></select>
                </div>

                <div class="wss-actions-bar">
                    <button id="wss-btn-copy-combined" type="button" class="menu_button">1·2·3 통합 복사</button>
                    <button id="wss-btn-dl-combined" type="button" class="menu_button">1·2·3 통합 TXT 받기</button>
                    <button id="wss-btn-dl-zip" type="button" class="menu_button">따로따로 ZIP 받기</button>
                    <button id="wss-btn-dl-each" type="button" class="menu_button">개별 파일 각각 받기</button>
                </div>
            </section>

            <!-- 업로드 탭 -->
            <section id="wss-panel-import" class="wss-panel">
                <div class="wss-card">
                    <h3>업로드 대상 선택</h3>
                    <div class="wss-grid-2">
                        <div>
                            <label for="wss-imp-target">어디에 올릴까요?</label>
                            <select id="wss-imp-target" class="text_pole">
                                <option value="weave_new">위브키트 · 새 슬롯으로 추가</option>
                                <option value="weave_append">위브키트 · 기존 슬롯에 분리정보 추가</option>
                                <option value="scenelog_world">씬로그 · 고급세계관 추가</option>
                                <option value="scenelog_character">씬로그 · 인물 JSON 검증/내보내기</option>
                            </select>
                        </div>
                        <div id="wss-imp-name-wrap">
                            <label id="wss-imp-name-label" for="wss-imp-name">저장할 이름 (새 슬롯명)</label>
                            <input id="wss-imp-name" type="text" class="text_pole" placeholder="예: 2장_졸업후_업데이트">
                        </div>
                    </div>

                    <div id="wss-imp-weave-existing-wrap" hidden>
                        <label for="wss-imp-weave-slot">엔트리를 추가할 기존 슬롯</label>
                        <select id="wss-imp-weave-slot" class="text_pole"></select>
                    </div>

                    <div id="wss-imp-weave-bind-wrap">
                        <label class="checkbox_label"><input id="wss-imp-weave-bind" type="checkbox" checked><span>저장한 새 슬롯을 현재 채팅방에 바로 연결</span></label>
                    </div>

                    <div id="wss-imp-char-kind-wrap" hidden>
                        <label for="wss-imp-char-kind">씬로그 인물 종류</label>
                        <select id="wss-imp-char-kind" class="text_pole">
                            <option value="">JSON 안의 entity_type 따름</option>
                            <option value="character">캐릭터 (character)</option>
                            <option value="persona">페르소나 (persona)</option>
                            <option value="npc">NPC (npc)</option>
                        </select>
                    </div>
                </div>

                <div class="wss-card">
                    <div class="wss-card-head">
                        <h3>파일 선택 또는 JSON 붙여넣기</h3>
                        <label class="menu_button wss-file-btn">파일 불러오기<input id="wss-imp-file" type="file" accept=".json,.txt,.md,application/json,text/plain" hidden></label>
                    </div>
                    <textarea id="wss-imp-text" class="text_pole" rows="10" placeholder="여기에 JSON 내용을 붙여넣거나 위 버튼으로 파일을 불러오세요."></textarea>
                    <div class="wss-actions-bar">
                        <button id="wss-btn-imp-apply" type="button" class="menu_button">선택한 대상에 추가 저장</button>
                    </div>
                    <p id="wss-imp-status" class="wss-help"></p>
                </div>
            </section>
        </div>
    </dialog>`;
}

export function createWssController() {
    let dialog = document.getElementById(DIALOG_ID);
    if (!dialog) {
        document.body.insertAdjacentHTML('beforeend', buildDialogHtml());
        dialog = document.getElementById(DIALOG_ID);
    }

    const q = sel => dialog.querySelector(sel);
    let currentWeave = null;
    let currentChar = null;
    let connectedLores = [];

    async function refreshState() {
        const ctx = getStContext();
        currentChar = getCurrentCharacterInfo(ctx);
        q('#wss-char-badge').textContent = currentChar ? `${currentChar.name}` : '채팅방 미열림';

        // 1. 위브키트 슬롯 로드
        const slotSelect = q('#wss-exp-weave-slot');
        const impSlotSelect = q('#wss-imp-weave-slot');
        slotSelect.replaceChildren();
        impSlotSelect.replaceChildren();
        currentWeave = null;
        try {
            const res = await fetchWeaveKitState(ctx);
            currentWeave = res.state;
            const slots = Array.isArray(currentWeave?.slots) ? currentWeave.slots : [];
            const boundId = currentWeave?.bindings?.[currentChar?.chatKey || ''];
            if (!slots.length) {
                const opt = document.createElement('option');
                opt.value = '';
                opt.textContent = '(저장된 위브키트 슬롯 없음 · 원본 카드 사용)';
                slotSelect.append(opt);
                q('#wss-exp-weave-info').textContent = '위브키트 슬롯이 없으면 원본 캐릭터 카드 6칸을 가져옵니다.';
            } else {
                for (const s of slots) {
                    const text = `${s.title || s.id}${s.id === boundId ? ' (현재 적용 중)' : ''}`;
                    const opt1 = new Option(text, s.id);
                    const opt2 = new Option(text, s.id);
                    slotSelect.append(opt1);
                    impSlotSelect.append(opt2);
                }
                if (boundId) slotSelect.value = boundId;
                q('#wss-exp-weave-info').textContent = `총 ${slots.length}개 슬롯 확인됨`;
            }
        } catch (err) {
            const opt = new Option('(위브키트 미연결 · 원본 카드 사용)', '');
            slotSelect.append(opt);
            q('#wss-exp-weave-info').textContent = err.message;
        }

        // 2. 연결된 로어북 로드
        connectedLores = await collectConnectedLorebooks(ctx);
        renderLoreList();

        // 3. 씬로그 저장 세계관 로드
        const worldSelect = q('#wss-exp-world-select');
        worldSelect.replaceChildren();
        const worlds = listScenelogWorlds(ctx);
        if (!worlds.length) {
            worldSelect.append(new Option('(저장된 씬로그 사용자 세계관 없음)', ''));
        } else {
            for (const w of worlds) {
                const label = w.display_ko?.name || w.name || w.id;
                worldSelect.append(new Option(label, w.id));
            }
        }
    }

    function renderLoreList() {
        const listEl = q('#wss-exp-lore-list');
        const showAll = q('#wss-exp-lore-show-all').checked;
        listEl.replaceChildren();
        const items = connectedLores.filter(item => showAll || item.connected);
        if (!items.length) {
            const p = document.createElement('p');
            p.className = 'wss-help';
            p.textContent = '현재 채팅/캐릭터에 연결된 로어북이 없습니다.';
            listEl.append(p);
            return;
        }
        for (const item of items) {
            const label = document.createElement('label');
            label.className = 'wss-lore-item checkbox_label';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = item.name;
            cb.checked = item.connected && !item.isWeaveVirtual;
            const span = document.createElement('span');
            span.textContent = item.name;
            const tag = document.createElement('small');
            tag.className = 'wss-tag';
            tag.textContent = item.sources.join(', ');
            label.append(cb, span, tag);
            listEl.append(label);
        }
    }

    async function collectSelectedSections() {
        const ctx = getStContext();
        const sections = [];

        if (q('#wss-exp-weave-on').checked) {
            const fmt = q('#wss-exp-weave-fmt').value;
            const slotId = q('#wss-exp-weave-slot').value;
            const slot = currentWeave?.slots?.find(s => s.id === slotId)
                || (currentChar ? { title: '원본 카드', fields: currentChar.original, groups: [] } : null);
            if (slot) {
                const content = fmt === 'json'
                    ? formatWeaveKitJson(slot, { characterName: currentChar?.name || '' })
                    : formatWeaveKitText(slot, { characterName: currentChar?.name || '' });
                sections.push({
                    title: `위브키트 시트 (${slot.title || currentChar?.name || '원본'})`,
                    fileBase: `weavekit_${currentChar?.name || 'char'}_${slot.title || 'slot'}`,
                    ext: fmt === 'json' ? 'json' : 'txt',
                    content,
                });
            }
        }

        if (q('#wss-exp-lore-on').checked) {
            const fmt = q('#wss-exp-lore-fmt').value;
            const enabledOnly = q('#wss-exp-lore-enabled-only').checked;
            const checkedNames = [...q('#wss-exp-lore-list').querySelectorAll('input[type="checkbox"]:checked')].map(el => el.value);
            for (const name of checkedNames) {
                const entries = await fetchWorldInfoEntries(name, ctx);
                const content = fmt === 'json'
                    ? formatLorebookJson(name, entries, { enabledOnly })
                    : formatLorebookText(name, entries, { enabledOnly });
                sections.push({
                    title: `로어북: ${name}`,
                    fileBase: `lorebook_${name}`,
                    ext: fmt === 'json' ? 'json' : 'txt',
                    content,
                });
            }
        }

        if (q('#wss-exp-chat-on').checked) {
            const textMode = q('#wss-exp-chat-mode').value;
            const recentTurns = Number(q('#wss-exp-chat-turns').value) || 0;
            const transcript = extractChatTranscript(ctx?.chat || [], { textMode, recentTurns });
            if (transcript) {
                sections.push({
                    title: `채팅 기록 (${recentTurns > 0 ? `최근 ${recentTurns}턴` : '전체'})`,
                    fileBase: `chat_${currentChar?.name || 'room'}`,
                    ext: 'txt',
                    content: transcript,
                });
            }
        }

        if (q('#wss-exp-world-on').checked) {
            const worldId = q('#wss-exp-world-select').value;
            const world = listScenelogWorlds(ctx).find(w => w.id === worldId);
            if (world) {
                sections.push({
                    title: `씬로그 세계관: ${world.display_ko?.name || world.name}`,
                    fileBase: `scenelog_world_${world.display_ko?.name || world.name}`,
                    ext: 'json',
                    content: JSON.stringify(world, null, 2),
                });
            }
        }

        if (!sections.length) throw new Error('내보낼 항목을 1개 이상 선택하세요.');
        return sections;
    }

    function syncImportFormUi() {
        const target = q('#wss-imp-target').value;
        q('#wss-imp-weave-existing-wrap').hidden = target !== 'weave_append';
        q('#wss-imp-weave-bind-wrap').hidden = target !== 'weave_new';
        q('#wss-imp-name-wrap').hidden = target === 'weave_append';
        q('#wss-imp-char-kind-wrap').hidden = target !== 'scenelog_character';

        const labelMap = {
            weave_new: '저장할 새 슬롯 이름',
            scenelog_world: '저장할 세계관 이름',
            scenelog_character: '저장할 인물 이름 (비우면 JSON 이름 사용)',
        };
        if (labelMap[target]) q('#wss-imp-name-label').textContent = labelMap[target];
    }

    // 이벤트 바인딩
    q('#wss-close').addEventListener('click', () => dialog.close());
    q('#wss-refresh').addEventListener('click', () => void refreshState());
    q('#wss-exp-lore-show-all').addEventListener('change', renderLoreList);
    q('#wss-imp-target').addEventListener('change', syncImportFormUi);

    dialog.querySelectorAll('.wss-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.wssTab;
            dialog.querySelectorAll('.wss-tab').forEach(b => {
                const active = b === btn;
                b.classList.toggle('active', active);
                b.setAttribute('aria-selected', String(active));
            });
            q('#wss-panel-export').classList.toggle('active', target === 'export');
            q('#wss-panel-import').classList.toggle('active', target === 'import');
        });
    });

    q('#wss-btn-copy-combined').addEventListener('click', async () => {
        try {
            const sections = await collectSelectedSections();
            await copyToClipboard(buildCombinedBundle(sections));
            notify('success', `${sections.length}개 항목을 1·2·3 목차로 클립보드에 복사했습니다.`);
        } catch (err) { notify('error', err.message); }
    });

    q('#wss-btn-dl-combined').addEventListener('click', async () => {
        try {
            const sections = await collectSelectedSections();
            const filename = `WSS_${sanitizeFilename(currentChar?.name || 'export')}_통합.txt`;
            downloadTextFile(filename, buildCombinedBundle(sections));
            notify('success', `${filename} 다운로드를 시작했습니다.`);
        } catch (err) { notify('error', err.message); }
    });

    q('#wss-btn-dl-zip').addEventListener('click', async () => {
        try {
            const files = buildSeparateFiles(await collectSelectedSections());
            const zipName = `WSS_${sanitizeFilename(currentChar?.name || 'export')}_개별묶음.zip`;
            downloadZipBundle(zipName, files);
            notify('success', `${files.length}개 파일을 ZIP(${zipName})으로 받았습니다.`);
        } catch (err) { notify('error', err.message); }
    });

    q('#wss-btn-dl-each').addEventListener('click', async () => {
        try {
            const files = buildSeparateFiles(await collectSelectedSections());
            for (const f of files) {
                downloadTextFile(f.name, f.content, f.mime);
                await new Promise(r => setTimeout(r, 150));
            }
            notify('success', `${files.length}개 파일을 각각 다운로드했습니다.`);
        } catch (err) { notify('error', err.message); }
    });

    q('#wss-imp-file').addEventListener('change', async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        q('#wss-imp-text').value = await file.text();
        event.target.value = '';
    });

    q('#wss-btn-imp-apply').addEventListener('click', async () => {
        const statusEl = q('#wss-imp-status');
        const target = q('#wss-imp-target').value;
        const rawText = q('#wss-imp-text').value;
        const customName = q('#wss-imp-name').value.trim();
        const ctx = getStContext();

        try {
            if (target === 'weave_new' || target === 'weave_append') {
                const { state, char } = await fetchWeaveKitState(ctx);
                const parsed = parseWeaveKitInput(rawText);
                const updated = buildUpdatedWeaveState(state, parsed, {
                    mode: target === 'weave_append' ? 'append_entries' : 'new_slot',
                    targetSlotId: q('#wss-imp-weave-slot').value,
                    newTitle: customName,
                    chatKey: char.chatKey,
                    bindToCurrentChat: q('#wss-imp-weave-bind').checked,
                });
                await saveWeaveKitState(updated.state, ctx);
                await refreshState();
                statusEl.textContent = target === 'weave_append'
                    ? `위브키트 슬롯 "${updated.savedSlot.title}"에 분리정보 엔트리를 추가 저장했습니다.`
                    : `위브키트 새 슬롯 "${updated.savedSlot.title}"을 추가 저장했습니다.`;
                notify('success', statusEl.textContent);
            } else if (target === 'scenelog_world') {
                const worldObj = parseScenelogWorldInput(rawText, { customName });
                await saveScenelogCustomWorld(worldObj, ctx);
                await refreshState();
                statusEl.textContent = `씬로그 고급세계관 "${worldObj.display_ko.name}"을 추가 저장했습니다. (씬로그를 다시 열면 목록에 표시됩니다.)`;
                notify('success', statusEl.textContent);
            } else if (target === 'scenelog_character') {
                const charObj = parseScenelogCharacterInput(rawText, {
                    kindOverride: q('#wss-imp-char-kind').value,
                    nameOverride: customName,
                });
                const formatted = JSON.stringify(charObj, null, 2);
                q('#wss-imp-text').value = formatted;
                const filename = `${sanitizeFilename(charObj.entity_name)}_${charObj.entity_type}.json`;
                downloadTextFile(filename, formatted, 'application/json;charset=utf-8');
                statusEl.textContent = `검증 완료: "${charObj.entity_name}" (${charObj.entity_type}, ${charObj.records.length}개 기록). 저장된 JSON 파일(${filename})을 씬로그 인물 탭에서 가져오세요.`;
                notify('success', '씬로그 인물 JSON 검증 및 파일 저장 완료');
            }
        } catch (err) {
            statusEl.textContent = err.message;
            notify('error', err.message);
        }
    });

    syncImportFormUi();

    return {
        open: async () => {
            await refreshState();
            dialog.showModal();
        },
    };
}

function mountExtensionEntry(controller) {
    const wand = document.getElementById('extensionsMenu');
    if (wand && !document.getElementById('wss-wand-button')) {
        const btn = document.createElement('div');
        btn.id = 'wss-wand-button';
        btn.className = 'list-group-item flex-container flexGap5 interactable';
        btn.innerHTML = '<i class="fa-solid fa-box-archive"></i><span>WSS 추출·업로드</span>';
        btn.addEventListener('click', () => void controller.open());
        wand.append(btn);
    }

    const settingsRoot = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (settingsRoot && !document.getElementById('wss-settings-drawer')) {
        const drawer = document.createElement('div');
        drawer.id = 'wss-settings-drawer';
        drawer.className = 'inline-drawer';
        drawer.innerHTML = `
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>WSS (자료 추출·업로드)</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <p>위브키트·로어북·채팅·씬로그 자료를 추출하거나, 결과 파일을 새 슬롯/세계관으로 추가 업로드합니다.</p>
                <button id="wss-settings-open" type="button" class="menu_button">WSS 열기</button>
            </div>`;
        settingsRoot.append(drawer);
        drawer.querySelector('#wss-settings-open').addEventListener('click', () => void controller.open());
    }
}

if (typeof document !== 'undefined') {
    const init = () => {
        const controller = createWssController();
        mountExtensionEntry(controller);
        const observer = new MutationObserver(() => mountExtensionEntry(controller));
        observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
}
