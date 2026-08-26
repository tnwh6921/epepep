// Lesson Page Controller
// Handles loading and displaying lesson content dynamically based on modules

import { loadLessonsData } from './data-loader.js?v=20260827f';
import { createQuiz } from './quiz.js';
import { renderColourColour, renderColourPuzzle, renderColourMC } from './colour-game.js?v=20260827h';
import { AudioPlayer } from './audio.js';
import {
    getOfflineMessage,
    loadExperimentConfig,
    renderExperimentNotice,
    resolveLessonAccess,
    shouldHideQuizzesAndGames
} from './experiment-config.js';
import { initLanguageToggle } from './translator.js';
import { translateDOM } from './dom-translator.js';

let currentLesson = null;
let currentLessonNumber = 1;
let totalLessons = 5;
let experimentState = {
    training: false,
    mode: 'full-viz',
    hideQuizzesAndGames: false,
    showExercises: true,
    fullAccess: false,
    fullAccessToken: ''
};
const audioPlayer = new AudioPlayer();

// Expose functions globally for inline handlers
window.playAudio = (audioId, src, startTime, endTime) => audioPlayer.playAudio(audioId, src, startTime, endTime);
window.recordAudio = (audioId) => audioPlayer.recordAudio(audioId);
window.playSequence = (audioIds, srcs) => audioPlayer.playSequence(audioIds, srcs);
window.initWavesurfers = () => audioPlayer.initializeWavesurfers();

document.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);

    try {
        const experimentConfig = await loadExperimentConfig();
        const access = await resolveLessonAccess(experimentConfig, urlParams);

        if (!access.ok) {
            renderExperimentNotice(access.message || getOfflineMessage(experimentConfig));
            initLanguageToggle();
            translateDOM(document.body);
            return;
        }

        experimentState = {
            training: access.training,
            mode: access.mode,
            hideQuizzesAndGames: urlParams.get('exercises') === 'off' ||
                (access.fullAccess ? false : shouldHideQuizzesAndGames(experimentConfig)),
            showExercises: urlParams.get('exercises') !== 'off',
            fullAccess: access.fullAccess === true,
            fullAccessToken: access.token || ''
        };
        currentLessonNumber = access.lessonNumber;
        audioPlayer.setVisualizationEnabled(experimentState.mode !== 'no-viz');

        applyExperimentShell();
    } catch (error) {
        console.error('Error loading experiment config:', error);
        renderExperimentNotice('ToneDuck is currently offline.');
        return;
    }
    
    await loadLesson(currentLessonNumber);
    setupNavigation();
    initLanguageToggle();
    
    window.addEventListener('languageChanged', () => {
        translateDOM(document.body);
    });
});

async function loadLesson(lessonNumber) {
    try {
        const lessons = await loadLessonsData();
        totalLessons = lessons.length;
        
        if (lessonNumber < 1 || lessonNumber > totalLessons) {
            showError('無此單元');
            return;
        }
        
        currentLesson = lessons[lessonNumber - 1];
        currentLessonNumber = lessonNumber;
        
        renderLesson();
    } catch (error) {
        console.error('Error loading lesson:', error);
        showError('加載單元內容失敗');
    }
}

function renderLesson() {
    if (!currentLesson) return;
    
    document.getElementById('lessonTitle').textContent = currentLesson.title || `單元 ${currentLessonNumber}`;
    document.title = `${currentLesson.title} - ToneDuck: 廣東話聲調練習平台`;
    
    const container = document.getElementById('dynamicContent');
    container.innerHTML = '';
    
    if (currentLesson.description) {
        const descDiv = document.createElement('section');
        descDiv.className = 'lesson-objectives';
        descDiv.innerHTML = `
            <h1 class="learning-objectives-title">學習目標</h1>
            <p>${currentLesson.description}</p>
        `;
        container.appendChild(descDiv);
    }
    
    if (currentLesson.modules) {
        let currentColourSection = null;
        let currentRevisionSection = null;

        currentLesson.modules.forEach((module, idx) => {
            if (shouldSkipModule(module)) {
                currentColourSection = null;
                currentRevisionSection = null;
                return;
            }

            const isColourModule = ['Colour_colour', 'Colour_puzzle', 'Colour_MC'].includes(module.type);
            const belongsToRevision = module.sectionRole === 'revision-audio' && currentRevisionSection;
            
            let section;
            
            if (belongsToRevision) {
                currentColourSection = null;
                section = currentRevisionSection;
            } else if (isColourModule) {
                currentRevisionSection = null;
                if (!currentColourSection) {
                    currentColourSection = document.createElement('section');
                    currentColourSection.className = 'section content-box mb-3 fade-in';
                    
                    const h2 = document.createElement('h2');
                    h2.textContent = module.title || '填色遊戲';
                    currentColourSection.appendChild(h2);
                    
                    container.appendChild(currentColourSection);
                }
                section = currentColourSection;
            } else {
                currentColourSection = null;
                currentRevisionSection = null;
                section = document.createElement('section');
                section.className = 'section content-box fade-in';
                if (module.sectionRole) section.classList.add(module.sectionRole);
                
                if (module.title) {
                    const h2 = document.createElement('h2');
                    h2.textContent = module.title;
                    section.appendChild(h2);
                }
                container.appendChild(section);
            }

            switch(module.type) {
                case 'Content':
                    section.innerHTML += `<p>${module.data.replace(/\n/g, '<br>')}</p>`;
                    break;
                case 'Revision':
                    section.classList.add('revision-section');
                    section.innerHTML += `<p>${module.data.replace(/\n/g, '<br>')}</p>`;
                    currentRevisionSection = section;
                    break;
                case 'AudioPractice':
                    section.appendChild(renderAudioPractice(module, idx));      
                    break;
                case 'Quiz':
                    section.appendChild(createQuiz(module, idx));
                    break;
                case 'Colour_colour':
                    module.hideTitle = true;
                    section.appendChild(renderColourColour(module, idx));       
                    break;
                case 'Colour_puzzle':
                    module.hideTitle = true;
                    section.appendChild(renderColourPuzzle(module, idx));       
                    break;
                case 'Colour_MC':
                    module.hideTitle = true;
                    section.appendChild(renderColourMC(module, idx));
                    break;
                case 'Colour_Q':
                    const placeholder = document.createElement('p');
                    placeholder.style.color = "var(--text-secondary)";
                    placeholder.textContent = "(內容備用)";
                    section.appendChild(placeholder);
                    break;
            }
        });
    }

    updateNavigationButtons();
    translateDOM(document.body);

    // Observe pitch panels; only cards near the viewport are rendered.
    if (experimentState.mode !== 'no-viz') {
        setTimeout(() => audioPlayer.initializeWavesurfers(), 200);
    }
}

function shouldSkipModule(module) {
    const hiddenExperimentModules = ['Quiz', 'Colour_colour', 'Colour_puzzle', 'Colour_MC'];

    if (experimentState.hideQuizzesAndGames && hiddenExperimentModules.includes(module.type)) {
        return true;
    }

    return experimentState.training && module.type === 'Link';
}

function renderAudioPractice(module, moduleIdx) {
    const container = document.createElement('div');
    
    // Check if the module data has groups (like for grouped double syllabary)
    if (module.groups) {
        module.groups.forEach((group, groupIdx) => {
            const groupTitle = document.createElement('h3');
            groupTitle.textContent = group.title;
            groupTitle.className = 'tone-group-title';
            container.appendChild(groupTitle);
            
            const grid = document.createElement('div');
            grid.className = 'audio-practice-grid';
            
            group.items.forEach((item, itemIdx) => {
                const audioId = `m${moduleIdx}-g${groupIdx}-i${itemIdx}`;
                const itemDiv = document.createElement('div');
                itemDiv.className = 'audio-item audio-practice-item';
                
                itemDiv.innerHTML = buildAudioPracticeItemHTML(item, audioId, module, true, experimentState.mode !== 'no-viz');
                grid.appendChild(itemDiv);
            });
            container.appendChild(grid);
        });
        return container;
    }

    const grid = document.createElement('div');
    grid.className = 'audio-practice-grid';
    
    // If double character (Prac_Disyl), the audio visualization will show for the combination
    (module.items || []).forEach((item, itemIdx) => {
        const audioId = `m${moduleIdx}-i${itemIdx}`;
        const itemDiv = document.createElement('div');
        itemDiv.className = 'audio-item audio-practice-item';
        
        itemDiv.innerHTML = buildAudioPracticeItemHTML(item, audioId, module, true, experimentState.mode !== 'no-viz');
        grid.appendChild(itemDiv);
    });
    
    return grid;
}

function buildAudioPracticeItemHTML(item, audioId, module, isCompact = false, useVisualization = true) {
    const btnLabelRec = '&#9679;';
    const voice = normalizeVoice(item.voice);
    const voiceLabel = voice === 'male' ? '男聲' : voice === 'female' ? '女聲' : '';
    const voiceBadge = voiceLabel ? `<span class="voice-badge voice-${voice}">${voiceLabel}</span>` : '';
    const jyutping = item.jyutping || '';
    const formattedJyutping = formatJyutping(jyutping);
    const sampleDisplay = useVisualization
        ? `
        <div class="waveform" id="waveform-${audioId}" data-src="${item.audioFile}" data-start="${item.startTime !== undefined ? item.startTime : ''}" data-end="${item.endTime !== undefined ? item.endTime : ''}" data-voice="${voice}" data-jyutping="${jyutping}" role="img" aria-label="${item.character} 音高曲線"></div>
        `
        : `
        <div class="audio-only-sample">
            <span>錄音示例</span>
        </div>
        `;
    const recordingDisplay = module.subType !== 'Content_Mono'
        ? (useVisualization
            ? `
        <div class="recording-attempts hidden" id="recording-attempts-${audioId}"></div>
        `
            : `
        <div class="hidden recording-attempts audio-only-recording" id="recording-playback-container-${audioId}"></div>
        `)
        : '';

    return `
        <div class="audio-header">
            <div class="audio-heading">
                <h4>${item.character}</h4>
                <div class="audio-meta-row">
                    <div class="audio-romanization">${formattedJyutping}</div>
                    ${voiceBadge}
                </div>
            </div>
        </div>
        <div class="audio-visuals" id="audio-visuals-${audioId}">
            <div class="audio-sample-panel">
                <div class="audio-panel-toolbar">
                    <button type="button" class="btn-icon audio-action-button audio-play-button voice-play-button voice-${voice}" title="播放示範" aria-label="播放示範" onclick="window.playAudio('${audioId}', '${item.audioFile}', ${item.startTime !== undefined ? item.startTime : 'null'}, ${item.endTime !== undefined ? item.endTime : 'null'})">
                        &#9654;
                    </button>
                    ${module.subType !== 'Content_Mono' ? `
                    <button type="button" class="btn-icon audio-action-button audio-record-button" title="錄音" aria-label="錄音" data-record-button="${audioId}" data-default-label="${btnLabelRec}" onclick="window.recordAudio('${audioId}')">
                        ${btnLabelRec}
                    </button>
                    ` : ''}
                </div>
                ${sampleDisplay}
            </div>
            ${recordingDisplay}
        </div>
        <div id="recording-status-${audioId}" class="recording-status hidden"></div>
    `;
}

function formatJyutping(jyutping) {
    return String(jyutping).replace(/([1-6])(?=\s|$)/g, '<strong class="jyutping-tone">$1</strong>');
}

function normalizeVoice(voice) {
    const normalized = String(voice || '').trim().toLowerCase();
    if (normalized === 'm') return 'male';
    if (normalized === 'f') return 'female';
    return normalized === 'male' || normalized === 'female' ? normalized : '';
}

function applyExperimentShell() {
    document.body.dataset.experimentMode = experimentState.mode;

    if (experimentState.fullAccess) {
        document.body.classList.add('full-access-mode');
        const backLink = document.querySelector('.back-link');
        if (backLink) backLink.href = buildLessonHref('index');
        return;
    }

    if (!experimentState.training) return;

    document.body.classList.add('training-mode');

    const headerNav = document.querySelector('.lesson-header-nav');
    const lessonNav = document.querySelector('.lesson-nav');

    if (headerNav) headerNav.classList.add('hidden');
    if (lessonNav) lessonNav.classList.add('hidden');
}

function setupNavigation() {
    if (experimentState.training) return;

    const prevBtn = document.getElementById('prevLesson');
    const nextBtn = document.getElementById('nextLesson');
    
    prevBtn.addEventListener('click', () => {
        if (currentLessonNumber > 1) {
            window.location.href = buildLessonHref(currentLessonNumber - 1);
        }
    });
    
    nextBtn.addEventListener('click', () => {
        if (currentLessonNumber < totalLessons) {
            window.location.href = buildLessonHref(currentLessonNumber + 1);
        }
    });
}

function buildLessonHref(lessonNumber) {
    if (lessonNumber === 'index') {
        const params = new URLSearchParams();
        if (experimentState.mode === 'no-viz') {
            params.set('mode', 'no-viz');
        }
        if (!experimentState.showExercises) {
            params.set('exercises', 'off');
        }
        if (experimentState.fullAccessToken) {
            params.set('fullAccess', experimentState.fullAccessToken);
        }
        return params.toString() ? `index.html?${params.toString()}` : 'index.html';
    }

    const params = new URLSearchParams({ lesson: String(lessonNumber) });

    if (experimentState.mode !== 'full-viz') {
        params.set('mode', experimentState.mode);
    }

    if (!experimentState.showExercises) {
        params.set('exercises', 'off');
    }

    if (experimentState.fullAccessToken) {
        params.set('fullAccess', experimentState.fullAccessToken);
    }

    return `lesson.html?${params.toString()}`;
}

function updateNavigationButtons() {
    document.getElementById('prevLesson').disabled = currentLessonNumber <= 1;
    document.getElementById('nextLesson').disabled = currentLessonNumber >= totalLessons;
}

function showError(message) {
    const main = document.querySelector('main');
    if (main) {
        main.innerHTML = `
            <div class="content-box text-center" style="padding: 2rem;">
                <h2 style="color: var(--error);">錯誤</h2>
                <p>${message}</p>
                <a href="index.html" style="display: inline-block; margin-top: 1rem;">
                    <button>返回首頁</button>
                </a>
            </div>
        `;
    }
}
