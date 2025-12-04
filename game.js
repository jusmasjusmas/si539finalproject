
(() => {
  'use strict';

  /* DOM references */
  const startScreen = document.getElementById('start-screen');
  const gameScreen = document.getElementById('game-screen');
  const gameOverScreen = document.getElementById('gameover-screen');

  const startButton = document.getElementById('start-button');
  const backToStartButton = document.getElementById('back-to-start');
  const typingInput = document.getElementById('typing-input');

  /*  HUD & lives */
  const scoreEl = document.getElementById('score');
  const announceEl = document.getElementById('announce');
  const bestScoreEl = document.getElementById('best-score');
  const finalScoreEl = document.getElementById('final-score');
  const finalBestEl = document.getElementById('final-best');

  /* Game container where words will be placed */
  const arena = document.getElementById('arena');
  const wordLayer = document.getElementById('word-layer');
  const runner = document.getElementById('runner');
  const levelOverlay = document.getElementById('level-overlay');
  const appRoot = document.getElementById('app');
  const gameOverOverlay = document.getElementById('game-over-overlay');
  const gameOverTitle = document.querySelector('#game-over-msg .title');
  const gameOverSub = document.getElementById('game-over-sub');


  /* Game states */
  const state = {
    running: false,
    score: 0,
    bestScore: 0,
    activeWord: null,
    words: [],
    nextWordId: 1,
    level: 1,
    wordsClearedThisLevel: 0,
    paused: false,
    currentInput: '',
    targetWordId: null,
    slowMotion: false,
    slowMotionFactor: 1,
    overSequenceActive: false,
    lives: 3,
    maxLives: 3
  };


  /* Game tuning */
  const TUNING = {
    baseSpawnDelay: 1800,         // spawn delay in milliseconds (starting point)
    initialSpeedRange: [2, 4],    // px/frame
    frameToSec: 60,               // convert px/frame -> px/sec (60fps)
    minSpawnDelay: 550,           // Lower bound for spawn delay (ms)
    maxSpeedPxFrame: 9,           // Upper bound for speed (px/frame)
    collisionPadding: 8,          // collision padding between left-most edge and runner area
    maxRows: 7,                   // max number of vertical rows for words
  };

  /* Audio */
  let audioCtx = null;
  let masterGain = null;
  function ensureAudio(){
    if(!audioCtx){
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.12;
      masterGain.connect(audioCtx.destination);
    }
    return audioCtx;
  }

  function playTone(freq, duration = 0.08, type = 'sine', volume = 0.12){
    try{
      const ctx = ensureAudio();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = volume;
      o.connect(g); g.connect(masterGain);
      const now = ctx.currentTime;
      o.start(now);
      g.gain.setValueAtTime(volume, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      o.stop(now + duration + 0.02);
    }catch(e){}
  }

  function playNoise(duration = 0.06, volume = 0.06){
    try{
      const ctx = ensureAudio();
      const buffer = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for(let i=0;i<data.length;i++) data[i] = (Math.random()*2 - 1) * Math.exp(-i/data.length*2);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain(); g.gain.value = volume;
      src.connect(g); g.connect(masterGain);
      src.start();
      setTimeout(()=>{ try{ src.stop(); }catch(e){} }, (duration+0.02)*1000);
    }catch(e){}
  }

  // Sound Presets
  function sfxKey(){ playTone(2200, 0.03, 'square', 0.05); }
  function sfxWrong(){ playTone(160, 0.14, 'sawtooth', 0.16); playNoise(0.08, 0.04); }
  function sfxLoseLife(){ playTone(220,0.14,'sine',0.16); playNoise(0.05,0.06); }
  function sfxCorrectWord(){ playTone(880, 0.12, 'sine', 0.1); setTimeout(()=>playTone(1320,0.10,'sine',0.08),80); }
  function sfxStart(){ playTone(440,0.08,'sine',0.08); setTimeout(()=>playTone(660,0.09,'sine',0.08),80); }
  function sfxLevelUp(){ playTone(660,0.08,'sine',0.1); setTimeout(()=>playTone(880,0.08,'sine',0.09),70); setTimeout(()=>playTone(1100,0.08,'sine',0.08),160); }
  function sfxGameOver(){ playTone(180,0.5,'sawtooth',0.14); setTimeout(()=>playTone(120,0.45,'sine',0.12),160); }
  function sfxVictory(){ playTone(880,0.12,'sine',0.12); setTimeout(()=>playTone(1320,0.10,'sine',0.12),90); setTimeout(()=>playTone(1760,0.08,'sine',0.10),180); }


  /* word dictionary */
  const DICTIONARY = `
about
after
again
against
air
all
almost
also
always
and
animal
another
answer
apple
area
around
arrive
ask
away
back
ball
bank
base
battle
be
beautiful
because
become
bed
been
before
began
behind
believe
below
best
better
between
beyond
blood
blue
book
both
bought
box
boy
break
bring
broad
brown
build
built
but
by
call
came
can
capital
carry
change
child
city
class
close
cold
come
common
company
complete
consider
continue
control
cost
country
course
court
cover
create
cry
cut
dark
data
day
dead
deal
death
decide
deep
develop
die
different
do
dog
dozen
draw
dream
drive
during
early
earth
easy
eat
edge
effect
egg
either
electric
element
else
end
enemy
enough
enter
equal
`.split('\n').map(s => s.trim()).filter(Boolean);

  /* level configuration 
  minLen/maxLen controls which words spawn depending on word length
  speedMul/delayMul adjusts how aggressive difficulty grows per level
  bgClass is supposed to change the background per level but its not working currently
  */
 
  const LEVELS = [
    { label: 'Level 1', minLen: 3, maxLen: 5, speedMul: 0.8, delayMul: 1.15, bgClass: 'level-1' },
    { label: 'Level 2', minLen: 3, maxLen: 6, speedMul: 0.95, delayMul: 1.0, bgClass: 'level-2' },
    { label: 'Level 3', minLen: 4, maxLen: 6, speedMul: 1.05, delayMul: 0.95, bgClass: 'level-3' },
    { label: 'Level 4', minLen: 4, maxLen: 7, speedMul: 1.15, delayMul: 0.9, bgClass: 'level-4' },
    { label: 'Level 5', minLen: 4, maxLen: 8, speedMul: 1.3, delayMul: 0.78, bgClass: 'level-5' },
    { label: 'Level 6', minLen: 5, maxLen: 8, speedMul: 1.45, delayMul: 0.68, bgClass: 'level-6' },
    { label: 'Level 7', minLen: 5, maxLen: 9, speedMul: 1.6, delayMul: 0.62, bgClass: 'level-7' },
    { label: 'Level 8', minLen: 6, maxLen: 10, speedMul: 1.9, delayMul: 0.56, bgClass: 'level-8' },
    { label: 'Level 9', minLen: 6, maxLen: 11, speedMul: 2.3, delayMul: 0.48, bgClass: 'level-9' },
    { label: 'Level 10', minLen: 7, maxLen: 14, speedMul: 3.2, delayMul: 0.32, bgClass: 'level-10' },
  ];

  // filter DICTIONARY by length so spawn selects appropriate words
  const LEVEL_WORDS = LEVELS.map(l => DICTIONARY.filter(w => w.length >= l.minLen && w.length <= l.maxLen));


  /* game storage */
  function loadBestScore(){
    try {
      const v = localStorage.getItem('runner-typer-best');
      return v ? parseInt(v,10) : 0;
    } catch(e){
      console.warn('Could not access localStorage', e);
      return 0;
    }
  }

  function saveBestScore(n){
    try { localStorage.setItem('runner-typer-best', String(n)); } catch(e){}
  }


  /* utility functions */
  function randRange(min, max){ return Math.random() * (max - min) + min; }
  function randInt(min, max){ return Math.floor(randRange(min, max+1)); }
  function pxFrameToPxSec(pxPerFrame){ return pxPerFrame * TUNING.frameToSec; }


  /* screen management & ARIA stuff */

  function showScreen(screen){
    // hide all
    for(const el of [startScreen, gameScreen, gameOverScreen]){
      el.setAttribute('aria-hidden', 'true');
      el.classList.remove('active');
    }

    // show chosen
    const target = document.getElementById(screen);
    if(target){
      target.removeAttribute('aria-hidden');
      target.classList.add('active');
    }
  }

  function announce(message){
    if(!announceEl) return;
    announceEl.textContent = '';
    setTimeout(()=> announceEl.textContent = message, 20);
  }


  /* word creation */

  function makeWordElement(wordObj){
    const el = document.createElement('span');
    el.className = 'word';
    el.setAttribute('role', 'text');
    el.setAttribute('aria-label', `incoming word ${wordObj.text}`);
    el.innerHTML = `<span class="typed"></span><span class="remaining"></span>`;
    updateWordDOM(wordObj, el);
    return el;
  }

  // update each word element based on the provided typed string for that word
  function updateWordDOM(wordObj, el, typedForThisWord = ''){
    const typed = typedForThisWord || '';
    const text = wordObj.text;

    // render each position using the typed input when available. if the typed char at position i
    // differs from the word's character, show the typed character as 'wrong' or red. 
    // Also render extra typed characters that go beyond the word length (as wrong characters).

    let html = '';
    for(let i=0;i<Math.max(text.length, typed.length); i++){
      const typedChar = i < typed.length ? typed.charAt(i) : null;
      const wordChar = i < text.length ? text.charAt(i) : null;
      let cls = 'untyped';
      let ch = wordChar !== null ? escapeHtml(wordChar) : '';

      if(typedChar !== null){
        if(wordChar !== null){
          if(typedChar === wordChar){ cls = 'correct'; ch = escapeHtml(wordChar); }
          else { cls = 'wrong'; ch = escapeHtml(typedChar); }
        } else {
          cls = 'wrong'; ch = escapeHtml(typedChar);
        }
      } else {
        cls = 'untyped';
      }

      if(ch.length > 0) html += `<span class="char ${cls}">${ch}</span>`;
    }

    el.innerHTML = html;
    el.dataset.active = String(typedForThisWord && typedForThisWord.length > 0);
  }

  function escapeHtml(s){
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }


  /* spawning logic */
  let lastSpawnAt = 0;
  let spawnDelay = TUNING.baseSpawnDelay;

  function computeDifficultyModifiers(score){
    const capped = Math.min(score / 40, 1);
    const speedMul = 1 + capped * 1.4; // speeds can increase up to ~2.4x
    const delayMul = 1 - capped * 0.65; // spawn delay drops to ~0.35x
    return { speedMul, delayMul };
  }

  function spawnWord(now){
    // choose a random word appropriate to the current levels length settings
    const lvlIndex = Math.max(0, Math.min(LEVELS.length-1, state.level - 1));
    const pool = LEVEL_WORDS[lvlIndex].length ? LEVEL_WORDS[lvlIndex] : DICTIONARY;
    const text = pool[randInt(0, pool.length - 1)];

    // create word object
    const wordObj = {
      id: state.nextWordId++,
      text,
      progress: 0,           
      x: arena.clientWidth + 60,
      y: computeSpawnY(),
      baseSpeedPxFrame: randRange(...TUNING.initialSpeedRange),
      el: null,
    };

    // increase speed based on current difficulty
    const diffs = computeDifficultyModifiers(state.score);
    const levelCfg = LEVELS[Math.max(0, Math.min(LEVELS.length-1, state.level - 1))];
    const combinedSpeed = Math.min(wordObj.baseSpeedPxFrame * diffs.speedMul * levelCfg.speedMul, TUNING.maxSpeedPxFrame * 2);
    wordObj.baseSpeedPxFrame = Math.min(combinedSpeed, TUNING.maxSpeedPxFrame * 2);

    // create the DOM element & place it
    const el = makeWordElement(wordObj);
    wordObj.el = el;
    wordLayer.appendChild(el);

    // set initial position (absolute) and row
    el.style.top = `${wordObj.y}px`;
    el.style.left = `${wordObj.x}px`;
    el.dataset.id = String(wordObj.id);
    state.words.push(wordObj);
    updateWordDOM(wordObj, el, '');     // making sure its display is untyped initially

  }


// place words into a set of fixed rows to minimize overlap
  function computeSpawnY(){
    const usableHeight = arena.clientHeight - 36; // -36 for margins
    const rows = Math.min(TUNING.maxRows, Math.max(2, Math.floor(usableHeight / 32)));
    const rowHeight = usableHeight / rows;
    const rowIndex = randInt(0, rows - 1);
    const y = 14 + Math.round(rowIndex * rowHeight + (rowHeight - 28) / 2);
    return y;
  }



  /* start & stop logic */
  function init(){
    state.bestScore = loadBestScore();
    if(bestScoreEl) bestScoreEl.textContent = String(state.bestScore);

    updateLivesUI();

    startButton.addEventListener('click', onStartClicked);
    backToStartButton.addEventListener('click', onBackToStartClicked);

    document.addEventListener('keydown', handleTypingKeyDown);
    typingInput.addEventListener('focus', () => typingInput.setAttribute('aria-hidden','false'));
    typingInput.addEventListener('input', () => {
      state.currentInput = typingInput.value.toLowerCase();
      applyTypingToWords();
    });

    wordLayer.addEventListener('click', onWordClick);   // allows for clicking words to target them
    showScreen('start-screen');                         // show start screen initially
  }

  function onStartClicked(e){
    e.preventDefault();
    startGame();
  }


  // Reset things and show start screen
  function onBackToStartClicked(e){
    e.preventDefault();
    resetState();
    showScreen('start-screen');
    startButton.focus();
  }


  function startGame(){
    if(state.running) return;
    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // make the game easier/slower for users who prefer reduced motion
    if(prefersReducedMotion){
      spawnDelay = Math.max(TUNING.baseSpawnDelay, 2200);
      TUNING.initialSpeedRange[0] = Math.max(1.0, TUNING.initialSpeedRange[0] * 0.7);
      TUNING.initialSpeedRange[1] = Math.max(2.0, TUNING.initialSpeedRange[1] * 0.7);
    }
    state.running = true;
    state.score = 0;
    state.level = 1;
    state.wordsClearedThisLevel = 0;
    state.lives = state.maxLives;
    updateLivesUI();
    state.targetWordId = null;
    state.paused = false;
    
    if(appRoot){
      appRoot.classList.remove(...Array.from({length:10}, (_,i)=>`level-${i+1}`));
      appRoot.classList.add('level-1');
    }
    scoreEl.textContent = '0';

    showScreen('game-screen');

    while(wordLayer.firstChild) wordLayer.removeChild(wordLayer.firstChild);

    state.currentInput = '';
    typingInput.value = '';
    typingInput.focus({preventScroll:true});

    state.lives = state.maxLives;
    updateLivesUI();
    lastSpawnAt = performance.now();
    const lvlCfg = LEVELS[state.level - 1];
    spawnDelay = Math.max(TUNING.minSpawnDelay, Math.round(TUNING.baseSpawnDelay * (lvlCfg ? lvlCfg.delayMul : 1)));
    lastFrameAt = performance.now();

    announce('Game started. Type the words to destroy them.');    // announce game start for screen reader users 
    spawnWord(lastSpawnAt);     // spawn one immediately so players see the game started right away

    rafId = requestAnimationFrame(gameLoop);

    announce('Game started — focus the keyboard and begin typing.');
    sfxStart();
  }

  function resetState(){
    state.running = false;
    state.score = 0;
    state.activeWord = null;
    state.words = [];
    announce('');
  }


  /* Core game loop */
  let rafId = null;
  let lastFrameAt = 0;

  function gameLoop(now){
    if(!state.running){
      if(rafId) cancelAnimationFrame(rafId);
      rafId = null;
      return;
    }

    const deltaMs = Math.max(0, now - lastFrameAt);
    const dt = Math.min(deltaMs / 1000, 0.05);
    lastFrameAt = now;

    if(now - lastSpawnAt >= spawnDelay){
      spawnWord(now);
      lastSpawnAt = now;

        const { delayMul } = computeDifficultyModifiers(state.score);
        const lvlCfg = LEVELS[Math.max(0, Math.min(LEVELS.length-1, state.level - 1))];
        const levelDelayMul = lvlCfg ? lvlCfg.delayMul : 1;
        spawnDelay = Math.max(TUNING.minSpawnDelay, Math.round(TUNING.baseSpawnDelay * delayMul * levelDelayMul));
    }

    // while paused (during level-up), don't spawn or move words
    if(state.paused){
      rafId = requestAnimationFrame(gameLoop);
      return;
    }
    const runnerRect = runner.getBoundingClientRect();

    for(let i = state.words.length - 1; i >= 0; i--){
      const w = state.words[i];
      const pxPerSec = pxFrameToPxSec(w.baseSpeedPxFrame);
      const slowFactor = state.slowMotion ? (state.slowMotionFactor || 0.12) : 1;
      const move = pxPerSec * dt * slowFactor;
      w.x -= move;

      if(w.el) w.el.style.left = `${Math.round(w.x)}px`;

      // a word hit the spikes — remove the word and decrement lives
      if(w.el){
        const wordRect = w.el.getBoundingClientRect();
        if(wordRect.left <= (runnerRect.right - TUNING.collisionPadding)){
              const didEnd = loseLifeForWord(w);
            if(didEnd){
              return;
            }
        }

        if(wordRect.right < 0){
          removeWord(w.id);
        }
      }
    }

    rafId = requestAnimationFrame(gameLoop);
  }


  /* typing / letter matching logic
   * player types into hidden input; evaluate input against active words
  */
  
  function handleTypingKeyDown(e){
    if(!state.running || state.paused) return;

    const target = e.target;
    if(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && target !== typingInput) return;

    // Backspace handling: only allows removing characters if they are part of an incorrect suffix
    if(e.key === 'Backspace'){
      e.preventDefault();
      const typed = state.currentInput || '';
      if(typed.length === 0) return;

      let target = null;
      let bestMatchLen = 0;
      if(state.targetWordId != null){
        target = state.words.find(w => w.id === state.targetWordId) || null;
        if(target){
          let len = 0;
          while(len < typed.length && len < target.text.length && typed.charAt(len) === target.text.charAt(len)) len++;
          bestMatchLen = len;
        }
      } else {
        for(const w of state.words){
          let len = 0;
          while(len < typed.length && len < w.text.length && typed.charAt(len) === w.text.charAt(len)) len++;
          if(len > bestMatchLen){ bestMatchLen = len; target = w; }
          else if(len === bestMatchLen && len > 0 && target && w.el && target.el){
            if(w.el.getBoundingClientRect().left < target.el.getBoundingClientRect().left) target = w;
          }
        }
      }
      if(!target || bestMatchLen === 0){
        state.currentInput = typed.slice(0, -1);
        typingInput.value = state.currentInput;
        applyTypingToWords();
        return;
      }

      let firstMismatch = -1;
      for(let i=0;i<typed.length && i<target.text.length;i++){
        if(typed.charAt(i) !== target.text.charAt(i)){ firstMismatch = i; break; }
      }
      if(firstMismatch === -1){
        return;
      }

      state.currentInput = typed.slice(0, -1);
      typingInput.value = state.currentInput;
      applyTypingToWords();
      return;
    }

    if(e.ctrlKey || e.metaKey || e.altKey) return;

    if(e.key.length === 1 && e.key !== '\t' && e.key !== '\n' && e.key !== '\r'){
      e.preventDefault();
      if(e.key === ' ') return;

      const ch = e.key;
      state.currentInput += ch.toLowerCase();
      typingInput.value = state.currentInput;

      // audio: always play a keystroke. Decide whether this letter is correct relative to
      // the current target BEFORE applyTypingToWords so as to not incorrectly play a "wrong"
      // sound when the typed keystroke completes the word

      sfxKey();
      const typed = state.currentInput;
      let potentialTarget = null;
      if(state.targetWordId != null){
        potentialTarget = state.words.find(w => w.id === state.targetWordId) || null;
      } else if(typed.length > 0){
        let bestMatchLen = 0;
        for(const w of state.words){
          let len = 0;
          while(len < typed.length && len < w.text.length && typed.charAt(len) === w.text.charAt(len)) len++;
          if(len > bestMatchLen){ bestMatchLen = len; potentialTarget = w; }
          else if(len === bestMatchLen && len > 0 && potentialTarget && w.el && potentialTarget.el){
            if(w.el.getBoundingClientRect().left < potentialTarget.el.getBoundingClientRect().left) potentialTarget = w;
          }
        }
        if(!potentialTarget || bestMatchLen === 0) potentialTarget = null;
      }

      const idx = typed.length - 1;
      let playedWrong = false;
      if(potentialTarget){
        const expected = idx < potentialTarget.text.length ? potentialTarget.text.charAt(idx) : null;
        if(!(expected !== null && expected === ch.toLowerCase())){
          sfxWrong();
          playedWrong = true;
        }
      } else {
        sfxWrong();
        playedWrong = true;
      }

      applyTypingToWords();
    }
  }


  function onWordClick(e){
    if(!state.running || state.paused) return;

    const wEl = e.target.closest && e.target.closest('.word');
    if(!wEl) {
      typingInput.focus({preventScroll:true});
      return;
    }

    const id = Number(wEl.dataset.id || -1);
    const wordObj = state.words.find(w => w.id === id);
    if(!wordObj) return;

    state.targetWordId = wordObj.id;
    state.currentInput = '';
    typingInput.value = '';
    updateWordDOM(wordObj, wordObj.el, '');
    applyTypingToWords();
    typingInput.focus({preventScroll:true});
    announce(`Target word selected`);
  }


  function applyTypingToWords(){
    const typed = state.currentInput || '';
    let target = null;
    let bestMatchLen = 0;
    if(state.targetWordId != null){
      target = state.words.find(w => w.id === state.targetWordId) || null;
      if(target){
        let len = 0;
        while(len < typed.length && len < target.text.length && typed.charAt(len) === target.text.charAt(len)) len++;
        bestMatchLen = len;
      }
    } else if(typed.length > 0){
      for(const w of state.words){
        const t = w.text;
        let len = 0;
        while(len < typed.length && len < t.length && typed.charAt(len) === t.charAt(len)) len++;
        if(len > bestMatchLen){ bestMatchLen = len; target = w; }
        else if(len === bestMatchLen && len > 0 && target && w.el && target.el){
          if(w.el.getBoundingClientRect().left < target.el.getBoundingClientRect().left) target = w;
        }
      }
      if(bestMatchLen === 0) target = null;
    }

    for(const w of state.words){
      if(!w.el) continue;
      if(target && w.id === target.id){
        updateWordDOM(w, w.el, typed);
        state.targetWordId = w.id;
        w.el.classList.add('target');
      } else {
        updateWordDOM(w, w.el, '');
        w.el.classList.remove('target');
      }
    }

    updateTypingHud(typed, target);

    if(!typed) return;

    if(target && typed === target.text){
      onWordDestroyed(target.id);
      state.currentInput = '';
      typingInput.value = '';
      for(const w of state.words){ if(w.el) updateWordDOM(w, w.el, ''); }
    }
  }


  function updateTypingHud(typed, target){
    const hud = document.getElementById('typing-hud');
    if(!hud) return;

    if(!typed || typed.length === 0){
      hud.innerHTML = '';
      return;
    }

    let html = '';
    for(let i=0;i<typed.length;i++){
      const ch = escapeHtml(typed.charAt(i));
      let cls = 'wrong';
      if(target && i < target.text.length && typed.charAt(i) === target.text.charAt(i)) cls = 'correct';
      html += `<span class="char ${cls}">${ch}</span>`;
    }

    hud.innerHTML = html;
  }


  function removeWord(id){
    const idx = state.words.findIndex(w => w.id === id);
    if(idx === -1) return;
    const w = state.words[idx];
    if(w.el && w.el.parentNode) w.el.parentNode.removeChild(w.el);
    state.words.splice(idx,1);
    if(state.targetWordId === id){
      state.targetWordId = null;
      applyTypingToWords();
    }
  }

    function updateLivesUI(){
      const el = document.getElementById('lives');
      if(!el) return;
      const parts = [];
      for(let i=1;i<=state.maxLives;i++){
        const full = i <= state.lives;
        const cls = full ? 'life full' : 'life outline';
        const sym = full ? '♥' : '♡';
        parts.push(`<div class="${cls}" data-life-index="${i}" aria-hidden="true"><span class="sym">${sym}</span></div>`);
      }
      el.innerHTML = parts.join('');
      announce(`Lives ${state.lives}`);
    }

    function loseLifeForWord(word){
        if(!word) return;
        const wasTarget = state.targetWordId === word.id;
        const prevLives = state.lives;
        removeWord(word.id);
      state.lives = Math.max(0, state.lives - 1);
    sfxLoseLife();
      updateLivesUI();
      try{
        const node = document.querySelector(`#lives [data-life-index="${prevLives}"]`);
        if(node){ node.classList.add('lost'); setTimeout(()=>node.classList.remove('lost'), 700); }
      }catch(e){}
      announce(`${state.lives} lives remaining`);
      if(wasTarget){
        state.currentInput = '';
        typingInput.value = '';
        state.targetWordId = null;
        applyTypingToWords();
      }

      if(state.lives <= 0){
        triggerGameOverSequence();
        return true;
      }
      return false;
    }



  function onWordDestroyed(id){
    const word = state.words.find(w => w.id === id);
    if(!word) return;

    if(word.el){
      word.el.classList.add('destroyed');
      setTimeout(() => removeWord(id), 420);
    }

    state.score += 1;
    scoreEl.textContent = String(state.score);
    sfxCorrectWord();

    state.wordsClearedThisLevel += 1;

    const perLevelCount = 5;
    if(state.wordsClearedThisLevel >= perLevelCount){
      if(state.level < 10){
        triggerLevelUp();
      } else {
        triggerVictorySequence();
      }
    }

    announce(`${state.score} points`);

    if(state.score > state.bestScore){
      state.bestScore = state.score;
      if(bestScoreEl) bestScoreEl.textContent = String(state.bestScore);
      saveBestScore(state.bestScore);
    }
  }

  function endGame(){
    if(state.overSequenceActive){
      state.overSequenceActive = false;
      state.slowMotion = false;
      state.slowMotionFactor = 1;
      if(appRoot) appRoot.classList.remove('slow-motion');
      if(gameOverOverlay){ gameOverOverlay.classList.remove('active'); gameOverOverlay.setAttribute('aria-hidden','true'); }
    }

    state.running = false;
    if(rafId) cancelAnimationFrame(rafId);
    rafId = null;

    typingInput.value = '';
    state.currentInput = '';
    state.targetWordId = null;


    if(state.score > state.bestScore){
      state.bestScore = state.score;
      saveBestScore(state.bestScore);
    }
    if(finalBestEl) finalBestEl.textContent = String(state.bestScore);
    if(finalScoreEl) finalScoreEl.textContent = String(state.score);
    if(bestScoreEl) bestScoreEl.textContent = String(state.bestScore);

    showScreen('gameover-screen');
    while(wordLayer.firstChild) wordLayer.removeChild(wordLayer.firstChild);
    state.words = [];

    if(backToStartButton) backToStartButton.focus();
    announce(`Game over. Final score ${state.score}. Best ${state.bestScore}.`);
  }


  function triggerGameOverSequence(){
    sfxGameOver();
    if(state.overSequenceActive) return;
    state.overSequenceActive = true;
    state.slowMotion = true;
    state.slowMotionFactor = 0.12;
    if(appRoot) appRoot.classList.add('slow-motion');

    if(gameOverOverlay){
      gameOverOverlay.classList.add('active');
      gameOverOverlay.setAttribute('aria-hidden','false');
    }

    const newHigh = state.score > state.bestScore;

    if(finalScoreEl) finalScoreEl.textContent = String(state.score);

    setTimeout(()=>{
      if(gameOverTitle) gameOverTitle.textContent = 'Game over';
      if(gameOverSub) gameOverSub.textContent = newHigh ? 'Great job — High score!' : 'Try again';
    }, 520);

    setTimeout(()=>{
      state.slowMotion = false;
      state.slowMotionFactor = 1;
      if(appRoot) appRoot.classList.remove('slow-motion');
      endGame();
    }, 1150);
  }


  function triggerVictorySequence(){
    sfxVictory();
    if(state.overSequenceActive) return;
    state.overSequenceActive = true;
    state.slowMotion = true;
    state.slowMotionFactor = 0.18;
    if(appRoot) appRoot.classList.add('slow-motion');

    if(gameOverOverlay){
      gameOverOverlay.classList.add('active');
      gameOverOverlay.setAttribute('aria-hidden','false');
    }

    if(finalScoreEl) finalScoreEl.textContent = String(state.score);
    setTimeout(()=>{
      if(gameOverTitle) gameOverTitle.textContent = 'You survived';
      if(gameOverSub) gameOverSub.textContent = 'Victory — you completed level 10!';
    }, 520);

    setTimeout(()=>{
      state.slowMotion = false;
      state.slowMotionFactor = 1;
      if(appRoot) appRoot.classList.remove('slow-motion');
      // finalize the end-of-game flow
      endGame();
    }, 1150);
  }



  function triggerLevelUp(){
    state.paused = true;
    const nextLevel = Math.min(10, state.level + 1);
    if(levelOverlay){
      levelOverlay.innerHTML = `<div class="panel">${LEVELS[nextLevel-1].label}</div>`;
      levelOverlay.classList.add('active');
      levelOverlay.setAttribute('aria-hidden','false');
    }
    announce(LEVELS[nextLevel-1].label);

    setTimeout(()=>{
      if(levelOverlay){
        levelOverlay.classList.remove('active');
        levelOverlay.setAttribute('aria-hidden','true');
      }
      state.level = nextLevel;
      state.wordsClearedThisLevel = 0;
      state.paused = false;

      if(state.lives === 1 || state.lives === 2){
        state.lives = Math.min(state.maxLives, state.lives + 1);
        updateLivesUI();
        try{
          const newIndex = state.lives;
          const node = document.querySelector(`#lives [data-life-index="${newIndex}"]`);
          if(node){ node.classList.add('gain'); setTimeout(()=>node.classList.remove('gain'), 700); }
        }catch(e){}
        announce('Gained a life');
      }
      sfxLevelUp();

      if(appRoot){
        appRoot.classList.remove(...Array.from({length:10}, (_,i)=>`level-${i+1}`));
        appRoot.classList.add(`level-${state.level}`);
      }

      const lvlCfg = LEVELS[state.level - 1];
      spawnDelay = Math.max(TUNING.minSpawnDelay, Math.round(TUNING.baseSpawnDelay * (lvlCfg ? lvlCfg.delayMul : 1) ));
      announce(`Now ${LEVELS[state.level-1].label}`);
    }, 1000);
  }


  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  }else init();

  window.TypeToSurvive = {
    state,
    startGame,
    endGame,
  };

})();
