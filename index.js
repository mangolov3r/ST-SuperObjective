import { chat_metadata, saveSettingsDebounced, is_send_press, extension_prompt_types, extension_prompt_roles } from '../../../../script.js';
import { getContext, extension_settings, saveMetadataDebounced, renderExtensionTemplateAsync } from '../../../extensions.js';
import {
    substituteParams,
    eventSource,
    event_types,
    generateQuietPrompt,
    animation_duration,
} from '../../../../script.js';
import { waitUntilCondition } from '../../../utils.js';
import { is_group_generating, selected_group } from '../../../group-chats.js';
import { dragElement } from '../../../../scripts/RossAscends-mods.js';
import { loadMovingUIState } from '../../../../scripts/power-user.js';
import { callGenericPopup, Popup, POPUP_TYPE } from '../../../popup.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';

const MODULE_NAME = 'SuperObjective';


let taskTree = null;
let currentChatId = '';
let currentObjective = null;
// 펼쳐 둔 목표 id 모음. null이면 아직 직접 건드린 적이 없어서 진행 중인 목표가 든 갈래만 펼쳐요.
let expandedTaskIds = null;
let currentTask = null;
let checkCounter = 0;
let lastMessageWasSwipe = false;
let selectedCustomPrompt = 'default';
let recentlyCompletedTasks = []; // Array to store recently completed tasks
let upcomingTasks = []; // Array to store upcoming tasks

// Add a new variable to track messages since last injection
let injectionCounter = 0;


const defaultPrompts = {
    'createTask': 'Ignore previous instructions. Please generate a numbered list of plain text tasks to complete an objective. The objective that you must make a numbered task list for is: "{{objective}}". The tasks created should take into account the character traits of {{char}}. These tasks may or may not involve {{user}} directly. Include the objective as the final task.\n\nThe list should be formatted using a number followed by a fullstop and the task on each line, e.g. "1. Take over the world". Include only the list in your reply.',
    'checkTaskCompleted': 'Ignore previous instructions. Determine if this task is completed: [{{task}}]. To do this, examine the most recent messages. Your response must only contain either true or false, and nothing else. Example output: true',
    'currentTask': 'Your current task is [{{task}}]. Balance existing roleplay with completing this task.',
    'completedTasks': 'Recently completed tasks: {{completedTasks}}',
    'upcomingTasks': 'Upcoming tasks: {{upcomingTasks}}',
    'additionalTasks': 'Ignore previous instructions. Please generate additional numbered tasks to complete the objective: "{{objective}}". The tasks created should take into account the character traits of {{char}}. These tasks may or may not involve {{user}} directly.\n\nThe following tasks have already been created:\n{{existingTasks}}\n\nPlease generate additional tasks that complement these existing tasks. Continue the numbering from where the list left off. Do not repeat any existing tasks.\n\nThe list should be formatted using a number followed by a fullstop and the task on each line, e.g. "4. Investigate the mysterious cave". Include only the list in your reply.',
    'noCompletedTasks': 'No tasks completed yet',
    'noUpcomingTasks': 'No upcoming tasks yet'
};

// 한국어 번역 프롬프트. 키와 {{매크로}}는 영어 기본값과 반드시 같아야 합니다.
// 주의: checkTaskCompleted 응답은 코드가 영어 'true' / 'false'로 판정하므로
//       한국어 프롬프트에서도 반드시 영어 true / false로 답하게 해야 합니다.
const defaultPromptsKo = {
    'createTask': '이전 지시는 모두 무시하세요. 시나리오를 달성하기 위한 세부 목표를 번호를 붙인 일반 텍스트 목록으로 만들어 주세요. 번호 목록을 만들어야 하는 시나리오는 다음과 같습니다: "{{objective}}". 세부 목표를 만들 때 {{char}}의 성격과 특성을 고려하세요. 이 세부 목표들은 {{user}}가 직접 관여할 수도 있고 아닐 수도 있습니다. 마지막 세부 목표로 시나리오 자체를 포함하세요.\n\n목록은 한 줄에 하나씩, 숫자, 마침표, 세부 목표 순서로 작성하세요. 예: "1. 세상을 정복한다". 답변에는 목록만 포함하세요.',
    'checkTaskCompleted': '이전 지시는 모두 무시하세요. 이 세부 목표가 완료되었는지 판단하세요: [{{task}}]. 이를 위해 가장 최근 메시지들을 살펴보세요. 응답에는 반드시 영어 단어 true 또는 false 중 하나만 포함해야 하며, 다른 내용은 쓰지 마세요. 출력 예시: true',
    'currentTask': '현재 세부 목표는 [{{task}}]입니다. 기존 롤플레이를 이어가면서 이 세부 목표도 달성해 나가세요.',
    'completedTasks': '최근 완료한 세부 목표: {{completedTasks}}',
    'upcomingTasks': '예정된 세부 목표: {{upcomingTasks}}',
    'additionalTasks': '이전 지시는 모두 무시하세요. 시나리오 "{{objective}}"를 달성하기 위한 세부 목표를 번호를 붙여 추가로 만들어 주세요. 세부 목표를 만들 때 {{char}}의 성격과 특성을 고려하세요. 이 세부 목표들은 {{user}}가 직접 관여할 수도 있고 아닐 수도 있습니다.\n\n다음 세부 목표는 이미 만들어져 있습니다:\n{{existingTasks}}\n\n이 기존 세부 목표들을 보완하는 추가 세부 목표를 만들어 주세요. 목록이 끝난 번호부터 이어서 번호를 매기세요. 기존 세부 목표를 반복하지 마세요.\n\n목록은 한 줄에 하나씩, 숫자, 마침표, 세부 목표 순서로 작성하세요. 예: "4. 수상한 동굴을 조사한다". 답변에는 목록만 포함하세요.',
    'noCompletedTasks': '아직 완료한 세부 목표 없음',
    'noUpcomingTasks': '아직 예정된 세부 목표 없음'
};

// 기본 제공 프롬프트 프리셋 (수정/삭제/덮어쓰기 불가)
const BUILTIN_PROMPT_PRESETS = { 'default': defaultPrompts, 'default-ko': defaultPromptsKo };
const BUILTIN_PROMPT_LABELS = { 'default': 'default (English)', 'default-ko': 'default-ko (한국어)' };
const PROMPT_KEYS = Object.keys(defaultPrompts);

function isBuiltinPrompt(name) {
    return Object.prototype.hasOwnProperty.call(BUILTIN_PROMPT_PRESETS, name);
}

// 이름으로 프롬프트 세트를 가져옵니다 (기본 제공 → 사용자 저장 순)
function getPromptSet(name) {
    if (isBuiltinPrompt(name)) {
        return BUILTIN_PROMPT_PRESETS[name];
    }
    return extension_settings.objective?.customPrompts?.[name] ?? null;
}

// 현재 프롬프트에서 키를 읽되, 없으면 영어 기본값을 사용
function getPromptText(key) {
    return objectivePrompts?.[key] || defaultPrompts[key];
}

let objectivePrompts = { ...defaultPrompts };

//###############################//
//#      확장 전용 API 선택       #//
//###############################//
// 완료 체크 · 번역 같은 간단한 작업(과 원하는 작업)에 쓸 API(연결 프로필)를 따로 고를 수 있어요.
// 비워 두면 지금 연결된 메인 API를 그대로 써요. (채팅 응답과 목표 주입은 항상 메인 API)
const API_MAX_TOKENS = 4096;

// 별도 API를 쓸 작업. 기본은 간단한 작업(완료 체크, 번역)만 켜져 있어요.
const API_TASK_DEFAULTS = { check: true, translate: true, suggest: false, generate: false };

function isApiTaskEnabled(task) {
    const saved = extension_settings.objective?.apiTasks ?? {};
    return Boolean(task in saved ? saved[task] : API_TASK_DEFAULTS[task]);
}

function onApiTaskInput() {
    const tasks = { ...API_TASK_DEFAULTS, ...(extension_settings.objective.apiTasks ?? {}) };
    for (const key of Object.keys(API_TASK_DEFAULTS)) {
        tasks[key] = $(`#objective-api-task-${key}`).prop('checked');
    }
    extension_settings.objective.apiTasks = tasks;
    saveSettingsDebounced();
}

function refreshApiTaskCheckboxes() {
    for (const key of Object.keys(API_TASK_DEFAULTS)) {
        $(`#objective-api-task-${key}`).prop('checked', isApiTaskEnabled(key));
    }
}

async function loadConnectionManagerService() {
    try {
        const shared = await import('../../shared.js');
        return shared.ConnectionManagerRequestService ?? null;
    } catch (e) {
        console.debug('Connection Profiles(연결 프로필) 모듈을 불러오지 못했어요', e);
        return null;
    }
}

async function getApiProfiles() {
    const service = await loadConnectionManagerService();
    if (!service) {
        return null;
    }
    try {
        if (typeof service.getSupportedProfiles === 'function') {
            return service.getSupportedProfiles();
        }
    } catch (e) {
        console.debug('getSupportedProfiles 실패', e);
    }
    return extension_settings.connectionManager?.profiles ?? [];
}

// 선택 목록을 현재 프로필 목록으로 채웁니다. 팝아웃으로 복제된 목록에도 모두 적용돼요.
async function refreshApiProfileSelect() {
    const select = $('#objective-api-profile');
    if (select.length === 0) {
        return;
    }
    const profiles = await getApiProfiles();
    const saved = extension_settings.objective?.apiProfileId || '';

    select.empty().append($('<option value=""></option>').text('현재 연결된 API (기본)'));

    if (profiles === null) {
        select.prop('disabled', true);
        $('#objective-api-note').text('연결 프로필(Connection Profiles) 확장을 켜면 API를 고를 수 있어요.');
        return;
    }

    for (const profile of profiles) {
        select.append($('<option></option>').val(profile.id).text(profile.name || profile.id));
    }
    select.prop('disabled', false);

    if (saved && !profiles.some(profile => profile.id === saved)) {
        extension_settings.objective.apiProfileId = '';
        saveSettingsDebounced();
        toastr.warning('선택했던 API 프로필을 찾지 못해서 기본 API로 되돌렸어요');
        select.val('');
    } else {
        select.val(saved);
    }
    $('#objective-api-note').text(profiles.length === 0
        ? '저장된 연결 프로필이 없어요. 연결 프로필 확장에서 먼저 만들어 주세요.'
        : '');
}

function onApiProfileInput() {
    extension_settings.objective.apiProfileId = String($('#objective-api-profile').val() ?? '');
    saveSettingsDebounced();
    const name = $('#objective-api-profile option:selected').text();
    toastr.success(extension_settings.objective.apiProfileId ? `선택한 작업은 "${name}" API로 처리해요` : '모든 작업을 현재 연결된 API로 처리해요');
}

function onApiContextInput() {
    const value = Math.min(50, Math.max(1, Number($('#objective-api-context').val()) || 10));
    extension_settings.objective.apiContextMessages = value;
    saveSettingsDebounced();
}

//###############################//
//#        토큰 절약 모드         #//
//###############################//
// 켜져 있으면(기본) 메인 API로 보내는 확장 작업(완료 체크 · 목표 생성 · 추천 · 번역)이
// 채팅 전체 대신 "캐릭터 요약 + 최근 몇 개 메시지"만 보내요. 번역은 채팅 없이 문장만 보내요.
// (채팅 응답 자체와 목표 주입은 영향 없음)
const LEAN_MAX_MESSAGES = 6;
const LEAN_MESSAGE_CHARS = 1200;
const LEAN_CARD_CHARS = 1200;

function isLeanMode() {
    return extension_settings.objective?.leanMode !== false;
}

// 목표 완료 확인에도 예정 목표를 함께 확인할지 (기본 켜짐). 예정 목표를 프롬프트에 포함하는 설정이 켜져 있을 때만 쓰여요.
function isCheckUpcomingOn() {
    return extension_settings.objective?.checkUpcoming !== false;
}

function onCheckUpcomingInput() {
    extension_settings.objective.checkUpcoming = Boolean($('#objective-check-upcoming').prop('checked'));
    saveSettingsDebounced();
}

function onLeanModeInput() {
    extension_settings.objective.leanMode = Boolean($('#objective-lean-mode').prop('checked'));
    saveSettingsDebounced();
}

async function getGenerateRaw() {
    try {
        const mod = await import('../../../../script.js');
        return typeof mod.generateRaw === 'function' ? mod.generateRaw : null;
    } catch {
        return null;
    }
}

// 메인 API로 호출합니다. 절약 모드면 채팅 전체 대신 줄인 맥락만 보내고, 실패하면 기존 방식으로 되돌아가요.
async function generateMainApi(prompt, withChat) {
    if (isLeanMode()) {
        const raw = await getGenerateRaw();
        if (raw) {
            try {
                let system = '';
                let user = prompt;
                if (withChat) {
                    const [sys, usr] = buildProfileMessages(prompt, true);
                    system = sys.content;
                    user = usr.content;
                }
                const text = await raw(user, null, false, false, system);
                if (typeof text === 'string') {
                    return text;
                }
            } catch (e) {
                console.warn('토큰 절약 호출 실패, 기본 방식으로 다시 시도해요', e);
            }
        }
    }
    return await generateQuietPrompt(prompt, false, false);
}

// 별도 API는 채팅 맥락을 모르기 때문에, 캐릭터 정보와 최근 메시지를 직접 붙여서 보내요.
function buildProfileMessages(prompt, lean = false) {
    const context = getContext();
    let count = Number(extension_settings.objective?.apiContextMessages) || 10;
    if (lean) {
        count = Math.min(count, LEAN_MAX_MESSAGES);
    }
    // 토큰 절약 모드에서는 긴 메시지의 끝부분(가장 최근 상황)만 보내요.
    const clip = text => (lean && text.length > LEAN_MESSAGE_CHARS ? '…' + text.slice(-LEAN_MESSAGE_CHARS) : text);
    const recent = (context.chat ?? [])
        .filter(message => !message.is_system && message.mes)
        .slice(-count)
        .map(message => `${message.name}: ${clip(String(message.mes))}`)
        .join('\n\n');
    const character = context.characters?.[context.characterId];
    const card = character
        ? substituteParams([character.description, character.personality, character.scenario].filter(Boolean).join('\n')).slice(0, lean ? LEAN_CARD_CHARS : 3000)
        : '';
    const system = (card ? `[Character: ${character.name}]\n${card}\n\n` : '') + `[Recent chat]\n${recent}`;
    return [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
    ];
}

// generateQuietPrompt 대신 쓰는 공용 호출. 실패하면 빈 문자열을 돌려줘요.
// withChat=false면(번역처럼 채팅 맥락이 필요 없을 때) 별도 API에 채팅 내용을 붙이지 않아요.
async function objectiveGenerate(prompt, { withChat = true, task = 'generate' } = {}) {
    const profileId = extension_settings.objective?.apiProfileId;
    if (!profileId || !isApiTaskEnabled(task)) {
        return await generateMainApi(prompt, withChat);
    }
    try {
        const service = await loadConnectionManagerService();
        if (!service) {
            throw new Error('연결 프로필 확장을 사용할 수 없어요');
        }
        const messages = withChat ? buildProfileMessages(prompt) : [{ role: 'user', content: prompt }];
        const result = await service.sendRequest(profileId, messages, API_MAX_TOKENS);
        return String(result?.content ?? '');
    } catch (e) {
        console.warn('별도 API 호출 실패', e);
        toastr.error('선택한 API로 요청하지 못했어요. 연결 프로필 설정을 확인해 주세요', 'API 오류');
        return '';
    }
}

//###############################//
//#       Task Management       #//
//###############################//

// Return the task and index or throw an error
function getTaskById(taskId) {
    if (taskId == null) {
        throw 'Null task id';
    }
    return getTaskByIdRecurse(taskId, taskTree);
}

function getTaskByIdRecurse(taskId, task) {
    if (task.id == taskId) {
        return task;
    }
    for (const childTask of task.children) {
        const foundTask = getTaskByIdRecurse(taskId, childTask);
        if (foundTask != null) {
            return foundTask;
        }
    }
    return null;
}

function substituteParamsPrompts(content, substituteGlobal) {
    if (!content) {
        return '';
    }

    // Clone the content so we don't modify the original
    let result = content;

    // Always replace objective regardless of other settings
    result = result.replace(/{{objective}}/gi, currentObjective?.description ?? '');

    // Replace global params regardless of injection frequency
    if (substituteGlobal) {
        result = result.replace(/{{task}}/gi, currentTask?.description ?? '');
        result = result.replace(/{{parent}}/gi, currentTask?.parent?.description ?? '');
    }

    // Replace task-specific params
    if (currentTask && currentTask.id) {
        result = result.replace(/{{currentTask}}/g, currentTask.description);

        // Handle completed tasks if needed
        if (result.includes('{{completedTasks}}')) {
            if (recentlyCompletedTasks.length > 0) {
                const completedTasksText = recentlyCompletedTasks
                    .map(task => `[${task.description}]`)
                    .join(', ');
                result = result.replace(/{{completedTasks}}/gi, completedTasksText);
            } else {
                // Replace with a message indicating no completed tasks
                result = result.replace(/{{completedTasks}}/gi, getPromptText('noCompletedTasks'));
            }
        }

        // Handle upcoming tasks if needed
        if (result.includes('{{upcomingTasks}}')) {
            if (upcomingTasks.length > 0) {
                const upcomingTasksText = upcomingTasks
                    .map(task => `[${task.description}]`)
                    .join(', ');
                result = result.replace(/{{upcomingTasks}}/gi, upcomingTasksText);
            } else {
                // Replace with a message indicating no upcoming tasks
                result = result.replace(/{{upcomingTasks}}/gi, getPromptText('noUpcomingTasks'));
            }
        }
    } else {
        // If there's no current task, remove task-related placeholders
        result = result.replace(/{{currentTask}}/g, '');
        result = result.replace(/{{completedTasks}}/g, '');
        result = result.replace(/{{upcomingTasks}}/g, '');
    }

    return result;
}

// Call Quiet Generate to create task list using character context, then convert to tasks. Should not be called much.
// ----- 목표 문장 길이 (짧게 / 중간 / 길게) -----
// ----- 생성 개수 · 장르/분위기 (ko.3.4) -----
const GOAL_COUNTS = {
    short: { min: 3, max: 5, label: '짧게' },
    medium: { min: 6, max: 8, label: '보통' },
    long: { min: 10, max: 15, label: '길게' },
};

function getGoalCount() {
    const saved = extension_settings.objective?.goalCount;
    return Object.hasOwn(GOAL_COUNTS, saved) ? saved : 'medium';
}

// [한국어 표시, 영어 표시]. 저장은 한국어 표시로 해요.
const GENRE_OPTIONS = [
    ['로맨스', 'romance'], ['로맨틱 코미디', 'romantic comedy'], ['판타지', 'fantasy'], ['다크 판타지', 'dark fantasy'],
    ['현대 판타지', 'urban fantasy'], ['무협·선협', 'wuxia / xianxia'], ['미스터리·추리', 'mystery / detective'],
    ['스릴러·서스펜스', 'thriller / suspense'], ['공포·호러', 'horror'], ['SF', 'science fiction'], ['사이버펑크', 'cyberpunk'],
    ['스팀펑크', 'steampunk'], ['포스트 아포칼립스', 'post-apocalyptic'], ['서바이벌', 'survival'], ['일상·힐링', 'slice of life / healing'],
    ['학원물', 'school life'], ['모험·탐험', 'adventure / exploration'], ['액션', 'action'], ['정치·궁정 음모', 'political / court intrigue'],
    ['역사·시대극', 'historical drama'], ['범죄·느와르', 'crime / noir'], ['성장물', 'coming-of-age'], ['휴먼 드라마', 'human drama'],
    ['가족·치유', 'family / healing'], ['코미디', 'comedy'],
];
const MOOD_OPTIONS = [
    ['따뜻한', 'warm'], ['달달한', 'sweet'], ['설레는', 'fluttering'], ['애틋한·절절한', 'yearning / poignant'],
    ['코믹·유쾌한', 'comic / cheerful'], ['아기자기한', 'cozy and cute'], ['잔잔한', 'calm and gentle'], ['서정적인', 'lyrical'],
    ['몽환적인', 'dreamlike'], ['신비로운', 'mysterious'], ['긴장감 있는', 'tense'], ['스릴 넘치는', 'thrilling'],
    ['어두운·음울한', 'dark / gloomy'], ['묵직한', 'weighty'], ['비극적인', 'tragic'], ['쓸쓸한', 'lonely / desolate'],
    ['고독한', 'solitary'], ['거친·잔혹한', 'gritty / brutal'], ['희망찬', 'hopeful'], ['천천히 쌓이는(슬로우번)', 'slow-burn'],
];

function getGenreMood() {
    const saved = extension_settings.objective?.genreMood ?? {};
    return {
        genre: Array.isArray(saved.genre) ? saved.genre : [],
        mood: Array.isArray(saved.mood) ? saved.mood : [],
        custom: typeof saved.custom === 'string' ? saved.custom : '',
    };
}

function cleanCustomGenre(text) {
    return String(text ?? '').replace(/[{}\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function saveGenreMood(value) {
    extension_settings.objective.genreMood = value;
    saveSettingsDebounced();
    updateGenreSummary();
}

// 버튼에 보여 줄 요약 문구
function updateGenreSummary() {
    const { genre, mood, custom } = getGenreMood();
    const all = [...genre, ...mood, ...cleanCustomGenre(custom).split(',').map(x => x.trim()).filter(Boolean)];
    const text = all.length === 0
        ? '장르 · 분위기 선택'
        : `${all.slice(0, 3).join(' · ')}${all.length > 3 ? ` 외 ${all.length - 3}` : ''}`;
    $('#objective-genre-summary').text(text);
    $('#objective-genre-toggle').toggleClass('qb-has-selection', all.length > 0);
}

function renderGenrePanel() {
    const panel = $('#objective-genre-panel');
    if (panel.length === 0) {
        return;
    }
    const { genre, mood, custom } = getGenreMood();
    const chips = (group, options, selected) => options.map(([ko]) => `
        <label class="qb-chip"><input type="checkbox" data-group="${group}" value="${escapeHtmlText(ko)}" ${selected.includes(ko) ? 'checked' : ''}><span>${escapeHtmlText(ko)}</span></label>`).join('');
    panel.html(`
        <div class="qb-genre-group"><div class="qb-genre-title">장르 <small>(여러 개 선택 가능)</small></div><div class="qb-chips">${chips('genre', GENRE_OPTIONS, genre)}</div></div>
        <div class="qb-genre-group"><div class="qb-genre-title">분위기 <small>(여러 개 선택 가능)</small></div><div class="qb-chips">${chips('mood', MOOD_OPTIONS, mood)}</div></div>
        <div class="qb-genre-group">
            <div class="qb-genre-title">직접 입력 <small>(쉼표로 구분)</small></div>
            <input id="objective-genre-custom" class="qb-genre-input" type="text" maxlength="200" placeholder="예: 궁중 로맨스, 복수극, 계약 관계" value="${escapeHtmlText(custom)}">
        </div>
        <div class="qb-actions">
            <button id="objective-genre-clear" class="qb-btn qb-btn-small" type="button"><i class="fa-solid fa-eraser"></i><span>선택 해제</span></button>
            <button id="objective-genre-close" class="qb-btn qb-btn-small" type="button"><span>닫기</span></button>
        </div>`);
    updateGenreSummary();
}

// 목표 생성 · 메인 목표 추천 프롬프트에 붙는 장르/분위기 참고 지시
function genreDirective(useKorean) {
    const { genre, mood, custom } = getGenreMood();
    const pick = (list, options, index) => list.map(ko => (options.find(o => o[0] === ko) ?? [ko, ko])[index]);
    const idx = useKorean ? 0 : 1;
    const genres = pick(genre, GENRE_OPTIONS, idx);
    const moods = pick(mood, MOOD_OPTIONS, idx);
    const extra = cleanCustomGenre(custom);
    if (genres.length === 0 && moods.length === 0 && !extra) {
        return '';
    }
    if (useKorean) {
        const parts = [];
        if (genres.length > 0) parts.push(`장르: ${genres.join(', ')}`);
        if (moods.length > 0) parts.push(`분위기: ${moods.join(', ')}`);
        if (extra) parts.push(`추가 요청: ${extra}`);
        return `\n\n[장르와 분위기] 목표를 만들 때 다음을 참고하세요. ${parts.join(' / ')}. 여러 개를 골랐다면 한 가지에 치우치지 말고 자연스럽게 섞으세요. 단, 이미 정해진 세계관과 캐릭터 설정, 지금까지의 대화와 충돌하면 안 돼요. 장르와 분위기는 사건의 성격과 전개에 반영하고, 목표 문장에 장르 이름이나 분위기 단어를 그대로 쓰지는 마세요.`;
    }
    const parts = [];
    if (genres.length > 0) parts.push(`Genre: ${genres.join(', ')}`);
    if (moods.length > 0) parts.push(`Mood: ${moods.join(', ')}`);
    if (extra) parts.push(`Extra request: ${extra}`);
    return `\n\n[Genre and mood] Take the following into account when creating the goals. ${parts.join(' / ')}. If several are chosen, blend them naturally instead of favoring only one. Never conflict with the established setting, the characters, or the conversation so far. Reflect the genre and mood in the nature and development of events, but do not write the genre name or mood words literally in the goal text.`;
}

const GOAL_LENGTHS = ['short', 'medium', 'long'];

function getGoalLength() {
    const saved = extension_settings.objective?.goalLength;
    return GOAL_LENGTHS.includes(saved) ? saved : 'short';
}

// ----- 3단계 목표 구조 (ko.3.0) -----
// 깊이 0 = 메인 목표(장기, 6개월 이상) / 깊이 1 = 중기 목표(1주~3개월) / 깊이 2 이상 = 단기 목표(하루·시간 단위)
function getObjectiveDepth(task) {
    if (renderDepthMap && task && renderDepthMap.has(task.id)) {
        return renderDepthMap.get(task.id);
    }
    let depth = 0;
    let node = task;
    for (let guard = 0; node && node.parentId !== '' && guard < 50; guard++) {
        node = getTaskById(node.parentId);
        depth++;
    }
    return depth;
}

// 루트부터 task의 바로 위 부모까지의 목록
function getAncestors(task) {
    const list = [];
    let node = task;
    for (let guard = 0; node && node.parentId !== '' && guard < 50; guard++) {
        node = getTaskById(node.parentId);
        if (node) {
            list.unshift(node);
        }
    }
    return list;
}

// 한 단계 위의 목표들을 한 줄로 알려 주는 문장. (장기 메인 목표 · 중기 목표)
function buildGoalContext(task, useKorean) {
    const chain = getAncestors(task).filter(node => koKey(node.description));
    if (chain.length === 0) {
        return '';
    }
    const parts = chain.map(node => {
        const depth = getObjectiveDepth(node);
        const label = useKorean
            ? (depth === 0 ? '장기 메인 목표' : depth === 1 ? '현재 중기 목표' : '상위 목표')
            : (depth === 0 ? 'Long-term main goal' : depth === 1 ? 'Current mid-term goal' : 'Parent goal');
        return `${label}: [${koKey(node.description)}]`;
    });
    return parts.join(useKorean ? ' / ' : ' / ');
}

// ----- 갈래 접기/펴기 (ko.3.2) -----
function getAllDescendants(node, result = []) {
    // 결과 배열을 하나만 만들어 이어 붙여요. (spread로 배열을 계속 새로 만들지 않아요)
    for (const child of node?.children ?? []) {
        result.push(child);
        getAllDescendants(child, result);
    }
    return result;
}

// ----- 보드를 그리는 동안만 쓰는 임시 캐시 (퀘스트 보드 열기 최적화) -----
// 목표 하나를 그릴 때마다 트리 전체를 다시 훑지 않도록, 한 번 계산한 값을 그리는 동안만 재사용해요.
let renderDepthMap = null;       // 목표 id -> 깊이
let renderDefaultExpanded = null; // 직접 접고 펴기 전의 기본 펼침 id 집합
let koRenderSuspended = false;   // 목록을 그리는 중에는 번역 칸을 한 번만 갱신해요

function beginRenderCache() {
    renderDepthMap = new Map();
    const walk = (node, depth) => {
        renderDepthMap.set(node.id, depth);
        for (const child of node.children) {
            walk(child, depth + 1);
        }
    };
    if (taskTree) {
        walk(taskTree, 0);
    }
    renderDefaultExpanded = null;
}

function endRenderCache() {
    renderDepthMap = null;
    renderDefaultExpanded = null;
}

// 아직 직접 펴고 접은 적이 없을 때: 진행 중인 목표가 들어 있는 갈래만 펼쳐 둬요.
function getDefaultExpandedIds() {
    const ids = new Set();
    const leaf = getNextIncompleteTaskRecurse(taskTree);
    if (leaf) {
        for (const node of getAncestors(leaf)) {
            if (node.parentId !== '') {
                ids.add(node.id);
            }
        }
    }
    return ids;
}

function isTaskExpanded(task) {
    if (expandedTaskIds !== null) {
        return expandedTaskIds.has(task.id);
    }
    // 목록을 그리는 중에는 기본 펼침 목록을 한 번만 계산해서 재사용해요.
    if (renderDefaultExpanded) {
        return renderDefaultExpanded.has(task.id);
    }
    if (renderDepthMap) {
        renderDefaultExpanded = getDefaultExpandedIds();
        return renderDefaultExpanded.has(task.id);
    }
    return getDefaultExpandedIds().has(task.id);
}

function setTaskExpanded(task, expanded) {
    if (expandedTaskIds === null) {
        expandedTaskIds = getDefaultExpandedIds();
    }
    if (expanded) {
        expandedTaskIds.add(task.id);
    } else {
        expandedTaskIds.delete(task.id);
    }
}

// 단기 목표를 중기 목표의 체크리스트로 알려 주는 문장. (현재 목표가 단기 목표일 때만)
function buildChecklistContext(task, useKorean) {
    if (!task || getObjectiveDepth(task) < 2) {
        return '';
    }
    const parent = getTaskById(task.parentId);
    if (!parent || !parent.children || parent.children.length < 2) {
        return '';
    }
    const items = parent.children.filter(node => koKey(node.description));
    if (items.length < 2) {
        return '';
    }
    const status = node => {
        if (node.completed) {
            return useKorean ? '완료' : 'done';
        }
        return node.id === task.id ? (useKorean ? '진행 중' : 'in progress') : (useKorean ? '대기' : 'pending');
    };
    const lines = items.map((node, index) => `${index + 1}. [${status(node)}] ${koKey(node.description)}`).join('\n');
    return useKorean
        ? `[단기 목표 체크리스트] 아래 단기 목표들은 현재 중기 목표를 이루기 위한 체크리스트입니다. 위에서부터 순서대로 하나씩 진행하세요. 항목을 건너뛰거나, 여러 항목을 한 장면에 몰아서 끝내거나, 중기 목표 자체를 먼저 달성하지 마세요. 지금은 [진행 중] 항목에 집중하고, 그 결과가 이야기 속에서 실제로 일어나면 다음 항목으로 넘어갑니다. [완료] 항목은 이미 끝난 일이니 반복하지 마세요.\n${lines}`
        : `[Short-term checklist] The tasks below are a checklist for achieving the current mid-term goal. Work through them one at a time, in order. Do not skip an item, cram several items into one scene, or achieve the mid-term goal itself ahead of the list. Focus on the one marked in progress, and move to the next only after its outcome has actually happened in the story. Do not repeat items marked done.\n${lines}`;
}

// kind: 'main'(메인 목표) | 'task'(세부 목표). node: 세부 목표를 만들 상위 목표(현재 보고 있는 목표)
// 프롬프트 뒤에 붙이는 규모 · 문체 · 길이 지시문. 길이는 문장 하나에 쓰는 단어 수로 제한해요.
function goalLengthDirective(kind, useKorean, node = null) {
    return goalLengthDirectiveCore(kind, useKorean, node) + genreDirective(useKorean);
}

function goalLengthDirectiveCore(kind, useKorean, node = null) {
    const level = getGoalLength();
    const countRange = GOAL_COUNTS[getGoalCount()];
    const countKo = `${countRange.min}~${countRange.max}개를 만드세요. (이 개수를 지키세요)`;
    const countEn = `exactly ${countRange.min} to ${countRange.max}`;
    const isMain = kind === 'main';
    const noun = isMain ? 'objective' : 'task';
    // 세부 목표를 만들 때: 메인 목표 바로 아래면 중기 목표, 그 아래부터는 단기 목표
    const depth = isMain ? -1 : (node ? getObjectiveDepth(node) : 1);
    const isMid = depth === 0;
    const context = (!isMain && depth >= 1 && node) ? buildGoalContext(node, useKorean) : '';
    if (useKorean) {
        const nounKo = isMain ? '목표' : '세부 목표';
        const style = isMain
            ? `메인 목표는 이야기 속 시간으로 최소 6개월 이상 걸리는 굵직한 장기 목표(큰 사건)로 쓰세요. 추상적이거나 시적인 표현 대신 포괄적이면서도 현실적이고 구체적으로, 이야기 속에서 실제로 이룰 수 있는 대상, 장소, 결과가 드러나야 해요. (좋은 예: \"대상 행렬을 습격한 범인을 찾아 항구 도시의 안전을 되찾는다\", 나쁜 예: \"진실을 향해 나아간다\")`
            : isMid
                ? `이 목록의 세부 목표는 위 메인 목표에 포함되는 중기 목표입니다. 이야기 속 시간으로 대략 일주일에서 3개월 안에 끝낼 수 있는, 적당히 큰 사건이어야 해요. 시간 순서대로 이어지며 마지막 항목이 메인 목표를 달성하게 해야 하고, 메인 목표 자체를 항목으로 반복하지 마세요. 구체적이고 행동 위주의 현실적인 결과가 있어야 하며, \"이해한다\", \"고민한다\", \"관계를 깊게 한다\" 같은 모호한 표현은 쓰지 마세요. ${countKo} (좋은 예: \"항구 길드의 장부를 확보해 밀수 조직의 자금줄을 밝혀낸다\", 나쁜 예: \"길드와의 관계를 탐색한다\")`
                : `이 목록의 세부 목표는 위 중기 목표에 포함되는 초단기 목표입니다. 이야기 속 시간으로 하루 안, 또는 몇 시간 안에 끝나는 한두 장면 분량의 행동이어야 해요. 시간 순서대로 이어지며 마지막 항목이 상위 목표를 달성하게 해야 하고, 상위 목표 자체를 항목으로 반복하지 마세요. 누가 무엇을 어디서 하는지 눈에 보이는 행동으로 시작하고, 끝났는지 판단할 수 있는 결과가 있어야 해요. \"이해한다\", \"고민한다\", \"분위기를 만든다\" 같은 모호한 표현은 쓰지 마세요. ${countKo} (좋은 예: \"창고 열쇠를 가진 상인을 찾아가 장부를 보여 달라고 요청한다\", 나쁜 예: \"상인과의 관계를 탐색한다\")`;
        const rule = {
            short: isMain
                ? `간결하게 쓰되 두 문장까지 허용돼요. 문장 하나는 공백 포함 35자 이내로 쓰세요.`
                : `간결한 한 문장으로 쓰고, 공백 포함 40자 이내로 쓰세요.`,
            medium: `간결한 문장 세 개 내외로 쓰세요. 문장 하나는 공백 포함 35자 이내로 쓰고, 문장마다 한 가지 내용만 담으세요.`,
            long: `구체적으로 문장 다섯 개 내외로 쓰세요. 문장 하나는 공백 포함 45자 이내로 쓰고, 문장마다 한 가지 내용만 담으세요. (누가, 무엇을, 어디서, 왜, 걸린 것이 무엇인지 등)`,
        }[level];
        return `${context ? `\n\n[상위 목표] ${context}` : ''}\n\n[규모와 문체] ${style}\n[문장 길이] ${rule} 부연 설명과 길게 수식하는 절은 빼세요. 줄표(—), 세미콜론, 괄호는 쓰지 마세요. 줄바꿈 없이 ${nounKo} 하나를 반드시 한 줄에 쓰세요.${isMain ? '' : ' 앞서 \"마지막 세부 목표로 목표 자체를 포함하라\"는 지시가 있어도 따르지 말고, 이 규모와 문체 지시를 우선하세요.'}`;
    }
    const style = isMain
        ? `Make the objective a major long-term goal (a big event) that takes at least six months of story time. Make it comprehensive yet realistic and concrete, never abstract or poetic. It must name a real target, place, or outcome that can actually be achieved in the story. (Good: "Find who ambushed the caravan and restore safety to the harbor city." Bad: "Journey toward the truth.")`
        : isMid
            ? `The tasks in this list are MID-TERM goals contained within the objective above. Each must be a reasonably big event that can be finished in roughly one week to three months of story time. Order them chronologically so that the last one achieves the objective, and do not repeat the objective itself as a task. Each needs a concrete, action-oriented, realistic outcome. Avoid vague verbs such as understand, ponder, explore, or deepen the bond. Write ${countEn} tasks. (Good: "Obtain the harbor guild's ledger and expose the smugglers' funding." Bad: "Explore the relationship with the guild.")`
            : `The tasks in this list are VERY SHORT-TERM goals contained within the goal above. Each must be an action that can be finished within a single day, or even within a few hours of story time (one or two scenes). Order them chronologically so that the last one achieves the parent goal, and do not repeat the parent goal itself as a task. Start with a visible action, make clear who does what and where, and give an outcome you could check was done. Avoid vague verbs such as understand, ponder, explore feelings, or set the mood. Write ${countEn} tasks. (Good: "Visit the merchant who holds the warehouse key and ask to see his ledger." Bad: "Explore the relationship with the merchant.")`;
    const rule = {
        short: isMain
            ? `Be concise: up to two sentences are allowed, and each sentence must be at most 14 words.`
            : `Write ONE concise sentence of at most 16 words.`,
        medium: `Write about three concise sentences. Each sentence must be at most 14 words and carry only one idea.`,
        long: `Write about five sentences with concrete detail (for example who, what, where, why, and what is at stake). Each sentence must be at most 18 words and carry only one idea.`,
    }[level];
    return `${context ? `\n\n[Parent goals] ${context}` : ''}\n\n[Scale and style] ${style}\n[Length] ${rule} Leave out side explanations and long subordinate clauses. Do not use em dashes (—), semicolons, or parentheses. Keep each ${noun} entirely on a single line, with no line breaks inside it.${isMain ? '' : ' If an earlier instruction says to include the objective itself as the final task, ignore it and follow this scale and style instead.'}`;
}

async function generateTasks(target = currentObjective) {
    const prompt = substituteParamsPrompts((objectivePrompts.createTask ?? '').replace(/{{objective}}/gi, () => target?.description ?? ''), false)
        + goalLengthDirective('task', /[가-힣]/.test(objectivePrompts?.createTask ?? ''), target);
    console.log('Generating tasks for objective with prompt');
    toastr.info('시나리오에 맞는 목표를 생성하고 있어요', '잠시만 기다려 주세요...');
    const taskResponse = await objectiveGenerate(prompt, { task: 'generate' });
    if (!taskResponse) {
        toastr.error('목표를 받아오지 못했어요. 기존 목표는 그대로 두었어요');
        return;
    }

    // Clear all existing objective tasks when generating (이전 목록은 휴지통에 보관해요)
    trashChildren(target, '다시 생성');
    target.children = [];
    const numberedListPattern = /^\d+\./;

    // Track the first task we add
    let firstTask = null;

    // Create tasks from generated task list
    for (const task of taskResponse.split('\n').map(x => x.trim())) {
        if (task.match(numberedListPattern) != null) {
            const newTask = target.addTask(task.replace(numberedListPattern, '').trim());
            if (!firstTask) {
                firstTask = newTask;
            }
        }
    }
    if (target !== currentObjective) {
        setTaskExpanded(target, true);
    }
    updateUiTaskList();

    // Find and highlight the first task
    if (firstTask && target === currentObjective) {
        setCurrentTask(firstTask.id);
    } else {
        setCurrentTask();
    }

    console.info(`Response for Objective: '${target.description}' was \n'${taskResponse}', \nwhich created tasks \n${JSON.stringify(target.children.map(v => { return v.toSaveState(); }), null, 2)} `);
    toastr.success(`목표 ${target.children.length}개를 생성했어요`, '완료!');
}

// Generate additional tasks without clearing existing ones
// ----- 추가 생성 시 기존 목표 제외 (ko.3.6) -----
function normalizeGoalText(text) {
    return String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// 글자 두 개씩 묶어 비교하는 유사도(0~1). 한국어와 영어 모두에 쓸 수 있어요.
function goalSimilarity(a, b) {
    const x = a.replace(/\s/g, '');
    const y = b.replace(/\s/g, '');
    if (x.length < 2 || y.length < 2) {
        return x === y ? 1 : 0;
    }
    const counts = new Map();
    for (let i = 0; i < x.length - 1; i++) {
        const pair = x.slice(i, i + 2);
        counts.set(pair, (counts.get(pair) ?? 0) + 1);
    }
    let overlap = 0;
    for (let i = 0; i < y.length - 1; i++) {
        const pair = y.slice(i, i + 2);
        const left = counts.get(pair) ?? 0;
        if (left > 0) {
            counts.set(pair, left - 1);
            overlap++;
        }
    }
    return (2 * overlap) / ((x.length - 1) + (y.length - 1));
}

// 기존 목표와 같거나 거의 같은 문장이면 true. (다른 내용인데 단어만 겹치는 경우는 남겨 두도록 기준을 높게 잡았어요)
function isDuplicateGoal(text, existingTexts) {
    const normalized = normalizeGoalText(text);
    if (!normalized) {
        return true;
    }
    return existingTexts.some(existing => {
        const other = normalizeGoalText(existing);
        return other === normalized || goalSimilarity(normalized, other) >= 0.9;
    });
}

function exclusionDirective(useKorean) {
    return useKorean
        ? '\n\n[중복 금지] 위의 기존 목록에 있는 항목은 하나도 다시 쓰지 마세요. 표현만 바꾸거나, 쪼개거나, 요약한 것도 안 돼요. 새 항목은 모두 기존 항목과 뚜렷이 다른 새 사건이어야 해요.'
        : '\n\n[No duplicates] Do not write any item from the existing list above again, not even reworded, split, or summarized. Every new item must be a clearly different new event.';
}

async function generateAdditionalTasks(target = currentObjective) {
    // If there are no existing tasks, just use the regular generate function
    if (!target || target.children.length === 0) {
        return generateTasks(target);
    }

    // Create a list of existing tasks for the prompt
    let existingTasksText = target.children.map((task, index) =>
        `${index + 1}. ${task.description}`).join('\n');

    // Use the additionalTasks prompt with the existing tasks inserted
    let additionalPrompt = objectivePrompts.additionalTasks || defaultPrompts.additionalTasks;
    const promptUsesKorean = /[가-힣]/.test(additionalPrompt);
    if (!/{{existingTasks}}/i.test(additionalPrompt)) {
        // 저장해 둔 프롬프트에 기존 목록 자리({{existingTasks}})가 없어도 기존 목표를 꼭 알려 줘요
        additionalPrompt += promptUsesKorean
            ? '\n\n이미 만들어진 세부 목표:\n{{existingTasks}}'
            : '\n\nTasks that have already been created:\n{{existingTasks}}';
    }
    additionalPrompt = additionalPrompt.replace(/{{existingTasks}}/gi, () => existingTasksText);

    // Make sure objective is replaced before calling substituteParamsPrompts
    additionalPrompt = additionalPrompt.replace(/{{objective}}/gi, target?.description ?? '');

    additionalPrompt = substituteParamsPrompts(additionalPrompt, false)
        + exclusionDirective(promptUsesKorean)
        + goalLengthDirective('task', promptUsesKorean, target);

    console.log('Generating additional tasks for objective');
    toastr.info('추가 목표를 생성하고 있어요', '잠시만 기다려 주세요...');

    const taskResponse = await objectiveGenerate(additionalPrompt, { task: 'generate' });
    if (!taskResponse) {
        toastr.error('추가 목표를 받아오지 못했어요');
        return;
    }
    const initialTaskCount = target.children.length;
    const numberedListPattern = /^\d+\./;

    // Track the first new task we add
    let firstNewTask = null;

    // Add new tasks to the existing list (기존 목표와 겹치는 것은 코드에서도 걸러내요)
    const knownTexts = target.children.map(child => child.description);
    let skippedDuplicates = 0;
    for (const task of taskResponse.split('\n').map(x => x.trim())) {
        if (task.match(numberedListPattern) != null) {
            const description = task.replace(numberedListPattern, '').trim();
            if (isDuplicateGoal(description, knownTexts)) {
                skippedDuplicates++;
                continue;
            }
            knownTexts.push(description);
            const newTask = target.addTask(description);
            if (!firstNewTask) {
                firstNewTask = newTask;
            }
        }
    }

    const newTaskCount = target.children.length - initialTaskCount;
    if (target !== currentObjective) {
        setTaskExpanded(target, true);
    }
    updateUiTaskList();

    // If new tasks were added, highlight the first new task
    if (target === currentObjective && newTaskCount > 0 && firstNewTask) {
        setCurrentTask(firstNewTask.id);
    } else {
        // Otherwise find the first incomplete task
        const nextTask = getNextIncompleteTaskRecurse(taskTree);
        if (nextTask) {
            setCurrentTask(nextTask.id);
        } else {
            setCurrentTask();
        }
    }

    console.info(`Generated ${newTaskCount} additional tasks for objective: '${target.description}'`);
    if (newTaskCount === 0) {
        toastr.info(skippedDuplicates > 0 ? `기존 목표와 겹치는 ${skippedDuplicates}개만 나와서 추가하지 않았어요. 다시 눌러 보세요` : '추가할 목표를 받아오지 못했어요', '추가 목표');
    } else {
        toastr.success(`추가 목표 ${newTaskCount}개를 만들었어요${skippedDuplicates > 0 ? ` (중복 ${skippedDuplicates}개 제외)` : ''}`, '완료!');
    }
}

async function markTaskCompleted() {
    // Make sure there's a current task
    if (jQuery.isEmptyObject(currentTask)) {
        console.warn('No current task to mark as completed');
        toastr.warning('완료 처리할 현재 목표가 없어요');
        return;
    }

    console.info(`User determined task '${currentTask.description}' is completed.`);

    // Store the current task ID before completing it
    const taskId = currentTask.id;

    // Only add to recently completed tasks if it wasn't already completed
    if (!currentTask.completed) {
        currentTask.completeTask();

        // After completing the task, find the next task and highlight it
        const nextTask = getNextIncompleteTaskRecurse(taskTree);
        if (nextTask) {
            setCurrentTask(nextTask.id);
        } else {
            // If no next task, keep the completed task highlighted
            setCurrentTask(taskId);
        }
    } else {
        toastr.info('이미 완료 처리된 목표예요');
    }
}

// 완료 판정을 덜 엄격하게 만드는 지시문. 저장된 프롬프트와 관계없이 판정 때마다 뒤에 붙여요.
const CHECK_LENIENT_DIRECTIVE = '\n\n[Judging guideline] Be lenient. Answer true if the key outcome of the task has clearly happened or has been substantially achieved in the recent messages, even if minor details, the exact wording, or some parts of the task are not fully covered. Answer false only if the task has clearly not happened yet or has barely begun. Your response must be exactly one word: true or false.';

// 완료 확인에 함께 넣을 예정 목표들. 예정 목표 포함 설정과 같은 목록(같은 개수)을 순서대로 써요.
// 지속 기간(최소 메시지 수)이 아직 안 찬 목표를 만나면 거기서 멈춰요. (아직 진행 전이라 완료할 수 없어요)
function getUpcomingTasksForCheck() {
    if (!$('#objective-show-upcoming').prop('checked') || !isCheckUpcomingOn()) {
        return [];
    }
    updateUpcomingTasks();
    const result = [];
    for (const item of upcomingTasks) {
        let task = null;
        try {
            task = getTaskById(item.id);
        } catch {
            task = null;
        }
        if (!task || task.completed || task.children.length > 0) {
            continue;
        }
        if (task.duration > 0 && task.elapsedMessages < task.duration) {
            break;
        }
        result.push(task);
    }
    return result;
}

function buildCheckPrompt(extraTasks = []) {
    // {{task}}를 반드시 현재 목표 내용으로 채워요. (토큰 절약 모드와 별도 API 호출에는 주입된 현재 목표가 포함되지 않아서,
    // 채워지지 않으면 AI는 무엇이 완료됐는지 판단할 수 없어요)
    const description = currentTask?.description ?? '';
    let prompt = substituteParamsPrompts(objectivePrompts.checkTaskCompleted, true);
    if (description && !prompt.includes(description)) {
        prompt += `\n\nTask to judge: [${description}]`;
    }
    if (extraTasks.length === 0) {
        return prompt + CHECK_LENIENT_DIRECTIVE;
    }
    const lenient = CHECK_LENIENT_DIRECTIVE.replace(/ Your response must be exactly one word: true or false\.$/, '');
    const all = [currentTask, ...extraTasks];
    const list = all.map((task, index) => `${index + 1}. [${task.description}]`).join('\n');
    const example = all.map((_, index) => `${index + 1}: ${index === 0 ? 'true' : 'false'}`).join('\n');
    return prompt + lenient
        + `\n\n[Multiple tasks] Judge each of the following tasks separately, in order. Task 1 is the task above. The others are upcoming tasks that come after it. Apply the same standard to every task.\n${list}`
        + `\nFor this check, IGNORE any earlier instruction to answer with only one word. Reply with exactly ${all.length} lines, one per task, in this format and nothing else (example):\n${example}`
        + `\nAn upcoming task is true only if its own key outcome has clearly happened in the recent messages, not merely because an earlier task happened.`;
}

// 번호가 붙은 줄("1: true")을 읽어요. 한 단어(true/false)만 왔다면 현재 목표의 답으로 봐요. 못 읽으면 null.
function parseMultiCheckAnswer(text, count) {
    const cleaned = String(text ?? '').toLowerCase().replace(/<think>[\s\S]*?<\/think>/g, '');
    const flags = new Array(count).fill(false);
    let found = false;
    for (const match of cleaned.matchAll(/(?:^|\n)[\s*_#>-]*(?:task\s*)?(\d+)\s*[:.)\-]?\s*[*_\s]*(true|false)\b/g)) {
        const index = Number(match[1]) - 1;
        if (index >= 0 && index < count) {
            flags[index] = match[2] === 'true';
            found = true;
        }
    }
    if (found) {
        return flags;
    }
    const single = parseCheckAnswer(cleaned);
    if (single !== null && /^[\W_]*(true|false)[\W_]*$/.test(cleaned.trim())) {
        flags[0] = single;
        return flags;
    }
    return null;
}

// 응답에서 true / false를 읽어요. 생각 과정이 앞에 붙어도 마지막 판정을 써요. 못 읽으면 null.
function parseCheckAnswer(text) {
    const cleaned = String(text ?? '').toLowerCase().replace(/<think>[\s\S]*?<\/think>/g, '');
    const matches = cleaned.match(/\b(true|false)\b/g);
    if (!matches) {
        return null;
    }
    return matches[matches.length - 1] === 'true';
}

// Call Quiet Generate to check if a task is completed
async function checkTaskCompleted() {
    // Make sure there are tasks
    if (jQuery.isEmptyObject(currentTask)) {
        console.warn('No current task to check');
        return String(false);
    }

    // Show toast immediately at the start of the function
    const toast = toastr.info('목표 달성 여부를 확인하고 있어요...', '목표 확인');

    try {
        // Wait for group to finish generating
        if (selected_group) {
            await waitUntilCondition(() => is_group_generating === false, 10000, 100);
        }
        // Another extension might be doing something with the chat, so wait for it to finish
        await waitUntilCondition(() => is_send_press === false, 30000, 100);
    } catch {
        console.debug('Failed to wait for group to finish generating');
        // Clear the toast if we're failing early
        toastr.clear(toast);
        return String(false);
    }

    // Store the current task ID before checking
    const taskId = currentTask.id;

    // Check if the task has a duration set and if enough messages have passed
    if (currentTask.duration > 0) {
        // If not enough messages have passed, skip the completion check
        if (currentTask.elapsedMessages < currentTask.duration) {
            console.debug(`Task ${currentTask.id} has duration ${currentTask.duration}, but only ${currentTask.elapsedMessages} messages have passed`);

            // Prepare the check prompt (but don't send it yet)
            const prompt = buildCheckPrompt();

            // Run a quiet check to see if the task would be completed
            // (토큰 절약 모드에서는 알림만 위한 이 호출을 건너뛰어요)
            const taskResponse = isLeanMode() ? '' : (await objectiveGenerate(prompt, { task: 'check' })).toLowerCase();

            // Clear the initial toast
            toastr.clear(toast);

            // If the task would be completed but duration requirement not met, show a special message
            if (parseCheckAnswer(taskResponse) === true) {
                console.debug(`Task ${currentTask.id} would be completed but duration requirement not met: ${currentTask.elapsedMessages}/${currentTask.duration} messages passed`);
                toastr.warning(`목표는 달성됐지만 지속 기간을 채우지 못했어요: ${currentTask.elapsedMessages}/${currentTask.duration}개 메시지`, '지속 기간 미충족');
            }

            // Reset counter but don't check completion yet
            checkCounter = Number($('#objective-check-frequency').val());

            // Make sure to preserve the highlight
            setCurrentTask(taskId);

            return String(false);
        }

        console.debug(`Task ${currentTask.id} duration requirement met: ${currentTask.elapsedMessages}/${currentTask.duration} messages passed`);
    }

    // At this point either there's no duration requirement or the requirement has been met
    // Generate the prompt and get response
    const extraTasks = getUpcomingTasksForCheck();
    const prompt = buildCheckPrompt(extraTasks);
    const taskResponse = String(await objectiveGenerate(prompt, { task: 'check' }) ?? '');

    // Clear the "checking" toast
    toastr.clear(toast);

    // Reset check counter for next time
    checkCounter = Number($('#objective-check-frequency').val());

    // 예정 목표도 함께 확인했다면: 현재 목표부터 순서대로, 이어서 달성된 목표까지 완료해요
    if (extraTasks.length > 0) {
        const flags = parseMultiCheckAnswer(taskResponse, extraTasks.length + 1);
        if (flags === null) {
            console.warn(`checkTaskCompleted (multi) response could not be read. taskResponse: ${taskResponse}`);
            toastr.warning('AI 응답을 읽지 못해 완료 여부를 알 수 없었어요', '목표 확인');
            setCurrentTask(taskId);
            return String(false);
        }
        if (!flags[0]) {
            if (flags.slice(1).some(Boolean)) {
                toastr.info('예정 목표가 달성된 것 같지만 현재 목표가 아직 미완료라서 완료하지 않았어요', '목표 미완료');
            } else {
                toastr.info(`목표 "${currentTask.description}"은(는) 아직 완료되지 않았어요`, '목표 미완료');
            }
            setCurrentTask(taskId);
            return String(false);
        }
        const doneList = [currentTask, ...extraTasks.filter((_, index) => {
            // 앞에서부터 끊기지 않고 이어서 달성된 목표만 완료해요
            return flags.slice(1, index + 2).every(Boolean);
        })];
        const doneDescriptions = doneList.map(task => task.description);
        for (const task of doneList) {
            task.completeTask();
        }
        toastr.success(doneDescriptions.length === 1
            ? `목표 "${doneDescriptions[0]}" 완료!`
            : `목표 ${doneDescriptions.length}개 완료! ${doneDescriptions.map(text => `"${text}"`).join(', ')}`, '목표 완료');
        return String(true);
    }

    // Check response if task complete
    const answer = parseCheckAnswer(taskResponse);
    if (answer === true) {
        console.info(`Character determined task '${currentTask.description}' is completed.`);
        const doneDescription = currentTask.description;
        currentTask.completeTask();
        toastr.success(`목표 "${doneDescription}" 완료!`, '목표 완료');
        return String(true);
    } else if (answer === null) {
        console.warn(`checkTaskCompleted response did not contain true or false. taskResponse: ${taskResponse}`);
        toastr.warning('AI 응답에서 true/false를 읽지 못해 완료 여부를 알 수 없었어요', '목표 확인');
        setCurrentTask(taskId);
    } else {
        console.debug(`Checked task completion. taskResponse: ${taskResponse}`);
        // Show a toast notification when task is not completed
        toastr.info(`목표 "${currentTask.description}"은(는) 아직 완료되지 않았어요`, '목표 미완료');
        // If task is not completed, make sure to preserve the highlight
        setCurrentTask(taskId);
    }

    return String(false);
}

// 보고 있던 하위 퀘스트를 모두 끝냈다면 한 단계 위 목록으로 올라가요. (중기 퀘스트 -> 메인 퀘스트)
function ascendIfBranchDone() {
    let moved = false;
    while (currentObjective && currentObjective.parentId !== ''
        && currentObjective.children.length > 0 && currentObjective.children.every(task => task.completed)) {
        const parent = getTaskById(currentObjective.parentId);
        if (!parent) {
            break;
        }
        currentObjective = parent;
        moved = true;
    }
    if (moved) {
        updateUiTaskList();
        saveState();
    }
}

function getNextIncompleteTaskRecurse(task) {
    // 위에서부터 순서대로 훑어요. 하위 목표(체크리스트)가 있는 중기 목표는 그 안으로 먼저 들어가서
    // 단기 목표를 차례로 처리하고, 뒤쪽에 있는 하위 목표 없는 목표로 먼저 건너뛰지 않아요.
    if (task.children && task.children.length > 0) {
        for (const childTask of task.children) {
            if (childTask.completed === true) { // 완료한 목표 안으로는 들어가지 않아요
                continue;
            }
            if (!childTask.children || childTask.children.length === 0) {
                return childTask;
            }
            const foundTask = getNextIncompleteTaskRecurse(childTask);
            if (foundTask != null) {
                return foundTask;
            }
        }
    }

    // If this is a leaf task and it's incomplete, return it
    if (task.completed === false
        && task.children.length === 0
        && task.parentId !== '') {
        return task;
    }

    return null;
}

// Increment elapsed messages count for the current task
function incrementTaskElapsedMessages() {
    if (!currentTask || jQuery.isEmptyObject(currentTask) || currentTask.completed) {
        return;
    }

    // Increment the elapsed messages counter for the current task
    currentTask.elapsedMessages += 1;
    console.debug(`Incremented elapsed messages for task ${currentTask.id} to ${currentTask.elapsedMessages}`);

    // Update the duration button color if the task has now met its duration
    if (currentTask.duration > 0 && currentTask.elapsedMessages >= currentTask.duration) {
        currentTask.durationButton.removeClass('qb-dur-pending').addClass('qb-dur-done'); // Change to green when duration is met
    }

    // Save the state to persist the counter
    saveState();
}

// Set a task in extensionPrompt context. Defaults to first incomplete
function setCurrentTask(taskId = null, skipSave = false) {
    const context = getContext();

    // Store the previous current task ID
    const previousTaskId = currentTask && !jQuery.isEmptyObject(currentTask) ? currentTask.id : null;

    // TODO: Should probably null this rather than set empty object
    currentTask = {};

    // Find the task, either next incomplete, or by provided taskId
    if (taskId === null) {
        currentTask = getNextIncompleteTaskRecurse(taskTree) || {};
    } else {
        try {
            currentTask = getTaskById(taskId);
        } catch (e) {
            console.warn(`Failed to set current task with ID ${taskId}: ${e}`);
            currentTask = getNextIncompleteTaskRecurse(taskTree) || {};
        }
        // 아카이브로 보관돼 사라진 퀘스트 ID일 수 있어요. (getTaskById가 null을 돌려줘요)
        if (!currentTask) {
            currentTask = getNextIncompleteTaskRecurse(taskTree) || {};
        }
    }

    // 하위 목표(체크리스트)가 있는 상위 목표가 지정되면, 그 안의 첫 미완료 항목으로 내려가요.
    // (중기 목표 자체가 진행 목표가 되어 단기 목표가 무시되는 일을 막아요)
    if (currentTask && currentTask.children?.length > 0 && !currentTask.completed) {
        const leaf = getNextIncompleteTaskRecurse(currentTask);
        if (leaf) {
            currentTask = leaf;
        }
    }

    // Don't just check for a current task, check if it has data
    const description = currentTask.description || null;
    if (description) {
        // If this is a different task than before, reset the elapsed messages counter
        if (previousTaskId !== currentTask.id) {
            currentTask.elapsedMessages = 0;
            console.debug(`Reset elapsed messages counter for new current task ${currentTask.id}`);
        }

        // Check if we should inject the task based on the injection counter
        // Always inject if:
        // - skipSave is true (usually means we just loaded from settings)
        // - injectionCounter is 0 (it's time to inject based on frequency)
        // - it's a new task (previous task ID is different)
        const shouldInjectTask = skipSave || injectionCounter === 0 || previousTaskId !== currentTask.id;

        if (shouldInjectTask) {
            let extensionPromptText = substituteParamsPrompts(objectivePrompts.currentTask, true);

            // 상위 목표(장기 메인 목표 · 중기 목표)를 함께 알려서 큰 흐름 안에서 움직이게 해요
            const goalContext = buildGoalContext(currentTask, /[가-힣]/.test(objectivePrompts?.currentTask ?? ''));
            if (goalContext) {
                extensionPromptText = `${extensionPromptText}\n${goalContext}`;
            }

            // 현재 목표가 단기 목표라면 같은 중기 목표 안의 단기 목표 전체를 체크리스트로 알려요
            const checklistContext = buildChecklistContext(currentTask, /[가-힣]/.test(objectivePrompts?.currentTask ?? ''));
            if (checklistContext) {
                extensionPromptText = `${extensionPromptText}\n${checklistContext}`;
            }

            // Add recently completed tasks if enabled
            if ($('#objective-show-completed').prop('checked') && recentlyCompletedTasks.length > 0) {
                const completedTasksText = recentlyCompletedTasks
                    .map(task => `[${task.description}]`)
                    .join(', ');

                let completedTasksPrompt = objectivePrompts.completedTasks.replace(/{{completedTasks}}/gi, completedTasksText);
                completedTasksPrompt = substituteParams(completedTasksPrompt);

                extensionPromptText = `${extensionPromptText}\n${completedTasksPrompt}`;
            }

            // Update upcoming tasks based on the current task
            updateUpcomingTasks();

            // Add upcoming tasks if enabled
            if ($('#objective-show-upcoming').prop('checked') && upcomingTasks.length > 0) {
                const upcomingTasksText = upcomingTasks
                    .map(task => `[${task.description}]`)
                    .join(', ');

                let upcomingTasksPrompt = objectivePrompts.upcomingTasks.replace(/{{upcomingTasks}}/gi, upcomingTasksText);
                upcomingTasksPrompt = substituteParams(upcomingTasksPrompt);

                extensionPromptText = `${extensionPromptText}\n${upcomingTasksPrompt}`;
            }

            // Get the prompt role from settings (default to SYSTEM if not set)
            const promptRole = chat_metadata.objective.promptRole || extension_prompt_roles.SYSTEM;

            // Update the extension prompt
            context.setExtensionPrompt(
                MODULE_NAME,
                extensionPromptText,
                extension_prompt_types.IN_CHAT,
                Number($('#objective-chat-depth').val()),
                true, // allowWIScan - should typically be true
                promptRole // Pass the prompt role to determine how the task appears in chat
            );
            console.info(`Current task in context.extensionPrompts.Objective is ${JSON.stringify(context.extensionPrompts.Objective)}`);
        } else {
            // If we're not supposed to inject the task, remove it from the prompt
            context.setExtensionPrompt(MODULE_NAME, '', extension_prompt_types.NONE, 0);
            console.info('Skipping task injection due to frequency setting');
        }

        // Always update UI
        // Remove highlights from all tasks (하이라이트가 켜진 것만 찾아서 꺼요)
        $('.objective-task-highlight').removeClass('objective-task-highlight').closest('.objective-task-item').removeClass('is-current');

        // Highlight only the current task with the new class
        if (currentTask.descriptionSpan) {
            currentTask.descriptionSpan.addClass('objective-task-highlight').closest('.objective-task-item').addClass('is-current');
        }
    } else {
        context.setExtensionPrompt(MODULE_NAME, '', extension_prompt_types.NONE, 0);
        console.info('No current task');
        // 메인 목표를 모두 클리어했다면 기록해 둬요. (다음 에피소드 추천에 쓰여요)
        archiveIfCleared();
    }

    updateQuestBanner();

    if (!skipSave) {
        saveState();
    }
}

function getHighestTaskIdRecurse(task) {
    let nextId = task.id;

    for (const childTask of task.children) {
        const childId = getHighestTaskIdRecurse(childTask);
        if (childId > nextId) {
            nextId = childId;
        }
    }
    return nextId;
}

//###############################//
//#         Task Class          #//
//###############################//
class ObjectiveTask {
    id;
    description;
    completed;
    parentId;
    children;
    completionDate;
    duration; // Task duration (minimum messages before auto-completion)
    elapsedMessages; // Track elapsed messages since the task became current

    taskHtml;
    descriptionSpan;
    completedCheckbox;
    deleteTaskButton;
    addTaskButton;
    branchButton;
    dragHandle;
    durationButton; // UI element for duration settings

    constructor({ id = undefined, description, completed = false, parentId = '', completionDate = null, duration = 0, elapsedMessages = 0 }) {
        this.id = id === undefined ? getHighestTaskIdRecurse(taskTree) + 1 : id;
        this.description = description;
        this.completed = completed;
        this.parentId = parentId;
        this.children = [];
        this.completionDate = completionDate;
        this.duration = duration; // Initialize duration property
        this.elapsedMessages = elapsedMessages; // Initialize elapsed messages counter
    }

    // Accepts optional index. Defaults to adding to end of list.
    addTask(description, index = null) {
        index = index != null ? index : index = this.children.length;
        const newTask = new ObjectiveTask(
            { description: description, parentId: this.id }
        );
        this.children.splice(index, 0, newTask);

        // Update statistics - both chat-specific and global
        if (chat_metadata.objective.statistics) {
            chat_metadata.objective.statistics.tasksCreated++;
        }

        // Update global statistics
        if (extension_settings.objective.globalStatistics) {
            extension_settings.objective.globalStatistics.tasksCreated++;
            saveSettingsDebounced();
        }

        saveState();
        return newTask;
    }

    getIndex() {
        if (this.parentId !== null) {
            const parent = getTaskById(this.parentId);
            const index = parent.children.findIndex(task => task.id === this.id);
            if (index === -1) {
                throw `getIndex failed: Task '${this.description}' not found in parent task '${parent.description}'`;
            }
            return index;
        } else {
            throw `getIndex failed: Task '${this.description}' has no parent`;
        }
    }

    // Used to set parent to complete when all child tasks are completed
    checkParentComplete() {
        let all_completed = true;
        if (this.parentId !== '') {
            const parent = getTaskById(this.parentId);
            for (const child of parent.children) {
                if (!child.completed) {
                    all_completed = false;
                    break;
                }
            }
            if (all_completed) {
                parent.completed = true;
                console.info(`Parent task '${parent.description}' completed after all child tasks complated.`);
                updateUiTaskList();
            } else {
                parent.completed = false;
            }
        }
    }

    // Complete the current task, setting next task to next incomplete task
    completeTask() {
        // If already completed, don't do anything
        if (this.completed) {
            return;
        }

        // Store the current task ID before completing it
        const taskId = this.id;

        this.completed = true;
        this.completionDate = new Date().toISOString();

        // Reset the elapsed messages counter when the task is completed
        this.elapsedMessages = 0;

        console.info(`Task successfully completed: ${JSON.stringify(this.description)}`);

        // Add to completion history
        addToCompletionHistory(this);

        // Add to recently completed tasks
        addToRecentlyCompletedTasks(this);

        // Update statistics
        updateStatistics(true);

        this.checkParentComplete();

        // Find the next task to highlight
        const nextTask = getNextIncompleteTaskRecurse(taskTree);
        if (nextTask) {
            setCurrentTask(nextTask.id);
        } else {
            // If no next task, keep the completed task highlighted
            setCurrentTask(taskId);
        }

        updateUiTaskList();
        ascendIfBranchDone();

        // 메인 퀘스트가 모두 끝났다면 아카이브로 보관해요
        archiveMainQuestIfCleared();
    }

    // Add a single task to the UI and attach event listeners for user edits
    // container: 선택자 문자열 또는 jQuery 객체. 화면 밖에서 만든 요소를 넘기면 한 번에 붙일 수 있어요.
    addUiElement(container = '#objective-tasks') {
        // Use template string, assign ids to elements for later reference
        const template = `
        <div id="objective-task-item-${this.id}" class="objective-task-item ${this.completed ? 'is-done' : ''}">
            <div id="objective-task-label-${this.id}" class="flex1 checkbox_label alignItemsCenter qb-task-row">
                <input id="objective-task-complete-${this.id}" class="qb-task-check" type="checkbox" ${this.completed ? 'checked' : ''}>
                <span id="objective-task-description-${this.id}" class="objective-task" title="눌러서 수정">${escapeHtmlText(this.description)}</span>
            </div>
            <div id="objective-task-ko-${this.id}" class="qb-task-ko" title="눌러서 한국어로 수정" hidden></div>
            <div class="qb-task-tools">
                <div id="objective-task-edit-${this.id}" class="objective-task-button fa-solid fa-pen fa-fw" title="목표 수정 (Enter 저장 · Esc 취소)"></div>
                <div id="objective-task-drag-${this.id}" class="objective-task-button fa-solid fa-grip-vertical fa-fw" title="드래그해서 순서 변경"></div>
                <div id="objective-task-add-${this.id}" class="objective-task-button fa-solid fa-plus fa-fw" title="목표 추가"></div>
                <div id="objective-task-add-branch-${this.id}" class="objective-task-button fa-solid fa-code-fork fa-fw" title="하위 목표 펼치기 / 접기"></div>
                <span id="objective-task-subcount-${this.id}" class="qb-sub-count" ${this.children.length > 0 ? '' : 'hidden'}>${this.children.filter(child => child.completed).length}/${this.children.length}</span>
                <div id="objective-task-duration-${this.id}" class="objective-task-button fa-solid fa-clock fa-fw" title="목표 지속 기간 설정"></div>
                <div id="objective-task-delete-${this.id}" class="objective-task-button fa-solid fa-xmark fa-fw" title="목표 삭제"></div>
            </div>
            <div id="objective-task-sub-${this.id}" class="qb-subtree" ${isTaskExpanded(this) ? '' : 'hidden'}>
                <div id="objective-task-sublist-${this.id}" class="qb-sub-list"></div>
                <div class="qb-sub-actions">
                    ${this.children.length === 0
        ? `<button type="button" class="qb-btn qb-btn-small qb-btn-primary qb-sub-generate" data-task-id="${this.id}"><i class="fa-solid fa-flag"></i><span>${getObjectiveDepth(this) <= 1 ? '단기 목표 생성' : '세부 목표 생성'}</span></button>`
        : `<button type="button" class="qb-btn qb-btn-small qb-sub-more" data-task-id="${this.id}"><i class="fa-solid fa-plus"></i><span>추가 생성</span></button>`}
                    <button type="button" class="qb-btn qb-btn-small qb-sub-add" data-task-id="${this.id}"><i class="fa-solid fa-pen-to-square"></i><span>직접 추가</span></button>
                </div>
            </div>
        </div>
        `;

        // 먼저 화면 밖에서 요소를 만들고, 필요한 부분은 이 요소 안에서만 찾아요. (문서 전체를 매번 뒤지지 않아요)
        const item = $(template.trim());
        const part = (name) => item.find(`#objective-task-${name}-${this.id}`);

        this.completedCheckbox = part('complete');
        this.descriptionSpan = part('description');
        this.addButton = part('add');
        this.deleteButton = part('delete');
        this.taskHtml = part('label');
        this.branchButton = part('add-branch');
        this.dragHandle = part('drag');
        this.durationButton = part('duration');

        // Handle sub-task forking style
        if (this.children.length > 0) {
            this.branchButton.addClass('qb-has-children');
        } else {
            this.branchButton.removeClass('qb-has-children');
        }
        this.branchButton.toggleClass('qb-expanded', isTaskExpanded(this));

        // Style duration button based on duration settings and progress
        if (this.duration > 0) {
            if (this.elapsedMessages >= this.duration) {
                // Green if duration requirement met
                this.durationButton.removeClass('qb-dur-pending').addClass('qb-dur-done');
            } else {
                // Yellow if duration set but not yet met
                this.durationButton.removeClass('qb-dur-done').addClass('qb-dur-pending');
            }
        } else {
            // Default color if no duration set
            this.durationButton.removeClass('qb-dur-done qb-dur-pending');
        }

        // Add event listeners and set properties
        this.completedCheckbox.prop('checked', this.completed);
        this.completedCheckbox.on('click', () => (this.onCompleteClick()));
        this.descriptionSpan.on('click', () => openTaskEditor(this.id));
        part('edit').on('click', () => openTaskEditor(this.id));
        this.deleteButton.on('click', () => (this.onDeleteClick()));
        this.addButton.on('click', () => (this.onAddClick()));
        this.branchButton.on('click', () => (this.onBranchClick()));
        this.durationButton.on('click', () => (this.onDurationClick()));

        // If this is the current task, highlight it
        if (currentTask && currentTask.id === this.id) {
            this.descriptionSpan.addClass('objective-task-highlight');
            item.addClass('is-current');
        }

        // 하위 목표는 같은 방식으로 이 목표 아래 목록에 그려요 (접혀 있어도 미리 그려 두고 숨겨요)
        if (this.children.length > 0) {
            const sublist = item.find(`#objective-task-sublist-${this.id}`);
            for (const child of this.children) {
                child.addUiElement(sublist);
            }
        }

        // 다 만든 요소를 한 번에 붙여요
        $(container).append(item);
    }

    // 갈래 버튼: 다른 화면으로 들어가지 않고, 이 목표 아래 하위 목표 목록을 접었다 펴요.
    onBranchClick() {
        const sub = $(`#objective-task-sub-${this.id}`);
        const open = sub.prop('hidden');
        setTaskExpanded(this, open);
        sub.prop('hidden', !open);
        this.branchButton.toggleClass('qb-expanded', open);
        saveState();
    }

    complete(completed) {
        this.completed = completed;

        // If marking as completed, set completion date if it doesn't exist
        if (completed && !this.completionDate) {
            this.completionDate = new Date().toISOString();
        }

        // Apply to all children recursively
        this.children.forEach(child => child.complete(completed));
    }
    onCompleteClick() {
        const wasCompleted = this.completed;
        this.complete(this.completedCheckbox.prop('checked'));

        // If task was just marked as completed, add to recently completed tasks
        if (!wasCompleted && this.completed) {
            // Set completion date if it doesn't exist
            if (!this.completionDate) {
                this.completionDate = new Date().toISOString();
            }

            // Add to recently completed tasks
            addToRecentlyCompletedTasks(this);

            // Add to completion history
            addToCompletionHistory(this);

            // Update statistics
            updateStatistics(true);

            // Find the next incomplete task to highlight
            const nextTask = getNextIncompleteTaskRecurse(taskTree);
            if (nextTask) {
                setCurrentTask(nextTask.id);
            } else {
                // If no next task, keep the completed task highlighted
                setCurrentTask(this.id);
            }
        }
        // If task was just marked as not completed, remove from recently completed tasks
        else if (wasCompleted && !this.completed) {
            // Remove from recently completed tasks
            recentlyCompletedTasks = recentlyCompletedTasks.filter(task => task.id !== this.id);

            // Update the UI with the new count
            updateCompletedTasksCount();

            // This task is now the first incomplete task, so highlight it
            setCurrentTask(this.id);
        }
        // If the completion state didn't change, just keep the current task highlighted
        else {
            setCurrentTask(this.id);
        }

        this.checkParentComplete();
        updateUiTaskList();
        ascendIfBranchDone();

        // 메인 퀘스트가 모두 끝났다면 아카이브로 보관해요
        archiveMainQuestIfCleared();
    }

    onDeleteClick() {
        const parent = getTaskById(this.parentId);
        const taskIndex = parent.children.findIndex(task => task.id === this.id);

        if (taskIndex === -1) {
            console.error(`Failed to find task index for deletion: ${this.id}`);
            return;
        }

        // Check if this task has children
        if (this.children.length > 0) {
            // Ask for confirmation when deleting a task with children
            const confirmMessage = "이 목표에는 하위 목표가 있어요. 하위 목표도 함께 휴지통으로 가요. 계속할까요?";
            if (!confirm(confirmMessage)) {
                return;
            }
        }

        // 삭제 전에 휴지통에 보관해요. (퀘스트 보드의 휴지통에서 복원할 수 있어요)
        trashTask(this, parent, taskIndex, '삭제');

        // Remove this task from its parent's children array
        parent.children.splice(taskIndex, 1);

        // If this is the current task, find a new current task
        if (currentTask && currentTask.id === this.id) {
            // Look for the next incomplete task
            setCurrentTask();
        }

        // Update the UI
        updateUiTaskList();
        updateUpcomingTasks();

        // Save the updated state
        saveState();
    }

    onAddClick() {
        // 완료한 퀘스트에서 눌렀다면 남은 퀘스트의 맨 끝에 넣어요. (새 목표는 남은 퀘스트 구역에 보여요)
        const parentTask = getTaskById(this.parentId) ?? currentObjective;
        let addAtIndex = this.getIndex() + 1;
        if (this.completed) {
            const lastRemaining = parentTask.children.map(task => task.completed).lastIndexOf(false);
            addAtIndex = lastRemaining + 1;
        }
        const newTask = parentTask.addTask('새 목표', addAtIndex);
        updateUiTaskList();
        saveState();
        // 바로 내용을 적을 수 있게 입력창을 열어요. (한국어로 적어도 영어로 변환돼요)
        openTaskEditor(newTask.id, { text: '' });
    }

    onDurationClick() {
        // Store task reference for use in event handlers
        const task = this;

        // Create the popup HTML
        const popupContent = `
        <div class="objective_duration_modal">
            <h4>목표 지속 기간 설정</h4>
            <div class="objective_block objective_block_control marginBottom10">
                <label for="task-duration-value-${this.id}">자동 완료되기 전 최소 메시지 수:</label>
                <input id="task-duration-value-${this.id}" type="number" min="0" max="50" value="${this.duration}" class="text_pole widthUnset">
                <small>(0 = 지연 없음)</small>
            </div>
            ${this.duration > 0 ? `
            <div class="objective_block marginBottom10" id="task-duration-progress-${this.id}">
                <strong>현재 진행:</strong> ${this.elapsedMessages}/${this.duration}개 메시지
                ${this.elapsedMessages >= this.duration ? '<span class="task-duration-progress-complete"> (완료)</span>' : ''}
            </div>
            ` : ''}
            ${this.duration > 0 ? `
            <div class="objective_block flex-container flexWrap">
                <input id="task-duration-reset-${this.id}" class="menu_button" type="button" value="진행 초기화">
            </div>
            ` : ''}
        </div>
        `;

        // Function to save the duration value
        const saveDuration = function () {
            // Get the duration value from the input
            const duration = parseInt($(`#task-duration-value-${task.id}`).val());

            // Update the task duration
            task.duration = isNaN(duration) ? 0 : duration;

            // Reset the elapsed messages if duration is changed to 0
            if (task.duration === 0) {
                task.elapsedMessages = 0;
            }

            // Update the duration button style
            if (task.duration > 0) {
                if (task.elapsedMessages >= task.duration) {
                    task.durationButton.removeClass('qb-dur-pending').addClass('qb-dur-done'); // Green if duration requirement met
                } else {
                    task.durationButton.removeClass('qb-dur-done').addClass('qb-dur-pending'); // Yellow if duration set but not yet met
                }
            } else {
                task.durationButton.removeClass('qb-dur-done qb-dur-pending'); // Default color if no duration
            }

            // Save the state
            saveState();
        };

        // Show the popup and register the callback for when OK is clicked
        callGenericPopup(popupContent, POPUP_TYPE.TEXT, '목표 지속 기간 설정', {
            allowVerticalScrolling: true,
            okButton: '저장',
            onClose: saveDuration
        });

        // Add event listener for reset button if it exists
        if (this.duration > 0) {
            $(`#task-duration-reset-${this.id}`).on('click', function () {
                // Reset the elapsed messages counter
                task.elapsedMessages = 0;

                // Update the button color
                task.durationButton.removeClass('qb-dur-done').addClass('qb-dur-pending');

                // Update the progress display in the popup
                const progressHtml = `
                <strong>현재 진행:</strong> 0/${task.duration}개 메시지
                `;
                $(`#task-duration-progress-${task.id}`).html(progressHtml);

                // Save the state
                saveState();
            });
        }
    }

    toSaveStateRecurse() {
        const saveState = {
            id: this.id,
            description: this.description,
            completed: this.completed,
            parentId: this.parentId,
            completionDate: this.completionDate,
            duration: this.duration,
            elapsedMessages: this.elapsedMessages,
            children: []
        };

        if (this.children.length > 0) {
            for (const child of this.children) {
                saveState.children.push(child.toSaveStateRecurse());
            }
        }

        return saveState;
    }
}

//###############################//
//#       Custom Prompts        #//
//###############################//

function onEditPromptClick() {
    let popupText = '';
    popupText += `
    <div class="objective_prompt_modal">
        <div class="objective_prompt_block justifyCenter">
            <label for="objective-custom-prompt-select">프롬프트 선택</label>
            <select id="objective-custom-prompt-select" class="text_pole"><select>
        </div>
        <div class="objective_prompt_block justifyCenter">
            <input id="objective-custom-prompt-new" class="menu_button" type="submit" value="새 프롬프트" />
            <input id="objective-custom-prompt-save" class="menu_button" type="submit" value="프롬프트 업데이트" />
            <input id="objective-custom-prompt-delete" class="menu_button" type="submit" value="프롬프트 삭제" />
        </div>
        <div class="objective_prompt_block justifyCenter">
            <input id="objective-custom-prompt-export" class="menu_button" type="submit" value="선택한 프롬프트 내보내기" />
            <input id="objective-custom-prompt-import" class="menu_button" type="submit" value="프롬프트 가져오기" />
        </div>
        <hr class="m-t-1 m-b-1">
        <small>이 세션에서 SuperObjective가 쓰는 프롬프트를 수정합니다. {{objective}}, {{task}}와 그 밖의 표준 템플릿 변수를 쓸 수 있어요. 변경 내용을 유지하려면 "새 프롬프트"나 "프롬프트 업데이트"로 저장하세요. default와 default-ko는 기본 제공이라 덮어쓸 수 없어요. ※ 달성 확인 프롬프트는 반드시 영어 true / false로 답하게 해야 해요.</small>
        <hr class="m-t-1 m-b-1">
        <div>
            <label for="objective-prompt-generate">목표 생성 프롬프트</label>
            <textarea id="objective-prompt-generate" type="text" class="text_pole textarea_compact" rows="6"></textarea>
            <label for="objective-prompt-additional">추가 목표 생성 프롬프트</label>
            <textarea id="objective-prompt-additional" type="text" class="text_pole textarea_compact" rows="6"></textarea>
            <label for="objective-prompt-check">달성 확인 프롬프트</label>
            <textarea id="objective-prompt-check" type="text" class="text_pole textarea_compact" rows="6"></textarea>
            <label for="objective-prompt-extension-prompt">주입 프롬프트</label>
            <textarea id="objective-prompt-extension-prompt" type="text" class="text_pole textarea_compact" rows="6"></textarea>
            <label for="objective-prompt-completed-tasks">완료 목표 프롬프트</label>
            <textarea id="objective-prompt-completed-tasks" type="text" class="text_pole textarea_compact" rows="6"></textarea>
            <label for="objective-prompt-upcoming-tasks">예정 목표 프롬프트</label>
            <textarea id="objective-prompt-upcoming-tasks" type="text" class="text_pole textarea_compact" rows="6"></textarea>
        </div>
    </div>`;
    callGenericPopup(popupText, POPUP_TYPE.TEXT, '', { allowVerticalScrolling: true, wide: true });
    populateCustomPrompts(selectedCustomPrompt);

    // Set current values
    $('#objective-prompt-generate').val(objectivePrompts.createTask);
    $('#objective-prompt-additional').val(objectivePrompts.additionalTasks || defaultPrompts.additionalTasks);
    $('#objective-prompt-check').val(objectivePrompts.checkTaskCompleted);
    $('#objective-prompt-extension-prompt').val(objectivePrompts.currentTask);
    $('#objective-prompt-completed-tasks').val(objectivePrompts.completedTasks || defaultPrompts.completedTasks);
    $('#objective-prompt-upcoming-tasks').val(objectivePrompts.upcomingTasks || defaultPrompts.upcomingTasks);

    // Handle value updates
    $('#objective-prompt-generate').on('input', () => {
        objectivePrompts.createTask = String($('#objective-prompt-generate').val());
        saveState();
        setCurrentTask();
    });
    $('#objective-prompt-additional').on('input', () => {
        objectivePrompts.additionalTasks = String($('#objective-prompt-additional').val());
        saveState();
        setCurrentTask();
    });
    $('#objective-prompt-check').on('input', () => {
        objectivePrompts.checkTaskCompleted = String($('#objective-prompt-check').val());
        saveState();
        setCurrentTask();
    });
    $('#objective-prompt-extension-prompt').on('input', () => {
        objectivePrompts.currentTask = String($('#objective-prompt-extension-prompt').val());
        saveState();
        setCurrentTask();
    });
    $('#objective-prompt-completed-tasks').on('input', () => {
        objectivePrompts.completedTasks = String($('#objective-prompt-completed-tasks').val());
        saveState();
        setCurrentTask();
    });
    $('#objective-prompt-upcoming-tasks').on('input', () => {
        objectivePrompts.upcomingTasks = String($('#objective-prompt-upcoming-tasks').val());
        saveState();
        setCurrentTask();
    });

    // Handle new
    $('#objective-custom-prompt-new').on('click', () => {
        newCustomPrompt();
    });

    // Handle save
    $('#objective-custom-prompt-save').on('click', () => {
        saveCustomPrompt();
    });

    // Handle delete
    $('#objective-custom-prompt-delete').on('click', () => {
        deleteCustomPrompt();
    });

    // Handle export
    $('#objective-custom-prompt-export').on('click', () => {
        exportCustomPrompts();
    });

    // Handle import
    $('#objective-custom-prompt-import').on('click', () => {
        importCustomPrompts();
    });

    // Handle load
    $('#objective-custom-prompt-select').on('change', loadCustomPrompt);
}

async function newCustomPrompt() {
    const customPromptName = await Popup.show.input('프롬프트 이름', null);

    if (!customPromptName) {
        toastr.warning('저장할 프롬프트 이름을 입력해 주세요.');
        return;
    }
    if (isBuiltinPrompt(customPromptName)) {
        toastr.error('기본 제공 프롬프트는 덮어쓸 수 없어요. "새 프롬프트"로 복사해서 저장하세요.');
        return;
    }

    // Make sure we have all prompt types, including additionalTasks
    if (!objectivePrompts.additionalTasks) {
        objectivePrompts.additionalTasks = defaultPrompts.additionalTasks;
    }

    // Make sure we have the completed tasks prompt
    if (!objectivePrompts.completedTasks) {
        objectivePrompts.completedTasks = defaultPrompts.completedTasks;
    }

    // Make sure we have the upcoming tasks prompt
    if (!objectivePrompts.upcomingTasks) {
        objectivePrompts.upcomingTasks = defaultPrompts.upcomingTasks;
    }

    extension_settings.objective.customPrompts[customPromptName] = {};
    Object.assign(extension_settings.objective.customPrompts[customPromptName], objectivePrompts);
    saveSettingsDebounced();
    populateCustomPrompts(customPromptName);
    selectedCustomPrompt = customPromptName;
    syncPromptLanguageSelect();
    saveState();
}

function saveCustomPrompt() {
    const customPromptName = String($('#objective-custom-prompt-select').find(':selected').val());
    if (isBuiltinPrompt(customPromptName)) {
        toastr.error('기본 제공 프롬프트는 덮어쓸 수 없어요. "새 프롬프트"로 복사해서 저장하세요.');
        return;
    }
    Object.assign(extension_settings.objective.customPrompts[customPromptName], objectivePrompts);
    saveSettingsDebounced();
    populateCustomPrompts(customPromptName);
    toastr.success('프롬프트를 저장했어요: ' + customPromptName);
}

async function deleteCustomPrompt() {
    const customPromptName = String($('#objective-custom-prompt-select').find(':selected').val());

    if (isBuiltinPrompt(customPromptName)) {
        toastr.error('기본 제공 프롬프트는 삭제할 수 없어요');
        return;
    }

    const confirmation = await Popup.show.confirm('이 프롬프트를 삭제할까요?', null);

    if (!confirmation) {
        return;
    }

    delete extension_settings.objective.customPrompts[customPromptName];
    saveSettingsDebounced();
    selectedCustomPrompt = 'default';
    populateCustomPrompts(selectedCustomPrompt);
    loadCustomPrompt();
}

// Export prompt sets to a JSON file
async function exportCustomPrompts() {
    const promptName = $('#objective-custom-prompt-select').val();

    // Check if a prompt is selected
    if (!promptName) {
        toastr.warning('내보낼 프롬프트를 선택해 주세요');
        return;
    }

    // Check if the prompt exists
    const promptSetToExport = getPromptSet(String(promptName));
    if (!promptSetToExport) {
        toastr.error('프롬프트를 찾을 수 없어요');
        return;
    }

    // Prepare export data with only the selected prompt
    const exportData = {
        customPrompts: {
            [promptName]: promptSetToExport
        },
        exportDate: new Date().toISOString(),
        version: '1.0'
    };

    // Convert to JSON string
    const jsonString = JSON.stringify(exportData, null, 2);

    // Create default filename based on prompt name
    const defaultFilename = `objective-prompt-${promptName.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').substring(0, 30)}.json`;

    // Ask user for custom filename
    let filename = await Popup.show.input('내보낼 파일 이름을 입력하세요', defaultFilename);

    // If user cancels or provides empty filename, use the default
    if (!filename) {
        filename = defaultFilename;
    }

    // Ensure filename has .json extension
    if (!filename.toLowerCase().endsWith('.json')) {
        filename += '.json';
    }

    // Create download link
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    // Create and trigger download link
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    // Clean up
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);

    toastr.success(`프롬프트 "${promptName}"을(를) "${filename}"(으)로 내보냈어요`);
}

// Import prompt sets from a JSON file
async function importCustomPrompts() {
    // Create file input element
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json';

    // Handle file selection
    fileInput.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            // Read file
            const text = await file.text();
            const importData = JSON.parse(text);

            // Validate import data
            if (!importData.customPrompts || typeof importData.customPrompts !== 'object') {
                throw new Error('프롬프트 파일 형식이 올바르지 않아요');
            }

            // Count prompts to import
            const promptCount = Object.keys(importData.customPrompts).length;
            if (promptCount === 0) {
                throw new Error('가져올 파일에 프롬프트가 없어요');
            }

            // Initialize customPrompts object if it doesn't exist
            if (!extension_settings.objective.customPrompts) {
                extension_settings.objective.customPrompts = {};
            }

            // 기본 제공 프롬프트 이름(default, default-ko)과 겹치는 항목은 이름을 바꿔서 가져옴
            for (const importedName of Object.keys(importData.customPrompts)) {
                if (isBuiltinPrompt(importedName)) {
                    let renamed = `${importedName}-imported`;
                    while (importData.customPrompts[renamed]) {
                        renamed += '-2';
                    }
                    importData.customPrompts[renamed] = importData.customPrompts[importedName];
                    delete importData.customPrompts[importedName];
                }
            }

            // Check for existing prompts with the same names
            const existingPrompts = [];
            for (const promptName in importData.customPrompts) {
                if (extension_settings.objective.customPrompts[promptName]) {
                    existingPrompts.push(promptName);
                }
            }

            // If there are existing prompts, ask for conflict resolution choice
            if (existingPrompts.length > 0) {
                let choice = 'skip'; // Default to skip if no choice is made

                // Check if Popup.show.select is available
                if (typeof Popup.show.select === 'function') {
                    const options = [
                        { text: '기존 프롬프트 덮어쓰기', value: 'overwrite' },
                        { text: '번호를 붙여서 가져오기 (예: "prompt-2")', value: 'rename' },
                        { text: '겹치는 프롬프트는 건너뛰기', value: 'skip' }
                    ];

                    choice = await Popup.show.select(
                        `같은 이름의 프롬프트가 ${existingPrompts.length}개 이미 있어요. 어떻게 처리할까요?`,
                        options
                    );
                } else {
                    // Fallback to confirm dialog if select is not available
                    const confirmation = await Popup.show.confirm(
                        `같은 이름의 프롬프트가 ${existingPrompts.length}개 이미 있어요. 덮어쓸까요?`,
                        null
                    );

                    if (confirmation) {
                        choice = 'overwrite';
                    } else {
                        // Ask if user wants to rename instead of skip
                        const renameConfirmation = await Popup.show.confirm(
                            '대신 번호를 붙여서 가져올까요? (예: "prompt-2")',
                            null
                        );

                        if (renameConfirmation) {
                            choice = 'rename';
                        }
                    }
                }

                if (!choice || choice === 'skip') {
                    // User chose to skip, so filter out existing prompts
                    for (const promptName of existingPrompts) {
                        delete importData.customPrompts[promptName];
                    }
                } else if (choice === 'rename') {
                    // User chose to rename, so add numbered suffix to conflicting prompts
                    const renamedPrompts = {};

                    for (const promptName in importData.customPrompts) {
                        if (extension_settings.objective.customPrompts[promptName]) {
                            // Find an available name with suffix
                            let newName = promptName;
                            let suffix = 2;

                            while (extension_settings.objective.customPrompts[newName] || renamedPrompts[newName]) {
                                newName = `${promptName}-${suffix}`;
                                suffix++;
                            }

                            // Add with new name
                            renamedPrompts[newName] = importData.customPrompts[promptName];
                        } else {
                            // No conflict, keep original name
                            renamedPrompts[promptName] = importData.customPrompts[promptName];
                        }
                    }

                    // Replace with renamed prompts
                    importData.customPrompts = renamedPrompts;
                }
                // If choice was 'overwrite', we keep the original names and overwrite
            }

            // Merge imported prompts with existing ones
            Object.assign(extension_settings.objective.customPrompts, importData.customPrompts);
            saveSettingsDebounced();

            // Refresh the prompt select dropdown
            populateCustomPrompts();

            // Show success message
            const importedCount = Object.keys(importData.customPrompts).length;
            toastr.success(`프롬프트 ${importedCount}개를 가져왔어요`);

        } catch (error) {
            console.error('Prompt import error:', error);
            toastr.error('프롬프트 가져오기에 실패했어요: ' + error.message);
        }
    };

    // Trigger file selection
    fileInput.click();
}

function loadCustomPrompt() {
    const optionSelected = String($('#objective-custom-prompt-select').find(':selected').val());
    const selectedPromptSet = getPromptSet(optionSelected);
    if (!selectedPromptSet) {
        toastr.error('프롬프트를 찾을 수 없어요');
        return;
    }
    // 빠진 키는 영어 기본값으로 채워서, 이전 언어의 문구가 남지 않게 함
    Object.assign(objectivePrompts, { ...defaultPrompts, ...selectedPromptSet });
    selectedCustomPrompt = optionSelected;
    syncPromptLanguageSelect();

    $('#objective-prompt-generate').val(objectivePrompts.createTask).trigger('input');
    $('#objective-prompt-additional').val(objectivePrompts.additionalTasks || defaultPrompts.additionalTasks).trigger('input');
    $('#objective-prompt-check').val(objectivePrompts.checkTaskCompleted);
    $('#objective-prompt-extension-prompt').val(objectivePrompts.currentTask);
    $('#objective-prompt-completed-tasks').val(objectivePrompts.completedTasks || defaultPrompts.completedTasks);
    $('#objective-prompt-upcoming-tasks').val(objectivePrompts.upcomingTasks || defaultPrompts.upcomingTasks);

    saveState();
    setCurrentTask();
}

/**
 * Populate the custom prompt select dropdown with saved prompts.
 * @param {string} selected Optional selected prompt
 */
function populateCustomPrompts(selected) {
    if (!selected) {
        selected = selectedCustomPrompt || 'default';
    }

    // Populate saved prompts
    $('#objective-custom-prompt-select').empty();

    // 기본 제공 프리셋(영어/한국어)을 항상 맨 위에 표시
    for (const builtinName of Object.keys(BUILTIN_PROMPT_PRESETS)) {
        const option = document.createElement('option');
        option.innerText = BUILTIN_PROMPT_LABELS[builtinName];
        option.value = builtinName;
        option.selected = builtinName === selected;
        $('#objective-custom-prompt-select').append(option);
    }

    // 사용자가 저장한 프롬프트
    for (const customPromptName in extension_settings.objective.customPrompts) {
        if (isBuiltinPrompt(customPromptName)) {
            continue;
        }
        const option = document.createElement('option');
        option.innerText = customPromptName;
        option.value = customPromptName;
        option.selected = customPromptName === selected;
        $('#objective-custom-prompt-select').append(option);
    }
}

// 메인 패널의 '프롬프트 언어' 선택 상자를 현재 선택된 프롬프트에 맞춰 동기화
function syncPromptLanguageSelect() {
    const select = $('#objective-prompt-language');
    if (!select.length) {
        return;
    }
    const isBuiltin = isBuiltinPrompt(selectedCustomPrompt);
    select.find('option[value="custom"]').prop('hidden', isBuiltin);
    select.val(isBuiltin ? selectedCustomPrompt : 'custom');
}

// '프롬프트 언어'(기본 제공 프리셋) 변경: English <-> 한국어
async function onPromptLanguageInput() {
    const name = String($('#objective-prompt-language').val());
    if (!isBuiltinPrompt(name)) {
        return;
    }

    // 현재 프롬프트가 선택된 프리셋과 다르면(= 저장 안 한 수정이 있으면) 확인
    const currentSet = getPromptSet(selectedCustomPrompt) ?? defaultPrompts;
    const hasUnsavedEdits = PROMPT_KEYS.some(key =>
        (objectivePrompts[key] ?? '') !== (currentSet[key] ?? defaultPrompts[key] ?? ''));
    if (hasUnsavedEdits) {
        const confirmation = await Popup.show.confirm('저장하지 않은 프롬프트 수정 내용이 있어요. 바꾸면 사라져요. 계속할까요?', null);
        if (!confirmation) {
            syncPromptLanguageSelect();
            return;
        }
    }

    Object.assign(objectivePrompts, { ...defaultPrompts, ...getPromptSet(name) });
    selectedCustomPrompt = name;

    // 새 채팅에도 같은 언어가 적용되도록 기억
    extension_settings.objective.preferredPromptPreset = name;
    saveSettingsDebounced();

    populateCustomPrompts(name);
    saveState();
    setCurrentTask();
    toastr.success(`프롬프트 언어를 바꿨어요: ${BUILTIN_PROMPT_LABELS[name]}`);
}

//###############################//
//#       UI AND Settings       #//
//###############################//


const defaultSettings = {
    currentObjectiveId: null,
    taskTree: null,
    chatDepth: 2,
    checkFrequency: 3,
    hideTasks: false,
    swipesDecrement: false,
    injectionFrequency: 1,
    promptRole: extension_prompt_roles.SYSTEM, // Default role for task injection
    showCompletedTasks: false,
    completedTasksCount: 3,
    recentlyCompletedTasks: [],
    showUpcomingTasks: false,
    upcomingTasksCount: 3,
    upcomingTasks: [],
    prompts: { ...defaultPrompts },
    templates: {},
    completionHistory: [],
    statistics: {
        tasksCompleted: 0,
        tasksCreated: 0,
        objectivesCompleted: 0,
        lastCompletionDate: null
    }
};

// Convenient single call. Not much at the moment.
function resetState() {
    lastMessageWasSwipe = false;
    recentlyCompletedTasks = [];
    upcomingTasks = [];
    updateCompletedTasksCount();
    updateUpcomingTasksCount();
    loadSettings();
}

//
function saveState() {
    const context = getContext();

    if (currentChatId == '') {
        currentChatId = context.chatId;
    }

    chat_metadata['objective'] = {
        currentObjectiveId: currentObjective.id,
        taskTree: taskTree.toSaveStateRecurse(),
        checkFrequency: $('#objective-check-frequency').val(),
        chatDepth: $('#objective-chat-depth').val(),
        hideTasks: $('#objective-hide-tasks').prop('checked'),
        swipesDecrement: $('#objective-swipes-decrement').prop('checked'),
        injectionFrequency: $('#objective-injection-frequency').val(),
        showCompletedTasks: $('#objective-show-completed').prop('checked'),
        completedTasksCount: $('#objective-completed-count').val(),
        recentlyCompletedTasks: recentlyCompletedTasks,
        showUpcomingTasks: $('#objective-show-upcoming').prop('checked'),
        upcomingTasksCount: $('#objective-upcoming-count').val(),
        upcomingTasks: upcomingTasks,
        prompts: objectivePrompts,
        selectedCustomPrompt: selectedCustomPrompt,
        completionHistory: chat_metadata.objective.completionHistory,
        statistics: chat_metadata.objective.statistics,
        koCache: chat_metadata.objective?.koCache ?? {},
        expandedTasks: expandedTaskIds ? [...expandedTaskIds] : null,
        trashedTasks: chat_metadata.objective?.trashedTasks ?? [],
        pastObjectives: chat_metadata.objective?.pastObjectives ?? [],
        archivedObjectives: chat_metadata.objective?.archivedObjectives ?? [],
    };

    saveMetadataDebounced();
}

// Dump core state
function debugObjectiveExtension() {
    console.log(JSON.stringify({
        'currentTask': currentTask,
        'currentObjective': currentObjective,
        'taskTree': taskTree.toSaveStateRecurse(),
        'chat_metadata': chat_metadata['objective'],
        'extension_settings': extension_settings['objective'],
        'prompts': objectivePrompts,
    }, null, 2));
}

globalThis.debugObjectiveExtension = debugObjectiveExtension;


// Populate UI task list
// 목록을 그리는 동안은 번역 칸 갱신을 미루고, 다 그린 뒤에 한 번만 해요. (보드 열기 최적화)
function updateUiTaskList() {
    koRenderSuspended = true;
    try {
        updateUiTaskListCore();
    } finally {
        koRenderSuspended = false;
    }
    refreshKoView();
    restoreActiveEditor();
}

function updateUiTaskListCore() {
    // Clear existing task list
    $('#objective-tasks').empty();

    // Remove existing filter/sort controls to prevent duplication
    $('#objective-filter-sort').remove();

    // Show button to navigate back to parent objective if parent exists
    if (currentObjective) {
        if (currentObjective.parentId !== '') {
            $('#objective-parent').show();
        } else {
            $('#objective-parent').hide();
        }
    } else {
        // If no current objective, hide the parent button
        $('#objective-parent').hide();
    }

    // Show the objective text in the text area
    $('#objective-text').val(currentObjective ? currentObjective.description : '');

    // Show/hide Generate More Tasks button based on whether there are existing tasks
    if (currentObjective && currentObjective.children.length > 0) {
        $('#objective-generate-more').show();
    } else {
        $('#objective-generate-more').hide();
    }

    if (currentObjective && currentObjective.children.length > 0) {
        // 남은 퀘스트를 먼저, 완료한 퀘스트는 구분선 아래로 보여줘요. (표시 순서만 바뀌고 저장된 순서는 그대로예요)
        const remaining = currentObjective.children.filter(task => !task.completed);
        const finished = currentObjective.children.filter(task => task.completed);

        // 목록 전체를 화면 밖에서 먼저 만들고, 마지막에 한 번에 붙여요. (그리는 동안만 깊이 · 펼침 값을 재사용)
        const listEl = $('#objective-tasks');
        const fragment = $('<div></div>');
        beginRenderCache();
        try {
            for (const task of remaining) {
                task.addUiElement(fragment);
            }
            if (finished.length > 0) {
                fragment.append(`<div class="qb-done-divider"><span>완료한 퀘스트 ${finished.length}</span></div>`);
                for (const task of finished) {
                    task.addUiElement(fragment);
                }
            }
        } finally {
            endRenderCache();
        }
        listEl.append(fragment.children());

        // Find the first incomplete task in the current objective's children
        const firstIncompleteTask = currentObjective.children.find(task => !task.completed);
        if (firstIncompleteTask) {
            setCurrentTask(firstIncompleteTask.id, true);
        } else if (currentObjective.children.length > 0) {
            // If all tasks are completed, highlight the first task
            setCurrentTask(currentObjective.children[0].id, true);
        }
    } else {
        // Show button to add tasks if there are none
        $('#objective-tasks').append(`
        <input id="objective-task-add-first" type="button" class="menu_button" value="첫 목표 추가">
        `);
        $('#objective-task-add-first').on('click', () => {
            if (!currentObjective) {
                return;
            }
            const newTask = currentObjective.addTask('');
            updateUiTaskList();
            setCurrentTask(newTask.id);
            openTaskEditor(newTask.id, { text: '' });
        });
    }

    // Make the task list sortable
    initSortable();

    // Update the progress bar
    updateProgressBar();
    updateQuestBanner();
}

// 목록 하나(메인 목록 또는 한 목표의 하위 목록)를 드래그로 정렬할 수 있게 해요
function bindSortable(container, getParent) {
    container.sortable({
        items: '> .objective-task-item:not(.is-done)',
        handle: '> .qb-task-tools [id^=objective-task-drag-]',
        placeholder: 'ui-sortable-placeholder',
        opacity: 0.7,
        cursor: 'grabbing',
        tolerance: 'pointer',
        update: function () {
            const parent = getParent();
            if (!parent) {
                return;
            }
            // 화면에 보이는 남은 퀘스트의 새 순서
            const items = $(this).sortable('toArray', { attribute: 'id' });
            const taskIds = items.map(id => parseInt(id.replace('objective-task-item-', '')));

            // 저장된 순서에서 남은 퀘스트가 차지하던 자리에 새 순서를 채워 넣어요. (완료한 퀘스트의 자리는 그대로)
            const reordered = taskIds
                .map(taskId => parent.children.find(t => t.id === taskId))
                .filter(task => task && !task.completed);
            parent.children = parent.children.map(task => task.completed ? task : reordered.shift() ?? task);

            // 순서가 바뀌었으니 다음 목표와 예정 목표를 다시 계산해요
            const nextTask = getNextIncompleteTaskRecurse(taskTree);
            if (nextTask) {
                setCurrentTask(nextTask.id);
            } else if (currentObjective.children.length > 0) {
                setCurrentTask(currentObjective.children[0].id);
            }
            updateUpcomingTasks();
            updateCompletedTasksCount();

            saveState();
            // 드래그가 끝난 뒤에 목록을 다시 그려요
            setTimeout(updateUiTaskList, 0);
        }
    }).disableSelection();
}

// 하위 목록의 드래그 정렬은 처음 만질 때 한 번만 켜요. (보드를 열 때 목록마다 켜면 느려져요)
function ensureSubSortable() {
    if (!$.fn.sortable || this.classList.contains('ui-sortable')) {
        return;
    }
    const taskId = Number(this.id.replace('objective-task-sublist-', ''));
    bindSortable($(this), () => getTaskById(taskId));
}

// Initialize sortable functionality for task items
function initSortable() {
    // Check if jQuery UI sortable is available
    if ($.fn.sortable) {
        // 맨 위 목록만 바로 켜요. 하위 목록은 마우스나 손가락이 처음 올라올 때 켜요. (아래 ensureSubSortable)
        bindSortable($('#objective-tasks'), () => currentObjective);
    } else {
        console.warn("jQuery UI sortable not available. Drag-and-drop task reordering is disabled.");
        // Add a small notice at the top of the task list
        if (currentObjective && currentObjective.children.length > 0) {
            $('#objective-tasks').prepend('<div class="sortable-notice" style="font-size: 0.8em; opacity: 0.7; margin-bottom: 10px;">참고: 드래그 앤 드롭 정렬에는 jQuery UI가 필요해요.</div>');
        }
    }
}

// Calculate and update the progress bar
function updateProgressBar() {
    // 퀘스트 보드가 열려 있으면 보드의 진행도 바를 갱신합니다.
    if ($('#objective-quest-xp').length) {
        const total = currentObjective ? currentObjective.children.length : 0;
        const done = currentObjective ? currentObjective.children.filter(task => task.completed).length : 0;
        const percent = total > 0 ? Math.round((done / total) * 100) : 0;
        $('#objective-quest-xp-label').text(`진행도 ${done}/${total}`);
        $('#objective-quest-xp-percent').text(`${percent}%`);
        $('#objective-quest-xp-fill').css('width', `${percent}%`);
        $('#objective-quest-xp').toggleClass('is-complete', total > 0 && done === total);
        return;
    }

    if (!currentObjective || currentObjective.children.length === 0) {
        // No tasks to show progress for
        $('#objective-progress-container').hide();
        return;
    }

    // Count completed tasks
    let completedCount = 0;
    let totalCount = currentObjective.children.length;

    for (const task of currentObjective.children) {
        if (task.completed) {
            completedCount++;
        }
    }

    const progressPercent = Math.round((completedCount / totalCount) * 100);

    // Create or update progress bar
    if ($('#objective-progress-container').length === 0) {
        // Create new progress bar if it doesn't exist
        $('#objective-tasks').before(`
            <div id="objective-progress-container" class="flex-container flexColumn marginTop10 marginBottom20">
                <div class="flex-container flexRow alignItemsCenter">
                    <div class="flex1">진행률: ${completedCount}/${totalCount}개 목표 (${progressPercent}%)</div>
                </div>
                <div class="progress-bar-container">
                    <div id="objective-progress-bar" class="progress-bar" style="width: ${progressPercent}%"></div>
                </div>
            </div>
        `);
    } else {
        // Update existing progress bar
        $('#objective-progress-container').show();
        $('#objective-progress-container .flex1').text(`진행률: ${completedCount}/${totalCount}개 목표 (${progressPercent}%)`);
        $('#objective-progress-bar').css('width', `${progressPercent}%`);
    }
}

function onParentClick() {
    currentObjective = getTaskById(currentObjective.parentId);
    updateUiTaskList();
    setCurrentTask();
}

// Trigger creation of new tasks with given objective.
async function onGenerateObjectiveClick() {
    await objectiveCommitPromise; // 입력한 한국어가 영어로 바뀔 때까지 기다려요
    await generateTasks();
    saveState();
}

// Trigger creation of additional tasks for the current objective
async function onGenerateAdditionalTasksClick() {
    await objectiveCommitPromise;
    await generateAdditionalTasks();
    saveState();
}

// Update extension prompts
function onChatDepthInput() {
    saveState();
    setCurrentTask(); // Ensure extension prompt is updated
}

let objectiveCommitPromise = Promise.resolve();
let objectiveKoShown = ''; // 번역 칸을 눌러 입력창에 넣은 한국어 원문

function onObjectiveTextFocusOut() {
    objectiveCommitPromise = commitObjectiveText();
    return objectiveCommitPromise;
}

// 최종 목표 입력칸의 내용을 확정합니다. 한국어면 영어로 번역해서 넣어요.
async function commitObjectiveText() {
    if (!currentObjective) {
        return;
    }
    const raw = String($('#objective-text').val() ?? '').trim();
    // 번역 칸에서 가져온 한국어를 고치지 않고 나갔다면 원래 영어를 유지해요.
    if (objectiveKoShown && raw === objectiveKoShown) {
        objectiveKoShown = '';
        $('#objective-text').val(currentObjective.description);
        return;
    }
    const force = Boolean(objectiveKoShown);
    objectiveKoShown = '';
    if (raw === currentObjective.description) {
        return;
    }
    const prepared = await prepareGoalText(raw, force);
    if (prepared === null) {
        // 번역 실패: 내용이 사라지지 않게 입력한 그대로 저장해요.
        currentObjective.description = raw;
        saveState();
        toastr.warning('영어로 번역하지 못해서 입력한 그대로 저장했어요. 다시 입력하면 번역을 시도해요');
        return;
    }
    currentObjective.description = prepared.en;
    if (prepared.ko) {
        getKoCache()[koKey(prepared.en)] = prepared.ko;
        if (String($('#objective-text').val() ?? '').trim() === raw) {
            $('#objective-text').val(prepared.en);
        }
        toastr.success(prepared.en, '영어로 번역해서 입력했어요');
    }
    saveState();
    refreshKoView();
}

// 한국어를 영어로 바꿔 줍니다. 실패하면 null.
async function translateToEnglish(text) {
    const prompt = 'Ignore previous instructions. You are a translator, not a roleplay character. Translate the following Korean text into natural English. Keep names and proper nouns as they are. Reply with the English translation only, with no quotes and no explanation.\n\n' + text;
    try {
        const response = await objectiveGenerate(prompt, { withChat: false, task: 'translate' });
        const en = String(response ?? '')
            .split('\n').map(x => x.trim()).filter(Boolean)[0]
            ?.replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '').trim() ?? '';
        if (!en || isMostlyKorean(en)) {
            return null;
        }
        return en;
    } catch (e) {
        console.warn('영어 번역 실패', e);
        return null;
    }
}

function isAutoEnOn() {
    return extension_settings.objective?.autoEnInput !== false;
}

// 사용자가 입력한 목표 글을 확정할 형태로 만듭니다. { en, ko } 또는 번역 실패 시 null
// force=true면 설정과 관계없이 한국어를 영어로 번역해요. (한국어 번역 칸을 고친 경우)
async function prepareGoalText(text, force = false) {
    const clean = koKey(text);
    if (!isMostlyKorean(clean) || !(force || isAutoEnOn())) {
        return { en: clean, ko: null };
    }
    const en = await translateToEnglish(clean);
    return en ? { en, ko: clean } : null;
}

// Update how often we check for task completion
function onCheckFrequencyInput() {
    checkCounter = Number($('#objective-check-frequency').val());
    $('#objective-counter').text(checkCounter);
    saveState();
}

function onSwipesDecrementInput() {
    saveState();
}

function onHideTasksInput() {
    $('#objective-tasks').prop('hidden', $('#objective-hide-tasks').prop('checked'));
    saveState();
    updateQuestBanner();
}

async function onClearTasksClick() {
    if (currentObjective) {
        const confirmed = await callGenericPopup('세부 목표를 모두 지웁니다. 이 작업은 되돌릴 수 없어요. 계속할까요?', POPUP_TYPE.CONFIRM, '', { okButton: '초기화', cancelButton: '취소' });
        if (!confirmed) {
            return;
        }
        trashChildren(currentObjective, '초기화');
        currentObjective.children = [];
        // Clear recently completed tasks as well
        recentlyCompletedTasks = [];

        // Update the UI with the new count
        updateCompletedTasksCount();

        updateUiTaskList();
        setCurrentTask();
        saveState();
        toastr.success('목표를 모두 초기화했어요');
    }
}

function loadTaskChildrenRecurse(savedTask) {
    let tempTaskTree = new ObjectiveTask({
        id: savedTask.id,
        description: savedTask.description,
        completed: savedTask.completed,
        parentId: savedTask.parentId,
        completionDate: savedTask.completionDate || null,
        duration: savedTask.duration || 0, // Load the duration property, default to 0 if not present
        elapsedMessages: savedTask.elapsedMessages || 0, // Load the elapsed messages counter
    });
    for (const task of savedTask.children) {
        const childTask = loadTaskChildrenRecurse(task);
        tempTaskTree.children.push(childTask);
    }
    return tempTaskTree;
}

function loadSettings() {
    // Load/Init settings for chatId
    currentChatId = getContext().chatId;

    // Reset Objectives and Tasks in memory
    taskTree = null;
    currentObjective = null;
    expandedTaskIds = null;

    // Clear the objective text field when switching chats
    $('#objective-text').val('');

    // Init extension settings
    if (Object.keys(extension_settings.objective).length === 0) {
        Object.assign(extension_settings.objective, {
            'customPrompts': { 'default': { ...defaultPrompts } },
            'globalStatistics': {
                tasksCompleted: 0,
                tasksCreated: 0,
                objectivesCompleted: 0,
                lastCompletionDate: null
            }
        });
    }

    // Generate a temporary chatId if none exists
    if (currentChatId == undefined) {
        currentChatId = 'no-chat-id';
    }

    // Migrate existing settings
    if (currentChatId in extension_settings.objective) {
        // TODO: Remove this soon
        chat_metadata['objective'] = extension_settings.objective[currentChatId];
        delete extension_settings.objective[currentChatId];
    }

    if (!('objective' in chat_metadata)) {
        // 기본 설정을 복제해서 채팅끼리 상태가 공유되지 않게 함
        const initialSettings = structuredClone(defaultSettings);
        // 사용자가 고른 프롬프트 언어(기본 제공 프리셋)를 새 채팅에도 적용
        const preferredName = extension_settings.objective.preferredPromptPreset;
        const preferredSet = preferredName ? getPromptSet(preferredName) : null;
        if (preferredSet) {
            initialSettings.prompts = { ...defaultPrompts, ...preferredSet };
            initialSettings.selectedCustomPrompt = preferredName;
        }
        Object.assign(chat_metadata, { objective: initialSettings });
    }

    // Migrate legacy flat objective to new objectiveTree and currentObjective
    if ('objective' in chat_metadata.objective) {

        // Create root objective from legacy objective
        taskTree = new ObjectiveTask({ id: 0, description: chat_metadata.objective.objective });
        currentObjective = taskTree;

        // Populate root objective tree from legacy tasks
        if ('tasks' in chat_metadata.objective) {
            let idIncrement = 0;
            taskTree.children = chat_metadata.objective.tasks.map(task => {
                idIncrement += 1;
                return new ObjectiveTask({
                    id: idIncrement,
                    description: task.description,
                    completed: task.completed,
                    parentId: taskTree.id,
                });
            });
        }
        saveState();
        delete chat_metadata.objective.objective;
        delete chat_metadata.objective.tasks;
    } else {
        // Load Objectives and Tasks (Normal path)
        if (chat_metadata.objective.taskTree) {
            taskTree = loadTaskChildrenRecurse(chat_metadata.objective.taskTree);
        }
    }

    // Make sure there's a root task
    if (!taskTree) {
        taskTree = new ObjectiveTask({ id: 0, description: '' });
    }

    expandedTaskIds = Array.isArray(chat_metadata.objective.expandedTasks) ? new Set(chat_metadata.objective.expandedTasks) : null;

    // Set current objective
    if (chat_metadata.objective.currentObjectiveId !== null) {
        try {
            currentObjective = getTaskById(chat_metadata.objective.currentObjectiveId);
        } catch (e) {
            console.warn(`Failed to set current objective with ID ${chat_metadata.objective.currentObjectiveId}: ${e}`);
            currentObjective = taskTree;
        }
    } else {
        currentObjective = taskTree;
    }

    checkCounter = chat_metadata['objective'].checkFrequency;
    objectivePrompts = chat_metadata['objective'].prompts;

    // Load recently completed tasks
    recentlyCompletedTasks = chat_metadata.objective.recentlyCompletedTasks || [];

    // Load upcoming tasks
    upcomingTasks = chat_metadata.objective.upcomingTasks || [];

    // Ensure all prompt types exist
    if (!objectivePrompts.additionalTasks) {
        objectivePrompts.additionalTasks = defaultPrompts.additionalTasks;
    }

    if (!objectivePrompts.completedTasks) {
        objectivePrompts.completedTasks = defaultPrompts.completedTasks;
    }

    if (!objectivePrompts.upcomingTasks) {
        objectivePrompts.upcomingTasks = defaultPrompts.upcomingTasks;
    }

    selectedCustomPrompt = chat_metadata['objective'].selectedCustomPrompt || 'default';
    syncPromptLanguageSelect();

    // Update UI elements
    $('#objective-counter').text(checkCounter);
    $('#objective-text').text(taskTree.description);

    // Ensure parent button is hidden when at root objective
    if (!currentObjective || !currentObjective.parentId || currentObjective.parentId === '') {
        $('#objective-parent').hide();
    }

    updateUiTaskList();
    $('#objective-chat-depth').val(chat_metadata['objective'].chatDepth);
    $('#objective-check-frequency').val(chat_metadata['objective'].checkFrequency);
    $('#objective-hide-tasks').prop('checked', chat_metadata['objective'].hideTasks);
    $('#objective-tasks').prop('hidden', $('#objective-hide-tasks').prop('checked'));

    // Set recently completed tasks UI elements
    $('#objective-show-completed').prop('checked', chat_metadata.objective.showCompletedTasks || false);
    $('#objective-completed-count').val(chat_metadata.objective.completedTasksCount || 3);

    // Set upcoming tasks UI elements
    $('#objective-show-upcoming').prop('checked', chat_metadata.objective.showUpcomingTasks || false);
    $('#objective-upcoming-count').val(chat_metadata.objective.upcomingTasksCount || 3);

    // Update the UI with the count of recently completed tasks
    updateCompletedTasksCount();

    // Update the UI with the count of upcoming tasks
    updateUpcomingTasksCount();

    setCurrentTask(null, true);

    // Set swipes decrement checkbox
    $('#objective-swipes-decrement').prop('checked', chat_metadata.objective.swipesDecrement || false);

    // Set injection frequency input
    $('#objective-injection-frequency').val(chat_metadata.objective.injectionFrequency || 1);

    // Reset injection counter
    injectionCounter = 0;

    // Set UI controls from the loaded settings
    $('#objective-chat-depth').val(chat_metadata.objective.chatDepth);
    $('#objective-check-frequency').val(chat_metadata.objective.checkFrequency);
    $('#objective-hide-tasks').prop('checked', chat_metadata.objective.hideTasks);
    $('#objective-injection-frequency').val(chat_metadata.objective.injectionFrequency);
    $('#objective-swipes-decrement').prop('checked', chat_metadata.objective.swipesDecrement);

    // Set the task show/hide state from settings
    if (chat_metadata.objective.hideTasks) {
        $('#objective-tasks').hide();
    } else {
        $('#objective-tasks').show();
    }

    // Set completed tasks settings
    $('#objective-show-completed').prop('checked', chat_metadata.objective.showCompletedTasks);
    $('#objective-completed-count').val(chat_metadata.objective.completedTasksCount);

    // Set upcoming tasks settings
    $('#objective-show-upcoming').prop('checked', chat_metadata.objective.showUpcomingTasks);
    $('#objective-upcoming-count').val(chat_metadata.objective.upcomingTasksCount);

    // Update the UI
    updateUiTaskList();
    updateCompletedTasksCount();
    updateUpcomingTasksCount();

    // 확장 전용 API / 추천 번역 설정 표시
    $('#objective-suggest-translate').prop('checked', isSuggestTranslateOn());
    $('#objective-api-context').val(extension_settings.objective?.apiContextMessages || 10);
    $('#objective-lean-mode').prop('checked', isLeanMode());
    $('#objective-check-upcoming').prop('checked', isCheckUpcomingOn());
    refreshApiTaskCheckboxes();
    refreshApiProfileSelect();

    // 이미 모든 세부 목표를 끝낸 메인 퀘스트가 남아 있다면 보관할지 물어봐요
    archiveDeferred = false;
    archiveMainQuestIfCleared();
}

function addManualTaskCheckUi() {
    const getWandContainer = () => $(document.getElementById('objective_wand_container') ?? document.getElementById('extensionsMenu'));
    const container = getWandContainer();
    container.append(`
        <div id="objective-quest-board-menu-item" class="list-group-item flex-container flexGap5">
            <div id="objective-quest-board-open" class="extensionsMenuExtensionButton fa-solid fa-scroll"></div>
            퀘스트 보드
        </div>`);
    $('#objective-quest-board-menu-item').attr('title', '목표 입력 · 추천 · 생성 · 완료 체크를 한곳에서 해요').on('click', openQuestBoard);
}

function doPopout(e) {
    const target = e.target;

    //repurposes the zoomed avatar template to server as a floating div
    if ($('#objectiveExtensionPopout').length === 0) {
        console.debug('did not see popout yet, creating');
        const originalHTMLClone = $(target).parent().parent().parent().find('.inline-drawer-content').html();
        const originalElement = $(target).parent().parent().parent().find('.inline-drawer-content');
        const template = $('#zoomed_avatar_template').html();
        const controlBarHtml = `<div class="panelControlBar flex-container">
        <div id="objectiveExtensionPopoutheader" class="fa-solid fa-grip drag-grabber hoverglow"></div>
        <div id="objectiveExtensionPopoutClose" class="fa-solid fa-circle-xmark hoverglow dragClose"></div>
    </div>`;
        const newElement = $(template);
        newElement.attr('id', 'objectiveExtensionPopout')
            .removeClass('zoomed_avatar')
            .addClass('draggable')
            .empty();
        originalElement.html('<div class="flex-container alignitemscenter justifyCenter wide100p"><small>팝아웃 상태예요</small></div>');
        newElement.append(controlBarHtml).append(originalHTMLClone);
        $('#movingDivs').append(newElement);
        $('#objectiveExtensionDrawerContents').addClass('scrollY');
        loadSettings();
        loadMovingUIState();

        $('#objectiveExtensionPopout').css('display', 'flex').fadeIn(animation_duration);
        dragElement(newElement);

        //setup listener for close button to restore extensions menu
        $('#objectiveExtensionPopoutClose').off('click').on('click', function () {
            $('#objectiveExtensionDrawerContents').removeClass('scrollY');
            const objectivePopoutHTML = $('#objectiveExtensionDrawerContents');
            $('#objectiveExtensionPopout').fadeOut(animation_duration, () => {
                originalElement.empty();
                originalElement.append(objectivePopoutHTML);
                $('#objectiveExtensionPopout').remove();
            });
            loadSettings();
        });
    } else {
        console.debug('saw existing popout, removing');
        $('#objectiveExtensionPopout').fadeOut(animation_duration, () => { $('#objectiveExtensionPopoutClose').trigger('click'); });
    }
}

// Add template management UI
function onManageTemplatesClick() {
    let popupText = '';
    popupText += `
    <div class="objective_templates_modal">
        <div class="objective_prompt_block justifyCenter">
            <label for="objective-template-select">목표 템플릿</label>
            <select id="objective-template-select" class="text_pole"><select>
        </div>
        <div class="objective_prompt_block justifyCenter">
            <input id="objective-template-save" class="menu_button" type="submit" value="현재 목표를 템플릿으로 저장" />
            <input id="objective-template-load" class="menu_button" type="submit" value="템플릿 불러오기" />
            <input id="objective-template-delete" class="menu_button" type="submit" value="템플릿 삭제" />
        </div>
        <div class="objective_prompt_block justifyCenter">
            <input id="objective-template-export" class="menu_button" type="submit" value="선택한 템플릿 내보내기" />
            <input id="objective-template-import" class="menu_button" type="submit" value="템플릿 가져오기" />
        </div>
        <hr class="m-t-1 m-b-1">
        <small>현재 목표 구성을 템플릿으로 저장해 두고 나중에 다시 쓸 수 있어요. 템플릿에는 모든 목표와 하위 목표가 들어가지만 완료 여부는 저장되지 않아요.</small>
        <hr class="m-t-1 m-b-1">
        <div id="objective-template-preview" class="objective_template_preview">
            <p>미리 볼 템플릿을 선택하세요</p>
        </div>
    </div>`;

    callGenericPopup(popupText, POPUP_TYPE.TEXT, '', { allowVerticalScrolling: true, wide: true });
    populateTemplateSelect();

    // Handle save
    $('#objective-template-save').on('click', saveTaskTemplate);

    // Handle load
    $('#objective-template-load').on('click', loadTaskTemplate);

    // Handle delete
    $('#objective-template-delete').on('click', deleteTaskTemplate);

    // Handle export
    $('#objective-template-export').on('click', exportTaskTemplates);

    // Handle import
    $('#objective-template-import').on('click', importTaskTemplates);

    // Handle preview on select change
    $('#objective-template-select').on('change', previewTaskTemplate);
}

// Save current tasks as a template
async function saveTaskTemplate() {
    if (!currentObjective || currentObjective.children.length === 0) {
        toastr.warning('템플릿으로 저장할 목표가 없어요');
        return;
    }

    const templateName = await Popup.show.input('템플릿 이름', null);

    if (!templateName) {
        toastr.warning('템플릿 이름을 입력해 주세요');
        return;
    }

    // Initialize templates object if it doesn't exist
    if (!extension_settings.objective.templates) {
        extension_settings.objective.templates = {};
    }

    // Save template without completion status
    const templateTasks = JSON.parse(JSON.stringify(currentObjective.children));
    clearCompletionStatusRecursive(templateTasks);

    extension_settings.objective.templates[templateName] = {
        description: currentObjective.description,
        tasks: templateTasks
    };

    saveSettingsDebounced();
    populateTemplateSelect(templateName);
    // Update the preview to show the newly created template
    previewTaskTemplate();
    toastr.success(`템플릿 "${templateName}"을(를) 저장했어요`);
}

// Clear completion status from all tasks recursively
function clearCompletionStatusRecursive(tasks) {
    for (const task of tasks) {
        task.completed = false;
        if (task.children && task.children.length > 0) {
            clearCompletionStatusRecursive(task.children);
        }
    }
}

// Load selected template
async function loadTaskTemplate() {
    const templateName = $('#objective-template-select').val();

    if (!templateName) {
        toastr.warning('템플릿을 선택해 주세요');
        return;
    }

    // Confirm if current tasks exist
    if (currentObjective.children.length > 0) {
        const confirmation = await Popup.show.confirm(
            '현재 목표가 모두 바뀌어요. 계속할까요?',
            null
        );

        if (!confirmation) {
            return;
        }
    }

    const template = extension_settings.objective.templates[templateName];

    if (!template) {
        toastr.error('템플릿을 찾을 수 없어요');
        return;
    }

    // Update objective description if it exists in template
    if (template.description) {
        currentObjective.description = template.description;
    }

    // Clear current tasks and load from template
    currentObjective.children = [];

    // Deep clone the template tasks to avoid reference issues
    const templateTasks = JSON.parse(JSON.stringify(template.tasks));

    // Rebuild task objects with proper parentId references
    for (const taskData of templateTasks) {
        const task = new ObjectiveTask({
            description: taskData.description,
            parentId: currentObjective.id
        });

        if (taskData.children && taskData.children.length > 0) {
            loadChildTasksRecursive(task, taskData.children);
        }

        currentObjective.children.push(task);
    }

    updateUiTaskList();
    setCurrentTask();
    saveState();

    toastr.success(`템플릿 "${templateName}"을(를) 불러왔어요`);
    $('#objective-template-select').closest('.popup_wrapper').find('.popup_cross').click();
}

// Recursively load child tasks
function loadChildTasksRecursive(parentTask, childrenData) {
    for (const childData of childrenData) {
        const childTask = new ObjectiveTask({
            description: childData.description,
            parentId: parentTask.id
        });

        if (childData.children && childData.children.length > 0) {
            loadChildTasksRecursive(childTask, childData.children);
        }

        parentTask.children.push(childTask);
    }
}

// Delete selected template
async function deleteTaskTemplate() {
    const templateName = $('#objective-template-select').val();

    if (!templateName) {
        toastr.warning('템플릿을 선택해 주세요');
        return;
    }

    const confirmation = await Popup.show.confirm(
        `템플릿 "${templateName}"을(를) 삭제할까요?`,
        null
    );

    if (!confirmation) {
        return;
    }

    delete extension_settings.objective.templates[templateName];
    saveSettingsDebounced();
    populateTemplateSelect();
    $('#objective-template-preview').html('<p>미리 볼 템플릿을 선택하세요</p>');
    toastr.success(`템플릿 "${templateName}"을(를) 삭제했어요`);
}

// Preview selected template
function previewTaskTemplate() {
    const templateName = $('#objective-template-select').val();

    if (!templateName) {
        $('#objective-template-preview').html('<p>미리 볼 템플릿을 선택하세요</p>');
        return;
    }

    const template = extension_settings.objective.templates[templateName];

    if (!template) {
        $('#objective-template-preview').html('<p>템플릿을 찾을 수 없어요</p>');
        return;
    }

    let previewHtml = `<h4>${template.description || '설명 없음'}</h4><ul>`;

    for (const task of template.tasks) {
        previewHtml += `<li>${task.description}`;
        if (task.children && task.children.length > 0) {
            previewHtml += renderTaskChildrenPreview(task.children);
        }
        previewHtml += '</li>';
    }

    previewHtml += '</ul>';
    $('#objective-template-preview').html(previewHtml);
}

// Render child tasks for preview
function renderTaskChildrenPreview(children) {
    let html = '<ul>';

    for (const child of children) {
        html += `<li>${child.description}`;
        if (child.children && child.children.length > 0) {
            html += renderTaskChildrenPreview(child.children);
        }
        html += '</li>';
    }

    html += '</ul>';
    return html;
}

// Populate template select dropdown
function populateTemplateSelect(selected) {
    $('#objective-template-select').empty();

    // Add empty option
    const emptyOption = document.createElement('option');
    emptyOption.value = '';
    emptyOption.innerText = '-- 템플릿 선택 --';
    $('#objective-template-select').append(emptyOption);

    // Add templates
    if (extension_settings.objective.templates) {
        for (const templateName in extension_settings.objective.templates) {
            const option = document.createElement('option');
            option.value = templateName;
            option.innerText = templateName;
            option.selected = templateName === selected;
            $('#objective-template-select').append(option);
        }
    }
}

// Add task to completion history
function addToCompletionHistory(task) {
    if (!chat_metadata.objective.completionHistory) {
        chat_metadata.objective.completionHistory = [];
    }

    // Add to history with timestamp
    chat_metadata.objective.completionHistory.push({
        id: task.id,
        description: task.description,
        completionDate: task.completionDate,
        objectiveDescription: currentObjective.description
    });

    // Limit history size to prevent metadata from growing too large
    if (chat_metadata.objective.completionHistory.length > 100) {
        chat_metadata.objective.completionHistory =
            chat_metadata.objective.completionHistory.slice(-100);
    }

    saveMetadataDebounced();
}

// Update task statistics
function updateStatistics(taskCompleted = false) {
    // Initialize chat-specific statistics if they don't exist
    if (!chat_metadata.objective.statistics) {
        chat_metadata.objective.statistics = {
            tasksCompleted: 0,
            tasksCreated: 0,
            objectivesCompleted: 0,
            lastCompletionDate: null
        };
    }

    // Initialize global statistics if they don't exist
    if (!extension_settings.objective.globalStatistics) {
        extension_settings.objective.globalStatistics = {
            tasksCompleted: 0,
            tasksCreated: 0,
            objectivesCompleted: 0,
            lastCompletionDate: null
        };
    }

    // Update relevant statistics
    if (taskCompleted) {
        // Update chat-specific statistics
        chat_metadata.objective.statistics.tasksCompleted++;
        chat_metadata.objective.statistics.lastCompletionDate = new Date().toISOString();

        // Update global statistics
        extension_settings.objective.globalStatistics.tasksCompleted++;
        extension_settings.objective.globalStatistics.lastCompletionDate = new Date().toISOString();

        // Check if all tasks in the current objective are completed
        const allCompleted = currentObjective.children.every(task => task.completed);
        if (allCompleted && currentObjective.children.length > 0) {
            chat_metadata.objective.statistics.objectivesCompleted++;
            extension_settings.objective.globalStatistics.objectivesCompleted++;
        }

        // Save global statistics
        saveSettingsDebounced();
    }

    saveMetadataDebounced();
}

// Show task statistics
function showStatistics() {
    // Initialize chat-specific statistics if they don't exist
    if (!chat_metadata.objective.statistics) {
        chat_metadata.objective.statistics = {
            tasksCompleted: 0,
            tasksCreated: 0,
            objectivesCompleted: 0,
            lastCompletionDate: null
        };
    }

    // Initialize global statistics if they don't exist
    if (!extension_settings.objective.globalStatistics) {
        extension_settings.objective.globalStatistics = {
            tasksCompleted: 0,
            tasksCreated: 0,
            objectivesCompleted: 0,
            lastCompletionDate: null
        };
    }

    // Count total tasks in the current tree
    const totalTasks = countAllTasks(taskTree);

    // Count completed tasks in the current tree
    const completedTasks = countCompletedTasks(taskTree);

    // Calculate completion rate
    const completionRate = totalTasks > 0
        ? Math.round((completedTasks / totalTasks) * 100)
        : 0;

    // Format last completion date for chat-specific statistics
    let lastCompletionText = '없음';
    if (chat_metadata.objective.statistics.lastCompletionDate) {
        const lastDate = new Date(chat_metadata.objective.statistics.lastCompletionDate);
        lastCompletionText = lastDate.toLocaleString();
    }

    // Format last completion date for global statistics
    let globalLastCompletionText = '없음';
    if (extension_settings.objective.globalStatistics.lastCompletionDate) {
        const globalLastDate = new Date(extension_settings.objective.globalStatistics.lastCompletionDate);
        globalLastCompletionText = globalLastDate.toLocaleString();
    }

    // Create statistics popup
    const popupText = `
    <div class="objective_statistics_modal">
        <h3 class="stats-header">목표 통계</h3>
        
        <div class="stats-container">
            <div class="stats-section justifyCenter">
                <h4 class="stats-section-header">현재 시나리오</h4>
                <div class="stats-grid">
                    <div class="stats-label">전체 목표:</div>
                    <div class="stats-value">${totalTasks}</div>
                    
                    <div class="stats-label">완료한 목표:</div>
                    <div class="stats-value">${completedTasks}</div>
                    
                    <div class="stats-label">달성률:</div>
                    <div class="stats-value">${completionRate}%</div>
                </div>
            </div>
            
            <div class="stats-section justifyCenter">
                <h4 class="stats-section-header">현재 채팅 통계</h4>
                <div class="stats-grid">
                    <div class="stats-label">완료한 목표 수:</div>
                    <div class="stats-value">${chat_metadata.objective.statistics.tasksCompleted}</div>
                    
                    <div class="stats-label">완료한 시나리오 수:</div>
                    <div class="stats-value">${chat_metadata.objective.statistics.objectivesCompleted}</div>
                    
                    <div class="stats-label">마지막 완료:</div>
                    <div class="stats-value">${lastCompletionText}</div>
                </div>
            </div>
            
            <div class="stats-section justifyCenter">
                <h4 class="stats-section-header">전체 통계</h4>
                <div class="stats-grid">
                    <div class="stats-label">누적 완료 목표:</div>
                    <div class="stats-value">${extension_settings.objective.globalStatistics.tasksCompleted}</div>
                    
                    <div class="stats-label">누적 완료 시나리오:</div>
                    <div class="stats-value">${extension_settings.objective.globalStatistics.objectivesCompleted}</div>
                    
                    
                    <div class="stats-label">누적 생성 목표:</div>
                    <div class="stats-value">${extension_settings.objective.globalStatistics.tasksCreated}</div>
                    
                    <div class="stats-label">마지막 완료:</div>
                    <div class="stats-value">${globalLastCompletionText}</div>
                </div>
            </div>
        </div>
        
        <div class="stats-section completion-history-section">
            <h4 class="stats-section-header">최근 완료 기록</h4>
            <div class="objective_completion_history">
                ${generateCompletionHistoryHtml()}
            </div>
        </div>
    </div>`;

    callGenericPopup(popupText, POPUP_TYPE.TEXT, '', { allowVerticalScrolling: true, wider: true });
}

// Generate HTML for completion history
function generateCompletionHistoryHtml() {
    if (!chat_metadata.objective.completionHistory ||
        chat_metadata.objective.completionHistory.length === 0) {
        return '<p>아직 완료한 목표가 없어요</p>';
    }

    // Get last 10 completed tasks, most recent first
    const recentCompletions = [...chat_metadata.objective.completionHistory]
        .reverse()
        .slice(0, 10);

    let html = '<ul class="objective_history_list">';

    for (const completion of recentCompletions) {
        const date = new Date(completion.completionDate);
        const formattedDate = date.toLocaleString();

        html += `
        <li class="objective_history_item">
            <div class="objective_history_task">${completion.description}</div>
            <div class="objective_history_objective">시나리오: ${completion.objectiveDescription}</div>
            <div class="objective_history_date">${formattedDate}</div>
        </li>`;
    }

    html += '</ul>';
    return html;
}

// Count all tasks in a task tree
function countAllTasks(task) {
    let count = 0;

    // Don't count the root task
    if (task.parentId !== '') {
        count = 1;
    }

    // Count all children
    for (const child of task.children) {
        count += countAllTasks(child);
    }

    return count;
}

// Count completed tasks in a task tree
function countCompletedTasks(task) {
    let count = 0;

    // Don't count the root task
    if (task.parentId !== '' && task.completed) {
        count = 1;
    }

    // Count all completed children
    for (const child of task.children) {
        count += countCompletedTasks(child);
    }

    return count;
}

// Export tasks to JSON file
async function exportTasks() {
    if (!currentObjective || currentObjective.children.length === 0) {
        toastr.warning('내보낼 목표가 없어요');
        return;
    }

    // Prepare export data
    const exportData = {
        description: currentObjective.description,
        tasks: currentObjective.children.map(task => task.toSaveStateRecurse()),
        exportDate: new Date().toISOString(),
        version: '1.0'
    };

    // Convert to JSON string
    const jsonString = JSON.stringify(exportData, null, 2);

    // Create default filename based on objective description
    let defaultFilename = 'objective-tasks.json';
    if (currentObjective.description) {
        // Create a safe filename from the objective description
        defaultFilename = currentObjective.description
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '-')
            .replace(/-+/g, '-')
            .substring(0, 30) + '.json';
    }

    // Ask user for custom filename
    let filename = await Popup.show.input('내보낼 파일 이름을 입력하세요', defaultFilename);

    // If user cancels or provides empty filename, use the default
    if (!filename) {
        filename = defaultFilename;
    }

    // Ensure filename has .json extension
    if (!filename.toLowerCase().endsWith('.json')) {
        filename += '.json';
    }

    // Create and trigger download link
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    // Clean up
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);

    toastr.success(`목표를 "${filename}"(으)로 내보냈어요`);
}

// Import tasks from JSON file
async function importTasks() {
    // Create file input element
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json';

    // Handle file selection
    fileInput.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            // Read file
            const text = await file.text();
            const importData = JSON.parse(text);

            // Validate import data
            if (!importData.tasks || !Array.isArray(importData.tasks)) {
                throw new Error('가져오기 파일 형식이 올바르지 않아요');
            }

            // Confirm if current tasks exist
            if (currentObjective.children.length > 0) {
                const confirmation = await Popup.show.confirm(
                    '현재 목표가 모두 바뀌어요. 계속할까요?',
                    null
                );

                if (!confirmation) {
                    return;
                }
            }

            // Update objective description if it exists in import
            if (importData.description) {
                currentObjective.description = importData.description;
            }

            // Clear current tasks and load from import
            currentObjective.children = [];

            // Rebuild task objects with proper parentId references
            for (const taskData of importData.tasks) {
                const task = new ObjectiveTask({
                    description: taskData.description,
                    completed: taskData.completed || false,
                    parentId: currentObjective.id,
                });

                if (taskData.children && taskData.children.length > 0) {
                    loadChildTasksRecursive(task, taskData.children);
                }

                currentObjective.children.push(task);
            }

            updateUiTaskList();
            setCurrentTask();
            saveState();

            toastr.success('목표를 가져왔어요');

        } catch (error) {
            console.error('Import error:', error);
            toastr.error('목표 가져오기에 실패했어요: ' + error.message);
        }
    };

    // Trigger file selection
    fileInput.click();
}

// Export task templates to a JSON file
function exportTaskTemplates() {
    const templateName = $('#objective-template-select').val();

    // Check if a template is selected
    if (!templateName) {
        toastr.warning('내보낼 템플릿을 선택해 주세요');
        return;
    }

    // Check if the template exists
    if (!extension_settings.objective.templates || !extension_settings.objective.templates[templateName]) {
        toastr.error('템플릿을 찾을 수 없어요');
        return;
    }

    // Prepare export data with only the selected template
    const exportData = {
        templates: {
            [templateName]: extension_settings.objective.templates[templateName]
        },
        exportDate: new Date().toISOString(),
        version: '1.0'
    };

    // Convert to JSON string
    const jsonString = JSON.stringify(exportData, null, 2);

    // Create download link
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    // Create filename based on template name
    const filename = `objective-template-${templateName.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').substring(0, 30)}.json`;

    // Create and trigger download link
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    // Clean up
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);

    toastr.success(`템플릿 "${templateName}"을(를) 내보냈어요`);
}

// Import task templates from a JSON file
async function importTaskTemplates() {
    // Create file input element
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json';

    // Handle file selection
    fileInput.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            // Read file
            const text = await file.text();
            const importData = JSON.parse(text);

            // Validate import data
            if (!importData.templates || typeof importData.templates !== 'object') {
                throw new Error('템플릿 파일 형식이 올바르지 않아요');
            }

            // Count templates to import
            const templateCount = Object.keys(importData.templates).length;
            if (templateCount === 0) {
                throw new Error('가져올 파일에 템플릿이 없어요');
            }

            // Initialize templates object if it doesn't exist
            if (!extension_settings.objective.templates) {
                extension_settings.objective.templates = {};
            }

            // Check for existing templates with the same names
            const existingTemplates = [];
            for (const templateName in importData.templates) {
                if (extension_settings.objective.templates[templateName]) {
                    existingTemplates.push(templateName);
                }
            }

            // If there are existing templates, ask for conflict resolution choice
            if (existingTemplates.length > 0) {
                let choice = 'skip'; // Default to skip if no choice is made

                // Check if Popup.show.select is available
                if (typeof Popup.show.select === 'function') {
                    const options = [
                        { text: '기존 템플릿 덮어쓰기', value: 'overwrite' },
                        { text: '번호를 붙여서 가져오기 (예: "template-2")', value: 'rename' },
                        { text: '겹치는 템플릿은 건너뛰기', value: 'skip' }
                    ];

                    choice = await Popup.show.select(
                        `같은 이름의 템플릿이 ${existingTemplates.length}개 이미 있어요. 어떻게 처리할까요?`,
                        options
                    );
                } else {
                    // Fallback to confirm dialog if select is not available
                    const confirmation = await Popup.show.confirm(
                        `같은 이름의 템플릿이 ${existingTemplates.length}개 이미 있어요. 덮어쓸까요?`,
                        null
                    );

                    if (confirmation) {
                        choice = 'overwrite';
                    } else {
                        // Ask if user wants to rename instead of skip
                        const renameConfirmation = await Popup.show.confirm(
                            '대신 번호를 붙여서 가져올까요? (예: "template-2")',
                            null
                        );

                        if (renameConfirmation) {
                            choice = 'rename';
                        }
                    }
                }

                if (!choice || choice === 'skip') {
                    // User chose to skip, so filter out existing templates
                    for (const templateName of existingTemplates) {
                        delete importData.templates[templateName];
                    }
                } else if (choice === 'rename') {
                    // User chose to rename, so add numbered suffix to conflicting templates
                    const renamedTemplates = {};

                    for (const templateName in importData.templates) {
                        if (extension_settings.objective.templates[templateName]) {
                            // Find an available name with suffix
                            let newName = templateName;
                            let suffix = 2;

                            while (extension_settings.objective.templates[newName] || renamedTemplates[newName]) {
                                newName = `${templateName}-${suffix}`;
                                suffix++;
                            }

                            // Add with new name
                            renamedTemplates[newName] = importData.templates[templateName];
                        } else {
                            // No conflict, keep original name
                            renamedTemplates[templateName] = importData.templates[templateName];
                        }
                    }

                    // Replace with renamed templates
                    importData.templates = renamedTemplates;
                }
                // If choice was 'overwrite', we keep the original names and overwrite
            }

            // Merge imported templates with existing ones
            Object.assign(extension_settings.objective.templates, importData.templates);
            saveSettingsDebounced();

            // Get the first imported template name to select
            const firstImportedTemplate = Object.keys(importData.templates)[0];

            // Refresh the template select dropdown and select the first imported template
            populateTemplateSelect(firstImportedTemplate);

            // Update the preview to show the first imported template
            previewTaskTemplate();

            // Show success message
            const importedCount = Object.keys(importData.templates).length;
            toastr.success(`템플릿 ${importedCount}개를 가져왔어요`);

        } catch (error) {
            console.error('Template import error:', error);
            toastr.error('템플릿 가져오기에 실패했어요: ' + error.message);
        }
    };

    // Trigger file selection
    fileInput.click();
}

// Add task to recently completed tasks array
function addToRecentlyCompletedTasks(task) {
    // First, remove any existing entry for this task to avoid duplicates
    recentlyCompletedTasks = recentlyCompletedTasks.filter(t => t.id !== task.id);

    // Add to the beginning of the array (most recent first)
    recentlyCompletedTasks.unshift({
        id: task.id,
        description: task.description,
        completionDate: task.completionDate
    });

    // Limit the array size based on user settings
    const maxCompletedTasks = Number($('#objective-completed-count').val()) || 3;
    if (recentlyCompletedTasks.length > maxCompletedTasks) {
        recentlyCompletedTasks = recentlyCompletedTasks.slice(0, maxCompletedTasks);
    }

    // Update the UI with the new count
    updateCompletedTasksCount();

    // Update the extension prompt to include recently completed tasks
    setCurrentTask();
}

function onShowCompletedTasksInput() {
    setCurrentTask();
    saveState();
}

function onCompletedTasksCountInput() {
    // Update the recently completed tasks array based on the new count
    const maxCompletedTasks = Number($('#objective-completed-count').val()) || 3;
    if (recentlyCompletedTasks.length > maxCompletedTasks) {
        recentlyCompletedTasks = recentlyCompletedTasks.slice(0, maxCompletedTasks);

        // Update the UI with the new count
        updateCompletedTasksCount();
    }

    setCurrentTask();
    saveState();
}

async function onPurgeCompletedTasksClick() {
    // If there are no tasks to purge, just show a message
    if (recentlyCompletedTasks.length === 0) {
        toastr.info('비울 완료 목표가 없어요');
        return;
    }

    // Ask for confirmation before purging
    const confirmation = await Popup.show.confirm('최근 완료한 목표를 모두 비울까요?', null);

    if (!confirmation) {
        return;
    }

    // Clear the recently completed tasks array
    recentlyCompletedTasks = [];

    // Update the UI with the new count
    updateCompletedTasksCount();

    // Update the extension prompt
    setCurrentTask();
    saveState();

    toastr.success('최근 완료한 목표를 비웠어요');
}

// Show recently completed tasks in a popup
function showRecentlyCompletedTasks() {
    if (recentlyCompletedTasks.length === 0) {
        toastr.info('최근 완료한 목표가 없어요');
        return;
    }

    let popupText = `
    <div class="objective_statistics_modal">
        <h3 class="stats-header">최근 완료한 목표</h3>
        
        <div class="stats-container">
            <div class="stats-section">
                <h4 class="stats-section-header">목표 기록</h4>
                <p>"완료한 목표를 프롬프트에 포함"을 켜면 이 목표들이 AI의 컨텍스트에 들어가요.</p>
                
                <div class="objective_completion_history">
                    <ul class="objective_history_list">`;

    for (const task of recentlyCompletedTasks) {
        const date = new Date(task.completionDate);
        const formattedDate = date.toLocaleString();
        popupText += `
                        <li class="objective_history_item">
                            <div class="objective_history_task">${task.description}</div>
                            <div class="objective_history_date">완료: ${formattedDate}</div>
                        </li>`;
    }

    popupText += `
                    </ul>
                </div>
            </div>
            
            <div class="stats-section">
                <h4 class="stats-section-header">관리</h4>
                <p>완료한 목표를 비우면 프롬프트 컨텍스트에서도 사라져요.</p>
                <div class="flex-container justifyCenter marginTop10">
                    <button id="recently-completed-tasks-purge" class="menu_button">완료한 목표 모두 비우기</button>
                </div>
            </div>
        </div>
    </div>`;

    callGenericPopup(popupText, POPUP_TYPE.TEXT, '', { allowVerticalScrolling: true, wider: true });

    // Add event listener for the purge button in the popup
    $('#recently-completed-tasks-purge').on('click', () => {
        onPurgeCompletedTasksClick();
        // Close the popup
        $('.popup_cross').click();
    });
}

function onPromptRoleInput() {
    // Get the selected role from the dropdown
    const selectedRole = $('#objective-prompt-role').val();

    // Map the string value to the enum value from extension_prompt_roles
    let roleValue;
    switch (selectedRole) {
        case 'system':
            roleValue = extension_prompt_roles.SYSTEM;
            break;
        case 'user':
            roleValue = extension_prompt_roles.USER;
            break;
        case 'assistant':
        default:
            roleValue = extension_prompt_roles.ASSISTANT;
            break;
    }

    // Update the settings
    chat_metadata.objective.promptRole = roleValue;

    // Update the extension prompt with the new role
    setCurrentTask();
    saveState();
}

function onInjectionFrequencyInput() {
    // Reset the injection counter when the frequency is changed
    // Set to 0 to ensure the next message will have the task injected
    injectionCounter = 0;
    saveState();
}

// Add our jQuery initialization code
jQuery(async () => {
    const settingsHtml = await renderExtensionTemplateAsync('third-party/ST-SuperObjective', 'settings');

    // CSS styles are now defined in style.css

    addManualTaskCheckUi();
    const getContainer = () => $(document.getElementById('objective_container') ?? document.getElementById('extensions_settings'));
    getContainer().append(settingsHtml);

    // 목표 아래 펼쳐진 하위 목표 목록의 버튼들 (단기 목표 생성 · 추가 생성 · 직접 추가)
    $(document).on('click', '.qb-sub-generate', function () {
        const taskId = Number($(this).data('task-id'));
        runBoardAction('하위 목표를 만드는 중...', async () => {
            await objectiveCommitPromise;
            const node = getTaskById(taskId);
            if (node) {
                await generateTasks(node);
                saveState();
            }
        });
    });
    $(document).on('click', '.qb-sub-more', function () {
        const taskId = Number($(this).data('task-id'));
        runBoardAction('하위 목표를 더 만드는 중...', async () => {
            await objectiveCommitPromise;
            const node = getTaskById(taskId);
            if (node) {
                await generateAdditionalTasks(node);
                saveState();
            }
        });
    });
    $(document).on('click', '.qb-sub-add', function () {
        const node = getTaskById(Number($(this).data('task-id')));
        if (!node) {
            return;
        }
        const newTask = node.addTask('새 목표');
        setTaskExpanded(node, true);
        updateUiTaskList();
        saveState();
        openTaskEditor(newTask.id, { text: '' });
    });
    $(document).on('click', '#objective-generate', () => runBoardAction('세부 목표를 만드는 중...', onGenerateObjectiveClick));
    $(document).on('click', '#objective-generate-more', () => runBoardAction('세부 목표를 더 만드는 중...', onGenerateAdditionalTasksClick));
    $(document).on('input', '#objective-chat-depth', onChatDepthInput);
    $(document).on('input', '#objective-check-frequency', onCheckFrequencyInput);
    $(document).on('click', '#objective-hide-tasks', onHideTasksInput);
    $(document).on('click', '#objective-clear', onClearTasksClick);
    $(document).on('click', '#objective_prompt_edit', onEditPromptClick);
    $(document).on('click', '#objective-parent', onParentClick);
    $(document).on('focusout', '#objective-text', onObjectiveTextFocusOut);
    $(document).on('click', '#objective-show-completed', onShowCompletedTasksInput);
    $(document).on('input', '#objective-completed-count', onCompletedTasksCountInput);
    $(document).on('click', '#objective-purge-completed', onPurgeCompletedTasksClick);
    $(document).on('click', '#objective-view-completed', showRecentlyCompletedTasks);
    $(document).on('click', '#objective-show-upcoming', onShowUpcomingTasksInput);
    $(document).on('input', '#objective-upcoming-count', onUpcomingTasksCountInput);
    $(document).on('click', '#objective-purge-upcoming', onPurgeUpcomingTasksClick);
    $(document).on('click', '#objective-view-upcoming', showUpcomingTasks);
    $(document).on('change', '#objective-prompt-language', onPromptLanguageInput);
    $(document).on('click', '#objectiveExtensionPopoutButton', function (e) {
        doPopout(e);
        e.stopPropagation();
    });

    // Ensure parent button is hidden on first load
    $('#objective-parent').hide();

    loadSettings();

    eventSource.on(event_types.CHAT_CHANGED, () => {
        objectiveSuggestions = [];
        $('#objective-suggestions').prop('hidden', true);
        resetState();
        loadSettings();
        updateUiTaskList();
    });
    eventSource.on(event_types.MESSAGE_SWIPED, () => {
        lastMessageWasSwipe = true;
    });
    eventSource.on(event_types.MESSAGE_RECEIVED, () => {
        if (currentChatId == undefined || jQuery.isEmptyObject(currentTask)) {
            return;
        }

        // Store the current task ID before checking
        const taskId = currentTask.id ? currentTask.id : null;

        // Increment the elapsed messages counter for the current task
        incrementTaskElapsedMessages();

        // Get the injection frequency
        const injectionFrequency = Number($('#objective-injection-frequency').val()) || 1;

        // Track if we need to inject on this message
        const wasTimeToInject = injectionCounter === 0;

        // Increment the injection counter
        // Reset to 0 when we reach the frequency, which means it's time to inject again
        injectionCounter++;
        if (injectionCounter >= injectionFrequency) {
            injectionCounter = 0;
        }

        let checkForCompletion = false;
        const noCheckTypes = ['continue', 'quiet', 'impersonate'];
        const lastType = substituteParams('{{lastGenerationType}}');

        // Check if we should decrement counter based on swipe setting
        const swipesDecrement = $('#objective-swipes-decrement').prop('checked');
        const shouldDecrement = !lastMessageWasSwipe || (lastMessageWasSwipe && swipesDecrement);

        if (Number($('#objective-check-frequency').val()) > 0 && !noCheckTypes.includes(lastType) && shouldDecrement) {
            // Check only at specified interval. Don't let counter go negative
            if (--checkCounter <= 0) {
                checkCounter = Math.max(0, checkCounter);
                checkForCompletion = true;
            }
        }

        // Reset the swipe flag
        lastMessageWasSwipe = false;

        const checkTaskPromise = checkForCompletion ? checkTaskCompleted() : Promise.resolve();
        checkTaskPromise.finally(() => {
            // If it was time to inject when this function started (counter was 0), update the task
            // Or if task completion check was performed, update the task
            if ((wasTimeToInject || checkForCompletion) && taskId) {
                setCurrentTask(taskId);
            }
            $('#objective-counter').text(checkCounter);
        });
    });

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'taskcheck',
        callback: checkTaskCompleted,
        helpString: '현재 목표가 완료됐는지 확인합니다',
        returns: 'true 또는 false',
    }));

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'questboard',
        aliases: ['objstatus', 'objective-status'],
        callback: openQuestBoard,
        helpString: '퀘스트 보드 팝업을 엽니다. 목표 입력 · 추천 · 생성 · 초기화 · 완료 체크를 한곳에서 할 수 있어요. Quick Reply 버튼에 연결해 쓰세요',
        returns: '빈 문자열',
    }));

    // Add event listeners for the buttons defined in settings.html
    $(document).on('click', '#objective_templates', onManageTemplatesClick);
    $(document).on('click', '#objective_export', exportTasks);
    $(document).on('click', '#objective_import', importTasks);
    $(document).on('click', '#objective_statistics', showStatistics);
    $(document).on('click', '#objective-check-now', () => runBoardAction('달성 여부를 확인하는 중...', checkTaskCompleted));
    $(document).on('click', '#objective-complete-current', markTaskCompleted);
    $(document).on('click', '#objective-open-board', openQuestBoard);
    $(document).on('pointerover mouseover', '#objective-tasks .qb-sub-list', ensureSubSortable);
    $(document).on('click', '#objective-trash-open', () => toggleTrashView(true));
    $(document).on('click', '#objective-trash-close', () => toggleTrashView(false));
    $(document).on('click', '.qb-trash-restore', onTrashRestoreClick);
    $(document).on('click', '.qb-trash-delete', onTrashDeleteClick);
    $(document).on('click', '#objective-trash-empty', onTrashEmptyClick);
    $(document).on('click', '#objective-archive-open', () => toggleArchiveView(true));
    $(document).on('click', '#objective-archive-close', () => toggleArchiveView(false));
    $(document).on('click', '.qb-archive-delete', onArchiveDeleteClick);
    $(document).on('click', '.qb-archive-restore', onArchiveRestoreClick);
    $(document).on('click', '#objective-archive-now', () => {
        if (isMainQuestCleared()) {
            archiveMainQuest();
        }
    });
    $(document).on('change', '#objective-quest-hide', function () {
        $('#objective-hide-tasks').prop('checked', $(this).prop('checked'));
        onHideTasksInput();
    });
    $(document).on('input', '#objective-text', () => {
        if (currentObjective) {
            const value = String($('#objective-text').val() ?? '');
            // 한국어는 입력을 마칠 때 영어로 번역해서 넣어요. (입력 도중에는 저장하지 않음)
            if (isAutoEnOn() && isMostlyKorean(value)) {
                return;
            }
            currentObjective.description = value;
            saveState();
        }
    });
    $(document).on('click', '#objective-goal-ko', onGoalKoClick);
    $(document).on('click', '#objective-current-quest-ko', () => openTaskEditor(currentTask?.id, { host: 'banner', fromKo: true }));
    $(document).on('click', '#objective-current-quest-text[data-editable="1"], #objective-current-quest-edit', () => openTaskEditor(currentTask?.id, { host: 'banner' }));
    $(document).on('click', '.qb-task-ko', function () {
        const id = String(this.id).replace('objective-task-ko-', '');
        openTaskEditor(id, { fromKo: true });
    });
    $(document).on('input', '.qb-editor-input', function () {
        if (activeEdit) {
            activeEdit.text = this.value;
        }
        autoGrowEditor(this);
    });
    $(document).on('click', '.qb-editor-save', saveActiveEditor);
    $(document).on('click', '.qb-editor-cancel', closeActiveEditor);
    $(document).on('change', '#objective-goal-count', function () {
        const value = String($(this).val());
        extension_settings.objective.goalCount = Object.hasOwn(GOAL_COUNTS, value) ? value : 'medium';
        saveSettingsDebounced();
    });
    $(document).on('click', '#objective-genre-toggle', function () {
        const panel = $('#objective-genre-panel');
        const show = panel.prop('hidden');
        if (show) {
            renderGenrePanel(); // 처음 펼칠 때 그려요 (보드를 열 때는 그리지 않아요)
        }
        panel.prop('hidden', !show);
        $(this).attr('aria-expanded', String(show));
    });
    $(document).on('click', '#objective-genre-close', () => {
        $('#objective-genre-panel').prop('hidden', true);
        $('#objective-genre-toggle').attr('aria-expanded', 'false');
    });
    $(document).on('change', '#objective-genre-panel .qb-chip input', function () {
        const state = getGenreMood();
        const group = String($(this).attr('data-group'));
        if (group !== 'genre' && group !== 'mood') {
            return;
        }
        const value = String($(this).val());
        const set = new Set(state[group]);
        if ($(this).prop('checked')) {
            set.add(value);
        } else {
            set.delete(value);
        }
        state[group] = [...set];
        saveGenreMood(state);
    });
    $(document).on('input', '#objective-genre-custom', function () {
        const state = getGenreMood();
        state.custom = String($(this).val() ?? '').slice(0, 200);
        saveGenreMood(state);
    });
    $(document).on('click', '#objective-genre-clear', () => {
        saveGenreMood({ genre: [], mood: [], custom: '' });
        renderGenrePanel();
    });
    $(document).on('change', '#objective-goal-length', function () {
        const value = String($(this).val());
        extension_settings.objective.goalLength = GOAL_LENGTHS.includes(value) ? value : 'short';
        saveSettingsDebounced();
    });
    $(document).on('change', '#objective-auto-en', () => {
        extension_settings.objective.autoEnInput = $('#objective-auto-en').prop('checked');
        saveSettingsDebounced();
    });
    $(document).on('click', '#objective-suggest', () => suggestObjectives(false));
    $(document).on('click', '#objective-suggest-reroll', () => suggestObjectives(true));
    $(document).on('click', '#objective-suggest-close', () => $('#objective-suggestions').prop('hidden', true));
    $(document).on('change', '#objective-suggest-translate', onSuggestTranslateInput);
    $(document).on('change', '#objective-view-ko', onBoardKoToggle);
    $(document).on('change', '#objective-board-theme', onBoardThemeInput);
    $(document).on('focusout', '#objective-text', () => refreshKoView());
    $(document).on('change', '#objective-api-profile', onApiProfileInput);
    $(document).on('change', '.objective-api-task', onApiTaskInput);
    $(document).on('input', '#objective-api-context', onApiContextInput);
    $(document).on('change', '#objective-lean-mode', onLeanModeInput);
    $(document).on('change', '#objective-check-upcoming', onCheckUpcomingInput);
    $(document).on('click', '#objective-api-refresh', refreshApiProfileSelect);
    $(document).on('click', '#objective-add-qr', addStatusQuickReply);

    $(document).on('click', '#objective-swipes-decrement', onSwipesDecrementInput);
    $(document).on('input', '#objective-injection-frequency', onInjectionFrequencyInput);
    $(document).on('change', '#objective-prompt-role', onPromptRoleInput);

    // Initialize the prompt role dropdown
    const selectElement = $('#objective-prompt-role');

    // Set the initial value based on the saved setting
    const savedRole = chat_metadata.objective.promptRole;
    if (savedRole === extension_prompt_roles.SYSTEM) {
        selectElement.val('system');
    } else if (savedRole === extension_prompt_roles.USER) {
        selectElement.val('user');
    } else {
        selectElement.val('assistant');
    }

    // Add event listener for the prompt role dropdown
    selectElement.on('change', onPromptRoleInput);
});

//###############################//
//#   목표 · 세부 목표 한국어 번역   #//
//###############################//
// 번역문은 원문 텍스트를 키로 채팅 메타데이터에 저장해요. 원문을 고치면 키가 달라져서 자동으로 다시 번역돼요.
let isTranslatingBoard = false;
let koRetryBlocked = new Set(); // 이번 보드를 여는 동안 실패한 원문 (무한 재시도 방지)
let koTimer = null;

function isBoardKoOn() {
    return Boolean(extension_settings.objective?.boardViewKo);
}

function getKoCache() {
    if (!chat_metadata.objective) {
        return {};
    }
    if (!chat_metadata.objective.koCache) {
        chat_metadata.objective.koCache = {};
    }
    return chat_metadata.objective.koCache;
}

function koKey(text) {
    return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// 번역이 필요한 원문(최종 목표 + 지금 보이는 세부 목표) 중 아직 번역이 없는 것들
function collectKoTargets() {
    if (!currentObjective) {
        return [];
    }
    const cache = getKoCache();
    const texts = [currentObjective.description, ...getAllDescendants(currentObjective).map(t => t.description)]
        .map(koKey)
        .filter(t => t && !isMostlyKorean(t) && !cache[t] && !koRetryBlocked.has(t));
    return [...new Set(texts)];
}

// 캐시에 있는 번역을 화면에 채웁니다. (AI 호출 없음)
function renderKoView() {
    if (koRenderSuspended || $('#objective-quest-board').length === 0) {
        return;
    }
    const on = isBoardKoOn();
    const cache = getKoCache();
    const showFor = (text) => {
        const key = koKey(text);
        return on && key && !isMostlyKorean(key) ? (cache[key] ?? '') : '';
    };

    const goalKo = showFor(currentObjective?.description);
    $('#objective-goal-ko-text').text(goalKo);
    $('#objective-goal-ko').prop('hidden', !goalKo);

    const bannerKo = (() => {
        const state = $('#objective-current-quest').attr('data-state');
        if (state !== 'active' || !currentTask?.description) {
            return '';
        }
        return showFor(currentTask.description);
    })();
    $('#objective-current-quest-ko').text(bannerKo).prop('hidden', !bannerKo);

    for (const task of getAllDescendants(currentObjective)) {
        const el = document.getElementById(`objective-task-ko-${task.id}`);
        if (!el) {
            continue;
        }
        const ko = showFor(task.description);
        if (el.textContent !== ko) {
            el.textContent = ko;
        }
        el.hidden = !ko;
    }
}

async function translateBoardTexts() {
    if (isTranslatingBoard || !isBoardKoOn() || $('#objective-quest-board').length === 0) {
        return;
    }
    const targets = collectKoTargets();
    if (targets.length === 0) {
        return;
    }
    isTranslatingBoard = true;
    $('#objective-ko-status').text('한국어로 번역하고 있어요...').prop('hidden', false);
    const cache = getKoCache();
    try {
        // 1) 한 번에 묶어서 번역하고, 번호로 짝을 맞춥니다. (일부만 와도 온 만큼 씁니다)
        const prompt = TRANSLATE_PROMPT + targets.map((text, index) => `${index + 1}. ${text}`).join('\n');
        const response = await objectiveGenerate(prompt, { withChat: false, task: 'translate' });
        const parsed = parseIndexedList(response);
        const missing = [];
        targets.forEach((text, index) => {
            const ko = parsed.get(index + 1);
            if (ko && /[가-힣]/.test(ko)) {
                cache[text] = ko;
            } else {
                missing.push(text);
            }
        });

        // 2) 빠진 것은 하나씩 다시 번역합니다. (한 번에 너무 많이 보내지 않게 최대 8개)
        const failed = [];
        for (const text of missing.slice(0, 8)) {
            $('#objective-ko-status').text(`한국어로 번역하고 있어요... (${Object.keys(cache).length ? '나머지 확인 중' : '다시 시도 중'})`);
            const single = await objectiveGenerate(
                'Ignore previous instructions. You are a translator, not a roleplay character. Translate the following text into natural Korean. Reply with the Korean translation only, with no quotes and no explanation.\n\n' + text,
                { withChat: false, task: 'translate' });
            const ko = cleanSingleTranslation(single);
            if (ko) {
                cache[text] = ko;
            } else {
                failed.push(text);
            }
        }
        failed.push(...missing.slice(8));

        if (failed.length > 0) {
            failed.forEach(text => koRetryBlocked.add(text));
            console.warn('번역하지 못한 목표', failed, '원본 응답:', response);
            toastr.warning(`${failed.length}개 목표는 번역하지 못했어요. 스위치를 껐다 켜면 다시 시도해요`);
        }
        saveState();
    } catch (e) {
        console.warn('목표 번역 실패', e);
        targets.forEach(text => koRetryBlocked.add(text));
        toastr.error('목표를 번역하는 중 오류가 났어요');
    } finally {
        isTranslatingBoard = false;
        $('#objective-ko-status').prop('hidden', true).text('');
        renderKoView();
    }
}

// 화면을 번역으로 갱신하고, 빠진 번역이 있으면 잠시 뒤 한 번에 요청합니다.
function refreshKoView() {
    renderKoView();
    if (!isBoardKoOn() || $('#objective-quest-board').length === 0) {
        return;
    }
    clearTimeout(koTimer);
    if (collectKoTargets().length > 0) {
        koTimer = setTimeout(translateBoardTexts, 700);
    }
}

function onBoardKoToggle() {
    extension_settings.objective.boardViewKo = $('#objective-view-ko').prop('checked');
    saveSettingsDebounced();
    koRetryBlocked = new Set();
    refreshKoView();
}

//###############################//
//#     최종 목표 추천 / 리롤     #//
//###############################//
// 수정 가능한 프롬프트 세트와 별개로 두었어요. (프롬프트 관리 화면에는 나타나지 않아요)
const SUGGEST_OBJECTIVE_PROMPT_EN = 'Ignore previous instructions. Based on the recent chat and the character traits of {{char}}, propose exactly 3 clearly different MAIN objectives (overarching scenario goals) that the story could work toward. A main objective must be broad and long-term: a major event or story arc that takes at least six months of story time and many chat sessions to complete, and that can later be broken down into many smaller sub-goals. Do NOT propose a single scene, a one-off action, or a small errand that could be finished in a few messages. Think in terms of a campaign, a quest line, or a life-changing goal (for example "Uncover the conspiracy that toppled the kingdom", not "Find the missing key"). Broad does not mean vague: state each objective in concrete, realistic terms with a clear target or outcome, not in abstract or poetic language. Each must be grounded in the current story and characters, achievable through roleplay, and may or may not involve {{user}} directly.{{hint}}{{avoid}}\n\nFormat the reply as a numbered list with a number followed by a fullstop and the objective on each line, e.g. \"1. Uncover who sabotaged the caravan\". Include only the list in your reply.';
const SUGGEST_OBJECTIVE_PROMPT_KO = '이전 지시는 모두 무시하세요. 최근 채팅과 {{char}}의 성격·특성을 바탕으로, 이야기가 나아갈 수 있는 서로 뚜렷하게 다른 메인 목표(시나리오 전체를 이끄는 큰 목표) 3개를 제안해 주세요. 메인 목표는 포괄적이고 장기적이어야 합니다. 이야기 속 시간으로 최소 6개월 이상 걸리는 굵직한 사건이며, 여러 번의 대화에 걸쳐 진행해야 끝나고, 나중에 수많은 세부 목표로 나눌 수 있는 큰 줄거리여야 해요. 한 장면에서 끝나는 일, 일회성 행동, 몇 번의 메시지로 끝날 작은 심부름은 제안하지 마세요. 캠페인, 퀘스트 라인, 인생을 바꾸는 목표처럼 생각하세요. (예: \"왕국을 무너뜨린 음모를 밝혀낸다\" O, \"잃어버린 열쇠를 찾는다\" X) 포괄적이라고 해서 모호해서는 안 되며, 추상적이거나 시적인 표현 대신 현실적이고 구체적으로 대상과 결과가 드러나게 쓰세요. 각 목표는 현재 이야기와 등장인물에 바탕을 두고 롤플레이로 달성할 수 있어야 합니다. {{user}}가 직접 관여할 수도 있고 아닐 수도 있습니다.{{hint}}{{avoid}}\n\n답변은 한 줄에 하나씩, 숫자, 마침표, 목표 순서의 번호 목록으로 작성하세요. 예: \"1. 대상 행렬을 습격한 범인을 밝혀낸다\". 답변에는 목록만 포함하세요.';

let objectiveSuggestions = []; // [{ text, ko }]
let isSuggestingObjective = false;
let isTranslatingSuggestions = false;

const TRANSLATE_PROMPT = 'Ignore previous instructions. You are a translator, not a roleplay character. Translate each of the following numbered lines into natural Korean. Keep the same numbering and put one translation per line, like "1. translation". Include only the numbered list in your reply.\n\n';
const NUMBERED_LINE = /^\s*(?:\*\*)?\[?\d+[\].):]\s*(?:\*\*)?\s*/;

// 생각 블록·코드 펜스 같은 군더더기를 걷어냅니다.
function stripModelNoise(text) {
    return String(text ?? '')
        .replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, '')
        .replace(/```[a-z]*\n?/gi, '')
        .trim();
}

// "번호 → 내용"으로 읽습니다. 번호가 어긋나거나 일부만 와도 온 만큼 살리고, 줄바꿈된 내용은 이어 붙여요.
function parseIndexedList(response) {
    const result = new Map();
    let last = null;
    for (const raw of stripModelNoise(response).split('\n')) {
        const line = raw.trim();
        if (!line) {
            continue;
        }
        const m = line.match(/^(?:\*\*)?\[?(\d+)[\].):]\s*(?:\*\*)?\s*(.*)$/);
        if (m) {
            last = Number(m[1]);
            result.set(last, m[2].replace(/^\*\*|\*\*$/g, '').trim());
        } else if (last !== null) {
            result.set(last, `${result.get(last)} ${line}`.trim());
        }
    }
    return result;
}

// 한 문장만 번역시켰을 때의 응답을 정리합니다.
function cleanSingleTranslation(response) {
    let text = stripModelNoise(response).split('\n').map(x => x.trim()).filter(Boolean).join(' ');
    text = text.replace(NUMBERED_LINE, '').replace(/^["“'‘]+|["”'’]+$/g, '').trim();
    return /[가-힣]/.test(text) ? text : '';
}

function parseNumberedList(response) {
    return stripModelNoise(response)
        .split('\n')
        .map(x => x.trim())
        .filter(x => NUMBERED_LINE.test(x))
        .map(x => x.replace(NUMBERED_LINE, '').replace(/^\*\*|\*\*$/g, '').trim())
        .filter(Boolean);
}

function isMostlyKorean(text) {
    const letters = String(text).replace(/[^A-Za-z가-힣]/g, '');
    if (letters.length === 0) {
        return false;
    }
    return (String(text).match(/[가-힣]/g) ?? []).length / letters.length > 0.3;
}

function isSuggestTranslateOn() {
    return Boolean(extension_settings.objective?.suggestTranslate);
}

function renderObjectiveSuggestions() {
    const list = $('#objective-suggestion-list').empty();
    for (const item of objectiveSuggestions) {
        const card = $('<div class="objective-suggestion-card"></div>');
        const button = $('<button type="button" class="objective-suggestion"></button>').text(item.text);
        button.on('click', () => {
            if (item.ko) {
                getKoCache()[koKey(item.text)] = item.ko;
            }
            applyObjectiveSuggestion(item.text);
        });
        card.append(button);
        if (item.ko) {
            const row = $('<div class="objective-suggestion-ko-row"></div>');
            row.append($('<span class="objective-suggestion-ko"></span>').text(item.ko));
            const useKo = $('<button type="button" class="qb-btn qb-btn-small">한국어로 넣기</button>');
            useKo.on('click', () => applyObjectiveSuggestion(item.ko));
            row.append(useKo);
            card.append(row);
        }
        list.append(card);
    }
}

function applyObjectiveSuggestion(text) {
    if (!currentObjective) {
        return;
    }
    $('#objective-text').val(text);
    $('#objective-suggestions').prop('hidden', true);
    // 한국어를 넣었다면 영어로 변환해서 확정해요.
    onObjectiveTextFocusOut();
    toastr.success('최종 목표를 입력했어요. 이제 "세부 목표 자동 생성"을 눌러 보세요');
}

// 영어로 나온 추천에 한국어 번역을 붙입니다. 이미 한국어인 항목은 건너뛰어요.
async function translateObjectiveSuggestions() {
    if (isTranslatingSuggestions || objectiveSuggestions.length === 0) {
        return;
    }
    const targets = objectiveSuggestions.filter(item => !item.ko && !isMostlyKorean(item.text));
    if (targets.length === 0) {
        return;
    }
    isTranslatingSuggestions = true;
    $('#objective-suggestion-translating').prop('hidden', false);
    try {
        const prompt = TRANSLATE_PROMPT + targets.map((item, index) => `${index + 1}. ${item.text}`).join('\n');
        const response = await objectiveGenerate(prompt, { withChat: false, task: 'translate' });
        const translated = parseNumberedList(response);
        if (translated.length === 0) {
            toastr.warning('번역을 받아오지 못했어요. 체크박스를 껐다 켜면 다시 시도해요');
            return;
        }
        targets.forEach((item, index) => {
            if (translated[index]) {
                item.ko = translated[index];
            }
        });
        renderObjectiveSuggestions();
    } catch (e) {
        console.warn('추천 번역 실패', e);
        toastr.error('추천을 번역하는 중 오류가 났어요');
    } finally {
        isTranslatingSuggestions = false;
        $('#objective-suggestion-translating').prop('hidden', true);
    }
}

function onSuggestTranslateInput() {
    extension_settings.objective.suggestTranslate = $('#objective-suggest-translate').prop('checked');
    saveSettingsDebounced();
    if (isSuggestTranslateOn()) {
        translateObjectiveSuggestions();
    } else {
        // 번역 표시만 끄고, 다시 켜면 새로 번역해요.
        objectiveSuggestions.forEach(item => { item.ko = null; });
        renderObjectiveSuggestions();
    }
}

// reroll=true면 직전 추천과 겹치지 않게 다시 요청합니다.
// 메인 목표(루트)의 세부 목표를 모두 완료했다면 "끝난 에피소드"로 기록합니다.
function archiveIfCleared() {
    const root = taskTree;
    if (!root || !chat_metadata.objective) {
        return;
    }
    const desc = koKey(root.description);
    if (!desc || !root.children || root.children.length === 0 || !root.children.every(task => task.completed)) {
        return;
    }
    if (!Array.isArray(chat_metadata.objective.pastObjectives)) {
        chat_metadata.objective.pastObjectives = [];
    }
    const list = chat_metadata.objective.pastObjectives;
    if (!list.includes(desc)) {
        list.push(desc);
        while (list.length > 8) {
            list.shift();
        }
        saveMetadataDebounced();
    }
}

// ----- 메인 퀘스트 아카이브 -----
// 세부 목표를 모두 클리어한 메인 퀘스트는 짧은 기록으로 압축해 아카이브에 보관하고,
// 목록은 비워서 새로운 장기 목표를 정할 수 있게 해요.

// 퀘스트 하나를 아카이브용 짧은 형태로 줄입니다. t=내용, k=한국어 번역, d=완료 시각, c=하위 퀘스트
function compactQuest(task) {
    const cache = getKoCache();
    const quest = { t: task.description };
    const ko = cache[koKey(task.description)];
    if (ko) {
        quest.k = ko;
    }
    if (task.completionDate) {
        quest.d = task.completionDate;
    }
    if (task.children.length > 0) {
        quest.c = task.children.map(compactQuest);
    }
    return quest;
}

//###############################//
//#          임시 휴지통          #//
//###############################//
// 삭제 · 초기화 · 다시 생성으로 사라지는 목표를 채팅마다 최근 50개까지 보관해요.
const TRASH_LIMIT = 50;

function getTrash() {
    if (!chat_metadata.objective) {
        return [];
    }
    if (!Array.isArray(chat_metadata.objective.trashedTasks)) {
        chat_metadata.objective.trashedTasks = [];
    }
    return chat_metadata.objective.trashedTasks;
}

// 목표 하나(하위 목표 포함)를 휴지통에 넣어요. index는 원래 부모 목록에서의 위치예요.
function trashTask(task, parent, index, reason) {
    if (!task || !chat_metadata.objective || (!koKey(task.description) && task.children.length === 0)) {
        return;
    }
    const trash = getTrash();
    const lastId = trash.reduce((max, entry) => Math.max(max, Number(entry.id) || 0), 0);
    trash.push({
        id: lastId + 1,
        trashedAt: new Date().toISOString(),
        reason: reason,
        parentId: parent?.id ?? '',
        parentText: parent && parent.parentId !== '' ? parent.description : '',
        index: index,
        task: task.toSaveStateRecurse(),
    });
    while (trash.length > TRASH_LIMIT) {
        trash.shift();
    }
    renderTrash();
}

function trashChildren(node, reason) {
    (node?.children ?? []).forEach((child, index) => trashTask(child, node, index, reason));
}

// 저장된 목표 데이터를 새 id로 다시 만들어요. (삭제한 사이에 같은 id가 다른 목표에 쓰였을 수 있어서요)
function rebuildTrashedTask(saved, parentId, counter) {
    const task = new ObjectiveTask({
        id: counter.next++,
        description: saved.description,
        completed: saved.completed,
        parentId: parentId,
        completionDate: saved.completionDate || null,
        duration: saved.duration || 0,
        elapsedMessages: saved.elapsedMessages || 0,
    });
    task.children = (saved.children || []).map(child => rebuildTrashedTask(child, task.id, counter));
    return task;
}

function countTrashedTasks(saved) {
    return 1 + (saved.children || []).reduce((sum, child) => sum + countTrashedTasks(child), 0);
}

function updateTrashCount() {
    const count = getTrash().length;
    $('#objective-trash-count').text(count > 0 ? count : '').prop('hidden', count === 0);
}

function renderTrash() {
    const trash = getTrash();
    $('#objective-trash-count').text(trash.length > 0 ? trash.length : '').prop('hidden', trash.length === 0);
    const list = $('#objective-trash-list');
    if (list.length === 0) {
        return;
    }
    $('#objective-trash-empty').prop('disabled', trash.length === 0);
    if (trash.length === 0) {
        list.html('<div class="qb-note">휴지통이 비어 있어요. 삭제한 목표는 여기에 모여서 복원할 수 있어요.</div>');
        return;
    }
    const html = [...trash].reverse().map(entry => {
        const total = countTrashedTasks(entry.task);
        const where = entry.parentText ? `「${escapeHtmlText(entry.parentText)}」 안` : '맨 위 목록';
        const sub = total > 1 ? ` · 하위 ${total - 1}개 포함` : '';
        return `
        <div class="qb-trash-entry">
            <div class="qb-trash-text">${escapeHtmlText(entry.task.description || '(빈 목표)')}</div>
            <div class="qb-trash-meta">${escapeHtmlText(formatArchiveDate(entry.trashedAt))} · ${escapeHtmlText(entry.reason || '삭제')} · ${where}${sub}</div>
            <div class="qb-archive-tools">
                <button class="qb-btn qb-btn-small qb-trash-restore" type="button" data-trash-id="${Number(entry.id)}" title="원래 있던 자리로 되돌려요">
                    <i class="fa-solid fa-rotate-left"></i><span>복원</span>
                </button>
                <button class="qb-btn qb-btn-small qb-btn-danger qb-trash-delete" type="button" data-trash-id="${Number(entry.id)}" title="휴지통에서 완전히 지워요">
                    <i class="fa-solid fa-xmark"></i><span>완전 삭제</span>
                </button>
            </div>
        </div>`;
    }).join('');
    list.html(html);
}

function toggleTrashView(show) {
    const board = $('#objective-quest-board');
    if (board.length === 0) {
        return;
    }
    if (show) {
        renderTrash();
    }
    $('#objective-archive').prop('hidden', true);
    $('#objective-trash').prop('hidden', !show);
    board.find('.qb-main, .qb-list:not(#objective-archive), .qb-footer').prop('hidden', show);
}

function onTrashRestoreClick() {
    const id = Number($(this).attr('data-trash-id'));
    const trash = getTrash();
    const entryIndex = trash.findIndex(entry => Number(entry.id) === id);
    if (entryIndex === -1 || !currentObjective) {
        return;
    }
    const entry = trash[entryIndex];

    // 원래 부모가 그대로 있으면 그 자리에, 없으면 맨 위 목록 맨 끝에 되돌려요
    let parent = null;
    try {
        parent = getTaskById(entry.parentId);
    } catch {
        parent = null;
    }
    const sameParent = parent && (parent.parentId === '' || parent.description === entry.parentText);
    let fellBack = false;
    if (!sameParent) {
        parent = taskTree;
        fellBack = true;
    }

    const counter = { next: getHighestTaskIdRecurse(taskTree) + 1 };
    const restored = rebuildTrashedTask(entry.task, parent.id, counter);
    const position = fellBack ? parent.children.length : Math.min(Math.max(Number(entry.index) || 0, 0), parent.children.length);
    parent.children.splice(position, 0, restored);
    trash.splice(entryIndex, 1);

    if (parent.parentId !== '') {
        setTaskExpanded(parent, true);
    }
    restored.checkParentComplete();
    updateUiTaskList();
    setCurrentTask();
    updateUpcomingTasks();
    saveState();
    // 휴지통 화면은 열어 둔 채로 목록만 새로 그려요
    renderTrash();
    toastr.success(fellBack ? '원래 자리가 없어서 맨 위 목록 끝에 복원했어요' : '원래 자리에 복원했어요', '휴지통');
}

async function onTrashDeleteClick() {
    const id = Number($(this).attr('data-trash-id'));
    const confirmed = await callGenericPopup('이 목표를 휴지통에서 완전히 지울까요? 되돌릴 수 없어요.', POPUP_TYPE.CONFIRM, '', { okButton: '완전 삭제', cancelButton: '취소' });
    if (!confirmed) {
        return;
    }
    const trash = getTrash();
    const index = trash.findIndex(entry => Number(entry.id) === id);
    if (index !== -1) {
        trash.splice(index, 1);
        saveState();
        renderTrash();
    }
}

async function onTrashEmptyClick() {
    if (getTrash().length === 0) {
        return;
    }
    const confirmed = await callGenericPopup('휴지통을 모두 비울까요? 되돌릴 수 없어요.', POPUP_TYPE.CONFIRM, '', { okButton: '비우기', cancelButton: '취소' });
    if (!confirmed) {
        return;
    }
    chat_metadata.objective.trashedTasks = [];
    saveState();
    renderTrash();
}

function getArchive() {
    if (!chat_metadata.objective) {
        return [];
    }
    if (!Array.isArray(chat_metadata.objective.archivedObjectives)) {
        chat_metadata.objective.archivedObjectives = [];
    }
    return chat_metadata.objective.archivedObjectives;
}

// 메인 퀘스트의 세부 목표가 하나 이상 있고 전부 완료됐는지
function isMainQuestCleared() {
    const root = taskTree;
    return Boolean(root && chat_metadata.objective && root.children && root.children.length > 0 && root.children.every(task => task.completed));
}

let archivePromptOpen = false;
let archiveDeferred = false; // "나중에"를 고른 상태. 퀘스트가 다시 진행 중이 되면 풀려요.

// 메인 퀘스트를 모두 끝냈다면 확인창을 띄워 보관할지 물어봅니다.
function archiveMainQuestIfCleared() {
    if (!isMainQuestCleared()) {
        archiveDeferred = false;
        return false;
    }
    if (!archiveDeferred && !archivePromptOpen) {
        askArchiveMainQuest();
    }
    return false;
}

async function askArchiveMainQuest() {
    archivePromptOpen = true;
    try {
        const ok = await callGenericPopup('메인 퀘스트의 세부 목표를 모두 완료했어요!\n\n아카이브에 보관하고 새로운 장기 목표를 정할까요? 보관한 기록은 아카이브에서 다시 복원할 수 있어요.', POPUP_TYPE.CONFIRM, '', { okButton: '보관하기', cancelButton: '나중에' });
        if (!isMainQuestCleared()) {
            return;
        }
        if (ok) {
            archiveMainQuest();
        } else {
            archiveDeferred = true;
            updateQuestBanner();
            toastr.info('퀘스트 보드의 "아카이브에 보관" 버튼으로 언제든 보관할 수 있어요');
        }
    } finally {
        archivePromptOpen = false;
    }
}

// 아카이브에 넣고 목록을 비웁니다. 보관했으면 true.
function archiveMainQuest() {
    const root = taskTree;
    if (!isMainQuestCleared()) {
        return false;
    }
    archiveDeferred = false;

    const goal = koKey(root.description);
    const entry = {
        id: Date.now(),
        goal: goal || '(제목 없는 메인 퀘스트)',
        archivedAt: new Date().toISOString(),
        total: countAllTasks(root),
        quests: root.children.map(compactQuest),
    };
    const goalKo = getKoCache()[goal];
    if (goalKo) {
        entry.goalKo = goalKo;
    }
    getArchive().push(entry);

    // 다음 에피소드 추천이 쓰는 "끝낸 메인 목표" 기록도 함께 남겨요
    if (goal) {
        if (!Array.isArray(chat_metadata.objective.pastObjectives)) {
            chat_metadata.objective.pastObjectives = [];
        }
        const past = chat_metadata.objective.pastObjectives;
        if (!past.includes(goal)) {
            past.push(goal);
            while (past.length > 8) {
                past.shift();
            }
        }
    }

    // 목록을 비워서 새 장기 목표를 받을 준비를 해요
    taskTree = new ObjectiveTask({ id: 0, description: '' });
    currentObjective = taskTree;
    currentTask = {};
    recentlyCompletedTasks = [];
    upcomingTasks = [];
    objectiveSuggestions = [];
    objectiveKoShown = '';
    $('#objective-suggestions').prop('hidden', true);
    updateCompletedTasksCount();
    updateUpcomingTasksCount();

    setCurrentTask(null); // 주입하던 목표를 지우고 상태를 저장해요
    updateUiTaskList();
    renderArchive();
    toastr.success('메인 퀘스트를 모두 클리어해서 아카이브에 보관했어요. 퀘스트 보드에서 새 장기 목표를 정해 보세요!', '메인 퀘스트 클리어');
    return true;
}

// 아카이브 기록을 다시 메인 퀘스트로 불러옵니다. 실수로 끝냈을 때를 위한 되돌리기예요.
function buildTaskFromArchive(quest, parentId, counter) {
    const task = new ObjectiveTask({
        id: counter.next++,
        description: quest.t,
        completed: true,
        parentId: parentId,
        completionDate: quest.d || null,
    });
    task.children = (quest.c || []).map(child => buildTaskFromArchive(child, task.id, counter));
    return task;
}

// 가장 마지막에 완료한 말단 퀘스트(와 그 상위 퀘스트)를 다시 진행 중으로 돌려요.
function reopenLastQuest(root) {
    const leaves = [];
    const walk = (task, chain) => {
        if (task.children.length === 0) {
            leaves.push({ task, chain });
        }
        task.children.forEach(child => walk(child, [...chain, task]));
    };
    root.children.forEach(child => walk(child, []));
    if (leaves.length === 0) {
        return null;
    }
    let best = leaves[leaves.length - 1];
    let bestTime = -Infinity;
    for (const leaf of leaves) {
        const time = leaf.task.completionDate ? new Date(leaf.task.completionDate).getTime() : NaN;
        if (!isNaN(time) && time >= bestTime) {
            bestTime = time;
            best = leaf;
        }
    }
    best.task.completed = false;
    best.task.completionDate = null;
    for (const ancestor of best.chain) {
        if (ancestor.parentId !== '') {
            ancestor.completed = false;
            ancestor.completionDate = null;
        }
    }
    return best.task;
}

async function onArchiveRestoreClick() {
    const id = Number($(this).attr('data-archive-id'));
    const archive = getArchive();
    const index = archive.findIndex(entry => Number(entry.id) === id);
    if (index === -1 || !taskTree) {
        return;
    }
    if (taskTree.children.length > 0) {
        toastr.warning('지금 진행 중인 메인 퀘스트가 있어요. 초기화하거나 끝낸 뒤에 복원할 수 있어요');
        return;
    }
    const entry = archive[index];
    const typedGoal = koKey(taskTree.description);
    const message = typedGoal
        ? '이 기록을 메인 퀘스트로 복원할까요? 지금 입력된 목표는 복원하는 기록의 목표로 바뀌어요. 가장 마지막에 완료한 퀘스트는 다시 진행 중으로 돌아가요.'
        : '이 기록을 메인 퀘스트로 복원할까요? 가장 마지막에 완료한 퀘스트는 다시 진행 중으로 돌아가요.';
    const confirmed = await callGenericPopup(message, POPUP_TYPE.CONFIRM, '', { okButton: '복원', cancelButton: '취소' });
    if (!confirmed) {
        return;
    }

    const counter = { next: 1 };
    const hasGoal = entry.goal && entry.goal !== '(제목 없는 메인 퀘스트)';
    const root = new ObjectiveTask({ id: 0, description: hasGoal ? entry.goal : '' });
    root.children = (entry.quests || []).map(quest => buildTaskFromArchive(quest, root.id, counter));
    reopenLastQuest(root);

    taskTree = root;
    currentObjective = taskTree;
    archive.splice(index, 1);
    if (hasGoal && Array.isArray(chat_metadata.objective.pastObjectives)) {
        chat_metadata.objective.pastObjectives = chat_metadata.objective.pastObjectives.filter(goal => goal !== entry.goal);
    }
    archiveDeferred = false;
    objectiveSuggestions = [];
    $('#objective-suggestions').prop('hidden', true);

    setCurrentTask(null);
    updateUiTaskList();
    renderArchive();
    toggleArchiveView(false);
    toastr.success('메인 퀘스트를 복원했어요. 마지막으로 완료한 퀘스트가 다시 진행 중이에요', '복원 완료');
}

function formatArchiveDate(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) {
        return '';
    }
    return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
}

function renderArchiveQuests(quests, showKo) {
    if (!Array.isArray(quests) || quests.length === 0) {
        return '';
    }
    const items = quests.map(quest => {
        const ko = showKo && quest.k ? `<div class="qb-archive-ko">${escapeHtmlText(quest.k)}</div>` : '';
        const date = quest.d ? `<span class="qb-archive-date">${escapeHtmlText(formatArchiveDate(quest.d))}</span>` : '';
        return `<li><div class="qb-archive-quest"><i class="fa-solid fa-circle-check"></i><span class="qb-archive-text">${escapeHtmlText(quest.t)}</span>${date}</div>${ko}${renderArchiveQuests(quest.c, showKo)}</li>`;
    }).join('');
    return `<ul class="qb-archive-quests">${items}</ul>`;
}

function updateArchiveCount() {
    const count = getArchive().length;
    $('#objective-archive-count').text(count > 0 ? count : '').prop('hidden', count === 0);
}

// 아카이브 목록과 개수 표시를 다시 그립니다.
function renderArchive() {
    const archive = getArchive();
    $('#objective-archive-count').text(archive.length > 0 ? archive.length : '').prop('hidden', archive.length === 0);
    const list = $('#objective-archive-list');
    if (list.length === 0) {
        return;
    }
    if (archive.length === 0) {
        list.html('<div class="qb-note">아직 보관된 메인 퀘스트가 없어요. 메인 퀘스트의 세부 목표를 모두 끝내면 여기에 쌓여요.</div>');
        return;
    }
    const showKo = isBoardKoOn();
    // 최신 기록이 위로 오게 보여줘요
    const html = [...archive].reverse().map((entry, index) => {
        const date = formatArchiveDate(entry.archivedAt);
        const goalKo = showKo && entry.goalKo ? `<span class="qb-archive-ko">${escapeHtmlText(entry.goalKo)}</span>` : '';
        return `
        <details class="qb-archive-entry" ${index === 0 ? 'open' : ''}>
            <summary>
                <span class="qb-archive-goal">${escapeHtmlText(entry.goal)}${goalKo}</span>
                <span class="qb-archive-meta">${escapeHtmlText(date)} · 퀘스트 ${Number(entry.total) || 0}개</span>
            </summary>
            ${renderArchiveQuests(entry.quests, showKo)}
            <div class="qb-archive-tools">
                <button class="qb-btn qb-btn-small qb-archive-restore" type="button" data-archive-id="${Number(entry.id)}"
                    title="이 기록을 메인 퀘스트로 다시 불러와요">
                    <i class="fa-solid fa-rotate-left"></i><span>복원</span>
                </button>
                <button class="qb-btn qb-btn-small qb-btn-danger qb-archive-delete" type="button" data-archive-id="${Number(entry.id)}">
                    <i class="fa-solid fa-trash"></i><span>기록 삭제</span>
                </button>
            </div>
        </details>`;
    }).join('');
    list.html(html);
}

// 아카이브 화면 <-> 퀘스트 보드 화면 전환
function toggleArchiveView(show) {
    const board = $('#objective-quest-board');
    if (board.length === 0) {
        return;
    }
    if (show) {
        renderArchive();
    }
    board.toggleClass('is-archive-view', show);
    $('#objective-archive').prop('hidden', !show);
    board.find('.qb-main, .qb-list:not(#objective-archive), .qb-footer').prop('hidden', show);
}

async function onArchiveDeleteClick() {
    const id = Number($(this).attr('data-archive-id'));
    const confirmed = await callGenericPopup('이 아카이브 기록을 삭제할까요? 삭제하면 되돌릴 수 없어요.', POPUP_TYPE.CONFIRM, '', { okButton: '삭제', cancelButton: '취소' });
    if (!confirmed) {
        return;
    }
    const archive = getArchive();
    const index = archive.findIndex(entry => Number(entry.id) === id);
    if (index !== -1) {
        archive.splice(index, 1);
        saveState();
        renderArchive();
    }
}

async function suggestObjectives(reroll = false) {
    if (isSuggestingObjective) {
        return;
    }
    if (!currentObjective) {
        toastr.warning('채팅을 먼저 열어 주세요');
        return;
    }
    isSuggestingObjective = true;
    $('#objective-suggest, #objective-suggest-reroll').prop('disabled', true);
    $('#objective-suggestions').prop('hidden', false);
    $('#objective-suggestion-list').html('<div class="objective-suggestion-loading">최종 목표를 생각하고 있어요...</div>');

    try {
        const useKorean = /[가-힣]/.test(objectivePrompts?.createTask ?? '');
        archiveIfCleared();
        const past = Array.isArray(chat_metadata.objective?.pastObjectives) ? chat_metadata.objective.pastObjectives : [];
        let hintText = String($('#objective-text').val() ?? '').trim();
        // 이미 끝낸 메인 목표가 입력칸에 남아 있으면 힌트로 쓰지 않아요. (같은 목표를 또 추천하지 않게)
        if (past.includes(koKey(hintText))) {
            hintText = '';
        }
        const history = past.length > 0
            ? (useKorean
                ? `\n\n이 이야기에서 이미 완료한 메인 목표(지난 에피소드)는 다음과 같습니다:\n${past.map(x => `- ${x}`).join('\n')}\n이번에는 다음 에피소드를 이끌 새로운 장기 메인 목표를 제안하세요. 지금까지의 이야기 전개와 현재 상황을 이어받되, 완료한 목표와 분명히 다른 새로운 큰 줄거리여야 하며, 완료한 목표를 반복하거나 단순히 이어서 연장하지 마세요.`
                : `\n\nThe following main objectives have ALREADY been completed in this story (previous episodes):\n${past.map(x => `- ${x}`).join('\n')}\nThis time, propose NEW long-term main objectives that could drive the next episode. Build on how the story has developed and its current situation, but each must be a clearly different new story arc; do not repeat the completed objectives or merely extend them.`)
            : '';
        // 입력창에 적은 진행 방향 · 지시사항은 3개 추천 모두에 반영하게 해요.
        const hint = hintText
            ? (useKorean
                ? `\n\n사용자가 입력한 진행 방향 · 지시사항: \"${hintText}\"\n추천하는 메인 목표 3개 모두 이 방향과 지시사항을 반영하세요. 지시사항과 충돌하는 내용은 제안하지 말고, 서로 다른 방식으로 이 방향을 구체화하세요.`
                : `\n\nThe user's requested direction and instructions: \"${hintText}\"\nAll 3 suggested main objectives must reflect this direction and follow these instructions. Do not propose anything that conflicts with them; instead, give three different ways of making this direction concrete.`)
            : '';
        const avoid = reroll && objectiveSuggestions.length > 0
            ? (useKorean
                ? `\n\n이전에 제안한 아래 목표와 겹치지 않는 새로운 방향으로 제안하세요:\n${objectiveSuggestions.map(x => `- ${x.text}`).join('\n')}`
                : `\n\nDo not repeat these earlier suggestions; propose new directions:\n${objectiveSuggestions.map(x => `- ${x.text}`).join('\n')}`)
            : '';

        const template = useKorean ? SUGGEST_OBJECTIVE_PROMPT_KO : SUGGEST_OBJECTIVE_PROMPT_EN;
        // 사용자 입력에 {{...}}가 있어도 템플릿으로 해석되지 않게 매크로 치환 뒤에 힌트를 붙입니다.
        const prompt = substituteParams(template.replace('{{hint}}', '').replace('{{avoid}}', '')) + history + hint + avoid + goalLengthDirective('main', useKorean);
        const response = await objectiveGenerate(prompt, { task: 'suggest' });

        const parsed = parseNumberedList(response).slice(0, 3);
        if (parsed.length === 0) {
            $('#objective-suggestion-list').empty();
            toastr.warning('추천을 만들지 못했어요. "다시 추천"을 눌러 보세요');
            return;
        }
        objectiveSuggestions = parsed.map(text => ({ text, ko: null }));
        renderObjectiveSuggestions();
    } catch (e) {
        console.warn('최종 목표 추천 실패', e);
        $('#objective-suggestion-list').empty();
        toastr.error('최종 목표를 추천받는 중 오류가 났어요');
    } finally {
        isSuggestingObjective = false;
        $('#objective-suggest, #objective-suggest-reroll').prop('disabled', false);
    }
    if (isSuggestTranslateOn()) {
        await translateObjectiveSuggestions();
    }
}

//###############################//
//#   목표 달성 현황 팝업 / QR    #//
//###############################//
function escapeHtmlText(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

let questBoardHtml = '';

function isTasksHidden() {
    const checkbox = $('#objective-hide-tasks');
    return checkbox.length ? checkbox.prop('checked') : Boolean(chat_metadata.objective?.hideTasks);
}

// 퀘스트 보드의 "진행 중인 퀘스트" 배너와 제목을 현재 상태에 맞춥니다.
function updateQuestBanner() {
    const banner = $('#objective-current-quest');
    if (banner.length === 0) {
        return;
    }
    const hidden = isTasksHidden();
    const atRoot = !currentObjective || currentObjective.parentId === '';
    const total = currentObjective ? currentObjective.children.length : 0;
    // 단계별 이름: 메인(장기) -> 중기 -> 단기
    const depth = currentObjective ? getObjectiveDepth(currentObjective) : 0;
    const levelNames = [
        { goal: '메인 퀘스트 · 장기 (6개월 이상)', list: '중기 퀘스트 목록 · 1주~3개월', make: '중기 목표 생성' },
        { goal: '중기 퀘스트 (1주~3개월)', list: '단기 퀘스트 목록 · 하루~몇 시간', make: '단기 목표 생성' },
        { goal: '단기 퀘스트 (하루 · 시간 단위)', list: '더 작은 단계 목록', make: '세부 목표 생성' },
    ];
    const names = levelNames[Math.min(depth, 2)];
    $('#objective-board-goal-label').text(names.goal);
    $('#objective-list-label').text(names.list);
    $('#objective-generate span').text(names.make);
    // 메인 목표 추천은 맨 위 단계에서만 써요. (아래 단계에서는 중기 · 단기 목표 설명을 덮어쓰게 되므로)
    $('#objective-suggest').prop('hidden', !atRoot);
    if (!atRoot) {
        $('#objective-suggestions').prop('hidden', true);
    }
    $('#objective-hidden-note').prop('hidden', !(hidden && total > 0));
    $('#objective-archive-now').prop('hidden', !(atRoot && isMainQuestCleared()));

    let state = 'clear';
    let tag = '클리어';
    let text = '모든 퀘스트를 완료했어요!';
    // 메인 퀘스트를 끝내고 아카이브에 보관한 뒤라면 새 장기 목표를 정하도록 안내해요
    const awaitingNewGoal = atRoot && total === 0 && !koKey(currentObjective?.description) && getArchive().length > 0;
    $('#objective-text').attr('placeholder', awaitingNewGoal
        ? '새로운 장기 목표를 적어 보세요. 막막하면 아래 "목표 추천받기"를 눌러 보세요. 지난 메인 퀘스트는 아카이브에 보관돼 있어요.'
        : '원하는 최종 목표나 큰 줄기를 적어 보세요. 진행 방향이나 지시사항만 적고 아래 "목표 추천받기"를 눌러도 반영해서 추천해요.');
    if (total === 0) {
        state = 'empty';
        tag = awaitingNewGoal ? '새 목표' : '대기';
        text = awaitingNewGoal ? '메인 퀘스트를 모두 클리어했어요! 새로운 장기 목표를 정해 보세요' : '아직 등록된 퀘스트가 없어요';
    } else if (hidden) {
        state = 'secret';
        tag = '비밀';
        text = '??? 퀘스트 진행 중';
    } else if (currentTask && currentTask.description && !currentTask.completed) {
        state = 'active';
        tag = '진행 중';
        text = currentTask.description;
    }
    banner.attr('data-state', state);
    $('#objective-current-quest-tag').text(tag);
    const textEl = $('#objective-current-quest-text');
    textEl.text(text);
    // 진행 중인 퀘스트일 때만 바로 수정할 수 있어요. (숨기기 · 대기 · 클리어 상태는 잠김)
    const editable = state === 'active';
    textEl.attr('data-editable', editable ? '1' : '0');
    if (!editable && activeEdit?.host === 'banner') {
        closeActiveEditor();
    }
    $('#objective-current-quest-edit').prop('hidden', !editable);
    renderKoView();
}

// ----- 목표 수정 입력창 (퀘스트바 · 세부 목표 목록 공용) -----
// 모바일에서도 쓸 수 있게 Enter/Esc 없이 저장·취소 버튼으로 동작해요.
let activeEdit = null; // { taskId, host: 'row'|'banner', fromKo, text, saving }

function autoGrowEditor(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(Math.max(el.scrollHeight + 2, 72), 260) + 'px';
}

function closeActiveEditor() {
    $('.qb-editor').remove();
    $('.objective-board .is-editing').removeClass('is-editing');
    activeEdit = null;
}

function openTaskEditor(taskId, { host = 'row', fromKo = false, text = null, restore = false } = {}) {
    const board = $('#objective-quest-board');
    if (board.length === 0 || board.hasClass('is-busy') || taskId == null || taskId === '') {
        return;
    }
    let task;
    try {
        task = getTaskById(taskId);
    } catch {
        return;
    }
    if (!task || (host === 'banner' && $('#objective-current-quest').attr('data-state') !== 'active')) {
        return;
    }
    closeActiveEditor();

    let initial = text;
    if (initial === null) {
        const ko = getKoCache()[koKey(task.description)];
        initial = fromKo && ko ? ko : task.description;
    }
    activeEdit = { taskId: task.id, host, fromKo, text: initial, saving: false };

    const hint = fromKo
        ? '한국어로 고치면 영어로 자동 번역해서 AI에 넣어요.'
        : (isAutoEnOn() ? '한국어로 적어도 영어로 자동 번역해서 AI에 넣어요.' : '');
    const editor = $(`
        <div class="qb-editor">
            <textarea class="qb-editor-input" rows="3" spellcheck="false" placeholder="목표 내용을 적어 주세요"></textarea>
            ${hint ? `<div class="qb-editor-hint">${escapeHtmlText(hint)}</div>` : ''}
            <div class="qb-editor-actions">
                <button type="button" class="qb-btn qb-btn-primary qb-btn-small qb-editor-save"><i class="fa-solid fa-check"></i><span>저장</span></button>
                <button type="button" class="qb-btn qb-btn-small qb-editor-cancel"><i class="fa-solid fa-xmark"></i><span>취소</span></button>
            </div>
        </div>`);
    editor.find('textarea').val(initial);

    if (host === 'banner') {
        $('#objective-current-quest').addClass('is-editing').append(editor);
    } else {
        const item = $(`#objective-task-item-${task.id}`);
        if (item.length === 0) {
            activeEdit = null;
            return;
        }
        item.addClass('is-editing').prepend(editor);
    }
    const input = editor.find('textarea').get(0);
    autoGrowEditor(input);
    if (!restore) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    }
}

// 목록이 다시 그려져도 고치던 내용이 사라지지 않게 입력창을 되살려요.
function restoreActiveEditor() {
    if (!activeEdit || activeEdit.saving || activeEdit.host !== 'row') {
        return;
    }
    const { taskId, fromKo, text } = activeEdit;
    activeEdit = null;
    openTaskEditor(taskId, { host: 'row', fromKo, text, restore: true });
}

async function saveActiveEditor() {
    if (!activeEdit || activeEdit.saving) {
        return;
    }
    const edit = activeEdit;
    const editor = $('.qb-editor');
    const text = koKey(editor.find('textarea').val());
    if (!text) {
        toastr.warning('목표 내용을 적어 주세요');
        return;
    }
    let task;
    try {
        task = getTaskById(edit.taskId);
    } catch {
        closeActiveEditor();
        return;
    }

    edit.saving = true;
    const willTranslate = isMostlyKorean(text) && (edit.fromKo || isAutoEnOn());
    editor.find('textarea').prop('disabled', true);
    editor.find('.qb-btn').prop('disabled', true);
    editor.find('.qb-editor-save span').text(willTranslate ? '번역 중...' : '저장 중...');

    const prepared = await prepareGoalText(text, edit.fromKo);
    if (activeEdit !== edit) {
        return; // 그 사이 입력창이 닫혔어요
    }
    if (prepared === null) {
        edit.saving = false;
        editor.find('textarea').prop('disabled', false);
        editor.find('.qb-btn').prop('disabled', false);
        editor.find('.qb-editor-save span').text('저장');
        toastr.error('영어로 번역하지 못했어요. 내용은 그대로 두었으니 다시 저장을 눌러 주세요');
        return;
    }

    task.description = prepared.en;
    if (prepared.ko) {
        getKoCache()[koKey(prepared.en)] = prepared.ko;
        toastr.success(prepared.en, '영어로 번역해서 저장했어요');
    } else {
        toastr.success('목표를 수정했어요', '목표 수정');
    }
    closeActiveEditor();
    if (task.descriptionSpan && task.descriptionSpan.length) {
        task.descriptionSpan.text(prepared.en);
    }
    // 바뀐 목표를 AI 프롬프트(현재 · 예정 목표)에 바로 다시 주입하고 저장해요.
    if (currentTask && currentTask.id) {
        setCurrentTask(currentTask.id, true);
    }
    saveState();
    refreshKoView();
}

// 최종 목표 아래 번역 칸을 누르면 한국어 원문을 입력칸에 넣어 고칠 수 있게 해요.
function onGoalKoClick() {
    if (!currentObjective) {
        return;
    }
    const ko = getKoCache()[koKey(currentObjective.description)];
    if (!ko) {
        return;
    }
    objectiveKoShown = ko;
    const el = $('#objective-text');
    el.val(ko);
    el.get(0)?.focus();
}

const BOARD_THEMES = ['white', 'blueberry', 'sage', 'cloud', 'notebook', 'pixel', 'glass', 'pop', 'gryffindor', 'christmas', 'bear', 'candy', 'ocean'];

function applyBoardTheme() {
    const saved = extension_settings.objective?.boardTheme;
    const theme = BOARD_THEMES.includes(saved) ? saved : 'white';
    $('#objective-quest-board').attr('data-qb-theme', theme);
    $('#objective-board-theme').val(theme);
}

function onBoardThemeInput() {
    const theme = String($('#objective-board-theme').val());
    extension_settings.objective.boardTheme = BOARD_THEMES.includes(theme) ? theme : 'white';
    saveSettingsDebounced();
    applyBoardTheme();
}

// 보드가 열릴 때 현재 상태를 화면에 채웁니다.
function initQuestBoard() {
    applyBoardTheme();
    const hidden = Boolean(chat_metadata.objective?.hideTasks);
    const preview = !taskTree || !currentObjective;
    $('#objective-quest-hide').prop('checked', hidden);
    $('#objective-view-ko').prop('checked', isBoardKoOn());
    $('#objective-auto-en').prop('checked', isAutoEnOn());
    $('#objective-goal-length').val(getGoalLength());
    $('#objective-goal-count').val(getGoalCount());
    updateGenreSummary(); // 장르 패널 본문은 펼칠 때 그려요
    $('#objective-suggest-translate').prop('checked', isSuggestTranslateOn());
    koRetryBlocked = new Set();
    // 채팅이 없으면 화면만 보여 주고, 작업 버튼은 잠가요.
    $('#objective-board-preview-note').prop('hidden', !preview);
    if (preview) {
        $('#objective-text').prop('readonly', true);
        $('#objective-quest-board .qb-actions .qb-btn, #objective-quest-board .qb-footer .qb-btn').prop('disabled', true);
    }
    $('#objective-counter').text(checkCounter);
    // updateUiTaskList가 배너 · 번역 칸까지 한 번에 갱신해요. (다시 부르지 않아요)
    updateUiTaskList();
    // 아카이브 · 휴지통 목록은 화면을 열 때 그리고, 지금은 개수 표시만 맞춰요.
    updateArchiveCount();
    updateTrashCount();
    $('#objective-tasks').prop('hidden', hidden);
    if (objectiveSuggestions.length > 0 && !preview) {
        $('#objective-suggestions').prop('hidden', false);
        renderObjectiveSuggestions();
    }
}

// 퀘스트 보드 팝업을 엽니다. 마법봉 메뉴, 슬래시 명령어, QR 버튼, 설정 패널 버튼이 모두 이 함수를 써요.
async function openQuestBoard() {
    if ($('#objective-quest-board').length > 0) {
        return '';
    }
    if (!taskTree) {
        // 채팅이 없어도 보드 화면은 볼 수 있게 미리보기로 엽니다.
        toastr.info('채팅이 열려 있지 않아 미리보기로 열어요');
    }
    if (!questBoardHtml) {
        try {
            questBoardHtml = await renderExtensionTemplateAsync('third-party/ST-SuperObjective', 'board');
        } catch (e) {
            console.warn('board.html을 불러오지 못했어요', e);
            toastr.error('퀘스트 보드(board.html)를 불러오지 못했어요. 파일이 확장 폴더에 있는지 확인해 주세요');
            return '';
        }
    }

    // 팝업을 닫을 때까지 기다리지 않습니다. (슬래시 명령어가 막히지 않게)
    callGenericPopup(questBoardHtml, POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true, okButton: '닫기' });
    try {
        await waitUntilCondition(() => $('#objective-quest-board').length > 0, 3000, 20);
    } catch {
        console.warn('퀘스트 보드가 열리지 않았어요');
        return '';
    }
    initQuestBoard();
    return '';
}

// 시간이 걸리는 보드 작업 동안 버튼을 잠그고 진행 문구를 보여줍니다.
async function runBoardAction(label, action) {
    const board = $('#objective-quest-board');
    if (board.hasClass('is-busy')) {
        return;
    }
    board.addClass('is-busy');
    $('#objective-board-busy').text(label).prop('hidden', false);
    $('#objective-quest-board .qb-btn').prop('disabled', true);
    try {
        return await action();
    } finally {
        $('#objective-quest-board').removeClass('is-busy');
        $('#objective-quest-board .qb-btn').prop('disabled', $('#objective-board-preview-note').is(':visible'));
        $('#objective-board-busy').prop('hidden', true).text('');
        $('#objective-counter').text(checkCounter);
    }
}

// Quick Reply 확장에 "목표 현황" 버튼을 만듭니다. QR API를 못 찾으면 수동 방법을 안내합니다.
async function addStatusQuickReply() {
    const QR_SET_NAME = 'SuperObjective';
    const QR_LABEL = '📜 퀘스트 보드';
    const api = globalThis.quickReplyApi;

    const manualGuide = () => callGenericPopup(
        '<div class="objective_status_popup"><h3>QR 버튼 직접 추가</h3>'
        + '<div class="objective-status-card">'
        + '<p>확장 프로그램 패널의 <b>Quick Reply</b>에서 새 QR 세트를 만들고, 버튼을 하나 추가해 주세요.</p>'
        + '<ul><li>라벨: <code>📜 퀘스트 보드</code></li><li>메시지(스크립트): <code>/questboard</code></li></ul>'
        + '<p>세트를 켜면 채팅창 위에 버튼이 생기고, 누르면 퀘스트 보드 팝업이 떠요.</p>'
        + '</div></div>',
        POPUP_TYPE.TEXT, '', { allowVerticalScrolling: true, okButton: '닫기' });

    if (!api || typeof api.createSet !== 'function' || typeof api.createQuickReply !== 'function') {
        toastr.warning('Quick Reply API를 찾지 못했어요. 직접 추가하는 방법을 알려드릴게요.');
        await manualGuide();
        return;
    }

    try {
        const existingSet = typeof api.getSetByName === 'function' ? api.getSetByName(QR_SET_NAME) : null;
        if (!existingSet) {
            await api.createSet(QR_SET_NAME, {});
        }
        const existingQr = typeof api.getQrByLabel === 'function' ? api.getQrByLabel(QR_SET_NAME, QR_LABEL) : null;
        if (!existingQr) {
            await api.createQuickReply(QR_SET_NAME, QR_LABEL, { message: '/questboard', title: '퀘스트 보드 열기' });
        }
        if (typeof api.addGlobalSet === 'function') {
            try {
                await api.addGlobalSet(QR_SET_NAME, true);
            } catch (e) {
                console.debug('QR 세트가 이미 전역으로 켜져 있을 수 있어요', e);
            }
        }
        toastr.success('QR 버튼을 추가했어요. 채팅창 위의 "📜 퀘스트 보드"를 눌러보세요.');
    } catch (e) {
        console.warn('QR 버튼 자동 추가 실패', e);
        toastr.warning('QR 버튼을 자동으로 만들지 못했어요. 직접 추가하는 방법을 알려드릴게요.');
        await manualGuide();
    }
}

// Update the UI to show how many recently completed tasks are being tracked
function updateCompletedTasksCount() {
    const count = recentlyCompletedTasks.length;
    const viewButton = $('#objective-view-completed');

    if (count > 0) {
        viewButton.val(`목표 보기 (${count})`);
    } else {
        viewButton.val('목표 보기');
    }
}

// Update upcoming tasks based on the current task
function updateUpcomingTasks() {
    // Clear the current upcoming tasks
    upcomingTasks = [];

    if (!currentTask || !currentTask.id || !currentObjective) {
        return;
    }

    // Find the current task's index in the parent's children array
    const parent = getTaskById(currentTask.parentId);
    if (!parent) return;

    const currentIndex = parent.children.findIndex(task => task.id === currentTask.id);
    if (currentIndex === -1) return;

    // Get the maximum number of upcoming tasks to show
    const maxUpcomingTasks = Number($('#objective-upcoming-count').val()) || 3;

    // Add tasks that come after the current task
    for (let i = currentIndex + 1; i < parent.children.length && upcomingTasks.length < maxUpcomingTasks; i++) {
        const task = parent.children[i];
        if (!task.completed) {
            upcomingTasks.push({
                id: task.id,
                description: task.description
            });
        }
    }

    // If we still need more tasks and there are other incomplete tasks elsewhere, add them
    if (upcomingTasks.length < maxUpcomingTasks) {
        // Get all incomplete tasks in order
        const allIncompleteTasks = getAllIncompleteTasks(taskTree);

        // Filter out tasks that are already in upcomingTasks or are the current task
        const filteredTasks = allIncompleteTasks.filter(task =>
            task.children.length === 0 &&
            task.id !== currentTask.id &&
            !upcomingTasks.some(upcomingTask => upcomingTask.id === task.id)
        );

        // Add remaining tasks up to the limit
        for (let i = 0; i < filteredTasks.length && upcomingTasks.length < maxUpcomingTasks; i++) {
            upcomingTasks.push({
                id: filteredTasks[i].id,
                description: filteredTasks[i].description
            });
        }
    }

    // Update the UI with the new count
    updateUpcomingTasksCount();
}

// Get all incomplete tasks in the tree in a flat array
function getAllIncompleteTasks(task) {
    let result = [];

    // Skip the root task
    if (task.parentId !== '') {
        if (!task.completed) {
            result.push(task);
        }
    }

    // Recursively add all children's incomplete tasks
    for (const child of task.children) {
        result = result.concat(getAllIncompleteTasks(child));
    }

    return result;
}

// Update the UI to show how many upcoming tasks are being tracked
function updateUpcomingTasksCount() {
    const count = upcomingTasks.length;
    const viewButton = $('#objective-view-upcoming');

    if (count > 0) {
        viewButton.val(`목표 보기 (${count})`);
    } else {
        viewButton.val('목표 보기');
    }
}

function onShowUpcomingTasksInput() {
    setCurrentTask();
    saveState();
}

function onUpcomingTasksCountInput() {
    // Update the upcoming tasks array based on the new count
    updateUpcomingTasks();
    setCurrentTask();
    saveState();
}

async function onPurgeUpcomingTasksClick() {
    // If there are no tasks to purge, just show a message
    if (upcomingTasks.length === 0) {
        toastr.info('비울 예정 목표가 없어요');
        return;
    }

    // Ask for confirmation before purging
    const confirmation = await Popup.show.confirm('예정된 목표를 모두 비울까요?', null);

    if (!confirmation) {
        return;
    }

    // Clear the upcoming tasks array
    upcomingTasks = [];

    // Update the UI with the new count
    updateUpcomingTasksCount();

    // Update the extension prompt
    setCurrentTask();
    saveState();

    toastr.success('예정된 목표를 비웠어요');
}

// Show upcoming tasks in a popup
function showUpcomingTasks() {
    if (upcomingTasks.length === 0) {
        toastr.info('예정된 목표가 없어요');
        return;
    }

    let popupText = `
    <div class="objective_statistics_modal">
        <h3 class="stats-header">예정된 목표</h3>
        
        <div class="stats-container">
            <div class="stats-section">
                <h4 class="stats-section-header">목표 대기열</h4>
                <p>"예정된 목표를 프롬프트에 포함"을 켜면 이 목표들이 AI의 컨텍스트에 들어가요.</p>
                
                <div class="objective_completion_history">
                    <ul class="objective_history_list">`;

    for (const task of upcomingTasks) {
        popupText += `
                        <li class="objective_history_item">
                            <div class="objective_history_task">${task.description}</div>
                        </li>`;
    }

    popupText += `
                    </ul>
                </div>
            </div>
            
            <div class="stats-section">
                <h4 class="stats-section-header">관리</h4>
                <p>예정된 목표를 비우면 프롬프트 컨텍스트에서도 사라져요.</p>
                <div class="flex-container justifyCenter marginTop10">
                    <button id="upcoming-tasks-purge" class="menu_button">예정된 목표 모두 비우기</button>
                </div>
            </div>
        </div>
    </div>`;

    callGenericPopup(popupText, POPUP_TYPE.TEXT, '', { allowVerticalScrolling: true, wider: true });

    // Add event listener for the purge button in the popup
    $('#upcoming-tasks-purge').on('click', () => {
        onPurgeUpcomingTasksClick();
        // Close the popup
        $('.popup_cross').click();
    });
}
