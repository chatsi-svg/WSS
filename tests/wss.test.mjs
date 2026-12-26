import test from 'node:test';
import assert from 'node:assert/strict';
import {
    extractChatTranscript,
    formatWeaveKitText,
    formatLorebookText,
    buildCombinedBundle,
    buildSeparateFiles,
} from '../src/export-core.js';
import {
    parseWeaveKitInput,
    buildUpdatedWeaveState,
    parseScenelogWorldInput,
    parseScenelogCharacterInput,
} from '../src/import-core.js';
import { createZipBytes } from '../src/zip.js';

test('Chat-TXT-Export style transcript prefers translation and supports turn limits', () => {
    const chat = [
        { is_user: true, name: 'User', mes: 'Hello', extra: { display_text: '안녕', original_mes: 'Hello' } },
        { is_user: false, name: 'Aria', mes: 'Nice to meet you.', extra: { display_text: '만나서 반가워.' } },
        { is_user: true, name: 'User', mes: 'Second turn', extra: { display_text: '두 번째 턴', original_mes: 'Second turn' } },
        { is_user: false, name: 'Aria', mes: 'Yes.', extra: { display_text: '응.' } },
    ];
    const full = extractChatTranscript(chat, { textMode: 'translation' });
    assert.match(full, /User\n안녕\n----------/);
    assert.match(full, /Aria\n만나서 반가워\.\n----------/);

    const recent1 = extractChatTranscript(chat, { textMode: 'original', recentTurns: 1 });
    assert.doesNotMatch(recent1, /Hello/);
    assert.match(recent1, /Second turn/);
});

test('Combined 1·2·3 bundle and separate files export cleanly with UTF-8 ZIP', () => {
    const weave = formatWeaveKitText({
        title: '대학생 시절',
        fields: ['Desc', 'Per', 'Scen', 'Ex', 'Sys', 'Post'],
        groups: [
            { enabled: true, mode: 0, text: '존댓말 사용', keys: '' },
            { enabled: true, mode: 1, text: '비밀 설정', keys: '비밀' },
            { enabled: true, mode: 0, text: '', keys: '' },
        ],
    }, { characterName: 'Aria' });
    const lore = formatLorebookText('세계관 북', {
        0: { uid: 0, comment: '규칙1', content: '마법 존재', key: ['마법'], constant: false, disable: false },
    }, { enabledOnly: true });

    const sections = [
        { title: '위브키트 시트', fileBase: 'weavekit_Aria', ext: 'txt', content: weave },
        { title: '로어북: 세계관 북', fileBase: 'lorebook_세계관', ext: 'txt', content: lore },
        { title: '채팅 기록', fileBase: 'chat_Aria', ext: 'txt', content: 'Aria\n안녕\n----------' },
    ];
    const combined = buildCombinedBundle(sections);
    assert.match(combined, /\[내보내기 목차\]\n1\. 위브키트 시트\n2\. 로어북: 세계관 북\n3\. 채팅 기록/);
    assert.match(combined, /\[1\] 위브키트 시트/);
    assert.match(combined, /\[3\] 채팅 기록/);

    const files = buildSeparateFiles(sections);
    assert.equal(files.length, 3);
    assert.equal(files[0].name, '1_weavekit_Aria.txt');
    const zip = createZipBytes(files);
    assert.equal(zip[0], 0x50);
    assert.equal(zip[1], 0x4b);
});

test('Weave Kit import creates new slot without overwriting existing slots and supports append', () => {
    const baseState = {
        version: 1,
        avatar: 'aria.png',
        revision: 3,
        original: ['d', 'p', 's', 'e', 'sys', 'post'],
        slots: [{
            id: 'slot-1',
            title: '기존 슬롯',
            fields: ['d', 'p', 's', 'e', 'sys', 'post'],
            groups: [
                { enabled: true, mode: 0, text: '기존 성격', keys: '' },
                { enabled: true, mode: 0, text: '', keys: '' },
                { enabled: true, mode: 0, text: '', keys: '' },
            ],
        }],
        bindings: { 'chat-1': 'slot-1' },
    };

    const parsed = parseWeaveKitInput('```json\n' + JSON.stringify({
        fields: { description: '새 설명', personality: '새 성격' },
        groups: [
            { enabled: true, mode: 0, text: '업데이트 성격', keys: '' },
            { enabled: true, mode: 1, text: '킨크 항목', keys: '키워드' },
            { enabled: true, mode: 0, text: '', keys: '' },
            { enabled: true, mode: 0, text: '추가 성격 항목', keys: '', category: '성격' },
        ],
    }) + '\n```');

    const created = buildUpdatedWeaveState(baseState, parsed, {
        mode: 'new_slot',
        newTitle: '2장_업데이트',
        chatKey: 'chat-1',
        bindToCurrentChat: true,
    });
    assert.equal(created.state.slots.length, 2);
    assert.equal(created.state.slots[0].title, '기존 슬롯');
    assert.equal(created.savedSlot.title, '2장_업데이트');
    assert.equal(created.savedSlot.groups[3].uid, 3);
    assert.equal(created.state.bindings['chat-1'], created.savedSlot.id);

    const appended = buildUpdatedWeaveState(baseState, parsed, {
        mode: 'append_entries',
        targetSlotId: 'slot-1',
    });
    assert.equal(appended.state.slots.length, 1);
    assert.ok(appended.savedSlot.groups.length >= 4);
});

test('Scenelog world and character parsers validate and apply custom names', () => {
    const world = parseScenelogWorldInput(JSON.stringify({
        name: 'Original World',
        records: [{ id: 'W1', rule: 'Test rule' }],
    }), { customName: '업데이트된 세계관' });
    assert.equal(world.kind, 'advanced');
    assert.equal(world.display_ko.name, '업데이트된 세계관');
    assert.ok(world.id.startsWith('advanced-'));

    const ch = parseScenelogCharacterInput(JSON.stringify({
        entity_type: 'character',
        entity_name: 'Aria',
        records: [{ id: 'C1', text: 'Calm.' }],
    }), { nameOverride: 'Aria v2' });
    assert.equal(ch.entity_name, 'Aria v2');
});
