export function renderColourColour(module, idx) {
    const container = document.createElement('div');
    container.className = 'colour-keys-container';
    
    const keysDiv = document.createElement('div');
    keysDiv.className = 'colour-key-list';

    const paletteLabel = document.createElement('span');
    paletteLabel.className = 'colour-palette-label';
    paletteLabel.textContent = '調色';
    keysDiv.appendChild(paletteLabel);
    
    // global variable to keep palette for the page
    window.colourGamePalette = [];
    window.colourGameToneNumbers = [];
    window.colourGameColourIndex = 0;

    const selectPaletteIndex = (index) => {
        window.colourGameColourIndex = index;
        keysDiv.querySelectorAll('.colour-key').forEach((key) => {
            const isActive = Number(key.dataset.colourIndex) === index;
            key.classList.toggle('active', isActive);
            key.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    };
    window.setColourGameColourIndex = selectPaletteIndex;
    
    module.colors.forEach((col, i) => {
        if (col && col.trim() !== '') {
            const toneNum = i + 1;
            window.colourGamePalette.push(col.trim());
            window.colourGameToneNumbers.push(toneNum);
            
            const paletteIndex = window.colourGamePalette.length - 1;
            const keyBox = document.createElement('button');
            keyBox.type = 'button';
            keyBox.className = 'colour-key';
            keyBox.dataset.colourIndex = String(paletteIndex);
            keyBox.setAttribute('aria-pressed', paletteIndex === 0 ? 'true' : 'false');
            if (paletteIndex === 0) keyBox.classList.add('active');
            keyBox.onclick = () => {
                selectPaletteIndex(paletteIndex);
            };
            
            const label = document.createElement('span');
            label.textContent = `第${toneNum}調`;
            
            const colorRect = document.createElement('span');
            colorRect.className = 'colour-swatch';
            colorRect.style.backgroundColor = col.trim();
            
            keyBox.appendChild(label);
            keyBox.appendChild(colorRect);
            keysDiv.appendChild(keyBox);
        }
    });

    const clearButton = document.createElement('button');
    clearButton.type = 'button';
    clearButton.className = 'colour-key colour-clear-key';
    clearButton.title = '清除顏色';
    clearButton.setAttribute('aria-label', '清除顏色');
    clearButton.setAttribute('aria-pressed', 'false');
    clearButton.dataset.colourIndex = String(window.colourGamePalette.length);
    clearButton.innerHTML = '<span aria-hidden="true">&#9003;</span>';
    clearButton.onclick = () => {
        selectPaletteIndex(window.colourGamePalette.length);
    };
    keysDiv.appendChild(clearButton);
    
    container.appendChild(keysDiv);
    return container;
}

export function renderColourPuzzle(module, idx) {
    const container = document.createElement('div');
    container.className = 'colour-puzzle-container';
    
    const gameHeader = document.createElement('div');
    gameHeader.className = 'colour-game-header';
    const hint = document.createElement('p');
    hint.className = 'section-hint';
    hint.textContent = '點字填色；重複點擊可切換顏色。把字拖到喇叭可聆聽。';
    gameHeader.appendChild(hint);

    const boardCharacters = Array.from(module.board || []);
    const palette = window.colourGamePalette || [];
    const toneNumbers = window.colourGameToneNumbers || [];
    const distinctByCharacter = new Map((module.distinct_items || []).map(item => [item.character, item]));
    const uniqueCharacters = [...new Set(boardCharacters.filter(Boolean))];
    const getCharacterTone = (char) => {
        const item = distinctByCharacter.get(char);
        const match = String(item ? item.jyutping : '').match(/([1-6])(?:\s|$)/);
        return match ? Number(match[1]) : null;
    };
    // Empty workbook colours mean that tone is a distractor in this lesson.
    const targetCharacters = uniqueCharacters.filter(char => toneNumbers.includes(getCharacterTone(char)));
    const totalCharacters = targetCharacters.length;
    const progress = document.createElement('div');
    progress.className = 'colour-progress';
    progress.innerHTML = `
        <span class="colour-progress-count">0 / ${totalCharacters}</span>
        <span class="colour-progress-track"><span></span></span>
    `;
    gameHeader.appendChild(progress);
    container.appendChild(gameHeader);

    const feedback = document.createElement('div');
    feedback.className = 'colour-game-feedback hidden';
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    container.appendChild(feedback);

    const gameArea = document.createElement('div');
    gameArea.className = 'colour-game-area';
    const boardList = document.createElement('div');
    boardList.className = 'colour-board-list';

    const colourByCharacter = new Map();

    const applyCharacterColour = (char, colourIndex) => {
        const background = colourIndex === palette.length ? '' : palette[colourIndex];
        boardList.querySelectorAll(`[data-character="${CSS.escape(char)}"]`).forEach((cell) => {
            cell.style.backgroundColor = background;
            cell.dataset.colourIndex = String(colourIndex);
        });
        if (colourIndex === palette.length) {
            colourByCharacter.delete(char);
        } else {
            colourByCharacter.set(char, colourIndex);
        }
        const count = targetCharacters.filter(target => colourByCharacter.has(target)).length;
        progress.querySelector('.colour-progress-count').textContent = `${count} / ${totalCharacters}`;
        progress.querySelector('.colour-progress-track span').style.width = `${totalCharacters ? (count / totalCharacters) * 100 : 0}%`;
        updateGameFeedback();
    };

    const updateGameFeedback = () => {
        const hasCompletedTargets = targetCharacters.every(char => colourByCharacter.has(char));
        if (!hasCompletedTargets) {
            feedback.className = 'colour-game-feedback hidden';
            feedback.textContent = '';
            return;
        }

        const hasNoColouredDistractors = [...colourByCharacter.keys()].every(char => targetCharacters.includes(char));
        const targetColoursAreCorrect = targetCharacters.every((char) => {
            const selectedIndex = colourByCharacter.get(char);
            return getCharacterTone(char) === toneNumbers[selectedIndex];
        });
        const isCorrect = hasNoColouredDistractors && targetColoursAreCorrect;

        feedback.className = `colour-game-feedback ${isCorrect ? 'correct' : 'incorrect'}`;
        feedback.textContent = isCorrect ? '全部正確！' : '未完全正確，再檢查調色。';
    };

    let selectedCharacter = '';
    const selectCharacter = (char) => {
        if (!distinctByCharacter.has(char)) return;
        selectedCharacter = char;
        dropTarget.dataset.character = char;
        dropTarget.setAttribute('aria-label', `播放${char}的讀音`);
        dropTarget.classList.remove('voice-male', 'voice-female');
        const voice = normalizeVoice(distinctByCharacter.get(char).voice);
        if (voice) dropTarget.classList.add(`voice-${voice}`);
    };
    const playCharacter = (char) => {
        const item = distinctByCharacter.get(char);
        if (!item) return;
        selectCharacter(char);
        window.playAudio(`distinct-${idx}-${char}`, item.audioFile, item.startTime, item.endTime);
    };

    const dropTarget = document.createElement('button');
    dropTarget.type = 'button';
    dropTarget.className = 'pronunciation-drop';
    dropTarget.innerHTML = '<span aria-hidden="true">&#128266;</span>';
    dropTarget.title = '把字拖到這裡播放讀音';
    dropTarget.setAttribute('aria-label', '把字拖到這裡播放讀音');
    dropTarget.ondragover = (event) => {
        event.preventDefault();
        dropTarget.classList.add('drag-over');
    };
    dropTarget.ondragleave = () => dropTarget.classList.remove('drag-over');
    dropTarget.ondrop = (event) => {
        event.preventDefault();
        dropTarget.classList.remove('drag-over');
        playCharacter(event.dataTransfer.getData('text/plain'));
    };
    dropTarget.onclick = () => {
        if (selectedCharacter) playCharacter(selectedCharacter);
    };

    for (let blockStart = 0; blockStart < boardCharacters.length; blockStart += 64) {
        const boardDiv = document.createElement('div');
        boardDiv.className = 'colour-board';
        const block = boardCharacters.slice(blockStart, blockStart + 64);
        while (block.length < 64) block.push('');

        block.forEach((char) => {
        const cell = document.createElement('button');
        cell.className = 'colour-cell';
        cell.type = 'button';
        if (!char) {
            cell.classList.add('colour-cell-empty');
            cell.disabled = true;
            boardDiv.appendChild(cell);
            return;
        }
        cell.dataset.character = char;
        cell.dataset.colourIndex = String(palette.length);
        cell.textContent = char;
        cell.draggable = true;
        cell.ondragstart = (event) => {
            selectCharacter(char);
            event.dataTransfer.setData('text/plain', char);
        };
        
        cell.onclick = (e) => {
            e.preventDefault();
            selectCharacter(char);
            if (palette.length === 0) return;
            const selectedIndex = Number.isInteger(window.colourGameColourIndex)
                ? window.colourGameColourIndex
                : 0;
            const currentIndex = colourByCharacter.get(char);
            const nextIndex = selectedIndex === palette.length
                ? palette.length
                : Number.isInteger(currentIndex)
                    ? (currentIndex + 1) % palette.length
                    : selectedIndex;
            if (typeof window.setColourGameColourIndex === 'function') {
                window.setColourGameColourIndex(nextIndex);
            }
            applyCharacterColour(char, nextIndex);
        };
        
        boardDiv.appendChild(cell);
        });
        boardList.appendChild(boardDiv);
    }
    
    gameArea.appendChild(boardList);
    gameArea.appendChild(dropTarget);
    container.appendChild(gameArea);

    return container;
}

export function renderColourMC(module, idx) {
    const quizDiv = document.createElement('div');
    quizDiv.className = 'quiz fade-in mb-3';
    quizDiv.id = `cquiz-${idx}`;

    const question = document.createElement('div');
    question.className = 'quiz-question';
    question.textContent = module.question || "圖案是甚麼？";
    quizDiv.appendChild(question);

    const optionsContainer = document.createElement('div');
    optionsContainer.className = 'quiz-options quiz-options-grid';

    let isSubmitted = false;

    module.options.forEach((option, index) => {
        const voice = normalizeVoice(option.voice);
        const optWrapper = document.createElement('div');
        optWrapper.className = 'quiz-option quiz-option-card';
        optWrapper.id = `cquiz-${idx}-option-${index}`;

        const specWrapper = document.createElement('div');
        specWrapper.id = `cquiz-${idx}-spec-${index}`;
        specWrapper.className = 'hidden';

        specWrapper.dataset.html = `
            <div class="waveform compact-waveform" id="waveform-cq${idx}-o${index}" data-src="${option.audioFile}" data-start="${option.startTime !== undefined ? option.startTime : ''}" data-end="${option.endTime !== undefined ? option.endTime : ''}" data-voice="${voice}" data-jyutping="${option.jyutping || ''}"></div>
        `;

        const audioBtn = document.createElement('button');
        audioBtn.className = `btn-icon audio-action-button quiz-audio-btn voice-play-button voice-${voice}`;
        audioBtn.title = '播放示範';
        audioBtn.setAttribute('aria-label', '播放示範');
        audioBtn.onclick = (e) => {
            e.stopPropagation();
            window.playAudio(`cq${idx}-o${index}`, option.audioFile, option.startTime, option.endTime);
        };
        audioBtn.innerHTML = `&#9654;`;

        const selectBtn = document.createElement('button');
        selectBtn.className = 'btn-icon quiz-choice-btn';
        selectBtn.textContent = option.character;
        selectBtn.id = `cquiz-${idx}-selectbtn-${index}`;

        const resultJyutping = document.createElement('div');
        resultJyutping.id = `cquiz-${idx}-jyutping-${index}`;
        resultJyutping.className = 'hidden';
        resultJyutping.style.color = 'var(--text-secondary)';
        resultJyutping.textContent = option.jyutping;
        
        const feedback = document.createElement('div');
        feedback.id = `cquiz-${idx}-feedback`;
        feedback.className = 'quiz-feedback hidden';
        
        selectBtn.onclick = () => {
            if (isSubmitted) return;

            const isCorrect = index === module.correctAnswer;

            if (isCorrect) {
                isSubmitted = true;
                optWrapper.classList.add('correct');

                module.options.forEach((_, i) => {
                    const sBtn = document.getElementById(`cquiz-${idx}-selectbtn-${i}`);
                    const optJy = document.getElementById(`cquiz-${idx}-jyutping-${i}`);
                    const optSp = document.getElementById(`cquiz-${idx}-spec-${i}`);

                    if (sBtn) sBtn.disabled = true;
                    if (optJy) optJy.classList.remove('hidden');
                    if (optSp && optSp.classList.contains('hidden')) {
                        optSp.classList.remove('hidden');
                        optSp.innerHTML = optSp.dataset.html;
                    }
                });
                
                if (window.initWavesurfers) {
                    setTimeout(() => window.initWavesurfers(), 50);
                }

                feedback.classList.remove('hidden');
                feedback.className = 'quiz-feedback correct';
                feedback.textContent = '✓ 答對了！恭喜！';
                quizDiv.appendChild(feedback);
                
            } else {
                optWrapper.classList.add('incorrect');
                feedback.classList.remove('hidden');
                feedback.className = 'quiz-feedback incorrect';
                feedback.textContent = '請再次聆聽錄音並選擇正確答案。';
                quizDiv.appendChild(feedback);
            }
        };

        const optionRow = document.createElement('div');
        optionRow.className = 'quiz-option-row';
        optionRow.appendChild(selectBtn);
        optionRow.appendChild(audioBtn);

        optWrapper.appendChild(optionRow);
        optWrapper.appendChild(specWrapper);
        optWrapper.appendChild(resultJyutping);

        optionsContainer.appendChild(optWrapper);
    });

    quizDiv.appendChild(optionsContainer);
    return quizDiv;
}

function normalizeVoice(voice) {
    const normalized = String(voice || '').trim().toLowerCase();
    if (normalized === 'm') return 'male';
    if (normalized === 'f') return 'female';
    return normalized === 'male' || normalized === 'female' ? normalized : '';
}
