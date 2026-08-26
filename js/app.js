// Main Application Entry Point
// Loads lesson cards on the home page

import { loadLessonsData } from './data-loader.js?v=20260827f';
import {
    getOfflineMessage,
    isHomepageVisible,
    isSiteActive,
    loadExperimentConfig,
    renderExperimentNotice,
    resolveFullAccess
} from './experiment-config.js';
import { initLanguageToggle } from './translator.js';
import { translateDOM } from './dom-translator.js';

const HOME_PREFERENCES_KEY = 'toneduck-course-preferences';

// Initialize the application
document.addEventListener('DOMContentLoaded', async () => {
    let fullAccessToken = '';
    let fullAccessMode = 'full-viz';
    const preferences = loadHomePreferences(new URLSearchParams(window.location.search));
    initializeHomeControls(preferences, () => {
        updateLessonCardLinks({ fullAccessToken, fullAccessMode, preferences });
    });

    try {
        const experimentConfig = await loadExperimentConfig();
        const fullAccess = await resolveFullAccess(experimentConfig, new URLSearchParams(window.location.search));
        fullAccessToken = fullAccess.ok ? fullAccess.token : '';
        fullAccessMode = fullAccess.ok ? fullAccess.mode : 'full-viz';

        if (!fullAccess.ok && (!isSiteActive(experimentConfig) || !isHomepageVisible(experimentConfig))) {
            renderExperimentNotice(getOfflineMessage(experimentConfig));
            initLanguageToggle();
            translateDOM(document.body);
            return;
        }
    } catch (error) {
        console.error('Error loading experiment config:', error);
        renderExperimentNotice('ToneDuck is currently offline.');
        return;
    }

    await loadLessonCards({ fullAccessToken, fullAccessMode, preferences });
    
    initLanguageToggle();
    translateDOM(document.body);
    
    window.addEventListener('languageChanged', () => {
        translateDOM(document.body);
    });
});

// Load and display lesson cards on home page
async function loadLessonCards(options = {}) {
    const container = document.getElementById('lessonsContainer');
    
    if (!container) return;
    
    try {
        const lessons = await loadLessonsData();
        
        if (!lessons || lessons.length === 0) {
            container.innerHTML = '<p>No lessons available yet. Please check back later.</p>';
            return;
        }
        
        container.innerHTML = '';
        
        lessons.forEach((lesson, index) => {
            const card = createLessonCard(lesson, index + 1, options);
            container.appendChild(card);
        });
        
    } catch (error) {
        console.error('Error loading lessons:', error);
        container.innerHTML = '<p>Error loading lessons. Please refresh the page.</p>';
    }
}

// Create a lesson card element
function createLessonCard(lesson, lessonNumber, options = {}) {
    const card = document.createElement('a');
    card.href = buildLessonHref(lessonNumber, options);
    card.className = 'lesson-card fade-in';
    card.dataset.lessonNumber = String(lessonNumber);
    
    card.innerHTML = `
        <span class="lesson-number">${String(lessonNumber).padStart(2, '0')}</span>
        <span class="lesson-card-content">
            <span class="lesson-card-label">單元 ${lessonNumber}</span>
            <h3>${lesson.title}</h3>
            <p>${lesson.description}</p>
        </span>
        <span class="lesson-card-arrow" aria-hidden="true">→</span>
    `;
    
    return card;
}

function buildLessonHref(lessonNumber, options = {}) {
    const params = new URLSearchParams({ lesson: String(lessonNumber) });

    const visualizationEnabled = options.preferences?.visualization !== false;
    const exercisesEnabled = options.preferences?.exercises !== false;

    if (!visualizationEnabled || options.fullAccessMode === 'no-viz') {
        params.set('mode', 'no-viz');
    }

    if (!exercisesEnabled) {
        params.set('exercises', 'off');
    }

    if (options.fullAccessToken) {
        params.set('fullAccess', options.fullAccessToken);
    }

    return `lesson.html?${params.toString()}`;
}

function loadHomePreferences(urlParams) {
    try {
        const stored = JSON.parse(localStorage.getItem(HOME_PREFERENCES_KEY) || '{}');
        return {
            visualization: urlParams.get('mode') === 'no-viz' ? false : stored.visualization !== false,
            exercises: urlParams.get('exercises') === 'off' ? false : stored.exercises !== false
        };
    } catch {
        return { visualization: true, exercises: true };
    }
}

function initializeHomeControls(preferences, onChange) {
    const visualizationToggle = document.getElementById('visualizationToggle');
    const exercisesToggle = document.getElementById('exercisesToggle');
    const loginButton = document.getElementById('loginButton');

    if (visualizationToggle) visualizationToggle.checked = preferences.visualization;
    if (exercisesToggle) exercisesToggle.checked = preferences.exercises;

    const save = () => {
        preferences.visualization = visualizationToggle ? visualizationToggle.checked : true;
        preferences.exercises = exercisesToggle ? exercisesToggle.checked : true;
        try {
            localStorage.setItem(HOME_PREFERENCES_KEY, JSON.stringify(preferences));
        } catch {
            // The URL still carries the selected options when storage is unavailable.
        }
        onChange();
    };

    visualizationToggle?.addEventListener('change', save);
    exercisesToggle?.addEventListener('change', save);
    loginButton?.addEventListener('click', () => {
        alert('登入功能即將開放');
    });
}

function updateLessonCardLinks(options) {
    document.querySelectorAll('.lesson-card[data-lesson-number]').forEach(card => {
        card.href = buildLessonHref(Number(card.dataset.lessonNumber), options);
    });
}

// Export for testing
export { loadLessonCards, createLessonCard };
