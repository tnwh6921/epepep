// Audio Player and Recorder Module
// Handles audio playback, recording, and lightweight pitch visualization.

import { computePitchCurve, drawPitchCurve } from './pitch.js';
import { getSlicedAudioBlobUrl } from './audio-slicer.js';

const PITCH_AXIS_LABELS = [400, 300, 200, 100, 40];
const POINTS_PER_SYLLABLE = 20;
const MAX_CONCURRENT_PITCH_JOBS = 2;

function createPitchAxis() {
    const yAxis = document.createElement('div');
    yAxis.className = 'pitch-axis';
    yAxis.innerHTML = PITCH_AXIS_LABELS.map(freq => `<span>${freq}Hz</span>`).join('');
    return yAxis;
}

function createPitchCanvas(container) {
    container.classList.add('pitch-panel');
    container.appendChild(createPitchAxis());

    const chart = document.createElement('div');
    chart.className = 'pitch-chart';
    container.appendChild(chart);

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    chart.appendChild(canvas);
    return { canvas, chart };
}

function getDisplayPointBudget(jyutping) {
    const syllables = String(jyutping || '').trim().split(/\s+/).filter(Boolean).length;
    return Math.max(POINTS_PER_SYLLABLE, syllables * POINTS_PER_SYLLABLE);
}

function getTrackDuration(pitches) {
    if (Number.isFinite(pitches.durationSeconds)) return pitches.durationSeconds;
    const lastPoint = pitches[pitches.length - 1];
    return lastPoint ? lastPoint.time + 0.06 : 1;
}

export class AudioPlayer {
    constructor(options = {}) {
        this.mediaRecorder = null;
        this.audioChunks = [];
        this.isRecording = false;
        this.currentRecordingId = null;
        this.visualizationEnabled = options.visualizationEnabled !== false;
        
        this.simpleAudios = {};
        this.waveformObserver = null;
        this.pitchQueue = [];
        this.activePitchJobs = 0;
    }

    setVisualizationEnabled(isEnabled) {
        this.visualizationEnabled = isEnabled === true;
    }
    
    // Kept under the old public name because lesson and quiz modules call it.
    // Off-screen words create no canvas and run no F0 analysis.
    initializeWavesurfers() {
        if (!this.visualizationEnabled) return;

        if (!this.waveformObserver && 'IntersectionObserver' in window) {
            this.waveformObserver = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (!entry.isIntersecting) return;
                    this.waveformObserver.unobserve(entry.target);
                    this.queuePitchPanel(entry.target);
                });
            }, { rootMargin: '240px 0px', threshold: 0.01 });
        }

        document.querySelectorAll('.waveform').forEach((el) => {
            if (el.dataset.pitchState) return;
            el.dataset.pitchState = 'observed';
            if (this.waveformObserver) {
                this.waveformObserver.observe(el);
            } else {
                this.queuePitchPanel(el);
            }
        });
    }

    queuePitchPanel(el) {
        if (el.dataset.pitchState === 'queued' || el.dataset.pitchState === 'ready') return;
        el.dataset.pitchState = 'queued';
        this.pitchQueue.push(el);
        this.runPitchQueue();
    }

    runPitchQueue() {
        while (this.activePitchJobs < MAX_CONCURRENT_PITCH_JOBS && this.pitchQueue.length > 0) {
            const el = this.pitchQueue.shift();
            this.activePitchJobs++;
            this.initializePitchPanel(el).finally(() => {
                this.activePitchJobs--;
                this.runPitchQueue();
            });
        }
    }

    async initializePitchPanel(el) {
        const src = el.dataset.src;
        if (!src) return;

        const start = Number.parseFloat(el.dataset.start);
        const end = Number.parseFloat(el.dataset.end);
        const voice = el.dataset.voice || 'neutral';
        const jyutping = el.dataset.jyutping || '';
        el.dataset.pitchState = 'loading';

        let finalUrl = src;
        if (Number.isFinite(start) && Number.isFinite(end)) {
            try {
                finalUrl = await getSlicedAudioBlobUrl(src, start, end);
            } catch (error) {
                console.error('Slicing failed:', error);
            }
        }

        el.innerHTML = '';
        const { canvas, chart } = createPitchCanvas(el);

        try {
            const pitches = await computePitchCurve(finalUrl);
            const rect = chart.getBoundingClientRect();
            canvas.width = Math.max(1, Math.round(rect.width));
            canvas.height = Math.max(1, Math.round(rect.height));
            drawPitchCurve(canvas, pitches, getTrackDuration(pitches), voice, {
                maxPoints: getDisplayPointBudget(jyutping)
            });
            el.dataset.pitchState = 'ready';
        } catch (error) {
            console.error('Error drawing pitch curve:', error);
            chart.textContent = '音高圖未能載入';
            chart.classList.add('pitch-chart-error');
            el.dataset.pitchState = 'error';
        }
    }

    // Native Audio keeps playback independent from pitch-panel visibility.
    async playAudio(audioId, src, startTime, endTime) {
        Object.values(this.simpleAudios).forEach(audio => {
            if (audio && typeof audio.pause === 'function') audio.pause();
        });

        if (!src) return;
        let finalUrl = src;
        if (Number.isFinite(startTime) && Number.isFinite(endTime)) {
            finalUrl = await getSlicedAudioBlobUrl(src, startTime, endTime);
        }

        if (!this.simpleAudios[audioId]) this.simpleAudios[audioId] = new Audio(finalUrl);
        this.simpleAudios[audioId].currentTime = 0;
        this.simpleAudios[audioId].play().catch(() => {
            alert('播放失敗，請檢查錄音檔案：' + src);
        });
    }
    
    // Start/Stop recording audio
    async recordAudio(audioId) {
        if (this.isRecording) {
            if (this.currentRecordingId === audioId) {
                this.stopRecording();
                return;
            } else {
                this.stopRecording();
                // Wait briefly before starting a new one
                await new Promise(r => setTimeout(r, 300));
            }
        }
        
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    sampleRate: 44100
                } 
            });
            
            this.startRecording(stream, audioId);
            
        } catch (error) {
            console.error('Error accessing microphone:', error);
            this.showStatus(audioId, '無法存取麥克風設備', 'error');
        }
    }
    
    startRecording(stream, audioId) {
        this.audioChunks = [];
        this.currentRecordingId = audioId;
        this.isRecording = true;
        
        const options = { mimeType: 'audio/webm' };
        if (!MediaRecorder.isTypeSupported('audio/webm')) {
            options.mimeType = 'audio/mp4';
        }
        
        this.mediaRecorder = new MediaRecorder(stream, options);
        
        this.mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                this.audioChunks.push(event.data);
            }
        };
        
        this.mediaRecorder.onstop = () => {
            this.handleRecordingComplete(stream, audioId);
        };
        
        this.mediaRecorder.start();
        
        this.showStatus(audioId, '錄音中，再按一次停止', 'recording');
        this.updateRecordButton(audioId, true);
    }
    
    stopRecording() {
        if (!this.isRecording || !this.mediaRecorder) return;
        this.isRecording = false;
        this.setRecordButtonAvailability(this.currentRecordingId, false);
        this.mediaRecorder.stop();
    }
    
    handleRecordingComplete(stream, audioId) {
        stream.getTracks().forEach(track => track.stop());
        
        const audioBlob = new Blob(this.audioChunks, { 
            type: this.mediaRecorder.mimeType 
        });
        
        const audioUrl = URL.createObjectURL(audioBlob);
        
        this.updateRecordButton(audioId, false);
        this.hideStatus(audioId);
        this.setRecordButtonAvailability(audioId, false);
        this.renderRecordedAudio(audioId, audioUrl);
    }

    async renderRecordedAudio(audioId, audioUrl) {
        if (!this.visualizationEnabled) {
            this.renderRecordedAudioOnly(audioId, audioUrl);
            return;
        }

        const container = document.getElementById(`recording-attempts-${audioId}`);
        const item = container ? container.closest('.audio-practice-item') : null;
        
        if (container && item) {
            container.classList.remove('hidden');
            container.innerHTML = '';
            const attempt = document.createElement('div');
            attempt.className = 'recording-result recording-attempt';
            attempt.innerHTML = `
                <hr class="recording-divider">
                <div class="audio-panel-toolbar recorded-panel-toolbar">
                    <button type="button" class="btn-icon audio-action-button audio-play-button" title="播放錄音" aria-label="播放錄音">&#9654;</button>
                    <button type="button" class="btn-icon audio-action-button recording-delete-button" title="刪除錄音" aria-label="刪除錄音">&#128465;</button>
                </div>
                <div class="spectrogram"></div>
            `;
            container.appendChild(attempt);
            this.expandRecordingItem(item, container.children.length);
            const specDiv = attempt.querySelector('.spectrogram');
            const playButton = attempt.querySelector('.audio-play-button');
            const deleteButton = attempt.querySelector('.recording-delete-button');
            const { canvas, chart } = createPitchCanvas(specDiv);
            const samplePanel = document.getElementById(`waveform-${audioId}`);
            const pointBudget = getDisplayPointBudget(samplePanel ? samplePanel.dataset.jyutping : '');
            const recordingKey = `recording-${audioId}`;
            this.simpleAudios[recordingKey] = new Audio(audioUrl);
            const playRecording = () => {
                Object.values(this.simpleAudios).forEach(audio => {
                    if (audio && typeof audio.pause === 'function') audio.pause();
                });
                this.simpleAudios[recordingKey].currentTime = 0;
                this.simpleAudios[recordingKey].play().catch(() => alert('播放錄音失敗'));
            };
            playButton.onclick = playRecording;
            deleteButton.onclick = () => this.deleteRecording(audioId, audioUrl, recordingKey, container, item);

            try {
                const pitches = await computePitchCurve(audioUrl);
                const rect = chart.getBoundingClientRect();
                canvas.width = Math.max(1, Math.round(rect.width));
                canvas.height = Math.max(1, Math.round(rect.height));
                drawPitchCurve(canvas, pitches, getTrackDuration(pitches), 'neutral', {
                    maxPoints: pointBudget
                });
            } catch (error) {
                console.error('Error drawing recorded pitch curve:', error);
                chart.textContent = '音高圖未能載入';
                chart.classList.add('pitch-chart-error');
            }
        }
    }

    renderRecordedAudioOnly(audioId, audioUrl) {
        const container = document.getElementById(`recording-playback-container-${audioId}`);
        if (!container) return;

        container.classList.remove('hidden');
        container.innerHTML = '';
        const recordingKey = `recording-${audioId}`;
        this.simpleAudios[recordingKey] = new Audio(audioUrl);

        const playBtn = document.createElement('button');
        playBtn.className = 'btn-icon audio-action-button audio-only-playback-btn';
        playBtn.title = '播放錄音';
        playBtn.setAttribute('aria-label', '播放錄音');
        playBtn.innerHTML = '&#9654;';
        playBtn.onclick = () => {
            Object.values(this.simpleAudios).forEach(audio => {
                if (audio && typeof audio.pause === 'function') audio.pause();
            });
            this.simpleAudios[recordingKey].currentTime = 0;
            this.simpleAudios[recordingKey].play().catch(() => {
                alert('播放錄音失敗');
            });
        };

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn-icon audio-action-button recording-delete-button';
        deleteBtn.title = '刪除錄音';
        deleteBtn.setAttribute('aria-label', '刪除錄音');
        deleteBtn.innerHTML = '&#128465;';

        const attempt = document.createElement('div');
        attempt.className = 'recording-attempt audio-only-attempt';
        const toolbar = document.createElement('div');
        toolbar.className = 'audio-panel-toolbar recorded-panel-toolbar';
        toolbar.appendChild(playBtn);
        toolbar.appendChild(deleteBtn);
        attempt.appendChild(toolbar);
        container.appendChild(attempt);
        const item = container.closest('.audio-practice-item');
        if (item) this.expandRecordingItem(item, container.children.length);
        deleteBtn.onclick = () => this.deleteRecording(audioId, audioUrl, recordingKey, container, item);
    }

    expandRecordingItem(item) {
        item.classList.add('has-recording');
        item.classList.add('attempt-span-2');
        item.style.setProperty('--panel-count', '2');
    }

    deleteRecording(audioId, audioUrl, recordingKey, container, item) {
        const audio = this.simpleAudios[recordingKey];
        if (audio) audio.pause();
        delete this.simpleAudios[recordingKey];
        URL.revokeObjectURL(audioUrl);
        container.innerHTML = '';
        container.classList.add('hidden');
        if (item) {
            item.classList.remove('has-recording', 'attempt-span-2');
            item.style.removeProperty('--panel-count');
        }
        this.setRecordButtonAvailability(audioId, true);
        this.hideStatus(audioId);
    }

    setRecordButtonAvailability(audioId, isAvailable) {
        const button = document.querySelector(`button[data-record-button="${audioId}"]`);
        if (button) button.disabled = !isAvailable;
    }

    hideStatus(audioId) {
        const statusDiv = document.getElementById(`recording-status-${audioId}`);
        if (!statusDiv) return;
        statusDiv.classList.add('hidden');
        statusDiv.textContent = '';
    }
    
    updateRecordButton(audioId, isRecording) {
        const statusDiv = document.getElementById(`recording-status-${audioId}`);
        if (!statusDiv) return;
        const itemDiv = statusDiv.parentElement;
        const btns = itemDiv.querySelectorAll(`button[data-record-button="${audioId}"], button`);
        
        btns.forEach(btn => {
            if (btn.dataset.recordButton === audioId || btn.textContent.includes('錄音') || btn.textContent.includes('停止')) {
                if (isRecording) {
                    btn.classList.add('recording');
                    btn.innerHTML = '&#9632;';
                    btn.title = '停止錄音';
                    btn.setAttribute('aria-label', '停止錄音');
                } else {
                    btn.classList.remove('recording');
                    btn.innerHTML = btn.dataset.defaultLabel || '&#9679;';
                    btn.title = '錄音';
                    btn.setAttribute('aria-label', '錄音');
                }
            }
        });
    }
    
    showStatus(audioId, message, type = 'info') {
        const statusDiv = document.getElementById(`recording-status-${audioId}`);
        if (!statusDiv) return;
        
        statusDiv.classList.remove('hidden');
        statusDiv.textContent = message;
        
        statusDiv.style.color = type === 'error' ? 'var(--error)' : 
                                 type === 'success' ? 'var(--success)' : 
                                 type === 'recording' ? 'var(--primary-color)' :
                                 'var(--text-secondary)';
        
        statusDiv.style.fontWeight = type === 'recording' ? '600' : 'normal';
    }
}

export default AudioPlayer;
