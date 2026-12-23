(() => {
  'use strict';
  const aliases = Object.freeze({
    '/overlay/shoutouts': 'thsv.automated-shoutouts',
    '/overlay/clips': 'thsv.random-clip-player',
    '/overlay/subathon': 'thsv.subathon-timer',
    '/overlay/countdown': 'thsv.starting-soon-countdown',
    '/overlay/ad-break': 'thsv.ad-break-companion',
  });
  const moduleId = aliases[location.pathname] || location.pathname.slice('/overlay/addons/'.length);
  if (!/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u.test(moduleId)) return;
  // Inside a combined page (/overlay/combined/...), the streaming app's helper lives on the combined page; the
  // combined page passes its show/hide and scene events on to this frame.
  if (!window.obsstudio && window.parent !== window) { try { if (window.parent.location.pathname.startsWith('/overlay/combined/') && window.parent.obsstudio) window.obsstudio = window.parent.obsstudio; } catch { /* Not our page. */ } }
  const editorMode = new URLSearchParams(location.search).get('editor') === 'wizard';
  // Twitch's clip player only embeds into a page whose hostname matches its `parent` value, and
  // Twitch rejects IP-address parents (localhost is the supported local name). Raid Scout plays
  // raid targets' clips through that player, so an OBS source still pointed at 127.0.0.1 or [::1]
  // reopens itself on localhost (the same loopback Bridge, port, path, and query).
  const twitchParentHost = !/^(?:\d{1,3}(?:\.\d{1,3}){3}|\[.*\])$/u.test(location.hostname) && (location.protocol === 'https:' || location.hostname === 'localhost');
  if (moduleId === 'thsv.raid-scout' && !editorMode && location.protocol === 'http:' && /^(?:127(?:\.\d{1,3}){3}|\[::1\])$/u.test(location.hostname)) {
    const target = new URL(location.href);
    target.hostname = 'localhost';
    location.replace(target.href);
    return;
  }
  const redemptionSize = new URLSearchParams(location.search).get('cardSize');
  if (['compact', 'regular'].includes(redemptionSize)) document.documentElement.dataset.redemptionSize = redemptionSize;
  if (new URLSearchParams(location.search).get('cardOrientation') === 'vertical') document.documentElement.dataset.redemptionOrientation = 'vertical';
  if (new URLSearchParams(location.search).get('overlayOrientation') === 'vertical') document.documentElement.dataset.overlayOrientation = 'vertical';
  // Built-in overlay wording in the creator's language (GET /overlay/strings, keyed by the English text).
  // Any text that is exactly a known English string is swapped for its translation, including text the
  // overlay writes later. Wording an extension sends (its own settings) is already in the creator's language.
  let overlayStrings = {};
  const tr = (text) => (typeof text === 'string' && Object.hasOwn(overlayStrings, text) ? overlayStrings[text] : text);
  const trf = (template, values) => tr(template).replace(/\{(\w+)\}/gu, (match, name) => (Object.hasOwn(values, name) ? String(values[name]) : match));
  function translateNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const raw = node.nodeValue || ''; const key = raw.trim();
      if (key && Object.hasOwn(overlayStrings, key) && overlayStrings[key] !== key) node.nodeValue = raw.replace(key, overlayStrings[key]);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || ['SCRIPT', 'STYLE'].includes(node.nodeName)) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); let text;
    while ((text = walker.nextNode())) translateNode(text);
  }
  fetch('/overlay/strings', { cache: 'no-store' }).then((response) => (response.ok ? response.json() : {})).then((strings) => {
    if (!strings || typeof strings !== 'object' || Array.isArray(strings) || Object.keys(strings).length === 0) return;
    overlayStrings = strings;
    const start = () => {
      translateNode(document.body);
      new MutationObserver((records) => { for (const record of records) { if (record.type === 'characterData') translateNode(record.target); else record.addedNodes.forEach(translateNode); } })
        .observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
  }).catch(() => { /* English stays. */ });
  // Where a card sits in the browser source and how big it is, so a creator can keep it off their
  // webcam, chat and gameplay without cropping or custom CSS.
  const cardPosition = new URLSearchParams(location.search).get('cardPosition');
  if (['top-left', 'top-center', 'top-right', 'center-left', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'].includes(cardPosition)) document.documentElement.dataset.cardPosition = cardPosition;
  const cardScale = new URLSearchParams(location.search).get('cardScale');
  if (['small', 'large'].includes(cardScale)) document.documentElement.dataset.cardScale = cardScale;
  const card = document.getElementById('card');
  const genericCard = document.getElementById('generic-card');
  const cardImage = document.getElementById('card-image');
  const cardTitle = document.getElementById('card-title');
  const cardText = document.getElementById('card-text');
  const spotlightCard = document.getElementById('spotlight-card');
  const spotlightAvatar = document.getElementById('spotlight-avatar');
  const spotlightAvatarFallback = document.getElementById('spotlight-avatar-fallback');
  const spotlightName = document.getElementById('spotlight-name');
  const spotlightPlatform = document.getElementById('spotlight-platform');
  const spotlightStats = document.getElementById('spotlight-stats');
  const rollCallShell = document.getElementById('roll-call-shell');
  const rollCallTitle = document.getElementById('roll-call-title');
  const rollCallSubtitle = document.getElementById('roll-call-subtitle');
  const rollCallMonth = document.getElementById('roll-call-month');
  const rollCallPodium = document.getElementById('roll-call-podium');
  const rollCallRunners = document.getElementById('roll-call-runners');
  const firstFiveShell = document.getElementById('first-five-shell');
  const firstFiveTitle = document.getElementById('first-five-title');
  const firstFiveSubtitle = document.getElementById('first-five-subtitle');
  const firstFiveProgress = document.getElementById('first-five-progress');
  const firstFivePlaces = document.getElementById('first-five-places');
  const firstFiveMonth = document.getElementById('first-five-month');
  const firstFiveLeaders = document.getElementById('first-five-leaders');
  const fanCrownShell = document.getElementById('fan-crown-shell');
  const fanCrownEvent = document.getElementById('fan-crown-event');
  const fanCrownAvatar = document.getElementById('fan-crown-avatar');
  const fanCrownAvatarFallback = document.getElementById('fan-crown-avatar-fallback');
  const fanCrownStatus = document.getElementById('fan-crown-status');
  const fanCrownName = document.getElementById('fan-crown-name');
  const fanCrownPlatform = document.getElementById('fan-crown-platform');
  const fanCrownCost = document.getElementById('fan-crown-cost');
  const fanCrownCaptures = document.getElementById('fan-crown-captures');
  const fanCrownReign = document.getElementById('fan-crown-reign');
  const fanCrownSeason = document.getElementById('fan-crown-season');
  const fanCrownLeaders = document.getElementById('fan-crown-leaders');
  const chatPlayGameShell = document.getElementById('chat-play-game-shell');
  const chatPlayGameState = document.getElementById('chat-play-game-state');
  const chatPlayGameName = document.getElementById('chat-play-game-name');
  const chatPlayPrompt = document.getElementById('chat-play-prompt');
  const chatPlayChoices = document.getElementById('chat-play-choices');
  const chatPlayDuelists = document.getElementById('chat-play-duelists');
  const chatPlayChallenger = document.getElementById('chat-play-challenger');
  const chatPlayOpponent = document.getElementById('chat-play-opponent');
  const chatPlayHint = document.getElementById('chat-play-hint');
  const chatPlayInstruction = document.getElementById('chat-play-instruction');
  const chatPlayWinnerShell = document.getElementById('chat-play-winner-shell');
  const chatPlayWinnerGame = document.getElementById('chat-play-winner-game');
  const chatPlayWinnerAvatar = document.getElementById('chat-play-winner-avatar');
  const chatPlayWinnerAvatarFallback = document.getElementById('chat-play-winner-avatar-fallback');
  const chatPlayWinnerName = document.getElementById('chat-play-winner-name');
  const chatPlayWinnerPlatform = document.getElementById('chat-play-winner-platform');
  const chatPlayWinnerPoints = document.getElementById('chat-play-winner-points');
  const shoutoutShell = document.getElementById('shoutout-shell');
  const shoutoutReason = document.getElementById('shoutout-reason');
  const shoutoutAvatar = document.getElementById('shoutout-avatar');
  const shoutoutAvatarFallback = document.getElementById('shoutout-avatar-fallback');
  const shoutoutKicker = document.getElementById('shoutout-kicker');
  const shoutoutName = document.getElementById('shoutout-name');
  const shoutoutHandle = document.getElementById('shoutout-handle');
  const shoutoutCategory = document.getElementById('shoutout-category');
  const shoutoutCategoryLabel = document.getElementById('shoutout-category-label');
  const shoutoutMessage = document.getElementById('shoutout-message');
  const shoutoutUrl = document.getElementById('shoutout-url');
  const shoutoutViewers = document.getElementById('shoutout-viewers');
  const pollShell = document.getElementById('poll-shell');
  const pollQuestion = document.getElementById('poll-question');
  const pollOptions = document.getElementById('poll-options');
  const pollStatus = document.getElementById('poll-status');
  const pollTotal = document.getElementById('poll-total');
  const pollTimer = document.getElementById('poll-timer');
  const drawShell = document.getElementById('draw-shell');
  const drawConfetti = document.getElementById('draw-confetti');
  const drawStatus = document.getElementById('draw-status');
  const drawImage = document.getElementById('draw-image');
  const drawSeal = document.getElementById('draw-seal');
  const drawGiveaway = document.getElementById('draw-giveaway');
  const drawName = document.getElementById('draw-name');
  const drawPrize = document.getElementById('draw-prize');
  const drawMessage = document.getElementById('draw-message');
  const drawPlatform = document.getElementById('draw-platform');
  const drawCount = document.getElementById('draw-count');
  const mediaShell = document.getElementById('media-shell');
  const media = document.getElementById('media');
  const mediaCanvas = document.getElementById('media-canvas');
  const embedMedia = document.getElementById('embed-media');
  const mediaTitle = document.getElementById('media-title');
  const mediaCover = document.getElementById('media-cover');
  const timerShell = document.getElementById('timer-shell');
  const timerLabel = document.getElementById('timer-label');
  const timerBadge = document.getElementById('timer-badge');
  const timerTime = document.getElementById('timer-time');
  const timerProgressTrack = document.getElementById('timer-progress-track');
  const timerProgress = document.getElementById('timer-progress');
  const timerReason = document.getElementById('timer-reason');
  const timerPlatforms = document.getElementById('timer-platforms');
  const labelShell = document.getElementById('label-shell');
  const labelList = document.getElementById('label-list');
  const goalBoard = document.getElementById('goal-board');
  const voteBoard = document.getElementById('vote-board');
  const goalBoardTitle = document.getElementById('goal-board-title');
  const goalList = document.getElementById('goal-list');
  const greetingStack = document.getElementById('greeting-stack');
  // Shrinks a centered card (layout zoom keeps it centered) until it fits inside the browser source.
  function fitCentered(element) {
    if (!element || element.classList.contains('hidden')) return;
    element.style.zoom = '';
    // Measured at its full height (no max-height clipping), so a card that would be cut off on a short page shrinks instead.
    element.classList.add('fit-measure');
    const pad = Math.min(72, Math.max(8, Math.min(innerWidth, innerHeight) * 0.03));
    const width = Math.max(element.offsetWidth, element.scrollWidth); const height = Math.max(element.offsetHeight, element.scrollHeight);
    const scale = width && height ? Math.min(1, (innerWidth - pad * 2) / width, (innerHeight - pad * 2) / height) : 1;
    if (scale < 1) element.style.zoom = String(Math.max(0.2, scale)); else element.classList.remove('fit-measure');
  }
  // Shrinks a corner-anchored stack so every card stays inside the browser source, whatever size the creator gave it.
  function fitToSource(element) {
    if (!element || element.classList.contains('hidden')) return;
    const inset = Math.min(48, Math.max(16, Math.min(innerWidth, innerHeight) * 0.04));
    const width = Math.max(element.offsetWidth, element.scrollWidth); const height = Math.max(element.offsetHeight, element.scrollHeight);
    const scale = width && height ? Math.min(1, (innerWidth - inset * 2) / width, (innerHeight - inset * 2) / height) : 1;
    const position = element.dataset.position || 'top-left';
    element.style.transformOrigin = `${position.startsWith('bottom') ? 'bottom' : 'top'} ${position.endsWith('right') ? 'right' : position.endsWith('center') ? 'center' : 'left'}`;
    element.style.scale = scale < 1 ? String(Math.max(0.2, scale)) : '';
  }
  const scoreBoard = document.getElementById('score-board');
  const scoreBoardTitle = document.getElementById('score-board-title');
  const scoreList = document.getElementById('score-list');
  const counterShell = document.getElementById('counter-shell');
  const counterIcon = document.getElementById('counter-icon');
  const counterName = document.getElementById('counter-name');
  const counterValue = document.getElementById('counter-value');
  const hydrationShell = document.getElementById('hydration-shell');
  const hydrationTitle = document.getElementById('hydration-title');
  const hydrationStatus = document.getElementById('hydration-status');
  const hydrationLiquid = document.getElementById('hydration-liquid');
  const hydrationTotal = document.getElementById('hydration-total');
  const hydrationGoal = document.getElementById('hydration-goal');
  const hydrationPercent = document.getElementById('hydration-percent');
  const hydrationProgress = document.getElementById('hydration-progress');
  const hydrationNext = document.getElementById('hydration-next');
  const hydrationNotice = document.getElementById('hydration-notice');
  const hydrationNoticeText = document.getElementById('hydration-notice-text');
  const wheelShell = document.getElementById('wheel-shell');
  const wheel = document.getElementById('wheel');
  const wheelStuds = document.getElementById('wheel-studs');
  const wheelLabels = document.getElementById('wheel-labels');
  const wheelPointer = document.getElementById('wheel-pointer');
  const wheelTitle = document.getElementById('wheel-title');
  const wheelResult = document.getElementById('wheel-result');
  const wheelWinner = document.getElementById('wheel-winner');
  const status = document.getElementById('status');
  const creditsShell = document.getElementById('credits-shell');
  const creditsTrack = document.getElementById('credits-track');
  let creditsPayload;
  let creditsAnimation;
  let creditsRolledOnce = false;
  const trackerShell = document.getElementById('tracker-shell');
  const trackerTitle = document.getElementById('tracker-title');
  const trackerMonth = document.getElementById('tracker-month');
  const trackerRows = document.getElementById('tracker-rows');
  const trackerNow = document.getElementById('tracker-now');
  // ?tracker=off hides the tracker panel in this browser source; ?tracker=only shows nothing else.
  const trackerMode = (() => { const value = new URLSearchParams(location.search).get('tracker'); return value === 'off' || value === 'only' ? value : 'on'; })();
  if (trackerMode === 'only') document.documentElement.dataset.tracker = 'only';
  const requestedLabel = (() => {
    const value = new URLSearchParams(location.search).get('label') || 'latest';
    return ['follower', 'member', 'gift-membership', 'support', 'raid', 'reward', 'latest', 'all'].includes(value) ? value : 'latest';
  })();
  let cardTimer;
  let timerHideTimer;
  let timerTickTimer;
  let timerPreviewHeld = false;
  let cardRevealTimer;
  let mediaTimer;
  let mediaFadeTimer;
  let mediaStallTimer;
  let mediaTitleTimer;
  let nativePlaybackStarted = false;
  let mediaFetchController;
  let mediaObjectUrl = '';
  let pendingMediaDurationMs;
  let embeddedPlayback = false;
  let externalPlayback = false;
  let embeddedPlaybackKind = '';
  let embeddedConfigured = false;
  let embeddedConfigurationAttempts = 0;
  let embeddedMuted = false;
  let embeddedVolume = 1;
  let heartbeatTimer;
  let activePlaybackId = '';
  let wheelTimer;
  let wheelRevealTimer;
  let wheelTickTimer;
  let wheelSequence = -1;
  let hydrationCountdownTimer;
  let hydrationHideTimer;
  let hydrationFadeTimer;
  let clockTimer;
  let clockSettings;
  let pollCountdownTimer;
  let pollHideTimer;
  let pollTransitionTimer;
  let drawCycleTimer;
  let drawRevealTimer;
  let drawHideTimer;
  let firstFiveActivePlatform = '';
  let firstFiveGapTimer;
  let firstFiveGapMs = 2_000;
  let firstFiveQueue = [];
  // Every browser-source instance has its own identity. OBS can keep multiple copies of the
  // same source alive across scenes; the bridge uses this ID to ensure that only the copy that
  // actually started a clip is allowed to report its completion.
  const rendererId = globalThis.crypto?.randomUUID?.() || `renderer-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const declaredObsScene = new URLSearchParams(location.search).get('obsScene');
  const lockedObsScene = typeof declaredObsScene === 'string' && declaredObsScene.trim().length > 0 && declaredObsScene.length <= 200 ? declaredObsScene.trim() : undefined;
  let obsScene = lockedObsScene;
  let lastCompletionSequence = -1;
  let sendTransport = () => undefined;
  let obsVisible = document.visibilityState !== 'hidden';
  let obsActive;
  const mediaFadeMs = 750;

  function safeUrl(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 4_096) return undefined;
    try {
      const url = new URL(value, location.origin);
      return url.protocol === 'https:' || url.origin === location.origin ? url.href : undefined;
    } catch { return undefined; }
  }

  function safeTwitchClipEmbed(value, muted) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 4_096) return undefined;
    try {
      const source = new URL(value);
      const slug = source.searchParams.get('clip') || '';
      if (source.protocol !== 'https:' || source.hostname !== 'clips.twitch.tv' || source.pathname !== '/embed' || !/^[A-Za-z0-9_-]{1,200}$/u.test(slug)) return undefined;
      const url = new URL('https://clips.twitch.tv/embed');
      url.searchParams.set('clip', slug);
      url.searchParams.set('parent', location.hostname);
      url.searchParams.set('autoplay', 'true');
      url.searchParams.set('muted', muted === true ? 'true' : 'false');
      return url.href;
    } catch { return undefined; }
  }

  function safeYouTubeEmbed(value, muted) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 4_096) return undefined;
    try {
      const url = new URL(value);
      const match = /^\/embed\/([A-Za-z0-9_-]{11})$/u.exec(url.pathname);
      if (url.protocol !== 'https:' || !['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname.toLowerCase()) || !match?.[1]) return undefined;
      const safe = new URL(`https://www.youtube.com/embed/${match[1]}`);
      safe.searchParams.set('autoplay', '1'); safe.searchParams.set('enablejsapi', '1'); safe.searchParams.set('playsinline', '1');
      safe.searchParams.set('rel', '0'); safe.searchParams.set('origin', location.origin);
      if (muted === true) safe.searchParams.set('mute', '1');
      return safe.href;
    } catch { return undefined; }
  }

  function boundedDuration(value, fallback) {
    return Number.isInteger(value) && value >= 1_000 && value <= 3_600_000 ? value : fallback;
  }

  function hideCard() {
    clearTimeout(cardTimer);
    clearInterval(cardRevealTimer);
    clearTimeout(firstFiveGapTimer);
    firstFiveActivePlatform = '';
    firstFiveQueue = [];
    card.classList.add('hidden');
    card.removeAttribute('data-card-kind');
    genericCard.classList.remove('hidden');
    spotlightCard.classList.add('hidden');
    spotlightCard.removeAttribute('data-layout');
    card.removeAttribute('data-spotlight-layout');
    cardImage.classList.add('hidden');
    cardImage.removeAttribute('src');
    cardTitle.textContent = '';
    cardText.textContent = '';
    spotlightAvatar.classList.add('hidden'); spotlightAvatar.removeAttribute('src'); spotlightAvatarFallback.classList.remove('hidden');
    spotlightName.textContent = ''; spotlightPlatform.textContent = ''; spotlightPlatform.removeAttribute('data-platform'); spotlightStats.replaceChildren();
    rollCallShell.classList.add('hidden');
    rollCallPodium.replaceChildren();
    rollCallRunners.replaceChildren();
    firstFiveShell.classList.add('hidden'); firstFivePlaces.replaceChildren(); firstFiveLeaders.replaceChildren();
    fanCrownShell.classList.add('hidden'); fanCrownLeaders.replaceChildren(); fanCrownAvatar.classList.add('hidden'); fanCrownAvatar.removeAttribute('src'); fanCrownName.textContent = ''; fanCrownName.removeAttribute('data-length');
    chatPlayGameShell.classList.add('hidden'); chatPlayChoices.replaceChildren(); chatPlayDuelists.classList.add('hidden'); chatPlayHint.classList.add('hidden');
    chatPlayWinnerShell.classList.add('hidden'); chatPlayWinnerAvatar.classList.add('hidden'); chatPlayWinnerAvatar.removeAttribute('src'); chatPlayWinnerName.textContent = ''; chatPlayWinnerName.removeAttribute('data-length');
    shoutoutShell.classList.add('hidden'); shoutoutAvatar.classList.add('hidden'); shoutoutAvatar.removeAttribute('src'); shoutoutName.textContent = ''; shoutoutName.removeAttribute('data-length'); shoutoutViewers.classList.add('hidden');
    hidePoll();
    hideDraw();
  }

  function hideDraw() {
    clearInterval(drawCycleTimer); clearTimeout(drawRevealTimer); clearTimeout(drawHideTimer);
    drawShell.classList.add('hidden'); drawShell.classList.remove('draw-leaving'); drawConfetti.replaceChildren();
    drawImage.classList.add('hidden'); drawImage.removeAttribute('src'); drawName.textContent = ''; drawName.removeAttribute('data-length'); drawPrize.textContent = ''; drawMessage.textContent = '';
  }

  function fadeOutDraw() { drawShell.classList.add('draw-leaving'); drawHideTimer = setTimeout(hideDraw, 480); }

  function playDrawTone(enabled) {
    if (enabled !== true) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext; if (!AudioContextClass) return;
    try {
      const audio = new AudioContextClass(); const now = audio.currentTime;
      for (const [offset, frequency] of [[0, 523.25], [.11, 659.25], [.22, 783.99]]) { const oscillator = audio.createOscillator(); const gain = audio.createGain(); oscillator.frequency.value = frequency; gain.gain.setValueAtTime(.0001, now + offset); gain.gain.exponentialRampToValueAtTime(.12, now + offset + .02); gain.gain.exponentialRampToValueAtTime(.0001, now + offset + .22); oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(now + offset); oscillator.stop(now + offset + .24); }
      setTimeout(() => void audio.close(), 900);
    } catch { /* Browser-source autoplay policy may suppress optional tones. */ }
  }

  function addDrawConfetti(enabled) {
    drawConfetti.replaceChildren(); if (enabled !== true) return;
    for (let index = 0; index < 18; index += 1) { const piece = document.createElement('i'); piece.style.setProperty('--confetti-x', `${(index * 37) % 100}%`); piece.style.setProperty('--confetti-delay', `${(index % 6) * 45}ms`); piece.style.setProperty('--confetti-color', index % 3 === 0 ? 'var(--draw-accent)' : index % 3 === 1 ? '#7ff5cc' : '#ffffff'); drawConfetti.append(piece); }
  }

  function showVillageDraw(payload) {
    hideCard(); hideTimer(); hideLabels(); hideWheel(); clearInterval(drawCycleTimer); clearTimeout(drawRevealTimer); drawConfetti.replaceChildren();
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {}; const phase = payload.phase === 'winner' ? 'drawing' : payload.phase === 'claimed' ? 'claimed' : 'open';
    const winner = payload.winner && typeof payload.winner === 'object' ? payload.winner : {};
    const winnerName = boundedText(winner.displayName, 100, 'Example Viewer'); const winnerPlatform = boundedText(winner.platform, 20).toUpperCase();
    const prizeImage = style.showPrizeImage === false ? undefined : safeUrl(payload.imageUrl); const avatar = style.showWinnerAvatar === false ? undefined : safeUrl(winner.avatarUrl);
    drawShell.dataset.layout = style.layout === 'wide' ? 'wide' : 'compact'; drawShell.dataset.phase = phase; drawShell.dataset.font = ['display', 'broadcast', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
    drawShell.style.setProperty('--draw-background', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#10201b', .72)); drawShell.style.setProperty('--draw-accent', safeColor(style.accentColor, '#ffd166')); drawShell.style.setProperty('--draw-text', safeColor(style.textColor, '#ffffff'));
    drawGiveaway.textContent = boundedText(payload.giveawayName, 100, 'Giveaway'); drawPrize.textContent = boundedText(payload.prizeName, 160, 'Mystery Prize');
    drawStatus.textContent = phase === 'open' ? 'ENTRIES OPEN' : 'DRAWING…'; drawName.textContent = phase === 'open' ? 'Your ticket could be next' : 'Mixing the tickets…';
    drawMessage.textContent = phase === 'open' ? boundedText(payload.entryHint || payload.description, 220, 'Enter for a chance to win!') : 'One lucky winner will be revealed shortly.';
    drawPlatform.textContent = ''; drawCount.textContent = style.showEntryCount === false ? '' : trf('{entrants} entrants • {tickets} tickets', { entrants: Number.isSafeInteger(payload.entrantCount) ? payload.entrantCount : 0, tickets: Number.isSafeInteger(payload.ticketCount) ? payload.ticketCount : 0 });
    drawSeal.textContent = phase === 'open' ? '★' : '?'; drawImage.classList.add('hidden'); if (prizeImage) { drawImage.src = prizeImage; drawImage.classList.remove('hidden'); }
    drawShell.classList.remove('hidden', 'draw-leaving');
    clearTimeout(drawHideTimer);
    if (phase === 'open') { drawHideTimer = setTimeout(fadeOutDraw, boundedDuration(payload.durationMs, 12_000)); return; }
    if (phase === 'claimed') {
      drawShell.dataset.phase = 'winner'; drawStatus.textContent = 'PRIZE CLAIMED ✓'; drawName.textContent = winnerName; drawName.dataset.length = winnerName.length > 42 ? 'very-long' : winnerName.length > 28 ? 'long' : 'normal';
      drawMessage.textContent = 'Congratulations!'; drawPlatform.textContent = style.showPlatformBadge === false ? '' : winnerPlatform; drawSeal.textContent = '✓';
      if (avatar) { drawImage.src = avatar; drawImage.classList.remove('hidden'); }
      addDrawConfetti(style.showConfetti); drawHideTimer = setTimeout(fadeOutDraw, boundedDuration(payload.durationMs, 12_000)); return;
    }
    const claimMs = Number.isInteger(payload.claimMs) && payload.claimMs >= 1_000 && payload.claimMs <= 600_000 ? payload.claimMs : 0;
    const entrants = (Array.isArray(payload.entrants) ? payload.entrants : []).map((name) => boundedText(name, 80)).filter(Boolean).slice(0, 20); let cursor = 0;
    if (entrants.length) drawCycleTimer = setInterval(() => { drawName.textContent = entrants[cursor % entrants.length]; cursor += 1; }, 160);
    drawRevealTimer = setTimeout(() => {
      clearInterval(drawCycleTimer); drawShell.dataset.phase = 'winner'; drawStatus.textContent = 'WINNING TICKET'; drawName.textContent = winnerName; drawName.dataset.length = winnerName.length > 42 ? 'very-long' : winnerName.length > 28 ? 'long' : 'normal'; drawPrize.textContent = boundedText(payload.prizeName, 160, 'Mystery Prize'); drawMessage.textContent = boundedText(payload.winnerMessage, 160, 'The community has chosen!');
      drawPlatform.textContent = style.showPlatformBadge === false ? '' : winnerPlatform; drawSeal.textContent = [...winnerName][0]?.toUpperCase() || '★';
      if (avatar) { drawImage.src = avatar; drawImage.classList.remove('hidden'); }
      addDrawConfetti(style.showConfetti); playDrawTone(style.playWinnerTone); drawShell.classList.add('draw-winner-reveal'); setTimeout(() => drawShell.classList.remove('draw-winner-reveal'), 650);
      if (claimMs > 0) {
        const claimEnds = Date.now() + claimMs;
        const tick = () => { const left = Math.max(0, Math.ceil((claimEnds - Date.now()) / 1000)); drawCount.textContent = left > 0 ? `Claim within ${String(Math.floor(left / 60))}:${String(left % 60).padStart(2, '0')}` : 'Time is up'; };
        tick(); drawCycleTimer = setInterval(tick, 250);
      }
      drawHideTimer = setTimeout(fadeOutDraw, boundedDuration(payload.durationMs, 12_000));
    }, Number.isInteger(payload.drawAnimationMs) ? Math.max(2_000, Math.min(10_000, payload.drawAnimationMs)) : 4_000);
  }

  function hidePoll() {
    clearInterval(pollCountdownTimer); clearTimeout(pollHideTimer); clearTimeout(pollTransitionTimer);
    pollShell.classList.add('hidden'); pollShell.classList.remove('poll-leaving', 'poll-result-enter'); pollOptions.replaceChildren();
  }

  function fadeOutPoll() {
    clearTimeout(pollTransitionTimer); pollShell.classList.add('poll-leaving');
    pollTransitionTimer = setTimeout(hidePoll, 420);
  }

  function pollOptionRow(option, winnerIndexes, style, closed) {
    if (!option || typeof option !== 'object') return undefined;
    const index = Number.isInteger(option.index) ? Math.max(1, Math.min(10, option.index)) : 1;
    const label = boundedText(option.label, 90); if (!label) return undefined;
    const votes = Number.isSafeInteger(option.votes) ? Math.max(0, Math.min(5000, option.votes)) : 0;
    const percentage = Number.isFinite(option.percentage) ? Math.max(0, Math.min(100, Math.round(option.percentage))) : 0;
    const row = document.createElement('div'); row.className = 'poll-option'; row.dataset.winner = closed && winnerIndexes.includes(index - 1) ? 'true' : 'false';
    const top = document.createElement('div'); top.className = 'poll-option-top';
    const number = document.createElement('span'); number.className = 'poll-option-number'; number.textContent = String(index);
    const name = document.createElement('strong'); name.className = 'poll-option-name'; name.textContent = label;
    const result = document.createElement('span'); result.className = 'poll-option-result';
    const parts = []; if (style.showPercentages !== false) parts.push(`${percentage}%`); if (style.showVoteCounts !== false) parts.push(`${votes}`); result.textContent = parts.join(' • ');
    top.append(number, name, result);
    const track = document.createElement('div'); track.className = 'poll-track'; const fill = document.createElement('div'); fill.className = 'poll-fill'; fill.style.width = `${percentage}%`; track.append(fill);
    row.append(top, track);
    if (style.showPlatformBreakdown === true && option.platforms && typeof option.platforms === 'object') {
      const breakdown = document.createElement('div'); breakdown.className = 'poll-platforms';
      for (const [platform, short] of [['twitch', 'TW'], ['youtube', 'YT'], ['kick', 'KI'], ['tiktok', 'TT']]) { const count = Number(option.platforms[platform]); if (Number.isSafeInteger(count) && count > 0) { const badge = document.createElement('span'); badge.textContent = `${short} ${count}`; breakdown.append(badge); } }
      if (breakdown.childElementCount) row.append(breakdown);
    }
    return row;
  }

  function updatePollClock(closesAt, closed, showTimer) {
    clearInterval(pollCountdownTimer);
    const render = () => {
      if (closed) { pollTimer.textContent = 'FINAL RESULT'; return; }
      if (showTimer === false) { pollTimer.textContent = ''; return; }
      const remaining = Date.parse(closesAt) - Date.now();
      if (!closesAt || !Number.isFinite(remaining)) { pollTimer.textContent = 'Closes manually'; return; }
      const seconds = Math.max(0, Math.ceil(remaining / 1000)); pollTimer.textContent = trf('{time} remaining', { time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` });
    };
    render(); if (!closed && closesAt) pollCountdownTimer = setInterval(render, 1000);
  }

  function renderPoll(payload) {
    hideCard(); hideTimer(); hideLabels(); hideWheel();
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const closed = payload.state === 'closed'; const options = Array.isArray(payload.options) ? payload.options.slice(0, 10) : [];
    const winners = Array.isArray(payload.winnerIndexes) ? payload.winnerIndexes.filter(Number.isSafeInteger).slice(0, 10) : [];
    pollQuestion.textContent = boundedText(payload.question, 180, 'Village poll');
    pollStatus.textContent = closed ? (winners.length > 1 ? 'TIE RESULT' : winners.length === 1 ? 'WINNER' : 'POLL CLOSED') : 'VOTING OPEN';
    pollTotal.textContent = trf('{count} votes', { count: Number.isSafeInteger(payload.totalVotes) ? Math.max(0, Math.min(5000, payload.totalVotes)) : 0 });
    pollOptions.replaceChildren(...options.map((option) => pollOptionRow(option, winners, style, closed)).filter(Boolean));
    pollShell.dataset.layout = style.layout === 'full' ? 'full' : 'compact'; pollShell.dataset.state = closed ? 'closed' : 'open'; pollShell.dataset.transition = ['fade', 'slide', 'pop'].includes(style.transition) ? style.transition : 'slide';
    pollShell.style.setProperty('--poll-background', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#111923', 0.72));
    pollShell.style.setProperty('--poll-accent', safeColor(style.accentColor, '#7ff5cc')); pollShell.style.setProperty('--poll-text', safeColor(style.textColor, '#ffffff'));
    pollShell.classList.remove('hidden'); updatePollClock(boundedText(payload.closesAt, 40), closed, style.showTimer);
    clearTimeout(pollHideTimer);
    if (closed || payload.preview === true) pollHideTimer = setTimeout(fadeOutPoll, boundedDuration(payload.durationMs, closed ? 12_000 : 60_000));
  }

  function showPoll(payload) {
    const changingToResult = payload.state === 'closed' && !pollShell.classList.contains('hidden') && pollShell.dataset.state === 'open';
    if (!changingToResult) { renderPoll(payload); return; }
    clearTimeout(pollHideTimer); clearInterval(pollCountdownTimer); clearTimeout(pollTransitionTimer);
    pollShell.classList.add('poll-leaving');
    pollTransitionTimer = setTimeout(() => {
      pollShell.classList.remove('poll-leaving'); renderPoll(payload); pollShell.classList.add('poll-result-enter');
      pollTransitionTimer = setTimeout(() => pollShell.classList.remove('poll-result-enter'), 480);
    }, 420);
  }

  function rollCallEntry(entry, fallbackRank) {
    if (!entry || typeof entry !== 'object') return undefined;
    const displayName = boundedText(entry.displayName, 80);
    if (!displayName) return undefined;
    return {
      rank: Number.isSafeInteger(entry.rank) ? Math.max(1, Math.min(99, entry.rank)) : fallbackRank,
      displayName,
      count: Number.isSafeInteger(entry.count) ? Math.max(0, Math.min(9999, entry.count)) : 0,
    };
  }

  function buildRollCallRow(entry, podium = false) {
    const row = document.createElement(podium ? 'article' : 'div');
    row.className = podium ? `roll-call-place roll-call-place-${entry.rank}` : 'roll-call-runner';
    const rank = document.createElement('span'); rank.className = 'roll-call-rank'; rank.textContent = `#${entry.rank}`;
    const name = document.createElement('strong'); name.className = 'roll-call-name'; name.textContent = entry.displayName;
    const count = document.createElement('span'); count.className = 'roll-call-count'; count.textContent = trf(entry.count === 1 ? '{count} check-in' : '{count} check-ins', { count: entry.count });
    row.append(rank, name, count);
    return row;
  }

  function setRedemptionPlatform(platform) { const colors = { twitch: '#bf94ff', kick: '#78ff55', youtube: '#ff7575', tiktok: '#58ede7', facebook: '#64a4ff' }; document.documentElement.style.setProperty('--redemption-platform', colors[platform] || '#f2cc68'); }

  function showRollCall(payload) {
    setRedemptionPlatform(payload.platform);
    const leaders = (Array.isArray(payload.leaders) ? payload.leaders : [])
      .slice(0, 8).map((entry, index) => rollCallEntry(entry, index + 1)).filter(Boolean);
    rollCallTitle.textContent = boundedText(payload.headline || payload.title, 80, 'Roll Call');
    rollCallSubtitle.textContent = boundedText(payload.subtitle, 120, leaders.length ? 'Monthly check-in leaderboard' : 'The noticeboard is ready for its first check-in');
    rollCallMonth.textContent = boundedText(payload.monthLabel, 40, 'CURRENT SEASON').toUpperCase();
    const displayed = leaders.length ? leaders : [{ rank: 1, displayName: 'Your name belongs here', count: 0 }, { rank: 2, displayName: 'Check in today', count: 0 }, { rank: 3, displayName: 'Grow with the village', count: 0 }];
    rollCallPodium.replaceChildren(...displayed.slice(0, 3).map((entry) => buildRollCallRow(entry, true)));
    rollCallRunners.replaceChildren(...leaders.slice(3).map((entry) => buildRollCallRow(entry, false)));
    rollCallRunners.classList.toggle('hidden', leaders.length <= 3);
    rollCallShell.dataset.mode = ['leaderboard', 'checkin', 'monthly-winner', 'preview'].includes(payload.mode) ? payload.mode : 'leaderboard';
    rollCallShell.classList.remove('hidden');
    cardTimer = setTimeout(hideCard, boundedDuration(payload.durationMs, 20_000));
  }

  function finishFirstFive() {
    clearTimeout(cardTimer);
    firstFiveShell.classList.add('hidden');
    firstFiveActivePlatform = '';
    const next = firstFiveQueue.shift();
    if (next) { firstFiveActivePlatform = '__gap__'; firstFiveGapTimer = setTimeout(() => renderFirstFive(next), firstFiveGapMs); }
  }

  function compactReign(claimedAt) {
    const elapsed = Date.now() - Date.parse(claimedAt);
    if (!Number.isFinite(elapsed) || elapsed < 0) return 'Just claimed';
    const minutes = Math.floor(elapsed / 60_000);
    if (minutes < 1) return 'Just claimed';
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60); const remainder = minutes % 60;
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
  }

  function showFanCrown(payload) {
    const holder = payload.holder && typeof payload.holder === 'object' ? payload.holder : {};
    const held = payload.state !== 'open' && boundedText(holder.displayName, 100).length > 0;
    const displayName = held ? boundedText(holder.displayName, 100, 'Champion') : 'The crown is waiting';
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    setRedemptionPlatform(holder.platform || payload.platform);
    fanCrownShell.dataset.state = held ? 'held' : 'open'; fanCrownShell.dataset.background = ['glass', 'solid', 'none'].includes(style.backgroundMode) ? style.backgroundMode : 'glass'; fanCrownShell.dataset.font = ['display', 'broadcast', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'display';
    fanCrownShell.style.setProperty('--crown-background', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#201335', .94)); fanCrownShell.style.setProperty('--crown-solid', safeColor(style.backgroundColor, '#201335')); fanCrownShell.style.setProperty('--crown-accent', safeColor(style.accentColor, '#f4cc63')); fanCrownShell.style.setProperty('--crown-text', safeColor(style.textColor, '#ffffff'));
    fanCrownEvent.textContent = boundedText(payload.eventTitle || payload.title, 50, held ? 'CROWN CAPTURED' : 'CROWN AVAILABLE'); fanCrownStatus.textContent = held ? 'CURRENT CROWN HOLDER' : 'WHO WILL CLAIM IT?';
    fanCrownName.textContent = displayName; fanCrownName.dataset.length = displayName.length > 44 ? 'very-long' : displayName.length > 28 ? 'long' : 'normal';
    fanCrownPlatform.textContent = held ? boundedText(holder.platform, 20, 'viewer').toUpperCase() : 'OPEN TO THE VILLAGE';
    fanCrownCost.textContent = `${Number.isSafeInteger(payload.currentCost) ? Math.max(0, payload.currentCost).toLocaleString('en-US') : '0'} PTS`;
    fanCrownCaptures.textContent = held && Number.isSafeInteger(holder.captures) ? Math.max(0, holder.captures).toLocaleString('en-US') : '0'; fanCrownReign.textContent = held ? compactReign(boundedText(holder.claimedAt, 40)) : '—';
    fanCrownSeason.textContent = trf('{season} LEADERS', { season: tr(boundedText(payload.seasonMonth, 20, 'CURRENT SEASON').toUpperCase()) });
    const avatar = held ? safeUrl(holder.avatarUrl || payload.imageUrl) : undefined;
    if (avatar) { fanCrownAvatar.src = avatar; fanCrownAvatar.classList.remove('hidden'); fanCrownAvatarFallback.classList.add('hidden'); } else { fanCrownAvatar.classList.add('hidden'); fanCrownAvatar.removeAttribute('src'); fanCrownAvatarFallback.classList.remove('hidden'); fanCrownAvatarFallback.textContent = [...displayName][0]?.toUpperCase() || 'V'; }
    const leaderNodes = (Array.isArray(payload.leaders) ? payload.leaders : []).slice(0, 3).map((entry, index) => { const chip = document.createElement('span'); chip.className = 'fan-crown-leader'; chip.textContent = `#${Number.isInteger(entry.rank) ? entry.rank : index + 1} ${boundedText(entry.displayName, 50, 'Villager')} · ${Number.isSafeInteger(entry.totalSpent) ? entry.totalSpent.toLocaleString('en-US') : 0} pts`; return chip; });
    fanCrownLeaders.replaceChildren(...leaderNodes); fanCrownShell.classList.remove('hidden'); cardTimer = setTimeout(hideCard, boundedDuration(payload.durationMs, 20_000));
  }

  function showFirstFive(payload) {
    const platform = boundedText(payload.platform, 20, 'twitch').toLowerCase();
    setRedemptionPlatform(platform);
    if (firstFiveActivePlatform) {
      if (firstFiveActivePlatform === platform && !firstFiveShell.classList.contains('hidden')) { renderFirstFive(payload, true); return; }
      const existing = firstFiveQueue.findIndex((item) => boundedText(item.platform, 20, 'twitch').toLowerCase() === platform);
      if (existing >= 0) firstFiveQueue[existing] = payload;
      else if (firstFiveQueue.length < 4) firstFiveQueue.push(payload);
      return;
    }
    renderFirstFive(payload);
  }

  function renderFirstFive(payload, updating = false) {
    const queued = firstFiveQueue;
    if (!updating) { hideCard(); firstFiveQueue = queued; }
    setRedemptionPlatform(payload.platform);
    firstFiveActivePlatform = boundedText(payload.platform, 20, 'twitch').toLowerCase();
    firstFiveGapMs = Math.max(1_000, Math.min(10_000, Number.isInteger(payload.queueGapMs) ? payload.queueGapMs : 2_000));
    const claims = (Array.isArray(payload.placements) ? payload.placements : []).filter((item) => item && typeof item === 'object').slice(0, 5);
    const claimAt = (position) => claims.find((item) => Number(item.position) === position);
    const boardPlatformLabel = ({ twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok', facebook: 'Facebook' })[firstFiveActivePlatform];
    firstFiveTitle.textContent = boardPlatformLabel ? trf('{platform} First Five', { platform: boardPlatformLabel }) : boundedText(payload.headline, 50, 'First Five');
    firstFiveSubtitle.textContent = boundedText(payload.subtitle, 100, claims.length >= 5 ? 'The arrival board is complete' : 'Who will arrive next?');
    firstFiveProgress.textContent = `${claims.length} / 5`;
    firstFiveMonth.textContent = trf('{season} LEADERS', { season: tr(boundedText(payload.monthLabel, 30, 'CURRENT MONTH').toUpperCase()) });
    const places = [];
    for (let position = 1; position <= 5; position += 1) {
      const claim = claimAt(position); const row = document.createElement('article'); row.className = 'first-five-place'; row.dataset.filled = claim ? 'true' : 'false';
      const badge = document.createElement('span'); badge.className = 'first-five-rank'; badge.textContent = String(position).padStart(2, '0');
      const copy = document.createElement('div'); copy.className = 'first-five-copy'; const label = document.createElement('small'); label.textContent = tr(`${['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH'][position - 1]} ARRIVAL`);
      const name = document.createElement('strong'); name.textContent = claim ? boundedText(claim.displayName, 100, 'Viewer') : 'Waiting for a viewer'; copy.append(label, name);
      const platform = document.createElement('span'); platform.className = 'first-five-platform'; platform.textContent = claim ? boundedText(claim.platform, 20, 'viewer').toUpperCase() : 'OPEN';
      row.append(badge, copy, platform); places.push(row);
    }
    firstFivePlaces.replaceChildren(...places);
    const leaderNodes = (Array.isArray(payload.leaders) ? payload.leaders : []).slice(0, 3).map((entry, index) => {
      const chip = document.createElement('span'); chip.className = 'first-five-leader'; chip.textContent = `#${Number.isInteger(entry.rank) ? entry.rank : index + 1} ${boundedText(entry.displayName, 50, 'Villager')} - ${Number.isInteger(entry.points) ? entry.points : 0} pts`; return chip;
    });
    firstFiveLeaders.replaceChildren(...leaderNodes); firstFiveShell.classList.remove('hidden');
    clearTimeout(cardTimer);
    cardTimer = setTimeout(finishFirstFive, boundedDuration(payload.durationMs, 30_000));
  }

  function hideTimer(payload = {}) {
    if (timerPreviewHeld && payload.force !== true) return;
    timerPreviewHeld = false;
    clearInterval(timerTickTimer);
    clearTimeout(timerHideTimer);
    if (timerShell.classList.contains('hidden')) {
      timerShell.removeAttribute('style'); timerShell.dataset.state = 'idle'; timerShell.dataset.variant = ''; timerShell.dataset.size = ''; timerShell.dataset.position = '';
      return;
    }
    timerShell.classList.add('timer-fading');
    timerHideTimer = setTimeout(() => {
      timerShell.classList.add('hidden'); timerShell.classList.remove('timer-fading');
      timerShell.removeAttribute('style'); timerShell.dataset.state = 'idle'; timerShell.dataset.variant = ''; timerShell.dataset.size = ''; timerShell.dataset.position = '';
    }, 360);
  }

  function hideLabels() {
    labelShell.classList.add('hidden');
    labelList.replaceChildren();
  }

  function hideCredits() {
    creditsAnimation?.cancel();
    creditsAnimation = undefined;
    creditsShell.classList.add('hidden');
    creditsTrack.replaceChildren();
  }

  function creditsText(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  function buildCredits(payload) {
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    creditsTrack.replaceChildren();
    const headline = boundedText(payload.headline, 80);
    const subtitle = boundedText(payload.subtitle, 160);
    if (headline) creditsTrack.append(creditsText('h1', 'credits-headline', headline));
    if (subtitle) creditsTrack.append(creditsText('p', 'credits-subtitle', subtitle));
    const sections = Array.isArray(payload.sections) ? payload.sections.slice(0, 7) : [];
    for (const section of sections) {
      const names = Array.isArray(section?.names) ? section.names.slice(0, 1000) : [];
      if (!names.length) continue;
      const block = document.createElement('section');
      block.className = 'credits-section';
      block.append(creditsText('h2', 'credits-section-title', boundedText(section.title, 80, 'Thank you')));
      const list = document.createElement('ul');
      list.className = 'credits-names';
      for (const entry of names) {
        const name = boundedText(entry?.name, 100);
        if (!name) continue;
        const item = creditsText('li', 'credits-name', name);
        item.dataset.platform = boundedText(entry.platform, 32);
        if (names.length === 1) item.dataset.single = 'true';
        if (Number.isSafeInteger(entry.count) && entry.count > 1) item.append(creditsText('span', 'credits-count', `×${entry.count}`));
        list.append(item);
      }
      block.append(list);
      creditsTrack.append(block);
    }
    const endMessage = boundedText(payload.endMessage, 120);
    const end = creditsText('p', 'credits-end', endMessage);
    end.classList.toggle('hidden', !endMessage);
    creditsTrack.append(end);
    const backgroundMode = ['glass', 'solid', 'none'].includes(style.backgroundMode) ? style.backgroundMode : 'none';
    creditsShell.dataset.background = backgroundMode;
    creditsShell.dataset.font = ['display', 'broadcast', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
    creditsShell.dataset.platformColors = style.platformColors === false ? 'false' : 'true';
    creditsShell.style.setProperty('--credits-background', safeColor(style.backgroundColor, '#0b0f17'));
    creditsShell.style.setProperty('--credits-background-rendered', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#0b0f17', 0.72));
    creditsShell.style.setProperty('--credits-accent', safeColor(style.accentColor, '#7ff5cc'));
    creditsShell.style.setProperty('--credits-text', safeColor(style.textColor, '#ffffff'));
    creditsShell.style.setProperty('--credits-size', `${Number.isFinite(style.fontSize) ? Math.max(18, Math.min(96, style.fontSize)) : 38}px`);
    creditsShell.style.setProperty('--credits-columns', String(Number.isSafeInteger(style.columns) ? Math.max(1, Math.min(4, style.columns)) : 2));
    return { end, loop: style.loop === true, speed: Number.isFinite(style.scrollSpeed) ? Math.max(20, Math.min(300, style.scrollSpeed)) : 70 };
  }

  // Rolls from just below the canvas upward. Without looping, the closing line stops in the middle
  // of the canvas and stays there; with looping, everything scrolls off and starts again.
  function rollCredits(payload = creditsPayload) {
    if (!payload) return;
    creditsAnimation?.cancel();
    hideCard(); hideTimer(); hideLabels(); hideWheel(); hidePoll();
    const { end, loop, speed } = buildCredits(payload);
    creditsShell.classList.remove('hidden');
    creditsRolledOnce = true;
    const height = creditsShell.clientHeight || innerHeight;
    const trackHeight = creditsTrack.scrollHeight;
    const stopAt = loop || end.classList.contains('hidden') ? -trackHeight : height / 2 - (end.offsetTop + end.offsetHeight / 2);
    const distance = height - stopAt;
    creditsTrack.dataset.state = 'rolling';
    creditsAnimation = creditsTrack.animate([
      { transform: `translate(-50%, ${height}px)` },
      { transform: `translate(-50%, ${stopAt}px)` },
    ], { duration: Math.max(1_000, (distance / speed) * 1_000), easing: 'linear', fill: 'forwards', iterations: loop ? Infinity : 1 });
    creditsAnimation.finished.then(() => { creditsTrack.dataset.state = 'finished'; }, () => undefined);
  }

  function updateCredits(payload) {
    creditsPayload = payload;
    const autoRoll = payload.style?.autoRollOnShow !== false;
    // A preview always rolls. Otherwise the first list after loading rolls once when auto-roll is on,
    // so a source refreshed by OBS on scene show starts straight away; later lists wait for the next show.
    if (payload.preview === true || (autoRoll && !creditsRolledOnce)) rollCredits(payload);
  }

  function hideTracker() {
    trackerShell.classList.add('hidden');
    trackerRows.replaceChildren();
  }

  function showTracker(payload) {
    const rows = Array.isArray(payload.rows) ? payload.rows.slice(0, 12) : [];
    if (payload.visible !== true || trackerMode === 'off' || rows.length === 0) return hideTracker();
    const count = (value) => Number.isSafeInteger(value) && value > 0 ? value : 0;
    trackerTitle.textContent = boundedText(payload.title, 40, 'PUNISHMENTS') || 'PUNISHMENTS';
    trackerMonth.textContent = boundedText(payload.monthLabel, 30, 'THIS MONTH') || 'THIS MONTH';
    trackerRows.replaceChildren(...rows.map((row) => {
      const item = document.createElement('div'); item.className = 'tracker-row';
      const name = document.createElement('span'); name.className = 'tracker-name'; name.textContent = boundedText(row?.name, 40, '');
      const values = document.createElement('span'); values.className = 'tracker-values';
      const owed = document.createElement('span'); owed.className = 'tracker-owed'; owed.dataset.owed = count(row?.owed) > 0 ? 'true' : 'false'; owed.textContent = count(row?.owed).toLocaleString('en-US');
      const month = document.createElement('span'); month.textContent = count(row?.month).toLocaleString('en-US');
      values.append(owed, month); item.append(name, values); return item;
    }));
    const now = boundedText(payload.now, 80, '');
    trackerNow.textContent = now; trackerNow.classList.toggle('hidden', !now);
    trackerShell.dataset.position = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(payload.position) ? payload.position : 'bottom-left';
    trackerShell.classList.remove('hidden');
  }

  function hideCounter() {
    counterShell.classList.add('hidden');
    counterIcon.classList.add('hidden'); counterIcon.removeAttribute('src');
  }

  function showCounter(payload) {
    hideCard(); hideTimer(); hideLabels(); hideWheel(); clearMedia(activePlaybackId ? 'stopped' : undefined);
    if (payload.visible !== true) return hideCounter();
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const iconUrl = safeUrl(payload.iconUrl);
    if (iconUrl && style.showIcon !== false) { counterIcon.src = iconUrl; counterIcon.classList.remove('hidden'); } else { counterIcon.classList.add('hidden'); counterIcon.removeAttribute('src'); }
    counterName.textContent = boundedText(payload.name, 80, 'STREAM COUNTER') || 'STREAM COUNTER';
    counterValue.textContent = Number.isSafeInteger(payload.value) ? payload.value.toLocaleString('en-US') : '0';
    counterName.classList.toggle('hidden', style.showLabel === false);
    counterShell.dataset.animation = ['pop', 'pulse', 'bounce', 'flash', 'slide', 'none'].includes(style.animation) ? style.animation : 'pop';
    counterShell.dataset.font = ['display', 'broadcast', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
    counterShell.dataset.layout = ['horizontal', 'vertical'].includes(style.layout) ? style.layout : 'horizontal';
    counterShell.style.setProperty('--counter-background', safeColor(style.backgroundColor, '#111827'));
    counterShell.style.setProperty('--counter-accent', safeColor(style.accentColor, '#7ee0ff'));
    counterShell.style.setProperty('--counter-text', safeColor(style.textColor, '#ffffff'));
    counterShell.style.setProperty('--counter-border', safeColor(style.borderColor, '#7ee0ff'));
    counterShell.style.setProperty('--counter-border-width', `${Number.isInteger(style.borderWidth) ? Math.max(0, Math.min(12, style.borderWidth)) : 3}px`);
    counterShell.style.setProperty('--counter-radius', `${Number.isInteger(style.borderRadius) ? Math.max(0, Math.min(64, style.borderRadius)) : 24}px`);
    counterShell.style.setProperty('--counter-spacing', `${Number.isInteger(style.spacing) ? Math.max(0, Math.min(64, style.spacing)) : 24}px`);
    counterShell.style.setProperty('--counter-value-size', `${Number.isInteger(style.fontSize) ? Math.max(24, Math.min(120, style.fontSize)) : 72}px`);
    counterShell.style.setProperty('--counter-align', ['left', 'center', 'right'].includes(style.alignment) ? style.alignment : 'left');
    counterShell.dataset.shadow = style.shadow === false ? 'off' : 'on';
    counterShell.classList.remove('hidden', 'counter-change'); void counterShell.offsetWidth; counterShell.classList.add('counter-change');
  }

  function hideHydration() {
    clearInterval(hydrationCountdownTimer);
    clearTimeout(hydrationHideTimer);
    clearTimeout(hydrationFadeTimer);
    hydrationCountdownTimer = undefined;
    hydrationHideTimer = undefined;
    hydrationFadeTimer = undefined;
    hydrationShell.classList.remove('hydration-leaving');
    hydrationShell.classList.add('hidden');
    hydrationNotice.classList.add('hidden');
  }

  // The timed close fades the card out gently instead of cutting it off.
  function fadeOutHydration() {
    hydrationShell.classList.add('hydration-leaving');
    hydrationFadeTimer = setTimeout(hideHydration, 700);
  }

  function showHydration(payload) {
    if (payload.visible === false) return hideHydration();
    hideCard(); hideTimer({ force: true }); hideLabels(); hideCounter(); hideWheel(); hidePoll();
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const total = Number.isFinite(payload.totalOunces) ? Math.max(0, Math.min(10_000, payload.totalOunces)) : 0;
    const goal = Number.isFinite(payload.goalOunces) ? Math.max(1, Math.min(512, payload.goalOunces)) : 64;
    const percentage = Math.max(0, Math.min(100, Number.isFinite(payload.percentage) ? payload.percentage : total / goal * 100));
    const displayMode = ['reminder', 'sips', 'volume'].includes(payload.displayMode) ? payload.displayMode : 'reminder';
    hydrationShell.dataset.mode = displayMode;
    document.getElementById('hydration-sip-count').textContent = displayMode === 'sips' ? `${String(Math.max(0, Math.trunc(Number(payload.sipCount) || 0)))} sips acknowledged` : '';
    hydrationShell.dataset.container = ['bottle', 'glass', 'water-tower'].includes(style.containerStyle) ? style.containerStyle : 'bottle';
    hydrationShell.dataset.background = ['glass', 'solid', 'none'].includes(style.backgroundMode) ? style.backgroundMode : 'glass';
    hydrationShell.style.setProperty('--hydration-background', safeColor(style.backgroundColor, '#0b1720'));
    hydrationShell.style.setProperty('--hydration-opacity', `${String(Math.round((Number.isFinite(style.backgroundOpacity) ? Math.max(0, Math.min(1, style.backgroundOpacity)) : .9) * 100))}%`);
    hydrationShell.style.setProperty('--hydration-water', safeColor(style.waterColor, '#55d6ff'));
    hydrationShell.style.setProperty('--hydration-highlight', safeColor(style.waterHighlightColor, '#b8f3ff'));
    hydrationShell.style.setProperty('--hydration-accent', safeColor(style.accentColor, '#7ff5cc'));
    hydrationShell.style.setProperty('--hydration-text', safeColor(style.textColor, '#ffffff'));
    hydrationShell.style.setProperty('--hydration-muted', safeColor(style.mutedColor, '#c9e7ef'));
    hydrationLiquid.style.height = `${percentage}%`;
    hydrationTotal.textContent = String(Math.round(total * 10) / 10);
    hydrationGoal.textContent = String(Math.round(goal * 10) / 10);
    hydrationPercent.textContent = `${String(Math.round(percentage))}%`;
    hydrationProgress.style.width = `${percentage}%`;
    hydrationTitle.textContent = displayMode === 'volume' ? boundedText(payload.title, 80, 'Water Goal') : 'Sip & Stay Cozy';
    hydrationStatus.textContent = payload.live === true ? 'LIVE' : payload.templatePreview === true ? 'PREVIEW' : 'READY';
    hydrationShell.classList.toggle('hydration-hide-numbers', payload.showNumbers === false);
    const notice = payload.notice && typeof payload.notice === 'object' ? boundedText(payload.notice.text, 300) : '';
    hydrationNoticeText.textContent = notice;
    hydrationNotice.classList.toggle('hidden', notice.length === 0);
    hydrationNotice.dataset.kind = boundedText(payload.notice?.kind, 20);
    // Sip break: a reminder (automatic, from a viewer, or a preview) plays the glass-and-straw animation once.
    const sipBreak = payload.sipAnimation !== false && ['automatic', 'viewer', 'preview'].includes(hydrationNotice.dataset.kind);
    hydrationShell.dataset.sip = sipBreak ? 'on' : 'off';
    document.getElementById('hydration-sip-title').textContent = sipBreak ? 'Sip break!' : 'Take a sip. Stay cozy.';
    document.getElementById('hydration-sip-line').textContent = sipBreak ? 'Time to take a sip. You thirsty?' : 'A small pause for you and your water.';
    hydrationShell.classList.remove('sip-play'); if (sipBreak) { void hydrationShell.offsetWidth; hydrationShell.classList.add('sip-play'); }
    clearInterval(hydrationCountdownTimer);
    const updateCountdown = () => {
      const nextAt = Number(payload.nextReminderAt);
      if (payload.showNextReminder === false) { hydrationNext.classList.add('hidden'); return; }
      hydrationNext.classList.remove('hidden');
      if (!Number.isFinite(nextAt) || nextAt <= Date.now()) { hydrationNext.textContent = payload.live === true ? 'Reminder due soon' : 'Starts when you go live'; return; }
      const minutes = Math.max(1, Math.ceil((nextAt - Date.now()) / 60_000));
      hydrationNext.textContent = trf('Next reminder in {minutes} min', { minutes });
    };
    updateCountdown(); hydrationCountdownTimer = setInterval(updateCountdown, 15_000);
    clearTimeout(hydrationFadeTimer);
    hydrationShell.classList.remove('hidden', 'hydration-leaving');
    fitCentered(hydrationShell);
    clearTimeout(hydrationHideTimer);
    if (payload.templatePreview !== true) hydrationHideTimer = setTimeout(fadeOutHydration, Math.max(1_000, Math.min(120_000, Number(payload.durationMs) || 10_000)));
  }

  // ---------- Local Clock: ticks on its own once it knows the look and time zone ----------
  const clockShell = document.getElementById('clock-shell');
  function clockZone(zone) {
    if (typeof zone !== 'string' || !zone) return undefined;
    try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return zone; } catch { return undefined; }
  }
  function clockParts(now, settings) {
    const options = { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: settings.hour12 ? 'h12' : 'h23' };
    if (settings.timeZone) options.timeZone = settings.timeZone;
    const parts = {};
    for (const part of new Intl.DateTimeFormat('en-GB', options).formatToParts(now)) parts[part.type] = part.value;
    return parts;
  }
  function renderClock() {
    const settings = clockSettings; if (!settings) return;
    const parts = clockParts(new Date(), settings);
    const period = settings.hour12 ? String(parts.dayPeriod || '').toUpperCase() : '';
    const time = `${parts.hour}:${parts.minute}${settings.showSeconds ? `:${parts.second}` : ''}${period ? ` ${period}` : ''}`;
    const date = `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}`;
    document.getElementById('clock-text').textContent = settings.showDate ? `${settings.uppercase ? date.toUpperCase() : date} ${time}` : time;
    document.getElementById('clock-digital-main').textContent = `${parts.hour}:${parts.minute}`;
    document.getElementById('clock-digital-seconds').textContent = settings.showSeconds ? parts.second : '';
    document.getElementById('clock-digital-period').textContent = period;
    const shortDate = `${parts.weekday}, ${parts.day} ${parts.month}`;
    for (const id of ['clock-digital-date', 'clock-analog-date']) {
      const node = document.getElementById(id); node.textContent = settings.showDate ? shortDate : ''; node.classList.toggle('hidden', !settings.showDate);
    }
    const hours = Number(parts.hour) % 12; const minutes = Number(parts.minute); const seconds = Number(parts.second);
    document.getElementById('clock-hour-hand').style.transform = `rotate(${String((hours + minutes / 60) * 30)}deg)`;
    document.getElementById('clock-minute-hand').style.transform = `rotate(${String((minutes + seconds / 60) * 6)}deg)`;
    document.getElementById('clock-second-hand').style.transform = `rotate(${String(seconds * 6)}deg)`;
  }
  function hideClock() { clearTimeout(clockTimer); clockTimer = undefined; clockSettings = undefined; clockShell.classList.add('hidden'); }
  function showClock(payload) {
    if (payload.visible === false) return hideClock();
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    clockSettings = {
      timeZone: clockZone(payload.timeZone), hour12: payload.hourFormat !== '24', showSeconds: payload.showSeconds !== false,
      showDate: payload.showDate !== false, uppercase: payload.uppercase !== false,
    };
    clockShell.dataset.style = ['text', 'digital', 'analog'].includes(payload.clockStyle) ? payload.clockStyle : 'text';
    clockShell.dataset.size = ['small', 'medium', 'large'].includes(payload.clockSize) ? payload.clockSize : 'medium';
    clockShell.dataset.background = ['none', 'glass', 'solid'].includes(style.backgroundMode) ? style.backgroundMode : 'none';
    clockShell.dataset.seconds = clockSettings.showSeconds ? 'on' : 'off';
    clockShell.style.setProperty('--clock-text', safeColor(style.textColor, '#ffffff'));
    clockShell.style.setProperty('--clock-accent', safeColor(style.accentColor, '#f5c56b'));
    clockShell.style.setProperty('--clock-background', safeColor(style.backgroundColor, '#140d1f'));
    const label = document.getElementById('clock-label');
    label.textContent = boundedText(payload.label, 60); label.classList.toggle('hidden', label.textContent.length === 0);
    const ticks = document.getElementById('clock-ticks');
    if (!ticks.childElementCount) {
      for (let index = 0; index < 60; index += 1) {
        const mark = document.createElementNS('http://www.w3.org/2000/svg', 'line'); const hour = index % 5 === 0;
        mark.setAttribute('class', `clock-tick${hour ? ' hour' : ''}`); mark.setAttribute('x1', '100'); mark.setAttribute('x2', '100');
        mark.setAttribute('y1', hour ? '14' : '12'); mark.setAttribute('y2', hour ? '28' : '19'); mark.setAttribute('transform', `rotate(${String(index * 6)} 100 100)`);
        ticks.append(mark);
      }
    }
    clockShell.classList.remove('hidden');
    clearTimeout(clockTimer);
    // Tick on each new second so the display never drifts behind the PC clock.
    const tick = () => { renderClock(); clockTimer = setTimeout(tick, 1_000 - (Date.now() % 1_000) + 5); };
    tick();
  }

  // ---------- Reward Timers: a stack of countdowns that run by themselves from each end time ----------
  const rewardTimers = document.getElementById('reward-timers');
  const PANEL_PLATFORMS = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'];
  const PANEL_BADGES = { twitch: 'T', youtube: 'YT', kick: 'K', tiktok: 'TT', facebook: 'FB' };
  let rewardTimerList = [];
  let rewardTimerLimit = 4;
  let rewardTimerTick;
  function panelAvatar(className, name, avatarUrl, platform) {
    const picture = document.createElement('span'); picture.className = className;
    const initial = [...(name || '?')][0].toUpperCase();
    if (typeof avatarUrl === 'string' && avatarUrl.startsWith('https://')) {
      const image = document.createElement('img'); image.alt = ''; image.referrerPolicy = 'no-referrer'; image.src = avatarUrl;
      image.addEventListener('error', () => { image.replaceWith(document.createTextNode(initial)); }, { once: true });
      picture.append(image);
    } else picture.append(document.createTextNode(initial));
    if (PANEL_PLATFORMS.includes(platform)) {
      const badge = document.createElement('span'); badge.className = `panel-badge panel-badge-${platform}`; badge.textContent = PANEL_BADGES[platform];
      picture.append(badge);
    }
    return picture;
  }
  function timerText(ms) {
    const total = Math.max(0, Math.ceil(ms / 1_000));
    const hours = Math.floor(total / 3_600); const minutes = Math.floor((total % 3_600) / 60); const seconds = total % 60;
    return hours > 0 ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` : `${String(minutes)}:${String(seconds).padStart(2, '0')}`;
  }
  function renderRewardTimers() {
    const now = Date.now();
    const live = rewardTimerList.filter((timer) => timer.endsAt > now).slice(0, rewardTimerLimit);
    if (live.length === 0) { hideRewardTimers(); return; }
    const rows = new Map([...rewardTimers.children].map((row) => [row.dataset.id, row]));
    let previous = null; let changed = rows.size !== live.length;
    for (const timer of live) {
      let row = rows.get(timer.id);
      if (!row) changed = true;
      if (!row) {
        row = document.createElement('article'); row.className = 'reward-timer'; row.dataset.id = timer.id;
        if (PANEL_PLATFORMS.includes(timer.platform)) row.dataset.platform = timer.platform;
        if (timer.showAvatar) row.append(panelAvatar('reward-timer-avatar', timer.viewer || timer.label, timer.avatarUrl, timer.platform));
        const body = document.createElement('div'); body.className = 'reward-timer-body';
        const head = document.createElement('div'); head.className = 'reward-timer-head';
        const label = document.createElement('strong'); label.className = 'reward-timer-label'; label.textContent = timer.label;
        const time = document.createElement('span'); time.className = 'reward-timer-time';
        head.append(label, time);
        const bar = document.createElement('div'); bar.className = 'reward-timer-bar';
        const fill = document.createElement('span'); fill.className = 'reward-timer-fill'; bar.append(fill);
        body.append(head, bar);
        if (timer.viewer) { const by = document.createElement('small'); by.className = 'reward-timer-by'; by.textContent = timer.viewer; body.append(by); }
        row.append(body);
      }
      rows.delete(timer.id);
      const left = timer.endsAt - now; const span = Math.max(1, timer.endsAt - timer.startedAt);
      row.querySelector('.reward-timer-time').textContent = timerText(left);
      row.querySelector('.reward-timer-fill').style.width = `${String(Math.max(0, Math.min(100, left / span * 100)))}%`;
      row.dataset.ending = left <= 10_000 ? 'true' : 'false';
      // Moving a row restarts its entrance animation, so only append rows that are new or out of order.
      if (row.parentNode !== rewardTimers || row.previousElementSibling !== previous) { if (previous) previous.after(row); else rewardTimers.prepend(row); }
      previous = row;
    }
    for (const row of rows.values()) row.remove();
    rewardTimers.classList.remove('hidden');
    // Measuring the panel forces a layout, so it only happens when rows come or go, not on every tick.
    if (changed || rewardTimers.dataset.fitted !== 'true') { fitToSource(rewardTimers); rewardTimers.dataset.fitted = 'true'; }
  }
  // Viewer Spotlight: long names and stats shrink until they fit their box, and only wrap onto a
  // second line when even the smallest readable size is too wide. Nothing is cut off with "…".
  function fitSpotlightText() {
    if (spotlightCard.classList.contains('hidden')) return;
    const fit = (element, min) => {
      element.style.fontSize = ''; element.classList.remove('spotlight-wrap');
      if (!element.clientWidth) return;
      let size = parseFloat(getComputedStyle(element).fontSize) || min;
      while (element.scrollWidth > element.clientWidth + 0.5 && size > min) { size = Math.max(min, size - 0.5); element.style.fontSize = `${size}px`; }
      if (element.scrollWidth > element.clientWidth + 0.5) element.classList.add('spotlight-wrap');
    };
    fit(spotlightName, 16);
    for (const element of spotlightStats.querySelectorAll('.spotlight-stat-value')) fit(element, 11);
    for (const element of spotlightStats.querySelectorAll('.spotlight-stat-name')) fit(element, 8);
  }
  addEventListener('resize', () => { fitPanels(); fitSpotlightText(); });
  function hideRewardTimers() { delete rewardTimers.dataset.fitted; clearInterval(rewardTimerTick); rewardTimerTick = undefined; rewardTimerList = []; rewardTimers.classList.add('hidden'); rewardTimers.replaceChildren(); }
  function showRewardTimers(payload) {
    if (payload.visible === false) return hideRewardTimers();
    const urlPosition = document.documentElement.dataset.cardPosition;
    const positions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    rewardTimers.dataset.position = positions.includes(urlPosition) ? urlPosition : positions.includes(payload.position) ? payload.position : 'top-right';
    rewardTimers.style.setProperty('--reward-timer-accent', safeColor(payload.accentColor, '#7ee0ff'));
    rewardTimerLimit = Number.isInteger(payload.maxOnScreen) ? Math.max(1, Math.min(10, payload.maxOnScreen)) : 4;
    const showAvatar = payload.showAvatar !== false;
    rewardTimerList = (Array.isArray(payload.timers) ? payload.timers.slice(0, 10) : []).filter((timer) => timer && Number.isFinite(timer.endsAt)).map((timer) => ({
      id: boundedText(timer.id, 60) || boundedText(timer.label, 40), label: boundedText(timer.label, 40) || 'Timer', viewer: boundedText(timer.viewer, 60),
      avatarUrl: typeof timer.avatarUrl === 'string' ? timer.avatarUrl : '', platform: timer.platform, showAvatar,
      endsAt: timer.endsAt, startedAt: Number.isFinite(timer.startedAt) ? Math.min(timer.startedAt, timer.endsAt) : Date.now(),
    }));
    // A new message redraws every row, so a changed label, picture or corner always shows.
    rewardTimers.replaceChildren(); delete rewardTimers.dataset.fitted;
    clearInterval(rewardTimerTick);
    renderRewardTimers();
    if (rewardTimerList.length > 0) rewardTimerTick = setInterval(renderRewardTimers, 500);
  }

  // ---------- Chat First: this stream's first chatter on each platform ----------
  const chatFirst = document.getElementById('chat-first');
  let chatFirstHideTimer;
  function hideChatFirst() { clearTimeout(chatFirstHideTimer); chatFirstHideTimer = undefined; chatFirst.classList.add('hidden'); document.getElementById('chat-first-list').replaceChildren(); }
  function showChatFirst(payload) {
    clearTimeout(chatFirstHideTimer);
    const entries = (Array.isArray(payload.entries) ? payload.entries : []).filter((entry) => entry && PANEL_PLATFORMS.includes(entry.platform)).slice(0, 5);
    if (payload.visible === false || entries.length === 0) return hideChatFirst();
    // Shown for a few seconds after each new first: a reloaded OBS source does not bring back an old card.
    const timed = payload.displayMode === 'timed' && Number.isFinite(payload.hideAfterMs) && payload.hideAfterMs > 0 && payload.templatePreview !== true;
    const left = timed ? (Number(payload.shownAt) || 0) + Math.min(120_000, payload.hideAfterMs) - Date.now() : Infinity;
    if (left <= 0) return hideChatFirst();
    const urlPosition = document.documentElement.dataset.cardPosition;
    const positions = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];
    chatFirst.dataset.position = positions.includes(urlPosition) ? urlPosition : positions.includes(payload.position) ? payload.position : 'top-left';
    const chatFirstLayout = ['podium', 'row', 'column'].includes(payload.layout) ? payload.layout : 'row';
    // A vertical browser source (?overlayOrientation=vertical) wraps the row into as many columns as the page is wide,
    // so five names fit a short wide page without being shrunk, and stack in one column on a narrow page.
    chatFirst.dataset.layout = chatFirstLayout === 'row' && document.documentElement.dataset.overlayOrientation === 'vertical' ? 'grid' : chatFirstLayout;
    const title = document.getElementById('chat-first-title');
    title.textContent = boundedText(payload.title, 40); title.classList.toggle('hidden', !title.textContent);
    // Places follow who chatted first overall: the podium puts place 1 in the middle and highest.
    const places = new Map([...entries].sort((left, right) => (Number(left.at) || 0) - (Number(right.at) || 0)).map((entry, index) => [entry.platform, index + 1]));
    const list = document.getElementById('chat-first-list');
    list.replaceChildren(...entries.map((entry) => {
      const name = boundedText(entry.name, 60) || 'Someone';
      const item = document.createElement('article'); item.className = 'chat-first-entry';
      item.dataset.platform = entry.platform; item.dataset.place = String(places.get(entry.platform));
      item.dataset.latest = entry.platform === payload.latest ? 'true' : 'false';
      const who = document.createElement('strong'); who.className = 'chat-first-name'; who.textContent = name;
      const meta = document.createElement('span'); meta.className = 'chat-first-meta';
      const count = Number.isSafeInteger(entry.count) && entry.count > 0 ? entry.count : 1;
      meta.textContent = payload.showCount === false ? boundedText(entry.platformLabel, 20) : `${boundedText(entry.platformLabel, 20)} · ${trf('{count}x first', { count: count.toLocaleString('en-US') })}`;
      const copy = document.createElement('div'); copy.className = 'chat-first-copy'; copy.append(who, meta);
      item.append(panelAvatar('chat-first-avatar', name, entry.avatarUrl, entry.platform), copy);
      if (chatFirst.dataset.layout === 'podium') { const step = document.createElement('span'); step.className = 'chat-first-step'; step.textContent = String(places.get(entry.platform)); item.append(step); }
      return item;
    }));
    chatFirst.classList.remove('hidden');
    if (Number.isFinite(left)) chatFirstHideTimer = setTimeout(hideChatFirst, left);
  }

  function hideWheel() {
    clearTimeout(wheelTimer); clearTimeout(wheelRevealTimer); clearTimeout(wheelTickTimer);
    wheelShell.classList.add('hidden');
    wheelResult.classList.remove('revealed');
    wheelLabels.replaceChildren(); wheelStuds.replaceChildren();
    wheel.removeAttribute('style');
  }

  function boundedText(value, maximum, fallback = '') {
    return typeof value === 'string' ? [...value.replace(/[\u0000-\u001f\u007f]/gu, ' ').replace(/\s+/gu, ' ').trim()].slice(0, maximum).join('') : fallback;
  }

  function safeColor(value, fallback) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/iu.test(value) ? value : fallback;
  }

  function colorWithOpacity(value, opacity, fallback, fallbackOpacity) {
    const color = safeColor(value, fallback);
    const alpha = typeof opacity === 'number' && Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : fallbackOpacity;
    return `rgb(${parseInt(color.slice(1, 3), 16)} ${parseInt(color.slice(3, 5), 16)} ${parseInt(color.slice(5, 7), 16)} / ${alpha})`;
  }

  function showChatPlayGame(payload) {
    const gameKind = ['trivia', 'unscramble', 'duel'].includes(payload.gameKind) ? payload.gameKind : 'trivia';
    const gameName = boundedText(payload.gameName, 80, gameKind);
    chatPlayGameShell.dataset.game = gameKind;
    chatPlayGameState.textContent = gameKind === 'duel' ? 'CHALLENGE OPEN' : 'ROUND OPEN';
    chatPlayGameName.textContent = gameName;
    chatPlayPrompt.textContent = boundedText(payload.prompt, 300);
    chatPlayPrompt.classList.toggle('hidden', !chatPlayPrompt.textContent);
    chatPlayChoices.replaceChildren();
    const choices = Array.isArray(payload.choices) ? payload.choices.slice(0, 6) : [];
    choices.forEach((choice, index) => { const item = document.createElement('span'); item.textContent = `${index + 1}. ${boundedText(choice, 100)}`; chatPlayChoices.append(item); });
    chatPlayChoices.classList.toggle('hidden', choices.length === 0);
    const challenger = boundedText(payload.challenger, 100); const opponent = boundedText(payload.opponent, 100);
    chatPlayDuelists.classList.toggle('hidden', !challenger || !opponent); chatPlayChallenger.textContent = challenger; chatPlayOpponent.textContent = opponent;
    const hint = boundedText(payload.hint, 180); chatPlayHint.textContent = hint ? `Hint: ${hint}` : ''; chatPlayHint.classList.toggle('hidden', !hint);
    chatPlayInstruction.textContent = boundedText(payload.instruction, 120, 'Play in chat');
    chatPlayGameShell.classList.remove('hidden');
    if (payload.sticky !== true) cardTimer = setTimeout(hideCard, boundedDuration(payload.durationMs, 300_000));
  }

  function showChatPlayWinner(payload) {
    setRedemptionPlatform(payload.winner?.platform || payload.platform);
    const winner = payload.winner && typeof payload.winner === 'object' ? payload.winner : {};
    const displayName = boundedText(winner.displayName, 100, 'Viewer');
    const platform = boundedText(winner.platform, 20, 'twitch').toUpperCase();
    const avatarUrl = safeUrl(winner.avatarUrl);
    chatPlayWinnerGame.textContent = boundedText(payload.gameName, 80, 'Chat Play').toUpperCase();
    chatPlayWinnerName.textContent = displayName;
    chatPlayWinnerName.dataset.length = displayName.length > 42 ? 'very-long' : displayName.length > 25 ? 'long' : 'normal';
    chatPlayWinnerPlatform.textContent = platform;
    chatPlayWinnerPoints.textContent = `+${Number.isInteger(payload.points) ? Math.max(0, Math.min(100_000, payload.points)).toLocaleString() : '0'}`;
    chatPlayWinnerAvatarFallback.textContent = [...displayName][0]?.toUpperCase() || 'V';
    if (avatarUrl) { chatPlayWinnerAvatar.src = avatarUrl; chatPlayWinnerAvatar.classList.remove('hidden'); chatPlayWinnerAvatarFallback.classList.add('hidden'); }
    else { chatPlayWinnerAvatar.classList.add('hidden'); chatPlayWinnerAvatarFallback.classList.remove('hidden'); }
    chatPlayWinnerShell.classList.remove('hidden');
    if (payload.sticky !== true) cardTimer = setTimeout(hideCard, boundedDuration(payload.durationMs, 10_000));
  }

  function showShoutoutSpotlight(payload) {
    const creator = payload.creator && typeof payload.creator === 'object' ? payload.creator : {};
    const displayName = boundedText(creator.displayName, 100, 'Featured Creator');
    const userName = boundedText(creator.userName, 80);
    const platform = ['twitch', 'youtube', 'kick', 'tiktok'].includes(payload.platform) ? payload.platform : 'twitch';
    const presentation = payload.presentation === 'welcome' ? 'welcome' : 'creator';
    const category = boundedText(creator.category, 140, presentation === 'welcome' ? `${platform.toUpperCase()} COMMUNITY` : `Live on ${platform}`);
    const trigger = ['raid', 'first-chat', 'manual'].includes(payload.trigger) ? payload.trigger : 'manual';
    const avatarUrl = safeUrl(creator.avatarUrl);
    const viewers = Number.isInteger(creator.viewers) ? Math.max(0, Math.min(10_000_000, creator.viewers)) : 0;
    shoutoutShell.dataset.trigger = trigger; shoutoutShell.dataset.platform = platform; shoutoutShell.dataset.presentation = presentation;
    shoutoutReason.textContent = trigger === 'raid' ? 'RAID WELCOME' : presentation === 'welcome' ? 'NEW VILLAGER' : trigger === 'first-chat' ? 'CREATOR DISCOVERED' : 'CREATOR SPOTLIGHT';
    shoutoutKicker.textContent = presentation === 'welcome' ? 'WELCOME TO THE VILLAGE' : 'GO SHOW THEM SOME LOVE';
    shoutoutName.textContent = displayName;
    shoutoutName.dataset.length = displayName.length > 28 ? 'very-long' : displayName.length > 16 ? 'long' : 'normal';
    shoutoutHandle.textContent = userName ? `@${userName}` : '@creator';
    shoutoutCategoryLabel.textContent = presentation === 'welcome' ? 'JOINING FROM' : 'STREAMING';
    shoutoutCategory.textContent = category;
    shoutoutMessage.textContent = boundedText(payload.text, 500);
    shoutoutMessage.classList.toggle('hidden', !shoutoutMessage.textContent);
    shoutoutUrl.textContent = presentation === 'welcome' ? `${platform.toUpperCase()} WELCOME` : boundedText(creator.channelUrl, 180, userName ? `${platform}.tv/${userName}` : platform);
    shoutoutAvatarFallback.textContent = [...displayName][0]?.toUpperCase() || 'V';
    if (avatarUrl) { shoutoutAvatar.src = avatarUrl; shoutoutAvatar.classList.remove('hidden'); shoutoutAvatarFallback.classList.add('hidden'); }
    else { shoutoutAvatar.classList.add('hidden'); shoutoutAvatarFallback.classList.remove('hidden'); }
    if (trigger === 'raid' && viewers > 0) { shoutoutViewers.textContent = `${viewers.toLocaleString()} RAIDERS`; shoutoutViewers.classList.remove('hidden'); }
    else { shoutoutViewers.textContent = ''; shoutoutViewers.classList.add('hidden'); }
    shoutoutShell.classList.remove('hidden');
    if (payload.sticky !== true) cardTimer = setTimeout(hideCard, boundedDuration(payload.durationMs, 10_000));
  }

  function playCompletionTone(payload) {
    const tone = ['soft-chime', 'digital-pop', 'celebration'].includes(payload.completionTone) ? payload.completionTone : 'none';
    const sequence = Number.isInteger(payload.completionSequence) ? payload.completionSequence : -1;
    if (payload.playCompletionTone !== true || tone === 'none' || sequence === lastCompletionSequence) return;
    lastCompletionSequence = sequence;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      const audio = new AudioContextClass();
      const volume = typeof payload.toneVolume === 'number' && Number.isFinite(payload.toneVolume) ? Math.max(0, Math.min(1, payload.toneVolume)) : 0.6;
      const notes = tone === 'soft-chime' ? [[659.25, 0, 0.2], [880, 0.18, 0.48]]
        : tone === 'digital-pop' ? [[440, 0, 0.08], [659.25, 0.08, 0.2]]
          : [[523.25, 0, 0.12], [659.25, 0.11, 0.25], [783.99, 0.24, 0.5]];
      for (const [frequency, offset, length] of notes) {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = tone === 'digital-pop' ? 'square' : 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, audio.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume * 0.25), audio.currentTime + offset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + offset + length);
        oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.start(audio.currentTime + offset); oscillator.stop(audio.currentTime + offset + length + 0.02);
      }
      setTimeout(() => void audio.close(), 1_000);
    } catch { /* Audio is optional and may be blocked by the browser source. */ }
  }

  function showTimer(payload) {
    hideCard();
    hideLabels();
    clearMedia(activePlaybackId ? 'stopped' : undefined);
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    timerPreviewHeld = payload.preview === true;
    const remaining = Number.isInteger(payload.remainingSeconds) && payload.remainingSeconds >= 0 ? payload.remainingSeconds : 0;
    const maximum = Number.isInteger(payload.maximumSeconds) && payload.maximumSeconds > 0 ? payload.maximumSeconds : 1;
    const computedTime = `${String(Math.floor(remaining / 3600)).padStart(2, '0')}:${String(Math.floor((remaining % 3600) / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    const livePlatforms = Array.isArray(payload.livePlatforms) ? payload.livePlatforms.filter((value) => typeof value === 'string').slice(0, 4) : [];
    timerLabel.textContent = boundedText(payload.label, 80, 'TIMER') || 'TIMER';
    const completed = payload.completed === true;
    timerTime.textContent = completed ? (boundedText(payload.completionMessage, 200, 'The stream is starting now!') || 'The stream is starting now!')
      : moduleId === 'thsv.starting-soon-countdown'
        ? `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`
        : (/^(?:\d{2,4}:)?\d{2}:\d{2}$/u.test(payload.remainingText) ? payload.remainingText : computedTime);
    timerTime.classList.toggle('timer-complete-message', completed);
    const badgeText = boundedText(payload.badgeText, 32);
    timerBadge.textContent = badgeText || (completed ? 'COMPLETE' : payload.running === true ? 'RUNNING' : payload.live === true ? 'PAUSED' : 'READY');
    timerReason.textContent = boundedText(payload.lastReason, 120, 'Waiting for an update').replace(/-/gu, ' ');
    timerPlatforms.textContent = boundedText(payload.contextText, 100) || (livePlatforms.length > 0 ? livePlatforms.join(' + ') : 'Ready for scene control');
    timerProgress.style.width = `${Math.max(0, Math.min(100, remaining / maximum * 100)).toFixed(2)}%`;
    timerProgressTrack.classList.toggle('hidden', style.showProgressBar === false);
    const backgroundMode = ['glass', 'solid', 'none'].includes(style.backgroundMode) ? style.backgroundMode : 'glass';
    const fontFamily = ['display', 'broadcast', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'display';
    timerShell.dataset.state = completed ? 'complete' : payload.critical === true ? 'critical' : payload.warning === true ? 'warning' : payload.running === true ? 'running' : 'paused';
    timerShell.dataset.variant = payload.variant === 'ad-break' || payload.variant === 'compact' ? payload.variant : '';
    // A compact countdown is pinned to one corner or edge so it stays off the gameplay.
    const compact = payload.variant === 'compact';
    timerShell.dataset.size = compact && ['small', 'medium'].includes(payload.size) ? payload.size : '';
    timerShell.dataset.position = compact && ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'].includes(payload.position) ? payload.position : '';
    timerShell.dataset.background = backgroundMode;
    timerShell.dataset.font = fontFamily;
    timerShell.style.setProperty('--timer-background', safeColor(style.backgroundColor, '#0b1017'));
    timerShell.style.setProperty('--timer-background-rendered', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#0b1017', 0.88));
    timerShell.style.setProperty('--timer-accent', safeColor(style.accentColor, '#7ee0ff'));
    timerShell.style.setProperty('--timer-text', safeColor(style.textColor, '#eff7ff'));
    timerShell.style.setProperty('--timer-muted', safeColor(style.mutedColor, '#dfefff'));
    timerShell.style.setProperty('--timer-warning', safeColor(style.warningColor, '#f0c15a'));
    timerShell.style.setProperty('--timer-critical', safeColor(style.criticalColor, '#ff6b7d'));
    timerShell.style.setProperty('--timer-live', safeColor(style.liveColor, '#61f2a4'));
    timerShell.style.setProperty('--timer-border', safeColor(style.borderColor, '#85cbff'));
    clearTimeout(timerHideTimer);
    timerShell.classList.remove('hidden', 'timer-fading');
    clearInterval(timerTickTimer);
    if (payload.running === true && !completed && payload.preview !== true) {
      const suppliedDeadline = Number(payload.endsAt);
      const emittedAt = Date.parse(payload.emittedAt);
      const deadline = Number.isFinite(suppliedDeadline) && suppliedDeadline > 0 ? suppliedDeadline
        : (Number.isFinite(emittedAt) ? emittedAt : Date.now()) + remaining * 1000;
      // A timer can run for a whole stream, so the page is only touched when the shown second changes.
      let shownSeconds = -1;
      const tick = () => {
        const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        if (seconds === shownSeconds) return;
        shownSeconds = seconds;
        timerTime.textContent = seconds >= 3600
          ? [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(v => String(v).padStart(2, '0')).join(':')
          : [Math.floor(seconds / 60), seconds % 60].map(v => String(v).padStart(2, '0')).join(':');
        timerProgress.style.width = String(Math.max(0, Math.min(100, seconds / maximum * 100))) + '%';
      };
      tick(); timerTickTimer = setInterval(tick, 250);
    }
    playCompletionTone(payload);
  }

  function showCard(payload) {
    if (payload.cardKind === 'first-five') return showFirstFive(payload);
    hideCard();
    hideTimer();
    hideLabels();
    hideWheel();
    if (payload.cardKind === 'village-roll-call') return showRollCall(payload);
    if (payload.cardKind === 'village-polls') return showPoll(payload);
    if (payload.cardKind === 'village-draw') return showVillageDraw(payload);
    if (payload.cardKind === 'fan-crown') return showFanCrown(payload);
    if (payload.cardKind === 'chat-play-game') return showChatPlayGame(payload);
    if (payload.cardKind === 'chat-play-winner') return showChatPlayWinner(payload);
    if (payload.cardKind === 'shoutout-spotlight') return showShoutoutSpotlight(payload);
    setRedemptionPlatform(payload.platform);
    const title = typeof payload.title === 'string' ? payload.title.slice(0, 200) : '';
    const text = typeof payload.text === 'string' ? payload.text.slice(0, 1_000) : '';
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const imageUrl = safeUrl(payload.imageUrl);
    if (imageUrl) { cardImage.src = imageUrl; cardImage.classList.remove('hidden'); }
    const backgroundMode = ['glass', 'solid', 'none'].includes(style.backgroundMode) ? style.backgroundMode : 'glass';
    const fontFamily = ['display', 'broadcast', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
    const presentationMode = ['single', 'fade-carousel', 'credits-scroll', 'typewriter'].includes(payload.presentationMode) ? payload.presentationMode : 'single';
    card.dataset.background = backgroundMode;
    card.dataset.font = fontFamily;
    card.dataset.presentation = presentationMode;
    card.style.setProperty('--card-duration', `${boundedDuration(payload.durationMs, 8_000)}ms`);
    card.style.setProperty('--card-background', safeColor(style.backgroundColor, '#140d1f'));
    card.style.setProperty('--card-background-rendered', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#140d1f', 0.94));
    card.style.setProperty('--card-accent', safeColor(style.accentColor, '#ffffff'));
    card.style.setProperty('--card-border', colorWithOpacity(style.accentColor, 0.36, '#ffffff', 0.18));
    card.style.setProperty('--card-text', safeColor(style.textColor, '#ffffff'));
    const fontSize = Number.isFinite(style.fontSize) ? Math.max(20, Math.min(72, style.fontSize)) : 36;
    card.style.setProperty('--card-title-size', `${Math.min(84, Math.round(fontSize * 1.25))}px`);
    card.style.setProperty('--card-text-size', `${fontSize}px`);
    if (payload.cardKind === 'viewer-spotlight') {
      // One compact face: profile picture, name, the platform the request came from, and the tracked stats.
      const front = payload.front && typeof payload.front === 'object' ? payload.front : {};
      const displayName = boundedText(front.displayName, 100, title || 'Viewer');
      const platformLabel = boundedText(front.platformLabel, 30);
      const spotlightImageUrl = safeUrl(front.imageUrl || payload.imageUrl);
      const root = document.documentElement.dataset;
      const vertical = root.redemptionOrientation === 'vertical' || root.overlayOrientation === 'vertical' || innerWidth < 560;
      const statistics = Array.isArray(payload.stats) ? payload.stats.slice(0, 6) : [];
      genericCard.classList.add('hidden'); spotlightCard.classList.remove('hidden');
      spotlightCard.dataset.layout = vertical ? 'vertical' : 'horizontal'; card.dataset.spotlightLayout = spotlightCard.dataset.layout; card.dataset.cardKind = 'viewer-spotlight';
      if (spotlightImageUrl) { spotlightAvatar.src = spotlightImageUrl; spotlightAvatar.classList.remove('hidden'); spotlightAvatarFallback.classList.add('hidden'); }
      spotlightAvatarFallback.textContent = [...displayName][0]?.toUpperCase() || 'V'; spotlightName.textContent = displayName;
      spotlightPlatform.textContent = platformLabel;
      // Colour the badge only when it names the real platform; with the badge turned off it shows the community name instead.
      const platformKey = typeof payload.platform === 'string' ? payload.platform.toLowerCase() : '';
      if (['twitch', 'youtube', 'kick', 'tiktok', 'facebook'].includes(platformKey) && platformLabel.toLowerCase() === platformKey) spotlightPlatform.dataset.platform = platformKey;
      for (const statistic of statistics) {
        if (!statistic || typeof statistic !== 'object') continue;
        const label = boundedText(statistic.label, 40); const value = boundedText(statistic.value, 100); if (!label || !value) continue;
        const item = document.createElement('div'); item.className = 'spotlight-stat';
        const name = document.createElement('span'); name.className = 'spotlight-stat-name'; name.textContent = label;
        const amount = document.createElement('span'); amount.className = 'spotlight-stat-value'; amount.textContent = value; item.append(name, amount); spotlightStats.append(item);
      }
      requestAnimationFrame(fitSpotlightText);
    } else { genericCard.classList.remove('hidden'); spotlightCard.classList.add('hidden'); cardTitle.textContent = title; }
    // Bilingual captions: the streamer's own words, then each translation on its own line underneath.
    if (payload.cardKind === 'bilingual-caption' && Array.isArray(payload.lines)) {
      card.dataset.cardKind = 'bilingual-caption';
      cardTitle.textContent = '';
      cardText.replaceChildren(...payload.lines.slice(0, 3).filter((line) => line && typeof line.text === 'string' && line.text.trim()).map((line) => { const node = document.createElement('span'); node.className = line.kind === 'original' ? 'bilingual-line bilingual-original' : 'bilingual-line bilingual-translation'; node.lang = typeof line.language === 'string' ? line.language.slice(0, 20) : ''; node.textContent = line.text.slice(0, 500); return node; }));
    } else if (payload.cardKind !== 'viewer-spotlight' && presentationMode === 'typewriter' && text) {
      const words = text.split(/\s+/u).filter(Boolean);
      const revealDurationMs = boundedDuration(payload.revealDurationMs, boundedDuration(payload.durationMs, 8_000));
      let visible = 0;
      cardText.textContent = '';
      cardRevealTimer = setInterval(() => {
        visible += 1;
        cardText.textContent = words.slice(0, visible).join(' ');
        if (moduleId === 'thsv.voice-relay') cardText.scrollTop = cardText.scrollHeight;
        if (visible >= words.length) clearInterval(cardRevealTimer);
      }, Math.max(40, Math.floor(revealDurationMs / Math.max(1, words.length))));
    } else if (payload.cardKind !== 'viewer-spotlight') { cardText.textContent = text; cardText.scrollTop = 0; }
    card.classList.remove('hidden');
    cardTimer = setTimeout(hideCard, boundedDuration(payload.durationMs, 8_000));
  }

  function showQueue(payload) {
    const entries = Array.isArray(payload.entries) ? payload.entries.slice(0, 20) : [];
    const total = Number.isSafeInteger(payload.count) ? Math.max(entries.length, Math.min(200, payload.count)) : entries.length;
    const statusValue = boundedText(payload.status, 20, 'closed');
    showCard({ title: boundedText(payload.title, 60, 'Play Lobby') || 'Play Lobby', text: '', durationMs: 3_600_000, style: payload.style });
    card.dataset.cardKind = 'viewer-lobby';
    const line = (className, text) => { const node = document.createElement('span'); node.className = className; node.textContent = text; return node; };
    cardText.replaceChildren(line('lobby-summary', tr(statusValue.toUpperCase()) + ' · ' + trf(total === 1 ? '{count} participant' : '{count} participants', { count: total })));
    const selected = entries.find(entry => entry?.state === 'selected' || entry?.state === 'playing');
    const waiting = entries.filter(entry => entry !== selected);
    const visible = [...(selected ? [selected] : []), ...waiting].slice(0, 4);
    for (const entry of visible) {
      const row = line('lobby-row', '');
      const active = entry === selected;
      row.dataset.selected = String(active);
      row.append(line('lobby-rank', active ? (entry.state === 'playing' ? 'PLAYING' : 'UP NEXT') : String(entry.position || waiting.indexOf(entry) + 1).padStart(2, '0')));
      const identity = line('lobby-identity', '');
      identity.append(line('lobby-name', boundedText(entry.displayName, 100, 'Viewer')));
      if (entry.gamertag) identity.append(line('lobby-gamertag', boundedText(entry.gamertag, 80)));
      row.append(identity);
      if (entry.platform) { const badge = line('lobby-platform', boundedText(entry.platform, 20).toUpperCase()); const key = String(entry.platform).toLowerCase(); if (['twitch', 'youtube', 'kick', 'tiktok', 'facebook'].includes(key)) badge.dataset.platform = key; row.append(badge); }
      cardText.append(row);
    }
    if (!visible.length) cardText.append(line('lobby-empty', statusValue === 'open' ? 'Seats are open — waiting for players.' : 'The play queue is resting.'));
    if (total > visible.length) cardText.append(line('lobby-more', trf('+{count} more in the lobby', { count: total - visible.length })));
  }

  // Goal Bars: one card, a bar per goal split into platform colours, and who contributed last.
  const GOAL_PLATFORMS = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook', 'tips'];
  function showGoals(payload) {
    const goals = Array.isArray(payload.goals) ? payload.goals.slice(0, 3) : [];
    goalBoardTitle.textContent = boundedText(payload.title, 60);
    goalBoardTitle.classList.toggle('hidden', !goalBoardTitle.textContent);
    goalList.replaceChildren();
    for (const goal of goals) {
      if (!goal || typeof goal !== 'object') continue;
      const current = Number.isFinite(goal.current) ? Math.max(0, Math.floor(goal.current)) : 0;
      const target = Number.isFinite(goal.target) && goal.target > 0 ? Math.floor(goal.target) : 1;
      const row = document.createElement('article'); row.className = 'goal';
      const heading = document.createElement('div'); heading.className = 'goal-heading';
      const label = document.createElement('strong'); label.className = 'goal-label'; label.textContent = `${boundedText(goal.label, 40, 'Goal')}: ${current.toLocaleString()} / ${target.toLocaleString()}`;
      heading.append(label);
      const percent = document.createElement('span'); percent.className = 'goal-percent'; percent.textContent = `${Math.min(100, Math.floor((current / target) * 100))}%`; heading.append(percent);
      if (current >= target) row.dataset.complete = 'true';
      const reward = boundedText(goal.title, 80);
      if (reward) { const title = document.createElement('span'); title.className = 'goal-reward'; title.textContent = reward; heading.append(title); }
      const bar = document.createElement('div'); bar.className = 'goal-bar'; bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(target)); bar.setAttribute('aria-valuenow', String(Math.min(current, target)));
      const start = Number.isFinite(goal.start) ? Math.max(0, Math.floor(goal.start)) : 0;
      const parts = [{ platform: 'start', value: start }, ...(Array.isArray(goal.segments) ? goal.segments : []).map((segment) => ({ platform: GOAL_PLATFORMS.includes(segment?.platform) ? segment.platform : 'tips', value: Number.isFinite(segment?.value) ? Math.max(0, segment.value) : 0 }))];
      let used = 0;
      for (const part of parts) {
        const width = Math.max(0, Math.min(100 - used, (part.value / target) * 100)); if (width <= 0) continue;
        const fill = document.createElement('span'); fill.className = `goal-fill goal-fill-${part.platform}`; fill.style.width = `${width}%`; bar.append(fill); used += width;
      }
      row.append(heading, bar);
      // When more than one platform helped, a row of coloured dots with their numbers explains the bar's colours.
      const shares = parts.filter((part) => part.platform !== 'start' && part.value > 0);
      if (shares.length > 1) {
        const legend = document.createElement('div'); legend.className = 'goal-legend';
        for (const share of shares) { const item = document.createElement('span'); item.className = `goal-share goal-share-${share.platform}`; item.textContent = Math.round(share.value).toLocaleString(); legend.append(item); }
        row.append(legend);
      }
      const contributor = boundedText(goal.lastContributor, 80);
      if (contributor) { const last = document.createElement('small'); last.className = 'goal-last'; last.textContent = contributor; row.append(last); }
      goalList.append(row);
    }
    goalBoard.classList.toggle('hidden', goalList.children.length === 0);
  }

  // Polls & Predictions: a card per native Twitch poll, Twitch prediction or YouTube poll, with live bars,
  // a countdown and the winner highlighted. The add-on removes finished cards; this only draws them.
  let voteClockTimer;
  const voteSeen = new Map();
  const VOTE_FINAL = ['ended', 'resolved', 'canceled'];
  function playVoteTone(style, result) {
    if (style.playSounds !== true) return;
    const volume = Number.isInteger(style.soundVolume) ? Math.max(0, Math.min(100, style.soundVolume)) / 100 : 0.4;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext; if (!AudioContextClass || volume <= 0) return;
    try {
      const audio = new AudioContextClass(); const now = audio.currentTime;
      const notes = result ? [[0, 659.25], [.12, 783.99], [.24, 1046.5]] : [[0, 523.25], [.1, 659.25]];
      for (const [offset, frequency] of notes) { const oscillator = audio.createOscillator(); const gain = audio.createGain(); oscillator.frequency.value = frequency; gain.gain.setValueAtTime(.0001, now + offset); gain.gain.exponentialRampToValueAtTime(.16 * volume + .0001, now + offset + .02); gain.gain.exponentialRampToValueAtTime(.0001, now + offset + .22); oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(now + offset); oscillator.stop(now + offset + .24); }
      setTimeout(() => void audio.close(), 900);
    } catch { /* Browser-source autoplay policy may suppress optional tones. */ }
  }
  function voteStatus(card) {
    if (card.phase === 'locked') return 'LOCKED';
    if (card.phase === 'canceled') return 'CANCELED · POINTS REFUNDED';
    if (card.phase === 'resolved') return card.winners.length ? 'WINNER' : 'RESULT';
    if (card.phase === 'ended') return card.winners.length > 1 ? 'TIE' : card.winners.length === 1 ? 'WINNER' : 'POLL CLOSED';
    return card.kind === 'prediction' ? 'PREDICTIONS OPEN' : 'VOTING OPEN';
  }
  function renderVoteClocks() {
    for (const timer of voteBoard.querySelectorAll('[data-closes-at]')) {
      const remaining = Date.parse(timer.dataset.closesAt) - Date.now();
      if (!Number.isFinite(remaining)) { timer.textContent = ''; continue; }
      const seconds = Math.max(0, Math.ceil(remaining / 1000)); timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }
  }
  function voteCard(raw, style) {
    if (!raw || typeof raw !== 'object') return undefined;
    const kind = raw.kind === 'prediction' ? 'prediction' : 'poll'; const platform = raw.platform === 'youtube' ? 'youtube' : 'twitch';
    const phase = ['open', 'locked', 'ended', 'resolved', 'canceled'].includes(raw.phase) ? raw.phase : 'open';
    const choices = (Array.isArray(raw.choices) ? raw.choices : []).slice(0, 10).filter((choice) => choice && typeof choice === 'object');
    const winners = Array.isArray(raw.winners) ? raw.winners.filter(Number.isSafeInteger) : [];
    const card = { kind, platform, phase, winners };
    const unit = boundedText(kind === 'prediction' ? style.pointsLabel : style.votesLabel, 20, kind === 'prediction' ? 'points' : 'votes');
    const article = document.createElement('article'); article.className = 'vote-card'; article.dataset.kind = kind; article.dataset.platform = platform; article.dataset.phase = phase;
    const header = document.createElement('header'); header.className = 'vote-header';
    const badge = document.createElement('span'); badge.className = 'vote-badge'; badge.textContent = `${platform === 'youtube' ? 'YouTube' : 'Twitch'} ${kind}`;
    const status = document.createElement('span'); status.className = 'vote-status'; status.textContent = voteStatus(card);
    header.append(badge, status);
    const closesAt = boundedText(raw.closesAt, 40);
    if (style.showTimer !== false && phase === 'open' && closesAt && Number.isFinite(Date.parse(closesAt))) { const timer = document.createElement('span'); timer.className = 'vote-timer'; timer.dataset.closesAt = closesAt; header.append(timer); }
    else if (phase === 'locked') { const timer = document.createElement('span'); timer.className = 'vote-timer'; timer.textContent = 'Waiting for the result'; header.append(timer); }
    const title = document.createElement('strong'); title.className = 'vote-title'; title.textContent = boundedText(raw.title, 200, kind === 'prediction' ? 'Prediction' : 'Poll');
    const list = document.createElement('div'); list.className = 'vote-choices';
    choices.forEach((choice, index) => {
      const count = Number.isSafeInteger(choice.count) ? Math.max(0, choice.count) : 0;
      const percentage = Number.isFinite(choice.percentage) ? Math.max(0, Math.min(100, choice.percentage)) : 0;
      const row = document.createElement('div'); row.className = 'vote-choice'; row.dataset.winner = VOTE_FINAL.includes(phase) && winners.includes(index) ? 'true' : 'false';
      if (kind === 'prediction') row.dataset.color = choice.color === 'pink' ? 'pink' : 'blue';
      const top = document.createElement('div'); top.className = 'vote-choice-top';
      const name = document.createElement('span'); name.className = 'vote-choice-name'; name.textContent = boundedText(choice.title, 120, `Option ${index + 1}`);
      const result = document.createElement('span'); result.className = 'vote-choice-result';
      const parts = []; if (style.showPercentages !== false) parts.push(`${Math.round(percentage)}%`); if (style.showCounts !== false) parts.push(`${count.toLocaleString()} ${unit}`); result.textContent = parts.join(' · ');
      top.append(name, result);
      const track = document.createElement('div'); track.className = 'vote-track'; const fill = document.createElement('span'); fill.className = 'vote-fill'; fill.style.width = `${percentage}%`; track.append(fill);
      row.append(top, track); list.append(row);
    });
    article.append(header, title, list);
    if (style.showCounts !== false) { const total = document.createElement('small'); total.className = 'vote-total'; const value = Number.isSafeInteger(raw.total) ? Math.max(0, raw.total) : 0; total.textContent = `${value.toLocaleString()} ${unit}`; article.append(total); }
    return { element: article, key: boundedText(raw.key, 240), phase };
  }
  function showVoteBoard(payload) {
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const built = (Array.isArray(payload.cards) ? payload.cards : []).slice(0, 3).map((card) => voteCard(card, style)).filter(Boolean);
    voteBoard.dataset.position = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(style.position) ? style.position : 'top-right';
    voteBoard.replaceChildren(...built.map((card) => card.element));
    voteBoard.classList.toggle('hidden', built.length === 0);
    if (payload.preview !== true) {
      for (const card of built) {
        const before = voteSeen.get(card.key);
        if (before === undefined && !VOTE_FINAL.includes(card.phase)) playVoteTone(style, false);
        else if (before !== undefined && !VOTE_FINAL.includes(before) && VOTE_FINAL.includes(card.phase)) playVoteTone(style, true);
        voteSeen.set(card.key, card.phase);
      }
      for (const key of [...voteSeen.keys()]) if (!built.some((card) => card.key === key)) voteSeen.delete(key);
    }
    clearInterval(voteClockTimer); renderVoteClocks();
    if (voteBoard.querySelector('[data-closes-at]')) voteClockTimer = setInterval(renderVoteClocks, 1000);
  }
  function hideVoteBoard() { clearInterval(voteClockTimer); voteBoard.classList.add('hidden'); voteBoard.replaceChildren(); voteSeen.clear(); }

  function hideGoals() { goalBoard.classList.add('hidden'); goalList.replaceChildren(); }

  // Chatter Greeting: welcome bubbles with the viewer's picture, name and platform. Up to three show at once;
  // more wait their turn. The URL's card position wins over the add-on's own setting.
  const GREETING_PLATFORMS = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'];
  const GREETING_POSITIONS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];
  const greetingQueue = [];
  function showGreeting(payload) {
    if (greetingStack.children.length >= 3) { if (greetingQueue.length < 50) greetingQueue.push(payload); return; }
    const urlPosition = document.documentElement.dataset.cardPosition;
    greetingStack.dataset.position = GREETING_POSITIONS.includes(urlPosition) ? urlPosition : GREETING_POSITIONS.includes(payload.position) ? payload.position : 'bottom-left';
    const platform = GREETING_PLATFORMS.includes(payload.platform) ? payload.platform : 'twitch';
    const bubble = document.createElement('article'); bubble.className = 'greeting'; bubble.dataset.platform = platform;
    const picture = document.createElement('span'); picture.className = 'greeting-avatar';
    const name = boundedText(payload.name, 60, 'friend');
    if (typeof payload.avatarUrl === 'string' && payload.avatarUrl.startsWith('https://')) {
      const image = document.createElement('img'); image.alt = ''; image.referrerPolicy = 'no-referrer'; image.src = payload.avatarUrl;
      image.addEventListener('error', () => { image.remove(); picture.textContent = [...name][0].toUpperCase(); }, { once: true });
      picture.append(image);
    } else picture.textContent = [...name][0].toUpperCase();
    const badge = document.createElement('span'); badge.className = `greeting-platform greeting-platform-${platform}`; badge.textContent = platform === 'youtube' ? 'YT' : platform === 'facebook' ? 'FB' : platform === 'tiktok' ? 'TT' : platform[0].toUpperCase();
    picture.append(badge);
    const body = document.createElement('div'); body.className = 'greeting-body';
    const title = document.createElement('strong'); title.className = 'greeting-line'; title.textContent = boundedText(payload.greeting, 140, `Welcome, ${name}!`);
    if (/^#[0-9a-f]{6}$/iu.test(payload.nameColor ?? '')) title.style.setProperty('--greeting-name', payload.nameColor);
    body.append(title);
    const said = boundedText(payload.message, 140);
    if (said) { const quote = document.createElement('span'); quote.className = 'greeting-message'; quote.textContent = said; body.append(quote); }
    bubble.append(picture, body);
    greetingStack.append(bubble);
    fitToSource(greetingStack);
    const durationMs = Number.isFinite(payload.durationMs) ? Math.max(2_000, Math.min(30_000, payload.durationMs)) : 7_000;
    if (payload.templatePreview === true) return;
    setTimeout(() => {
      bubble.classList.add('leaving');
      setTimeout(() => { bubble.remove(); fitToSource(greetingStack); const next = greetingQueue.shift(); if (next) showGreeting(next); }, 450);
    }, durationMs);
  }
  function hideGreetings() { greetingQueue.length = 0; greetingStack.replaceChildren(); }

  // Scoreboard: this stream's totals per row with the platform split and the best stream on record.
  const SCORE_PLATFORMS = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook', 'tips'];
  const SCORE_PLATFORM_LABELS = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok', facebook: 'Facebook', tips: 'Tips' };
  const wholeNumber = (value) => Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  // ---------- Stream Bingo: one shared card for the whole community ----------
  const streamBingo = document.getElementById('stream-bingo');
  const bingoGrid = document.getElementById('bingo-grid');
  const bingoWin = document.getElementById('bingo-win');
  let bingoWinTimer;
  let bingoWinShownAt = 0;
  function hideStreamBingo() { clearTimeout(bingoWinTimer); bingoWinTimer = undefined; streamBingo.classList.add('hidden'); bingoGrid.replaceChildren(); bingoWin.classList.add('hidden'); }
  function showStreamBingo(payload) {
    const squares = Array.isArray(payload.squares) ? payload.squares.slice(0, 25) : [];
    const grid = [3, 4, 5].includes(payload.grid) ? payload.grid : 5;
    if (payload.visible === false || squares.length !== grid * grid) return hideStreamBingo();
    const urlPosition = document.documentElement.dataset.cardPosition;
    const positions = ['top-left', 'top-center', 'top-right', 'center-left', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'];
    streamBingo.dataset.position = positions.includes(urlPosition) ? urlPosition : positions.includes(payload.position) ? payload.position : 'bottom-right';
    // A vertical browser source (?overlayOrientation=vertical) always gets the stacked layout.
    streamBingo.dataset.layout = document.documentElement.dataset.overlayOrientation === 'vertical' ? 'vertical' : payload.layout === 'vertical' ? 'vertical' : 'horizontal';
    streamBingo.dataset.size = ['small', 'medium', 'large'].includes(payload.size) ? payload.size : 'medium';
    streamBingo.dataset.status = payload.status === 'won' ? 'won' : 'playing';
    // Hype mode: the card pulses when it has been quiet for a while, until the next square ticks.
    streamBingo.dataset.hype = payload.hype === true && payload.status !== 'won' ? 'true' : 'false';
    streamBingo.style.setProperty('--bingo-grid', String(grid));
    streamBingo.style.setProperty('--bingo-mark', safeColor(payload.markColor, '#7ff5cc'));
    document.getElementById('bingo-title').textContent = boundedText(payload.title, 40, 'STREAM BINGO');
    const hint = document.getElementById('bingo-hint');
    const labels = payload.labels && typeof payload.labels === 'object' ? payload.labels : {};
    const bingoWord = boundedText(labels.bingo, 20, 'BINGO!');
    hint.textContent = payload.status === 'won' ? bingoWord : boundedText(payload.joinHint, 60, 'Type !bingo to play');
    document.querySelector('#bingo-players span').textContent = boundedText(labels.players, 30, 'playing');
    const shownWin = payload.win && typeof payload.win === 'object' ? payload.win : null;
    document.querySelector('.bingo-win-word').textContent = shownWin?.bonus === true ? boundedText(labels.bonus, 20, 'FULL CARD!') : bingoWord;
    const winCells = new Set(Array.isArray(payload.winCells) ? payload.winCells.filter((cell) => Number.isInteger(cell)) : []);
    bingoGrid.replaceChildren(...squares.map((square, index) => {
      const cell = document.createElement('div'); cell.className = 'bingo-cell';
      cell.dataset.marked = square?.marked === true ? 'true' : 'false';
      if (square?.free === true) cell.dataset.free = 'true';
      if (winCells.has(index)) cell.dataset.win = 'true';
      if (PANEL_PLATFORMS.includes(square?.platform)) cell.dataset.platform = square.platform;
      if (payload.showNumbers !== false) { const number = document.createElement('span'); number.className = 'bingo-number'; number.textContent = String(index + 1); cell.append(number); }
      const text = document.createElement('span'); text.className = 'bingo-text'; text.textContent = boundedText(square?.text, 60, '?'); cell.append(text);
      const progress = boundedText(square?.progress, 20);
      if (progress) { const tally = document.createElement('span'); tally.className = 'bingo-progress'; tally.textContent = progress; cell.append(tally); }
      return cell;
    }));
    const players = document.getElementById('bingo-players');
    players.classList.toggle('hidden', payload.showPlayers === false);
    document.getElementById('bingo-player-count').textContent = (Number.isSafeInteger(payload.players) && payload.players > 0 ? payload.players : 0).toLocaleString();
    const platformList = document.getElementById('bingo-platforms');
    platformList.replaceChildren(...(Array.isArray(payload.platforms) ? payload.platforms : []).filter((platform) => PANEL_PLATFORMS.includes(platform)).map((platform) => {
      const chip = document.createElement('span'); chip.className = `panel-badge-inline panel-badge-${platform}`; chip.textContent = PANEL_BADGES[platform]; return chip;
    }));
    const recent = document.getElementById('bingo-recent');
    recent.replaceChildren(...(payload.showRecent === false || !Array.isArray(payload.recent) ? [] : payload.recent.slice(0, 3)).map((item) => {
      const row = document.createElement('li'); if (PANEL_PLATFORMS.includes(item?.platform)) row.dataset.platform = item.platform;
      row.textContent = `${Number.isInteger(item?.n) ? `${String(item.n)}. ` : ''}${boundedText(item?.text, 60)}`; return row;
    }));
    // The winner banner shows for a few seconds after each bingo; a reloaded OBS source does not replay an old one.
    clearTimeout(bingoWinTimer);
    const win = payload.win && typeof payload.win === 'object' ? payload.win : null;
    const showMs = win && Number.isFinite(win.showMs) ? Math.min(60_000, Math.max(1_000, win.showMs)) : 12_000;
    const left = win ? (payload.templatePreview === true ? showMs : (Number(win.at) || 0) + showMs - Date.now()) : 0;
    if (win && left > 0) {
      const name = win.noWinner === true ? boundedText(labels.nobody, 60, 'Nobody joined this card') : boundedText(win.name, 60, 'Someone');
      document.getElementById('bingo-win-avatar').replaceChildren(panelAvatar('bingo-win-picture', win.noWinner === true ? '?' : name, win.avatarUrl, win.platform));
      document.getElementById('bingo-win-name').textContent = name;
      const points = Number.isSafeInteger(win.points) && win.points > 0 ? `+${win.points.toLocaleString()} ${boundedText(win.currency, 40, 'points')}` : '';
      document.getElementById('bingo-win-detail').textContent = [boundedText(win.pattern, 30) || boundedText(payload.pattern, 30), points].filter(Boolean).join(' · ');
      if (bingoWinShownAt !== win.at) { bingoWin.classList.remove('bingo-win-enter'); void bingoWin.offsetWidth; bingoWin.classList.add('bingo-win-enter'); bingoWinShownAt = win.at; }
      bingoWin.classList.remove('hidden');
      bingoWinTimer = setTimeout(() => bingoWin.classList.add('hidden'), left);
    } else bingoWin.classList.add('hidden');
    streamBingo.classList.remove('hidden');
  }

  function showScoreboard(payload) {
    const rows = Array.isArray(payload.rows) ? payload.rows.slice(0, 9) : [];
    const urlPosition = document.documentElement.dataset.cardPosition;
    const positions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    scoreBoard.dataset.position = positions.includes(urlPosition) ? urlPosition : positions.includes(payload.position) ? payload.position : 'top-right';
    scoreBoardTitle.textContent = boundedText(payload.title, 60);
    scoreBoardTitle.classList.toggle('hidden', !scoreBoardTitle.textContent);
    const showRecords = rows.some((row) => Number.isFinite(row?.record));
    scoreBoard.classList.toggle('without-records', !showRecords);
    scoreList.replaceChildren();
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const item = document.createElement('div'); item.className = 'score-row'; item.classList.toggle('score-record', row.newRecord === true);
      const label = document.createElement('span'); label.className = 'score-label'; label.textContent = boundedText(row.label, 40, 'Stat');
      const split = document.createElement('span'); split.className = 'score-split';
      for (const part of Array.isArray(row.platforms) ? row.platforms.slice(0, 6) : []) {
        if (!SCORE_PLATFORMS.includes(part?.platform)) continue;
        const chip = document.createElement('span'); chip.className = `score-chip score-chip-${part.platform}`; chip.title = SCORE_PLATFORM_LABELS[part.platform];
        chip.textContent = wholeNumber(part.value).toLocaleString(); split.append(chip);
      }
      const today = document.createElement('strong'); today.className = 'score-today';
      today.textContent = wholeNumber(row.today).toLocaleString() + (row.id === 'tips' && /^[A-Z]{3}$/u.test(payload.money ?? '') ? ` ${payload.money}` : '');
      item.append(label, split, today);
      if (showRecords) {
        const record = document.createElement('span'); record.className = 'score-best';
        record.textContent = row.newRecord === true ? 'NEW BEST' : `Best ${wholeNumber(row.record).toLocaleString()}`;
        item.append(record);
      }
      scoreList.append(item);
    }
    scoreBoard.classList.toggle('hidden', scoreList.children.length === 0);
  }
  function hideScoreboard() { scoreBoard.classList.add('hidden'); scoreList.replaceChildren(); }

  function showLabels(payload) {
    hideCard();
    hideTimer();
    hideWheel();
    clearMedia(activePlaybackId ? 'stopped' : undefined);
    const labels = payload.labels && typeof payload.labels === 'object' ? payload.labels : {};
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const keys = requestedLabel === 'all'
      ? ['follower', 'member', 'gift-membership', 'support', 'raid', 'reward', 'latest']
      : [requestedLabel];
    const entries = keys.map((key) => {
      const item = labels[key];
      if (!item || typeof item !== 'object') return undefined;
      const value = boundedText(item.value, 240);
      if (!value) return undefined;
      return { key, title: boundedText(item.title, 80, 'Latest Event'), value, platform: boundedText(item.platform, 32) };
    }).filter(Boolean);
    labelList.replaceChildren();
    for (const item of entries) {
      const row = document.createElement('article');
      row.className = 'stream-label';
      row.dataset.selected = item.key === requestedLabel ? 'true' : 'false';
      const title = document.createElement('strong');
      title.className = 'stream-label-title';
      title.textContent = item.title;
      title.classList.toggle('hidden', style.showLabelTitle === false);
      const value = document.createElement('span');
      value.className = 'stream-label-value';
      value.textContent = item.value;
      const platform = document.createElement('small');
      platform.className = 'stream-label-platform';
      platform.textContent = item.platform;
      platform.classList.toggle('hidden', style.showPlatform === false || !item.platform);
      row.append(title, value, platform);
      labelList.append(row);
    }
    const backgroundMode = ['glass', 'solid', 'none'].includes(style.backgroundMode) ? style.backgroundMode : 'glass';
    const fontFamily = ['display', 'broadcast', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
    labelShell.dataset.view = requestedLabel;
    labelShell.dataset.background = backgroundMode;
    labelShell.dataset.font = fontFamily;
    labelShell.style.setProperty('--label-background', safeColor(style.backgroundColor, '#101820'));
    labelShell.style.setProperty('--label-background-rendered', colorWithOpacity(style.backgroundColor, style.backgroundOpacity, '#101820', 0.88));
    labelShell.style.setProperty('--label-accent', safeColor(style.accentColor, '#7ff5cc'));
    labelShell.style.setProperty('--label-text', safeColor(style.textColor, '#ffffff'));
    labelShell.style.setProperty('--label-font-size', `${Number.isFinite(style.fontSize) ? Math.max(18, Math.min(96, style.fontSize)) : 42}px`);
    labelShell.style.setProperty('--label-align', ['left', 'center', 'right'].includes(style.textAlign) ? style.textAlign : 'left');
    labelShell.classList.toggle('hidden', entries.length === 0);
  }

  // Shrinks a long name until it fits inside its slice (two lines at most), in vmin so the
  // wheel keeps the same look when OBS resizes the source.
  function fitWheelLabels() {
    const vmin = Math.min(innerWidth, innerHeight) / 100;
    if (!(vmin > 0)) return;
    wheelLabels.querySelectorAll('.wheel-option').forEach((label) => {
      label.style.removeProperty('font-size');
      let size = parseFloat(getComputedStyle(label).fontSize) / vmin;
      for (let step = 0; step < 24 && size > 1.4; step += 1) {
        const tooLong = label.scrollWidth > label.clientWidth + 1;
        const tooTall = label.scrollHeight > label.clientHeight + 1;
        if (!tooLong && !tooTall) break;
        size *= 0.92;
        label.style.fontSize = `${size.toFixed(2)}vmin`;
      }
    });
  }

  function showWheel(payload) {
    const options = Array.isArray(payload.options) ? payload.options.map((value) => boundedText(value, 80)).filter(Boolean).slice(0, 10) : [];
    const winnerIndex = Number.isInteger(payload.winnerIndex) ? payload.winnerIndex : -1;
    const sequence = Number.isInteger(payload.sequence) ? payload.sequence : -1;
    if (options.length < 2 || winnerIndex < 0 || winnerIndex >= options.length || sequence === wheelSequence) return;
    wheelSequence = sequence;
    hideCard(); hideTimer(); hideLabels(); clearMedia(activePlaybackId ? 'stopped' : undefined); hideWheel();
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    const palette = Array.isArray(style.wheelColors)
      ? style.wheelColors.map((value) => safeColor(value, '')).filter(Boolean).slice(0, 10)
      : [];
    const colors = palette.length > 0 ? palette : ['#7c3aed', '#0891b2', '#16a34a', '#ea580c', '#dc2626', '#2563eb'];
    const slice = 360 / options.length;
    const gradient = options.map((_option, index) => `${colors[index % colors.length]} ${index * slice}deg ${(index + 1) * slice}deg`).join(', ');
    const rotations = 6 + Math.max(0, Math.min(4, Math.floor(options.length / 3)));
    const landing = (360 - ((winnerIndex + 0.5) * slice % 360)) % 360;
    const finalRotation = rotations * 360 + landing;
    const spinDurationMs = boundedDuration(payload.spinDurationMs, 9_000);
    const winnerDurationMs = boundedDuration(payload.winnerDurationMs, 8_000);
    wheelShell.style.setProperty('--wheel-panel', safeColor(style.backgroundColor, '#101521'));
    wheelShell.style.setProperty('--wheel-text', safeColor(style.textColor, '#ffffff'));
    wheelShell.style.setProperty('--wheel-accent', safeColor(style.accentColor, '#ffd166'));
    wheelShell.style.setProperty('--wheel-winner', safeColor(style.winnerColor, '#7ff5cc'));
    wheelTitle.textContent = boundedText(payload.title, 80, 'SPIN THE WHEEL');
    wheelWinner.textContent = boundedText(payload.winner, 80, options[winnerIndex]);
    wheelResult.classList.remove('revealed');
    // Colours, studs, names and the landing spot all count slices clockwise from the top.
    wheel.style.background = `conic-gradient(${gradient})`;
    wheel.style.transition = `transform ${spinDurationMs}ms cubic-bezier(.11,.67,.08,1)`;
    // Each name runs along the middle of its own slice, from the hub out to the rim, and turns with
    // the wheel. Its box is as thick as the slice is wide at the hub end, so text never crosses into
    // the next slice. Names sit toward the rim so the winner card in the middle covers as little as possible.
    const labelInner = 11;
    const labelLength = 25;
    const labelThickness = Math.min(9, 2 * labelInner * Math.sin(Math.min(slice, 120) * Math.PI / 360) * 0.86);
    wheelShell.style.setProperty('--wheel-option-size', `${Math.min(options.length >= 9 ? 2.6 : options.length >= 7 ? 2.9 : 3.3, labelThickness * 0.82)}vmin`);
    wheelShell.style.setProperty('--wheel-option-inner', `${labelInner}vmin`);
    wheelShell.style.setProperty('--wheel-option-width', `${labelLength}vmin`);
    wheelShell.style.setProperty('--wheel-option-thickness', `${labelThickness.toFixed(2)}vmin`);
    options.forEach((option, index) => {
      const position = document.createElement('span');
      position.className = 'wheel-option-position';
      position.style.setProperty('--label-angle', `${index * slice + slice / 2}deg`);
      const label = document.createElement('span');
      label.className = 'wheel-option';
      label.textContent = option;
      // Names that come to rest on the left half are turned over so none reads upside down.
      const restingAngle = (index * slice + slice / 2 + finalRotation) % 360;
      if (restingAngle > 180) label.classList.add('flipped');
      position.append(label);
      wheelLabels.append(position);
      const stud = document.createElement('i');
      stud.className = 'wheel-stud';
      stud.style.setProperty('--stud-angle', `${index * slice}deg`);
      wheelStuds.append(stud);
    });
    wheelShell.classList.remove('hidden');
    fitWheelLabels();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      wheel.style.transform = `rotate(${finalRotation}deg)`;
    }));
    const startedAt = performance.now();
    const tick = () => {
      const progress = Math.min(1, (performance.now() - startedAt) / spinDurationMs);
      wheelPointer.classList.remove('ticking'); void wheelPointer.offsetWidth; wheelPointer.classList.add('ticking');
      if (progress < 0.98) wheelTickTimer = setTimeout(tick, Math.round(75 + 420 * progress * progress));
    };
    wheelTickTimer = setTimeout(tick, 90);
    wheelRevealTimer = setTimeout(() => wheelResult.classList.add('revealed'), spinDurationMs);
    wheelTimer = setTimeout(hideWheel, spinDurationMs + winnerDurationMs);
  }

  function reportLifecycle(phase, error) {
    if (!activePlaybackId) return;
    sendTransport({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.lifecycle', moduleId, rendererId, playbackId: activePlaybackId, phase, currentTime: Number.isFinite(media.currentTime) ? media.currentTime : 0, duration: Number.isFinite(media.duration) ? media.duration : 0, ...(error ? { error: String(error).slice(0, 300) } : {}) });
  }

  function stopMediaCanvas() {
    mediaShell.classList.remove('media-canvas-active');
    mediaCanvas.classList.add('hidden');
  }

  // A clip's category box art, joined to the clip's border at the corner the creator picked.
  // The overlay draws nothing when a clip has no category or Twitch has no picture for it.
  const COVER_POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  function wholeBetween(value, minimum, maximum, fallback) { return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.round(value))) : fallback; }
  function applyMediaFrame(frame) {
    const value = frame && typeof frame === 'object' ? frame : undefined;
    if (!value) { mediaShell.style.removeProperty('--media-frame-width'); delete mediaShell.dataset.frame; return; }
    const width = wholeBetween(value.width, 0, 20, 2);
    mediaShell.style.setProperty('--media-frame-width', `${String(width)}px`);
    if (width > 0) mediaShell.style.setProperty('--media-accent', safeColor(value.color, '#a970ff'), 'important');
    mediaShell.dataset.frame = width > 0 ? 'on' : 'off';
  }
  function showMediaCover(cover) {
    hideMediaCover();
    const value = cover && typeof cover === 'object' ? cover : undefined;
    const url = value ? safeUrl(value.url) : undefined;
    if (!url || !/^https:\/\/static-cdn\.jtvnw\.net\/ttv-boxart\//u.test(url)) return;
    const position = COVER_POSITIONS.includes(value.position) ? value.position : 'bottom-right';
    const offsetX = wholeBetween(value.offsetX, -20, 100, 0); const offsetY = wholeBetween(value.offsetY, -20, 100, 0);
    mediaShell.dataset.cover = position;
    mediaCover.dataset.flush = offsetX === 0 && offsetY === 0 ? 'true' : 'false';
    mediaCover.style.setProperty('--cover-x', `${String(offsetX)}%`);
    mediaCover.style.setProperty('--cover-y', `${String(offsetY)}%`);
    mediaCover.style.setProperty('--cover-size', `${String(wholeBetween(value.size, 10, 60, 30))}%`);
    // Twitch gives some categories only an IGDB-sized picture. Try that once, then show nothing.
    mediaCover.onerror = () => {
      if (!mediaCover.src.includes('_IGDB-')) { mediaCover.src = mediaCover.src.replace(/-285x380\.jpg$/u, '_IGDB-285x380.jpg'); return; }
      hideMediaCover();
    };
    mediaCover.onload = () => { if (mediaShell.dataset.cover) mediaCover.classList.remove('hidden'); };
    mediaCover.src = url;
  }
  function hideMediaCover() {
    mediaCover.onload = null; mediaCover.onerror = null;
    mediaCover.classList.add('hidden');
    mediaCover.removeAttribute('src');
    delete mediaShell.dataset.cover;
  }

  function clearMedia(phase) {
    clearTimeout(mediaTimer);
    clearTimeout(mediaFadeTimer);
    clearTimeout(mediaStallTimer);
    clearTimeout(mediaTitleTimer);
    mediaFetchController?.abort();
    mediaFetchController = undefined;
    pendingMediaDurationMs = undefined;
    nativePlaybackStarted = false;
    stopMediaCanvas();
    clearInterval(heartbeatTimer);
    if (phase) reportLifecycle(phase);
    media.pause();
    media.removeAttribute('src');
    media.load();
    if (mediaObjectUrl) URL.revokeObjectURL(mediaObjectUrl);
    mediaObjectUrl = '';
    embedMedia.removeAttribute('src');
    embedMedia.classList.add('hidden');
    media.classList.remove('hidden');
    embeddedPlayback = false;
    embeddedPlaybackKind = '';
    embeddedConfigured = false;
    embeddedConfigurationAttempts = 0;
    mediaTitle.textContent = '';
    mediaTitle.classList.remove('media-title-live');
    mediaTitle.classList.add('hidden');
    hideMediaCover();
    applyMediaFrame(undefined);
    mediaShell.classList.remove('fading');
    mediaShell.classList.remove('media-playing');
    mediaShell.classList.remove('media-template-preview');
    mediaShell.classList.remove('media-external', 'media-still');
    mediaShell.classList.add('hidden');
    externalPlayback = false;
    activePlaybackId = '';
  }

  // Pause, resume and volume act only on the playback they name, so a late command never touches the next song.
  function pauseMedia(payload = {}) {
    if (!activePlaybackId || (payload.playbackId && payload.playbackId !== activePlaybackId)) return;
    clearTimeout(mediaTimer); clearTimeout(mediaStallTimer);
    if (embeddedPlaybackKind === 'youtube') commandYouTubePlayer('pauseVideo'); else media.pause();
  }
  function resumeMedia(payload = {}) {
    if (!activePlaybackId || (payload.playbackId && payload.playbackId !== activePlaybackId)) return;
    if (embeddedPlaybackKind === 'youtube') commandYouTubePlayer('playVideo'); else void media.play().catch(() => undefined);
  }
  function setMediaVolume(payload = {}) {
    if (!activePlaybackId || (payload.playbackId && payload.playbackId !== activePlaybackId) || typeof payload.volume !== 'number' || !Number.isFinite(payload.volume)) return;
    const volume = Math.max(0, Math.min(1, payload.volume));
    if (embeddedPlaybackKind === 'youtube') { embeddedVolume = volume; commandYouTubePlayer('setVolume', [Math.round(volume * 100)]); } else media.volume = volume;
  }

  // A scene change mutes or unmutes the clip already playing (Starting Soon silent, Be Right Back with sound).
  function setMediaMuted(payload = {}) {
    if (!activePlaybackId || payload.playbackId !== activePlaybackId || typeof payload.muted !== 'boolean') return;
    if (embeddedPlaybackKind === 'youtube') { commandYouTubePlayer(payload.muted ? 'mute' : 'unMute', []); return; }
    media.muted = payload.muted;
  }

  function stopMedia(payload = {}) {
    if (payload.fade !== true || mediaShell.classList.contains('hidden')) { clearMedia('stopped'); return; }
    clearTimeout(mediaTimer); clearTimeout(mediaFadeTimer); clearInterval(heartbeatTimer);
    reportLifecycle('stopped');
    media.pause();
    mediaShell.classList.add('fading');
    mediaFadeTimer = setTimeout(() => clearMedia(), mediaFadeMs);
  }

  function playMedia(payload) {
    if (payload.templatePreview === true) {
      clearMedia(activePlaybackId ? 'stopped' : undefined); hideCard(); hideTimer(); hideLabels(); hideCounter(); hideWheel();
      const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
      clearTimeout(mediaTitleTimer);
      mediaTitle.textContent = boundedText(payload.title, 300, 'MEDIA PREVIEW'); mediaTitle.classList.remove('hidden', 'media-title-live');
      mediaShell.style.setProperty('--media-background', safeColor(style.backgroundColor, '#101820'));
      mediaShell.style.setProperty('--media-accent', safeColor(style.accentColor, '#7ff5cc'));
      mediaShell.style.setProperty('--media-text', safeColor(style.textColor, '#ffffff'));
      mediaShell.dataset.font = ['broadcast', 'display', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
      mediaShell.classList.remove('hidden', 'fading', 'media-playing'); mediaShell.classList.add('media-template-preview');
      return;
    }
    // SprigCast's Web pages can't play Twitch's clip player: show the clip's still picture and title for its length.
    if (payload.stillOnly === true && safeUrl(payload.posterUrl)) { playStillMedia(payload); return; }
    const twitchEmbedUrl = safeTwitchClipEmbed(payload.embedUrl, payload.muted === true);
    const youtubeEmbedUrl = safeYouTubeEmbed(payload.embedUrl, payload.muted === true);
    const embedUrl = twitchEmbedUrl || youtubeEmbedUrl;
    const url = embedUrl || safeUrl(payload.url);
    const playbackId = typeof payload.playbackId === 'string' && /^[A-Za-z0-9._:-]{1,100}$/u.test(payload.playbackId) ? payload.playbackId : '';
    if (!url || !playbackId) return;
    // The clip plays in SprigCast (its video source, or for Twitch's player an Edge window it captures), not here.
    const external = payload.externalVideo === 'sprigcast';
    if (twitchEmbedUrl && !twitchParentHost && !external) {
      // Twitch would refuse this parent and show its own error inside the frame. Report the
      // failure at once so the add-on continues without waiting for its start deadline.
      if (activePlaybackId === playbackId) return;
      clearMedia(activePlaybackId ? 'stopped' : undefined);
      activePlaybackId = playbackId;
      reportLifecycle('failed', 'Twitch clip embeds require this overlay to be opened from localhost.');
      activePlaybackId = '';
      return;
    }
    // Recovery broadcasts and late OBS connections may deliver the same play message more than
    // once. It is an acknowledgement retry, not a request to seek back to zero. Reloading here
    // caused clips to stutter for a second and then appear to skip.
    if (activePlaybackId === playbackId) return;
    clearMedia(activePlaybackId ? 'stopped' : undefined);
    hideCard();
    hideTimer();
    activePlaybackId = playbackId;
    embeddedPlayback = Boolean(embedUrl) && !external;
    embeddedPlaybackKind = external ? '' : twitchEmbedUrl ? 'twitch-clip' : youtubeEmbedUrl ? 'youtube' : '';
    embeddedConfigured = false;
    embeddedConfigurationAttempts = 0;
    embeddedMuted = payload.muted === true;
    embeddedVolume = typeof payload.volume === 'number' && Number.isFinite(payload.volume) ? Math.max(0, Math.min(1, payload.volume)) : 1;
    // SprigCast's Web pages can't play H.264: the clip plays in a SprigCast video source (or a captured Edge window)
    // placed just under this page, and this page draws only the frame and title around a see-through video area.
    externalPlayback = external;
    if (externalPlayback) {
      mediaShell.classList.add('media-external');
      media.removeAttribute('src');
    } else if (embedUrl) {
      media.classList.add('hidden');
      embedMedia.classList.remove('hidden');
      embedMedia.src = embedUrl;
    } else {
      media.preload = 'auto';
      media.src = url;
      media.load();
      media.muted = payload.muted !== false;
      media.volume = typeof payload.volume === 'number' && Number.isFinite(payload.volume) ? Math.max(0, Math.min(1, payload.volume)) : 1;
    }
    const posterUrl = safeUrl(payload.posterUrl);
    if (posterUrl) media.poster = posterUrl; else media.removeAttribute('poster');
    const title = typeof payload.title === 'string' ? payload.title.slice(0, 300) : '';
    clearTimeout(mediaTitleTimer);
    mediaTitle.textContent = title;
    mediaTitle.classList.toggle('media-title-live', title.length > 0);
    mediaTitle.classList.toggle('hidden', title.length === 0);
    if (title.length > 0) mediaTitleTimer = setTimeout(() => mediaTitle.classList.add('hidden'), 4_500);
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    mediaShell.style.setProperty('--media-background', safeColor(style.backgroundColor, '#101820'));
    mediaShell.style.setProperty('--media-accent', safeColor(style.accentColor, '#7ff5cc'));
    mediaShell.style.setProperty('--media-text', safeColor(style.textColor, '#ffffff'));
    mediaShell.dataset.font = ['broadcast', 'display', 'serif', 'mono'].includes(style.fontFamily) ? style.fontFamily : 'broadcast';
    applyMediaFrame(payload.frame);
    showMediaCover(payload.coverArt);
    mediaShell.classList.remove('fading');
    mediaShell.classList.remove('media-playing');
    mediaShell.classList.remove('hidden');
    reportLifecycle('loading');
    pendingMediaDurationMs = payload.durationMs;
    // A blocked embed, offline browser source, or missing IFrame API event must never hold the
    // shared media slot forever. Once playback actually starts, the normal duration watchdog
    // replaces this short startup deadline.
    if (embeddedPlaybackKind === 'youtube') mediaTimer = setTimeout(() => clearMedia('timeout'), 20_000);
    // The Twitch clip player has no playback API; its frame load is the start signal. A frame that
    // never loads (offline, blocked) must release the slot within a few seconds.
    if (embeddedPlaybackKind === 'twitch-clip') mediaTimer = setTimeout(() => clearMedia('timeout'), 8_000);
    // A raid clip is downloaded first, so the SprigCast video gets longer to start.
    if (externalPlayback) { mediaTimer = setTimeout(() => clearMedia('timeout'), 60_000); return; }
    if (!embedUrl) void startNativeMedia(playbackId, url);
  }

  function playStillMedia(payload) {
    const playbackId = typeof payload.playbackId === 'string' && /^[A-Za-z0-9._:-]{1,100}$/u.test(payload.playbackId) ? payload.playbackId : '';
    if (!playbackId || activePlaybackId === playbackId) return;
    clearMedia(activePlaybackId ? 'stopped' : undefined);
    hideCard(); hideTimer();
    activePlaybackId = playbackId;
    media.removeAttribute('src');
    media.poster = safeUrl(payload.posterUrl);
    const title = typeof payload.title === 'string' ? payload.title.slice(0, 300) : '';
    mediaTitle.textContent = title;
    mediaTitle.classList.toggle('media-title-live', title.length > 0);
    mediaTitle.classList.toggle('hidden', title.length === 0);
    const style = payload.style && typeof payload.style === 'object' ? payload.style : {};
    mediaShell.style.setProperty('--media-background', safeColor(style.backgroundColor, '#101820'));
    mediaShell.style.setProperty('--media-accent', safeColor(style.accentColor, '#7ff5cc'));
    mediaShell.style.setProperty('--media-text', safeColor(style.textColor, '#ffffff'));
    applyMediaFrame(payload.frame);
    showMediaCover(payload.coverArt);
    mediaShell.classList.remove('hidden', 'fading');
    mediaShell.classList.add('media-playing', 'media-still');
    reportLifecycle('loading');
    transportState('live');
    reportLifecycle('started');
    mediaTimer = setTimeout(() => {
      if (activePlaybackId !== playbackId) return;
      reportLifecycle('ended');
      mediaShell.classList.add('fading');
      mediaFadeTimer = setTimeout(() => clearMedia(), mediaFadeMs);
    }, boundedDuration(payload.durationMs, 12_000));
  }

  // How the clip in the SprigCast video source is doing; this page reports it as its own playback.
  function externalMediaState(payload = {}) {
    if (!externalPlayback || !activePlaybackId || payload.playbackId !== activePlaybackId) return;
    if (payload.state === 'playing') {
      if (mediaShell.classList.contains('media-playing')) return;
      transportState('live');
      mediaShell.classList.add('media-playing');
      reportLifecycle('started');
      clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => reportLifecycle('heartbeat'), 10_000);
      clearTimeout(mediaTimer);
      const durationMs = Number.isFinite(payload.durationMs) && payload.durationMs > 0 ? payload.durationMs : pendingMediaDurationMs;
      mediaTimer = setTimeout(() => clearMedia('timeout'), boundedDuration(Number.isFinite(durationMs) ? Math.ceil(durationMs) + 15_000 : undefined, 75_000));
    } else if (payload.state === 'ended') {
      clearTimeout(mediaTimer); clearInterval(heartbeatTimer);
      reportLifecycle('ended');
      mediaShell.classList.add('fading');
      mediaFadeTimer = setTimeout(() => clearMedia(), mediaFadeMs);
    } else if (payload.state === 'failed') {
      reportLifecycle('failed', typeof payload.error === 'string' ? payload.error : 'The SprigCast video source could not play the clip.');
      clearMedia();
    }
  }

  function nativeMediaIsFullyBuffered() {
    if (media.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) return true;
    if (!Number.isFinite(media.duration) || media.duration <= 0 || media.buffered.length === 0) return false;
    return media.buffered.end(media.buffered.length - 1) >= media.duration - 0.25;
  }

  function waitForNativeMediaReady(playbackId, timeoutMs = 20_000) {
    if (nativeMediaIsFullyBuffered()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        media.removeEventListener('canplaythrough', check);
        media.removeEventListener('progress', check);
        media.removeEventListener('loadeddata', check);
      };
      const check = () => {
        if (settled) return;
        if (activePlaybackId !== playbackId) { settled = true; cleanup(); resolve(); return; }
        if (!nativeMediaIsFullyBuffered()) return;
        settled = true; cleanup(); resolve();
      };
      const timeout = setTimeout(() => { settled = true; cleanup(); reject(new Error('Clip did not finish buffering before playback')); }, timeoutMs);
      media.addEventListener('canplaythrough', check);
      media.addEventListener('progress', check);
      media.addEventListener('loadeddata', check);
      check();
    });
  }

  async function prepareNativeMediaSource(playbackId, sourceUrl) {
    const parsed = new URL(sourceUrl, location.origin);
    if (parsed.origin !== location.origin || !parsed.pathname.startsWith('/overlay/cache/')) return;
    if (activePlaybackId !== playbackId) return;
    // Keep locally cached clips on their HTTP URL. OBS's embedded Chromium can advance a large
    // blob-backed video's clock without repainting decoded frames, which looks like a frozen clip.
    // The local endpoint already supports bounded byte ranges, so native URL playback is both
    // smoother and more memory-efficient while preserving the private local-only cache boundary.
    media.src = parsed.href;
    media.load();
  }

  async function startNativeMedia(playbackId, sourceUrl) {
    try {
      await prepareNativeMediaSource(playbackId, sourceUrl);
      if (activePlaybackId !== playbackId) return;
      await waitForNativeMediaReady(playbackId);
      if (activePlaybackId !== playbackId) return;
      await media.play();
    } catch (firstError) {
      if (activePlaybackId !== playbackId) return;
      // Chromium can reject unmuted autoplay before the browser source receives a user gesture.
      // Preserve visual playback by retrying muted; OBS creators can still route audio when its
      // browser runtime permits unmuted autoplay.
      if (!media.muted) {
        media.muted = true;
        try { await media.play(); return; } catch { /* Report the original useful policy error below. */ }
      }
      status.textContent = 'PLAYBACK BLOCKED';
      status.dataset.state = 'error';
      reportLifecycle('failed', firstError?.message || 'Playback blocked');
      clearMedia();
    }
  }

  function commandYouTubePlayer(func, args = []) {
    try { embedMedia.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: activePlaybackId }), 'https://www.youtube.com'); } catch { /* The duration watchdog still prevents a stuck player. */ }
  }

  function configureYouTubePlayer() {
    if (embeddedConfigured || embeddedConfigurationAttempts >= 3 || embeddedPlaybackKind !== 'youtube' || !activePlaybackId) return;
    embeddedConfigurationAttempts += 1;
    commandYouTubePlayer('setVolume', [Math.round(embeddedVolume * 100)]);
    commandYouTubePlayer(embeddedMuted ? 'mute' : 'unMute');
    commandYouTubePlayer('playVideo');
  }

  embedMedia.addEventListener('load', () => {
    if (!activePlaybackId || !embeddedPlayback || !embedMedia.getAttribute('src')) return;
    if (embeddedPlaybackKind === 'youtube') {
      try {
        embedMedia.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: activePlaybackId }), 'https://www.youtube.com');
        embedMedia.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onReady'], id: activePlaybackId }), 'https://www.youtube.com');
        embedMedia.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'], id: activePlaybackId }), 'https://www.youtube.com');
      } catch { /* The bounded duration watchdog still prevents a stuck player. */ }
      return;
    }
    transportState('live');
    reportLifecycle('started');
    clearTimeout(mediaTimer);
    const durationWithGrace = Number.isInteger(pendingMediaDurationMs) ? pendingMediaDurationMs + 4_000 : undefined;
    mediaTimer = setTimeout(() => {
      if (!activePlaybackId || !embeddedPlayback) return;
      reportLifecycle('ended');
      mediaShell.classList.add('fading');
      mediaFadeTimer = setTimeout(() => clearMedia(), mediaFadeMs);
    }, boundedDuration(durationWithGrace, 64_000));
  });

  addEventListener('message', (message) => {
    if (embeddedPlaybackKind !== 'youtube' || !activePlaybackId || message.source !== embedMedia.contentWindow || !['https://www.youtube.com', 'https://www.youtube-nocookie.com'].includes(message.origin)) return;
    let payload;
    try { payload = typeof message.data === 'string' ? JSON.parse(message.data) : message.data; } catch { return; }
    if (payload?.event === 'onReady' || payload?.event === 'infoDelivery') configureYouTubePlayer();
    const state = payload?.event === 'onStateChange' ? Number(payload.info) : payload?.event === 'infoDelivery' ? Number(payload.info?.playerState) : Number.NaN;
    if (state === 1) {
      embeddedConfigured = true;
      transportState('live'); reportLifecycle('started'); clearInterval(heartbeatTimer); heartbeatTimer = setInterval(() => reportLifecycle('heartbeat'), 10_000);
      clearTimeout(mediaTimer); const durationWithGrace = Number.isInteger(pendingMediaDurationMs) ? pendingMediaDurationMs + 15_000 : undefined;
      mediaTimer = setTimeout(() => clearMedia('timeout'), boundedDuration(durationWithGrace, 75_000));
    } else if (state === 0) {
      clearTimeout(mediaTimer); clearInterval(heartbeatTimer); reportLifecycle('ended'); mediaShell.classList.add('fading'); mediaFadeTimer = setTimeout(() => clearMedia(), mediaFadeMs);
    } else if (state === 2) {
      // Paused: the song's time limit waits too, so a long pause never counts as a stuck player. Playing again re-arms it.
      clearTimeout(mediaTimer);
    }
  });

  const armNativePlaybackDeadline = () => {
    clearTimeout(mediaTimer);
    const actualDurationMs = Number.isFinite(media.duration) && media.duration > 0 ? Math.ceil(media.duration * 1_000) : 0;
    const expectedDurationMs = Math.max(Number.isInteger(pendingMediaDurationMs) ? pendingMediaDurationMs : 0, actualDurationMs);
    const elapsedMs = Number.isFinite(media.currentTime) && media.currentTime > 0 ? Math.floor(media.currentTime * 1_000) : 0;
    const remainingWithGrace = expectedDurationMs > 0 ? Math.max(1_000, expectedDurationMs - elapsedMs) + 10_000 : undefined;
    mediaTimer = setTimeout(() => clearMedia('timeout'), boundedDuration(remainingWithGrace, 70_000));
  };

  media.addEventListener('playing', () => {
    // A previous unmuted autoplay attempt may have left a visible failure badge. Once the
    // browser actually starts this playback, restore the normal transient LIVE state so the
    // stale warning does not cover a clip that is already running.
    transportState('live');
    mediaShell.classList.add('media-playing');
    clearTimeout(mediaStallTimer);
    nativePlaybackStarted = true;
    // Render the fully cached MP4 directly. Copying every decoded 1080p frame into a second
    // canvas doubled browser-source work and produced visible judder when OBS browser hardware
    // acceleration was unavailable or disabled.
    stopMediaCanvas();
    reportLifecycle('started');
    clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => reportLifecycle('heartbeat'), 10_000);
    // Loading time must not consume the clip's playback budget. A small grace period covers
    // metadata differences while the native ended event remains the normal completion path.
    // Re-arm from the current playhead after buffering so a network stall cannot consume the
    // remaining playback budget and force the next clip to start early.
    armNativePlaybackDeadline();
  });
  const armStallFailure = () => {
    if (!activePlaybackId || !nativePlaybackStarted || media.paused || media.ended) return;
    clearTimeout(mediaTimer);
    clearTimeout(mediaStallTimer);
    mediaStallTimer = setTimeout(() => {
      if (!activePlaybackId || media.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
      reportLifecycle('failed', 'Clip playback stalled');
      clearMedia();
    }, 30_000);
  };
  media.addEventListener('waiting', armStallFailure);
  media.addEventListener('stalled', armStallFailure);
  media.addEventListener('canplay', () => {
    clearTimeout(mediaStallTimer);
    if (activePlaybackId && nativePlaybackStarted && !media.ended) armNativePlaybackDeadline();
  });
  media.addEventListener('ended', () => {
    // Keep the final frame mounted during a short fade. Report the clean ending immediately so
    // the add-on's creator-configured pause includes this transition instead of starting after it.
    clearTimeout(mediaTimer);
    clearTimeout(mediaStallTimer);
    clearInterval(heartbeatTimer);
    reportLifecycle('ended');
    mediaShell.classList.add('fading');
    mediaFadeTimer = setTimeout(() => clearMedia(), mediaFadeMs);
  });
  media.addEventListener('error', () => { reportLifecycle('failed', media.error?.message || `Media error ${media.error?.code || 0}`); clearMedia(); });

  // ---------- Critter Catch ----------
  // One wild critter on screen: SprigCast's moving 3D critters and Baskets (critter-stage.js), or, where those can't
  // play, the drawn Village Critters (critters.js) or the creator's own picture. Throws arrive with their result
  // already rolled by StreamBridge; the overlay plays them one after another (see "The stage" below).
  const critterCatch = document.getElementById('critter-catch');
  const ccField = document.getElementById('cc-field');
  const ccArt = document.getElementById('cc-art');
  const ccPlate = document.getElementById('cc-plate');
  const ccKeeper = document.getElementById('cc-keeper');
  const ccMotion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ccArtLoad;
  let ccPayload = null;
  let ccSpawnId = '';
  let ccSeen = new Set();
  let ccQueue = [];
  let ccPlaying = false;
  let ccShown = false;
  let ccDeadline = 0;
  let ccDuration = 1;
  let ccTimerFrame;
  let ccGeneration = 0;
  function loadCritterArt() {
    if (ccArtLoad) return ccArtLoad;
    ccArtLoad = new Promise((done) => {
      if (window.THSV_CRITTERS) { done(window.THSV_CRITTERS); return; }
      const script = document.createElement('script');
      script.src = '/overlay/addons/critters.js?v=4.1.64';
      script.addEventListener('load', () => {
        const art = window.THSV_CRITTERS;
        if (art && typeof art.css === 'string') { const style = document.createElement('style'); style.textContent = art.css; document.head.append(style); }
        done(art);
      });
      script.addEventListener('error', () => { ccArtLoad = undefined; done(undefined); });
      document.head.append(script);
    });
    return ccArtLoad;
  }

  // The critter art is first-party SVG from critters.js. It is parsed as SVG (never as HTML) and anything that could
  // run code is dropped before it is placed on the page.
  function ccParseArt(markup) {
    const source = /^<svg\b(?![^>]*\bxmlns=)/u.test(markup) ? markup.replace(/^<svg\b/u, '<svg xmlns="http://www.w3.org/2000/svg"') : markup;
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
    if (!parsed || parsed.namespaceURI !== 'http://www.w3.org/2000/svg' || parsed.localName !== 'svg') return undefined;
    for (const element of [parsed, ...parsed.querySelectorAll('*')]) {
      if (['script', 'foreignObject', 'iframe', 'a'].includes(element.localName)) { element.remove(); continue; }
      for (const attribute of [...element.attributes]) {
        if (/^on/iu.test(attribute.name) || /^(?:href|xlink:href)$/iu.test(attribute.name) && !/^#/u.test(attribute.value)) element.removeAttribute(attribute.name);
      }
    }
    return document.importNode(parsed, true);
  }

  // The stage (user 2026-12-23: "match the new design and animation for critter catch ... create the 3d baskets"):
  // the same moving 3D critters and Woven Baskets SprigCast shows, from critter-stage.js. Box sizes are in the
  // critter's square (--cc-size, "A"); timings, moves and easings are SprigCast's (store/critter_catch.py), so a visit
  // looks the same in either app. The critter walks in to its spot and its plate shows. A throw: the Basket falls from
  // the sky and stops over it, a beam of light pulls it up inside, the Basket drops over the spot and rocks three times.
  // Caught: a click, its flower opens with stars, it sits, then floats away to its Keeper. Broke free: it struggles,
  // then bursts or is flung aside, and the critter springs back (a fled one bolts). Throws play one after another.
  // Without the films (an old browser) the drawn critter (or the creator's own picture) plays the same moves.
  const CC = Object.freeze({
    WALK_S: 1.5, BANNER_S: 2.6, BREATH_S: 2.2, ROUND_S: 7, BLINK_S: 0.16, CALL_S: 0.6, IDLE_FPS: 12, MOVE_FPS: 30,
    LOOK_AROUND_S: 0.9, SCURRY_S: 0.9, STRIDE_S: 0.5,
    FALL_S: 0.8, BEAM_S: 0.22, PULL_S: 0.65, BEAM_OFF_S: 0.32, DROP_S: 0.3, SQUASH_S: 0.24, ROCK_WAIT_S: 0.32, ROCK_S: 0.52, ROCKS: 3,
    CAUGHT_WAIT_S: 0.25, SETTLE_S: 0.55, SIT_S: 2.8, FADE_S: 0.5, GROW_S: 0.65,
    STRUGGLE_WAIT_S: 0.2, STRUGGLE_S: 0.6, BREAK_S: 1.15, OUT_GAP_S: 0.15, OUT_HOLD_S: 0.35,
    UNIT: 110 * 0.0112,
  });
  const CC_PRE_S = CC.FALL_S + CC.BEAM_S + CC.PULL_S + CC.BEAM_OFF_S + CC.DROP_S + CC.SQUASH_S + CC.ROCKS * (CC.ROCK_WAIT_S + CC.ROCK_S);
  const CC_CAUGHT_S = CC.CAUGHT_WAIT_S + CC.SETTLE_S + CC.SIT_S + CC.FADE_S + CC.GROW_S;
  const CC_OUT_S = CC.STRUGGLE_WAIT_S + CC.STRUGGLE_S + CC.BREAK_S + CC.OUT_GAP_S + CC.GROW_S + CC.OUT_HOLD_S;
  const ccCanvas = document.getElementById('cc-stage');
  let ccStage; let ccFilm; let ccFilmFor = ''; let ccMoves = []; let ccFrame; let ccLastDraw = 0; let ccNextCall = 0; let ccKnown;
  const ccBaskets = new Map();

  function loadCritterStage() {
    if (window.THSV_CRITTER_STAGE) return Promise.resolve(window.THSV_CRITTER_STAGE);
    if (!ccStage) {
      ccStage = new Promise((done) => {
        const script = document.createElement('script');
        script.src = '/overlay/addons/critter-stage.js?v=4.1.180';
        script.addEventListener('load', () => done(window.THSV_CRITTER_STAGE));
        script.addEventListener('error', () => { ccStage = undefined; done(undefined); });
        document.head.append(script);
      });
    }
    return ccStage;
  }

  function ccBezier(x1, y1, x2, y2) {
    return (x) => {
      x = Math.max(0, Math.min(1, x)); let lo = 0; let hi = 1;
      for (let index = 0; index < 24; index += 1) { const mid = (lo + hi) / 2; const bx = 3 * (1 - mid) ** 2 * mid * x1 + 3 * (1 - mid) * mid ** 2 * x2 + mid ** 3; if (bx < x) lo = mid; else hi = mid; }
      const t = (lo + hi) / 2; return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3;
    };
  }
  const CC_EASE = Object.freeze({ linear: (x) => Math.max(0, Math.min(1, x)), ease: ccBezier(0.25, 0.1, 0.25, 1), in: ccBezier(0.42, 0, 1, 1), out: ccBezier(0, 0, 0.58, 1), spark: ccBezier(0.2, 0.7, 0.3, 1), fall: ccBezier(0.3, 0.6, 0.4, 1), drop: ccBezier(0.55, 0, 1, 0.45), fling: ccBezier(0.3, 0.6, 0.5, 1) });
  // CSS keyframes: frames [[offset 0..1, [values]]], at 0..1; the easing runs between each pair.
  function ccKeys(frames, at, ease = 'linear') {
    at = Math.max(0, Math.min(1, at));
    for (let index = 0; index + 1 < frames.length; index += 1) {
      const [a, va] = frames[index]; const [b, vb] = frames[index + 1];
      if (at <= b) { const k = CC_EASE[ease](b > a ? (at - a) / (b - a) : 1); return va.map((x, i) => x + (vb[i] - x) * k); }
    }
    return frames[frames.length - 1][1];
  }
  // A seeded random, so a round's look about (and every puff) is the same each time it is drawn.
  function ccRandom(seed) { let s = (Math.floor(seed) * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  const ccFilmAt = (t, length, first, last) => first + Math.min(last - first, Math.floor(Math.max(0, t) / length * (last - first + 1)));
  const ccNow = () => performance.now() / 1000;

  let ccIdleFrom = 0;
  let ccPending = null; // a critter sent while a catch still plays: it comes once the catch is over
  let ccLeaving = false;

  function ccMoveLength(kind, result = '') {
    if (kind === 'spawn') return CC.WALK_S + 0.9;
    if (kind === 'run') return CC.LOOK_AROUND_S + CC.SCURRY_S;
    if (kind === 'call') return CC.CALL_S;
    if (result === 'caught') return CC_PRE_S + CC_CAUGHT_S;
    return CC_PRE_S + CC_OUT_S + (result === 'fled' ? CC.SCURRY_S + 0.2 : 0);
  }

  /** A move to play, and when it starts: a walk-in plays now; throws and the walk-off wait for the move before them. */
  function ccQueueMove(kind, extra = {}) {
    const now = ccNow();
    const move = { kind, start: now, jar: 'jar', result: '', keeper: '', flung: false, ...extra };
    // The user found the flung-aside Basket awkward: a Basket that is broken out of always bursts now (the fling stays, switched off).
    const CC_FLING = false;
    if (kind === 'throw') move.flung = CC_FLING && move.result !== 'caught' && Math.random() < 0.5;
    if (kind === 'spawn') { ccMoves = [move]; ccDraw(true); return move; }
    move.start = Math.max(now, ...ccMoves.map((other) => other.start + ccMoveLength(other.kind, other.result)));
    // At most 12 waiting moves, but never the one playing now.
    ccMoves = [...ccMoves, move]; if (ccMoves.length > 12) ccMoves = [ccMoves[0], ...ccMoves.slice(-11)];
    if (kind === 'throw' && window.THSV_CRITTER_STAGE) void window.THSV_CRITTER_STAGE.load(`basket-${move.jar}`).then((film) => { if (film) ccBaskets.set(move.jar, film); });
    ccDraw(true);
    return move;
  }

  function ccMoving(now) {
    while (ccMoves.length && now - ccMoves[0].start >= ccMoveLength(ccMoves[0].kind, ccMoves[0].result)) { const done = ccMoves.shift(); ccIdleFrom = now; for (const waiter of done.waiters ?? []) waiter(); }
    return ccMoves.length && now >= ccMoves[0].start ? { ...ccMoves[0], at: now - ccMoves[0].start } : undefined;
  }

  function ccGeometry() {
    const A = ccArt.offsetWidth || 300; const fw = ccField.offsetWidth; const fh = ccField.offsetHeight;
    const position = critterCatch.dataset.position ?? 'bottom-right';
    const left = position.endsWith('left'); const center = position.endsWith('-center');
    const artLeft = center ? fw / 2 - A / 2 : left ? 0 : fw - A;
    const artBottom = ccArt.offsetTop + A;
    const known = ccKnown ?? { size: [240, 240], foot: [120, 235], tall: 180, half: 70 };
    const scale = 1.5 / CC.UNIT * A / 300;
    const beyond = (known.size[0] - known.foot[0]) * scale + 4 * A / 300;
    const clampSpot = Math.max(A / 2, Math.min(A * 0.8, beyond));
    const cx = center ? artLeft + A / 2 : left ? artLeft + clampSpot : artLeft + A - clampSpot;
    const ground = artBottom - A * 0.09; // where feet and Baskets stand (big paws reach a little below it)
    const basketW = A * 0.66; const basketH = basketW * 62 / 66;
    const top = ground - known.tall * scale;
    return { A, fw, fh, M: A / 170, dir: left ? -1 : 1, cx, ground, top, scale, basketW, basketH, basketUnit: basketW / 2.12 / 84, hover: Math.max(4 * A / 300, top - basketH - A * 0.05) + basketH, half: known.half ?? 70 };
  }

  function ccStanding(now) {
    const turn = Math.floor(now / CC.ROUND_S); const t = now - turn * CC.ROUND_S; const random = ccRandom(turn + 1);
    const look = 0.3 + random() * 2.7; const blink = 4.6 + random() * (CC.ROUND_S - CC.BLINK_S - 4.6);
    // A look about that began before the last move ended is skipped, so the head never jumps in halfway through it.
    if (t - look >= 0 && t - look < 16 / CC.IDLE_FPS && turn * CC.ROUND_S + look >= ccIdleFrom) return 8 + Math.floor((t - look) * CC.IDLE_FPS);
    if (t - blink >= 0 && t - blink < CC.BLINK_S) return 24;
    return Math.floor((now % CC.BREATH_S) / CC.BREATH_S * 8);
  }

  const ccThump = (g, t, wide = g.A * 0.16) => [-1, 1].flatMap((side) => [0, 1].map((i) => [side * (wide + g.A * (0.10 + 0.05 * i) * Math.min(1, t / 0.35)), t + 0.05 * i]));

  function ccScurry(pose, g, t) {
    const k = Math.max(0, Math.min(1, t / CC.SCURRY_S));
    const where = (share) => ccKeys([[0, [0]], [1, [-1.3 * g.A * g.dir]]], share, 'in')[0];
    const fade = Math.max(0, Math.min(1, (1 - k) / 0.3));
    pose.act = ['run', Math.floor(t / CC.STRIDE_S * 16) % 16]; pose.right = g.dir < 0;
    pose.critter = [where(k), 0, 1, 1, fade]; pose.shown = fade > 0; pose.plate = 0; pose.shadow = fade; pose.shadowDx = where(k);
    pose.dust = Array.from({ length: Math.floor(t / 0.09) + 1 }, (_, i) => [where(i * 0.09 / CC.SCURRY_S) + g.A * 0.12 * g.dir, t - i * 0.09]);
  }

  function ccGrow(pose, g, t, move, first) {
    const [dy, size, op] = ccKeys([[0, [0, 0.12, 0.3]], [0.18, [-34 * g.M, 0.9, 1]], [0.36, [0, 1, 1]], [1, [0, 1, 1]]], t / CC.GROW_S, 'out');
    pose.act = [move, ccFilmAt(t, CC.GROW_S + CC.OUT_HOLD_S - 0.05, first, 16)];
    pose.shown = true; pose.critter = [0, dy, size, size, op]; pose.shadow = Math.min(1, op);
    pose.plate = t < CC.GROW_S ? 0 : Math.min(1, (t - CC.GROW_S) / 0.3);
  }

  function ccPose(g, move, now, glimmer, name) {
    const pose = { critter: [0, 0, 1, 1, 1], act: ['idle', ccStanding(now)], right: g.dir > 0, shown: true, glow: 0, shadow: 1, shadowDx: 0, plate: 1, keeper: false, basket: undefined, beam: undefined, motes: undefined, puff: -1, dust: [], banner: undefined, sparks: [] };
    if (!move) return pose;
    const { kind, at, result, flung } = move;
    const twinkle = [g.cx, (g.ground + g.top) / 2, g.A * 0.7, ['#fff3b0', '#ffd36e', '#ffffff'], 14, 3];
    if (kind === 'call') { pose.act = ['call', ccFilmAt(at, CC.CALL_S, 0, 8)]; return pose; }
    if (kind === 'spawn') { // it runs in to its spot, then its plate shows
      const k = at / CC.WALK_S;
      if (k < 1) {
        const x = ccKeys([[0, [-1.3 * g.A * g.dir]], [1, [0]]], k, 'ease')[0];
        pose.act = ['run', Math.floor(at / CC.STRIDE_S * 16) % 16]; pose.critter = [x, 0, 1, 1, Math.min(1, k / 0.2)]; pose.shadowDx = x; pose.shadow = Math.min(1, k / 0.2);
      }
      pose.plate = k < 1 ? 0 : Math.min(1, (at - CC.WALK_S) / 0.3);
      if (glimmer && k >= 1) pose.sparks.push([twinkle[0], twinkle[1], (at - CC.WALK_S) / 0.9, ...twinkle.slice(2)]);
      return pose;
    }
    if (kind === 'run') { // time's up: it looks around, then scurries off and fades
      if (at < CC.LOOK_AROUND_S) { pose.act = ['look', ccFilmAt(at, CC.LOOK_AROUND_S, 0, 14)]; pose.plate = 0; } else ccScurry(pose, g, at - CC.LOOK_AROUND_S);
      return pose;
    }
    // A throw
    pose.plate = 1; pose.keeper = true;
    const basket = (y, film, i, op = 1, size = 1, dx = 0) => { pose.basket = [g.cx + dx, y, op, size, film, i]; };
    let t = at;
    pose.plate = Math.max(0, 1 - t / 0.3); // the plate makes room for the Basket
    if (t < CC.FALL_S + CC.BEAM_S) pose.act = ['alarm', t < 4 / 14 ? Math.min(3, Math.floor(t * 14)) : 4 + Math.floor(t * 14) % 4];
    if (t < CC.FALL_S) { // tumbles from the sky straight above it, stops, sways a little
      const y = ccKeys([[0, [-30 * g.A / 300]], [0.7, [g.hover + 14 * g.M]], [0.85, [g.hover - 6 * g.M]], [1, [g.hover]]], t / CC.FALL_S, 'fall')[0];
      basket(y, 'fall', ccFilmAt(t, CC.FALL_S * 0.8, 0, 13)); return pose;
    }
    t -= CC.FALL_S;
    const bob = -6 * g.M * (1 - Math.abs(((t / 0.6) % 1) * 2 - 1));
    const beamTop = g.hover + bob - 8 * g.M;
    if (t < CC.BEAM_S + CC.PULL_S + CC.BEAM_OFF_S) {
      if (t < CC.BEAM_S) { basket(g.hover + bob, 'open', ccFilmAt(t, CC.BEAM_S, 0, 5)); pose.beam = [beamTop, g.ground, t / CC.BEAM_S]; return pose; }
      const t2 = t - CC.BEAM_S;
      if (t2 < CC.PULL_S) { // the critter lights up and is pulled up into it, kicking
        const k = t2 / CC.PULL_S; basket(g.hover + bob, 'hover', Math.floor(t2 * 16) % 8);
        const tall = g.ground - g.top; const rise = beamTop - 6 * g.M - g.ground;
        const [dy, size, glow, op] = ccKeys([[0, [0, 1, 0, 1]], [0.35, [-12 * g.M, 0.94, 0.45, 1]], [0.9, [rise + tall * 0.08, 0.16, 0.9, 1]], [1, [rise, 0.05, 1, 0.2]]], k, 'in');
        pose.act = ['flail', Math.floor(t2 * 18) % 8]; pose.critter = [0, dy, size, size, op]; pose.glow = glow; pose.shadow = 1 - 0.6 * k;
        pose.beam = [beamTop, g.ground, 1]; pose.motes = [beamTop, g.ground, t2]; return pose;
      }
      const t3 = t2 - CC.PULL_S;
      pose.shown = false; pose.plate = 0; pose.shadow = 0.4; pose.beam = [beamTop, g.ground, Math.max(0, 1 - t3 / 0.14)];
      basket(g.hover + bob, 'shut', ccFilmAt(t3, CC.BEAM_OFF_S, 0, 7)); return pose;
    }
    t -= CC.BEAM_S + CC.PULL_S + CC.BEAM_OFF_S;
    pose.shown = false; pose.plate = 0;
    if (t < CC.DROP_S) { pose.shadow = 0.4 + 0.6 * t / CC.DROP_S; basket(ccKeys([[0, [g.hover]], [1, [g.ground]]], t / CC.DROP_S, 'drop')[0], 'shut', 7); return pose; }
    t -= CC.DROP_S;
    if (t < 0.5) pose.dust = ccThump(g, t, g.basketW * 0.42);
    if (t < CC.SQUASH_S) { basket(g.ground, 'land', ccFilmAt(t, CC.SQUASH_S, 0, 7)); return pose; }
    t -= CC.SQUASH_S;
    const each = CC.ROCK_WAIT_S + CC.ROCK_S;
    if (t < CC.ROCKS * each) { const n = Math.floor(t / each); basket(g.ground, `rock${String(Math.min(3, n + 1))}`, ccFilmAt(t - n * each - CC.ROCK_WAIT_S, CC.ROCK_S, 0, 13)); return pose; }
    t -= CC.ROCKS * each;
    if (result === 'caught') {
      if (t < CC.CAUGHT_WAIT_S) { basket(g.ground, 'caught', 0); return pose; }
      t -= CC.CAUGHT_WAIT_S;
      pose.banner = ['caught', name, glimmer ? '#f2c94c' : '#b6e37a', t];
      pose.sparks.push([g.cx, g.ground - g.basketH * 0.8, t / 0.9, g.A * 0.6, glimmer ? ['#fff3b0', '#ffd36e', '#ffffff', '#f2c94c'] : ['#ffe27a', '#ffffff'], glimmer ? 20 : 12, 17]);
      if (t < CC.SETTLE_S) { basket(g.ground, 'caught', ccFilmAt(t, CC.SETTLE_S, 0, 15)); return pose; }
      t -= CC.SETTLE_S;
      if (t < CC.SIT_S) { basket(g.ground, 'sit', Math.floor(t / 1.4 * 12) % 12); return pose; }
      t -= CC.SIT_S;
      if (t < CC.FADE_S) { const k = CC_EASE.in(t / CC.FADE_S); basket(g.ground - g.A * 0.3 * k, 'sit', Math.floor(t / 1.4 * 12) % 12, 1 - k, 1 - 0.45 * k); pose.keeper = false; pose.shadow = 1 - k; return pose; }
      t -= CC.FADE_S; pose.keeper = false;
      if (move.stays) ccGrow(pose, g, t, 'spawn', 8); else { pose.shown = false; pose.shadow = 0; pose.plate = 0; }
      return pose;
    }
    // It breaks out: a struggle, then the Basket bursts or is thrown aside; once it's gone the critter springs back
    if (t < CC.STRUGGLE_WAIT_S) { basket(g.ground, 'struggle', 0); return pose; }
    t -= CC.STRUGGLE_WAIT_S;
    if (t < CC.STRUGGLE_S) { basket(g.ground, 'struggle', ccFilmAt(t, CC.STRUGGLE_S, 0, 13)); return pose; }
    t -= CC.STRUGGLE_S;
    if (t < CC.BREAK_S) {
      const k = t / CC.BREAK_S; const fade = Math.min(1, (1 - k) / 0.26); // its pieces fly up, land, lie there a moment and fade pose.shadow = 1 - Math.min(1, k / 0.4);
      if (flung) { const [dx, dy, size] = ccKeys([[0, [0, 0, 1]], [0.35, [-60 * g.M * g.dir, -120 * g.M, 1]], [1, [g.dir > 0 ? -(g.cx + 200 * g.M) : g.fw - g.cx + 200 * g.M, -40 * g.M, 0.7]]], k, 'fling'); basket(g.ground + dy, 'tumble', Math.floor(t * 26) % 16, fade, size, dx); }
      else { basket(g.ground, 'burst', ccFilmAt(t, CC.BREAK_S * 0.75, 0, 25), fade); pose.dust = t < 0.5 ? ccThump(g, t, g.basketW * 0.42) : []; }
      // "Broke free!" shows as the Basket breaks and stays to the end of the move.
      if (result !== 'fled') pose.banner = ['missed', name, '#ffd2c8', t, CC_OUT_S - CC.STRUGGLE_WAIT_S - CC.STRUGGLE_S];
      pose.keeper = k <= 0.5; return pose;
    }
    t -= CC.BREAK_S; pose.keeper = false;
    if (result !== 'fled') pose.banner = ['missed', name, '#ffd2c8', t + CC.BREAK_S, CC_OUT_S - CC.STRUGGLE_WAIT_S - CC.STRUGGLE_S];
    if (t < CC.OUT_GAP_S) { pose.shadow = 0; pose.shown = false; return pose; }
    t -= CC.OUT_GAP_S;
    if (t < CC.GROW_S + CC.OUT_HOLD_S || result !== 'fled') { pose.puff = t; ccGrow(pose, g, t, 'burst', 0); if (result === 'fled') pose.plate = 0; return pose; }
    ccScurry(pose, g, t - CC.GROW_S - CC.OUT_HOLD_S); // and it bolts, with "It ran off!" as it goes
    pose.banner = ['fled', name, '#ffd2c8', t - CC.GROW_S - CC.OUT_HOLD_S, CC.SCURRY_S + 0.2];
    return pose;
  }

  function ccStar(pen, x, y, size, turn, colour, alpha) {
    const points = [[50, 0], [62, 38], [100, 50], [62, 62], [50, 100], [38, 62], [0, 50], [38, 38]];
    pen.save(); pen.translate(x, y); pen.rotate(turn * Math.PI / 180); pen.globalAlpha *= Math.max(0, Math.min(1, alpha)); pen.fillStyle = colour;
    pen.beginPath(); points.forEach(([a, b], i) => { const px = (a - 50) / 100 * size; const py = (b - 50) / 100 * size; if (i) pen.lineTo(px, py); else pen.moveTo(px, py); }); pen.closePath(); pen.fill(); pen.restore();
  }
  function ccSparkle(pen, g, [x, y, at, spread, colours, count, seed]) {
    if (!(at >= 0 && at < 1.2)) return;
    const random = ccRandom(seed);
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2; const reach = spread * (0.4 + random() * 0.6);
      const grow = 0.7 + random(); const turn = random() * 180; const life = (700 + random() * 500) / 1000;
      const k = at / life; if (k >= 1) continue;
      const e = CC_EASE.spark(k);
      ccStar(pen, x + Math.cos(angle) * reach * e, y + Math.sin(angle) * reach * e, g.A * 0.045 * (0.2 + (grow - 0.2) * e), turn * e, colours[i % colours.length], 1 - e);
    }
  }
  function ccDust(pen, g, dust) {
    for (const [x, age] of dust) {
      const k = age / 0.45; if (!(k >= 0 && k < 1)) continue;
      const r = g.A * (0.022 + 0.04 * CC_EASE.out(k));
      for (const [dy, colour] of [[0.12, '169 188 176'], [0, '233 243 238']]) { pen.fillStyle = `rgb(${colour} / ${String(0.75 * (1 - k))})`; pen.beginPath(); pen.ellipse(g.cx + x, g.ground - r * (0.7 + 0.8 * k - dy), r, r * 0.86, 0, 0, Math.PI * 2); pen.fill(); }
    }
  }
  function ccBeam(pen, g, [top, bottom, op]) {
    if (op <= 0.01) return;
    const wide = 170 * g.M; const fill = pen.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, 'rgb(255 244 196 / .93)'); fill.addColorStop(0.7, 'rgb(255 226 122 / .33)'); fill.addColorStop(1, 'rgb(255 226 122 / 0)');
    pen.save(); pen.fillStyle = fill;
    for (let i = 0; i < 6; i += 1) { const share = 1 - i * 0.13; pen.globalAlpha = Math.min(1, op) * 0.27; pen.beginPath(); pen.moveTo(g.cx - g.basketW * 0.4 * share, top); pen.lineTo(g.cx + g.basketW * 0.4 * share, top); pen.lineTo(g.cx + wide / 2 * share, bottom); pen.lineTo(g.cx - wide / 2 * share, bottom); pen.closePath(); pen.fill(); }
    pen.restore();
  }
  function ccMotes(pen, g, [top, ground, t]) {
    for (let i = 0; i < 10; i += 1) {
      const k = (t - i * 0.045) / 0.7; if (!(k >= 0 && k < 1)) continue;
      const off = (ccRandom(i + 31)() - 0.5) * 150 * g.M; const e = CC_EASE.in(k);
      pen.fillStyle = `rgb(255 246 207 / ${String(k < 0.3 ? k / 0.3 : Math.max(0, (1 - k) / 0.7))})`;
      pen.beginPath(); pen.arc(g.cx + off * (1 - e), ground - 10 * g.M + (top - ground + 10 * g.M) * e, 4 * g.M * (1 - 0.6 * e), 0, Math.PI * 2); pen.fill();
    }
  }
  function ccPuff(pen, g, t) {
    const k = t / 0.62; if (!(k >= 0 && k < 1)) return;
    const e = CC_EASE.out(k);
    for (const [shift, colour] of [[0.16, '169 188 176'], [0, '237 245 240']]) {
      pen.fillStyle = `rgb(${colour} / ${String(Math.min(1, (1 - k) / 0.5))})`; pen.beginPath();
      for (let i = 0; i < 11; i += 1) {
        const random = ccRandom(i + 5); const a = Math.PI * (i + random() * 0.6) / 11;
        const reach = g.A * (0.05 + 0.31 * e) * (0.8 + 0.3 * random());
        const r = g.A * (0.05 + 0.07 * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.18))) * (0.75 + 0.5 * random()) * (1 - 0.75 * k ** 3);
        const x = g.cx + Math.cos(a) * reach; const y = g.ground - Math.sin(a) * reach * 0.62 - r * 0.6 + r * shift;
        pen.moveTo(x + r, y); pen.ellipse(x, y, r, shift ? r : r * 0.92, 0, 0, Math.PI * 2);
      }
      pen.fill();
    }
  }
  function ccBannerDraw(pen, g, [kind, name, colour, t, length = CC.BANNER_S]) {
    const k = t / length; if (!(k >= 0 && k < 1)) return;
    const labels = ccPayload?.labels ?? {};
    const keeper = ccMoves[0]?.keeper ?? '';
    const big = kind === 'caught' ? boundedText(labels.caught, 30, 'Caught!') : kind === 'fled' ? boundedText(labels.ranOff, 30, 'It ran off!') : boundedText(labels.brokeFree, 30, 'Broke free!');
    const small = kind === 'caught' ? (keeper ? `${keeper} · ${name}` : name) : kind === 'missed' && keeper ? `${name} · ${keeper}` : name;
    const [size, op, rise] = ccKeys([[0, [0.6, 0, 0]], [0.25, [1.08, 1, 0]], [0.35, [1, 1, 0]], [0.85, [1, 1, 0]], [1, [1, 0, -10]]], k, 'ease');
    pen.save(); pen.globalAlpha = op; pen.textAlign = 'center'; pen.textBaseline = 'alphabetic';
    const bigPx = g.A * 0.2; pen.translate(g.fw / 2, rise + bigPx * 0.95); pen.scale(size, size);
    const say = (text, px, y, ink, drop) => { pen.font = `900 ${String(px)}px Inter, Nunito, "Segoe UI", sans-serif`; pen.fillStyle = '#0b120d'; pen.fillText(text, 0, y + drop); pen.fillStyle = ink; pen.fillText(text, 0, y); };
    say(big, bigPx, 0, colour, 4);
    if (small) say(small, g.A * 0.07, bigPx * 0.25 + 2 + g.A * 0.07, '#ffffff', 2);
    pen.restore();
  }

  function ccDrawFilm(pen, film, act, scale, light) {
    const found = film?.at(act[0], act[1]); if (!found) return false;
    const { image, x, y } = found;
    pen.drawImage(image, x * scale, y * scale, image.width * scale, image.height * scale);
    if (light > 0.01) { pen.save(); pen.globalAlpha *= light; pen.filter = 'brightness(0) invert(1) sepia(.12)'; pen.drawImage(image, x * scale, y * scale, image.width * scale, image.height * scale); pen.restore(); }
    return true;
  }

  function ccDraw(force = false) {
    cancelAnimationFrame(ccFrame);
    if (!ccShown || !ccCanvas) return;
    const now = ccNow();
    const move = ccMoving(now);
    if (!move && ccPayload?.status === 'wild' && now >= ccNextCall && ccNextCall > 0) { ccNextCall = now + 14 + Math.random() * 12; ccQueueMove('call'); return; }
    const fps = move ? CC.MOVE_FPS : CC.IDLE_FPS;
    if (force || now - ccLastDraw >= 1 / fps - 0.004) {
      ccLastDraw = now;
      const g = ccGeometry();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (ccCanvas.width !== Math.round(g.fw * ratio) || ccCanvas.height !== Math.round(g.fh * ratio)) { ccCanvas.width = Math.round(g.fw * ratio); ccCanvas.height = Math.round(g.fh * ratio); }
      const pen = ccCanvas.getContext('2d'); pen.setTransform(ratio, 0, 0, ratio, 0, 0); pen.clearRect(0, 0, g.fw, g.fh);
      const glimmer = ccPayload?.critter?.glimmer === true; const name = boundedText(ccPayload?.critter?.name, 40, '?');
      const pose = ccPose(g, move, now, glimmer, name);
      ccPlate.style.opacity = String(pose.plate);
      ccKeeper.classList.toggle('hidden', !pose.keeper);
      if (pose.shadow > 0.01) { const wide = pose.shown ? g.half * g.scale * 1.15 : g.basketW * 0.6; pen.fillStyle = `rgb(0 0 0 / ${String(0.28 * Math.min(1, pose.shadow))})`; pen.beginPath(); pen.ellipse(g.cx + pose.shadowDx, g.ground - 2, wide, wide * 0.15, 0, 0, Math.PI * 2); pen.fill(); }
      if (pose.beam) ccBeam(pen, g, pose.beam);
      if (pose.puff >= 0) ccPuff(pen, g, pose.puff);
      if (pose.dust.length) ccDust(pen, g, pose.dust);
      const jar = move?.jar ?? 'jar';
      const basketFilm = ccBaskets.get(jar);
      const drawBasket = () => {
        if (!pose.basket || !basketFilm) return;
        const [x, y, op, size, film, i] = pose.basket;
        pen.save(); pen.globalAlpha = Math.max(0, Math.min(1, op)); pen.translate(x, y); ccDrawFilm(pen, basketFilm, [film, i], g.basketUnit * size, 0); pen.restore();
      };
      const pulled = pose.act[0] === 'flail';
      if (pulled) drawBasket();
      const [dx, dy, sx, sy, op] = pose.critter;
      const drawn = pose.shown && op > 0.01 && Math.abs(sx) > 0.01;
      if (drawn && ccFilm) {
        pen.save(); pen.globalAlpha = Math.min(1, op); pen.translate(g.cx + dx, g.ground + dy); pen.scale(pose.right ? sx : -sx, sy);
        if (glimmer) { const tall = g.ground - g.top; const glow = pen.createRadialGradient(0, -tall / 2, 0, 0, -tall / 2, g.A * 0.45); glow.addColorStop(0, 'rgb(255 240 180 / .35)'); glow.addColorStop(1, 'rgb(255 240 180 / 0)'); pen.fillStyle = glow; pen.beginPath(); pen.arc(0, -tall / 2, g.A * 0.45, 0, Math.PI * 2); pen.fill(); }
        ccDrawFilm(pen, ccFilm, pose.act, g.scale, pose.glow);
        pen.restore();
      }
      // No film here (an older browser, or the creator's own picture): the drawn critter plays the same moves.
      ccArt.style.visibility = !ccFilm && drawn ? '' : 'hidden';
      if (!ccFilm) { const artX = g.cx - (ccArt.offsetLeft + ccArt.offsetWidth / 2); ccArt.style.transform = `translate(${String(artX + dx)}px, ${String(dy)}px) scale(${String(pose.right ? sx : -sx)}, ${String(sy)})`; ccArt.style.opacity = String(Math.min(1, op)); }
      if (pose.motes) ccMotes(pen, g, pose.motes);
      if (!pulled) drawBasket();
      for (const spark of pose.sparks) ccSparkle(pen, g, spark);
      if (pose.banner) ccBannerDraw(pen, g, pose.banner);
      // What the stage shows, for the dress rehearsal and the tests: the result words while they are up.
      const banner = pose.banner && pose.banner[3] >= 0 && pose.banner[3] < (pose.banner[4] ?? CC.BANNER_S) ? pose.banner[0] : '';
      if (ccField.dataset.banner !== banner) ccField.dataset.banner = banner;
    }
    ccFrame = requestAnimationFrame(() => ccDraw());
  }

  async function ccDrawCritter(critter) {
    ccArt.replaceChildren(); ccArt.classList.toggle('shiny', critter?.glimmer === true);
    ccFilm = undefined; ccKnown = undefined; ccField.dataset.film = '';
    const id = typeof critter?.art === 'string' && /^[a-z]{1,40}$/u.test(critter.art) ? critter.art : '';
    ccFilmFor = id;
    const picture = safeUrl(critter?.picture);
    if (picture) { const image = document.createElement('img'); image.src = picture; image.alt = ''; ccArt.append(image); return; }
    const stage = id ? await loadCritterStage() : undefined;
    if (stage) {
      ccKnown = await stage.info(id);
      const film = await stage.load(id, critter?.glimmer === true);
      if (film && ccFilmFor === id) { ccFilm = film; ccField.dataset.film = '3d'; return; }
    }
    const art = await loadCritterArt();
    const svg = id && art?.svgs && Object.hasOwn(art.svgs, id) ? art.svgs[id] : '';
    const drawn = svg ? ccParseArt(svg) : undefined;
    if (drawn) { ccArt.append(drawn); return; }
    const fallback = document.createElement('span'); fallback.className = 'cc-fallback'; fallback.textContent = '?'; ccArt.append(fallback);
  }

  function ccPlateText(payload) {
    const critter = payload.critter ?? {};
    const labels = payload.labels ?? {};
    document.getElementById('cc-name').textContent = `${critter.glimmer === true ? boundedText(labels.glimmer, 30, 'Glimmer') : boundedText(labels.wild, 30, 'A wild')} ${boundedText(critter.name, 40, '?')}`;
    const chip = document.getElementById('cc-chip');
    chip.textContent = [boundedText(critter.rarityName, 20), boundedText(critter.type, 30), boundedText(payload.platformName, 20)].filter(Boolean).join(' · ');
    chip.dataset.rarity = ['common', 'uncommon', 'rare', 'guardian'].includes(critter.rarity) ? critter.rarity : 'common';
    document.getElementById('cc-hint').textContent = boundedText(payload.hint, 60, 'Type !catch');
  }

  function ccTick() {
    cancelAnimationFrame(ccTimerFrame);
    const bar = document.getElementById('cc-timer-fill');
    let last = 0;
    const step = (time) => { if (time - last >= 250 || !last) { last = time; bar.style.transform = `scaleX(${String(Math.max(0, Math.min(1, (ccDeadline - Date.now()) / ccDuration)))})`; } if (ccShown) ccTimerFrame = requestAnimationFrame(step); };
    step(0);
  }

  function hideCritterCatch() {
    ccGeneration += 1; ccPayload = null; ccSpawnId = ''; ccQueue = []; ccPlaying = false; ccLeaving = false; ccShown = false; ccSeen = new Set();
    cancelAnimationFrame(ccTimerFrame); cancelAnimationFrame(ccFrame);
    ccMoves = []; ccFilm = undefined; ccFilmFor = ''; ccKnown = undefined; ccNextCall = 0; ccBaskets.clear();
    window.THSV_CRITTER_STAGE?.rest(0);
    critterCatch.classList.add('hidden'); ccArt.replaceChildren(); ccArt.getAnimations().forEach((animation) => animation.cancel());
    ccArt.style.visibility = ''; ccArt.style.transform = ''; ccArt.style.opacity = ''; ccPlate.style.opacity = '';
    ccCanvas?.getContext('2d')?.clearRect(0, 0, ccCanvas.width, ccCanvas.height);
    ccField.querySelectorAll('.cc-jar, .cc-spark, .cc-banner').forEach((element) => element.remove());
    ccKeeper.classList.add('hidden');
  }

  /** The waiting critter (sent while a catch played), if any, comes now: its time left counts from when it was sent. */
  function ccNextVisitor() {
    const next = ccPending; ccPending = null;
    if (next) void showCritterCatch({ ...next.payload, remainingMs: Math.max(0, Number(next.payload.remainingMs) - (Date.now() - next.at)) }, true);
  }

  function dropCritterCatch() { ccPending = null; hideCritterCatch(); }

  async function showCritterCatch(payload, fromPending = false) {
    if (payload.visible === false || !payload.critter) { dropCritterCatch(); return; }
    const urlPosition = document.documentElement.dataset.cardPosition;
    const positions = ['top-left', 'top-center', 'top-right', 'center-left', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'];
    critterCatch.dataset.position = positions.includes(urlPosition) ? urlPosition : positions.includes(payload.position) ? payload.position : 'bottom-right';
    critterCatch.dataset.size = ['small', 'medium', 'large'].includes(payload.size) ? payload.size : 'medium';
    const throws = Array.isArray(payload.throws) ? payload.throws.slice(-12).filter((item) => item && typeof item.id === 'string') : [];
    const spawnId = boundedText(payload.spawnId, 60, 'wild');
    if (spawnId !== ccSpawnId) {
      // A new visitor while a catch (or a walk-off) still plays waits for it to finish instead of cutting it off.
      if ((ccPlaying || ccLeaving) && ccShown && !fromPending) { if (payload.status === 'wild') ccPending = { payload, at: Date.now() }; return; }
      // A new visitor. One that already left (a reloaded source) is never replayed.
      if (payload.status !== 'wild') { hideCritterCatch(); return; }
      // It walks in when it just arrived; a source opened mid-visit (or the settings preview) shows it standing there.
      const fresh = payload.preview !== true && (fromPending || Number(payload.remainingMs) >= Number(payload.durationMs) - 4_000);
      hideCritterCatch();
      const generation = ccGeneration;
      ccSpawnId = spawnId; ccPayload = payload; ccSeen = new Set(throws.map((item) => item.id));
      ccPlateText(payload);
      // The name plate waits for the critter: its art loads first, and a fresh visitor walks in before it is named.
      ccPlate.style.opacity = '0'; ccArt.style.visibility = 'hidden';
      critterCatch.classList.remove('hidden'); ccShown = true;
      ccDuration = Math.max(1_000, Number(payload.durationMs) || 1_000); ccDeadline = Date.now() + Math.max(0, Number(payload.remainingMs) || 0); ccTick();
      await ccDrawCritter(payload.critter);
      if (generation !== ccGeneration) return;
      ccNextCall = ccNow() + 14 + Math.random() * 12;
      if (fresh && ccMotion) ccQueueMove('spawn'); else ccDraw(true);
      ccRun();
      return;
    }
    ccPayload = payload;
    ccPlateText(payload);
    if (payload.status === 'wild') { ccDeadline = Date.now() + Math.max(0, Number(payload.remainingMs) || 0); ccDuration = Math.max(1_000, Number(payload.durationMs) || 1_000); }
    for (const item of throws) if (!ccSeen.has(item.id)) { ccSeen.add(item.id); ccQueue.push(item); }
    ccRun();
  }

  async function ccRun() {
    if (ccPlaying) return;
    ccPlaying = true;
    const generation = ccGeneration;
    while (ccQueue.length > 0 && generation === ccGeneration) await ccPlayThrow(ccQueue.shift(), generation);
    if (generation !== ccGeneration) return;
    ccPlaying = false;
    if (ccPayload && ccPayload.status !== 'wild' && ccShown) await ccLeave(generation);
    else if (ccPending) { hideCritterCatch(); ccNextVisitor(); }
  }

  function ccAfter(move) { return new Promise((done) => { (move.waiters ??= []).push(done); }); }

  async function ccLeave(generation) {
    const status = ccPayload?.status;
    ccLeaving = true;
    await Promise.all(ccMoves.map((move) => ccAfter(move)));
    if (generation !== ccGeneration) { ccLeaving = false; return; }
    if (status === 'left') await ccAfter(ccQueueMove('run'));
    ccLeaving = false;
    if (generation === ccGeneration) { hideCritterCatch(); ccNextVisitor(); }
  }

  async function ccPlayThrow(item, generation) {
    const labels = ccPayload?.labels ?? {};
    const jarKind = ['jar', 'honey', 'moon'].includes(item.jar) ? item.jar : 'jar';
    const jarLabel = boundedText(labels.jars?.[jarKind], 20, 'Jar');
    const keeperName = boundedText(item.keeper, 60);
    const result = item.ok === true ? 'caught' : item.fled === true ? 'fled' : 'missed';
    const stage = await loadCritterStage();
    if (stage) { const film = await stage.load(`basket-${jarKind}`); if (film) ccBaskets.set(jarKind, film); }
    if (generation !== ccGeneration) return;
    const move = ccQueueMove('throw', { jar: jarKind, result, keeper: keeperName });
    // Everyone whose Basket lands catches it, so while it is still wild the critter springs back for the next Keeper.
    move.stays = result !== 'caught' || ccPayload?.status === 'wild' || ccQueue.length > 0;
    const shown = () => { document.getElementById('cc-keeper-name').textContent = keeperName || jarLabel; document.getElementById('cc-keeper-jar').textContent = keeperName ? jarLabel : ''; };
    setTimeout(shown, Math.max(0, (move.start - ccNow()) * 1000));
    await ccAfter(move);
    if (generation !== ccGeneration) return;
    if (result === 'fled' || (result === 'caught' && !move.stays)) { hideCritterCatch(); ccNextVisitor(); return; }
    // Dress rehearsal: after breaking free the critter must look like itself again (nothing held from the Basket's beam).
    if (result === 'missed' && typeof ccPayload?.rehearsalId === 'string') {
      const filter = getComputedStyle(ccArt).filter || 'none';
      const ok = filter === 'none' || filter === 'brightness(1)';
      reportRehearsal(ccPayload.rehearsalId, 'check', { check: 'critter-colours', ok, detail: ok ? '' : `filter ${filter}` });
    }
  }

  // Sounds (Soundboard, Random Sound): played on this page only, with nothing drawn. Several can overlap up to a
  // limit; "stop" silences them all. Add the page once, on one canvas, so each sound is heard once.
  const playingSounds = new Set();
  function stopSounds() { for (const sound of playingSounds) { sound.pause(); sound.removeAttribute('src'); sound.load(); } playingSounds.clear(); }
  function playSound(payload = {}) {
    const url = safeUrl(payload.url);
    if (!url || payload.templatePreview === true) return;
    const limit = Number.isInteger(payload.maxAtOnce) && payload.maxAtOnce >= 1 && payload.maxAtOnce <= 10 ? payload.maxAtOnce : 3;
    if (payload.overlap === false) stopSounds();
    while (playingSounds.size >= limit) { const oldest = playingSounds.values().next().value; oldest.pause(); oldest.removeAttribute('src'); playingSounds.delete(oldest); }
    const sound = new Audio();
    sound.preload = 'auto';
    sound.volume = typeof payload.volume === 'number' && Number.isFinite(payload.volume) ? Math.max(0, Math.min(1, payload.volume)) : 1;
    const done = () => { playingSounds.delete(sound); sound.removeAttribute('src'); };
    sound.addEventListener('ended', done, { once: true });
    sound.addEventListener('error', done, { once: true });
    // A sound never holds the page longer than its own cap, even if the file never ends.
    const capMs = Number.isInteger(payload.maxMs) && payload.maxMs >= 1_000 && payload.maxMs <= 600_000 ? payload.maxMs : 120_000;
    setTimeout(() => { if (playingSounds.has(sound)) { sound.pause(); done(); } }, capMs);
    playingSounds.add(sound);
    sound.src = url;
    void sound.play().catch(done);
  }

  // Snap: the instant photo camera lives in snap.js, loaded the first time a snap arrives.
  let snapLoad;
  function loadSnap() {
    if (snapLoad) return snapLoad;
    snapLoad = new Promise((done) => {
      if (window.THSV_SNAP) { done(window.THSV_SNAP); return; }
      const script = document.createElement('script');
      script.src = '/overlay/addons/snap.js?v=4.1.105';
      script.addEventListener('load', () => done(window.THSV_SNAP));
      script.addEventListener('error', () => { snapLoad = undefined; done(undefined); });
      document.head.append(script);
    });
    return snapLoad;
  }
  let snapChain = Promise.resolve();
  function snapEvent(kind, payload) {
    // start, photo and cancel for one snap arrive in order; each waits for the one before it to begin.
    snapChain = snapChain.then(async () => {
      const snap = await loadSnap();
      if (!snap) return;
      if (kind === 'start') await snap.start(payload, document.body);
      else if (kind === 'photo') void snap.play(payload, document.body);
      else if (kind === 'cancel') snap.cancel(payload);
      else snap.hide();
    }).catch(() => undefined);
  }

  // Panels that stay up shrink to fit the browser source, whatever size or layout the creator picked.
  function fitPanels() {
    for (const panel of [rewardTimers, greetingStack, chatFirst, streamBingo, goalBoard, trackerShell, scoreBoard, voteBoard]) fitToSource(panel);
    fitCentered(hydrationShell); fitCentered(clockShell);
    // Leaderboards, polls and draws shrink as a whole on a short or narrow page instead of running off its edge.
    // A ?cardSize= redemption page already draws its card to fill the page exactly.
    if (!('redemptionSize' in document.documentElement.dataset)) for (const shell of [rollCallShell, firstFiveShell, fanCrownShell, pollShell, drawShell]) fitCentered(shell);
    if (card.dataset.cardKind === 'viewer-lobby') fitCentered(card); else if (card.style.zoom) card.style.zoom = '';
    fitToSource(critterCatch);
  }

  function receive(event) {
    queueMicrotask(fitPanels);
    if (event?.kind === 'overlay.theme') { window.thsvOverlayTheme?.apply(event.payload); return; }
    if (event?.kind === 'overlay.reset') { resetOverlaySurface(); return; }
    if (event?.contractVersion !== 'thsv-addon-overlay-v1' || event.kind !== 'addon.publish' || event.moduleId !== moduleId || typeof event.topic !== 'string' || !event.payload || typeof event.payload !== 'object') return;
    if (event.topic === `${moduleId}.preview.hide`) { hideCard(); hideTimer({ force: true }); hideLabels(); hideCounter(); hideHydration(); hideWheel(); hidePoll(); hideCredits(); hideGreetings(); hideScoreboard(); hideVoteBoard(); hideRewardTimers(); hideChatFirst(); hideStreamBingo(); dropCritterCatch(); hideTracker(); if (window.THSV_SNAP) snapEvent('hide', {}); clearMedia(); stopSounds(); }
    else if (event.topic === `${moduleId}.card.show`) showCard(event.payload);
    else if (event.topic === `${moduleId}.card.hide`) hideCard();
    else if (event.topic === `${moduleId}.result.show`) showCard(event.payload);
    else if (event.topic === `${moduleId}.poll.update`) showPoll(event.payload);
    else if (event.topic === `${moduleId}.poll.hide`) hidePoll();
    else if (event.topic === `${moduleId}.queue.update`) showQueue(event.payload);
    else if (event.topic === `${moduleId}.media.play`) playMedia(event.payload);
    else if (event.topic === `${moduleId}.media.stop`) stopMedia(event.payload);
    else if (event.topic === `${moduleId}.media.external`) externalMediaState(event.payload);
    else if (event.topic === `${moduleId}.media.pause`) pauseMedia(event.payload);
    else if (event.topic === `${moduleId}.media.resume`) resumeMedia(event.payload);
    else if (event.topic === `${moduleId}.media.volume`) setMediaVolume(event.payload);
    else if (event.topic === `${moduleId}.media.mute`) setMediaMuted(event.payload);
    else if (event.topic === `${moduleId}.timer.update`) showTimer(event.payload);
    else if (event.topic === `${moduleId}.timer.hide`) hideTimer(event.payload);
    else if (event.topic === `${moduleId}.labels.update`) showLabels(event.payload);
    else if (event.topic === `${moduleId}.goals.update`) showGoals(event.payload);
    else if (event.topic === `${moduleId}.goals.hide`) hideGoals();
    else if (event.topic === `${moduleId}.greeting.show`) showGreeting(event.payload);
    else if (event.topic === `${moduleId}.scoreboard.update`) showScoreboard(event.payload);
    else if (event.topic === `${moduleId}.scoreboard.hide`) hideScoreboard();
    else if (event.topic === `${moduleId}.polls.update`) showVoteBoard(event.payload);
    else if (event.topic === `${moduleId}.polls.hide`) hideVoteBoard();
    else if (event.topic === `${moduleId}.counter.update`) showCounter(event.payload);
    else if (event.topic === `${moduleId}.hydration.update`) showHydration(event.payload);
    else if (event.topic === `${moduleId}.clock.update`) showClock(event.payload);
    else if (event.topic === `${moduleId}.clock.hide`) hideClock();
    else if (event.topic === `${moduleId}.timers.update`) showRewardTimers(event.payload);
    else if (event.topic === `${moduleId}.timers.hide`) hideRewardTimers();
    else if (event.topic === `${moduleId}.firsts.update`) showChatFirst(event.payload);
    else if (event.topic === `${moduleId}.firsts.hide`) hideChatFirst();
    else if (event.topic === `${moduleId}.bingo.update`) showStreamBingo(event.payload);
    else if (event.topic === `${moduleId}.bingo.hide`) hideStreamBingo();
    else if (event.topic === `${moduleId}.critters.update`) showCritterCatch(event.payload);
    else if (event.topic === `${moduleId}.critters.hide`) dropCritterCatch();
    else if (event.topic === `${moduleId}.sound.play`) playSound(event.payload);
    else if (event.topic === `${moduleId}.sound.stop`) stopSounds();
    else if (event.topic === `${moduleId}.snap.start`) snapEvent('start', event.payload);
    else if (event.topic === `${moduleId}.snap.photo`) snapEvent('photo', event.payload);
    else if (event.topic === `${moduleId}.snap.cancel`) snapEvent('cancel', event.payload);
    else if (event.topic === `${moduleId}.hydration.hide`) hideHydration();
    else if (event.topic === `${moduleId}.wheel.spin`) showWheel(event.payload);
    else if (event.topic === `${moduleId}.tracker.update`) showTracker(event.payload);
    else if (event.topic === `${moduleId}.credits.update`) updateCredits(event.payload);
    else if (event.topic === `${moduleId}.credits.roll`) rollCredits(event.payload);
    else if (event.topic === `${moduleId}.credits.hide`) hideCredits();
    if (event.payload.templatePreview === true) {
      clearTimeout(cardTimer); clearTimeout(pollHideTimer); clearTimeout(drawHideTimer); clearTimeout(wheelTimer);
    }
    // A dress rehearsal test asks the page to say it got it, so the Wizard can tell an open page from a missing one.
    if (typeof event.payload.rehearsalId === 'string') reportRehearsal(event.payload.rehearsalId, 'shown');
  }

  function reportRehearsal(rehearsalId, phase, extra = {}) {
    sendTransport({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.rehearsal', moduleId, rendererId, rehearsalId: String(rehearsalId).slice(0, 100), phase, host: window.obsstudio ? 'obs' : 'browser', visible: window.obsstudio ? obsVisible : document.visibilityState !== 'hidden', ...(typeof obsScene === 'string' ? { scene: obsScene } : {}), ...extra });
  }

  function transportState(state) {
    status.textContent = state === 'live' ? 'LIVE' : 'OFFLINE';
    status.dataset.state = state;
    if (state === 'live') { sendTransport({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.subscribe', moduleId, rendererId }); reportHostVisibility(); }
    else resetOverlaySurface();
  }

  function reportHostVisibility() {
    sendTransport({ contractVersion: 'thsv-addon-overlay-v1', kind: 'host.visibility', moduleId, rendererId, host: window.obsstudio ? 'obs' : 'browser', surface: location.pathname, visible: window.obsstudio ? obsVisible : document.visibilityState !== 'hidden', ...(typeof obsActive === 'boolean' ? { active: obsActive } : {}), ...(typeof obsScene === 'string' ? { scene: obsScene } : {}) });
  }

  function refreshObsScene() { if (lockedObsScene !== undefined) { reportHostVisibility(); return; } if (typeof window.obsstudio?.getCurrentScene === 'function') window.obsstudio.getCurrentScene((scene) => { const value = typeof scene === 'string' ? scene : scene?.name ?? scene?.sceneName; if (typeof value === 'string') obsScene = value; reportHostVisibility(); }); }

  document.addEventListener('visibilitychange',()=>{if(!window.obsstudio)obsVisible=document.visibilityState!=='hidden';reportHostVisibility()});
  addEventListener('obsSourceVisibleChanged',(event)=>{const value=event.detail?.visible??event.detail;if(typeof value==='boolean')obsVisible=value;reportHostVisibility()});
  addEventListener('obsSourceActiveChanged',(event)=>{const value=event.detail?.active??event.detail;if(typeof value==='boolean'){if(value===true&&obsActive!==true&&creditsPayload?.style?.autoRollOnShow!==false)rollCredits();obsActive=value}reportHostVisibility()});
  addEventListener('obsSceneChanged',(event)=>{if(lockedObsScene!==undefined){reportHostVisibility();return}const detail=event.detail;const value=typeof detail==='string'?detail:detail?.name??detail?.sceneName;if(typeof value==='string')obsScene=value;reportHostVisibility()});
  refreshObsScene();
  setInterval(reportHostVisibility,15_000);

  function resetOverlaySurface() {
    hideGoals();
    hideRewardTimers();
    hideChatFirst(); hideStreamBingo(); dropCritterCatch();
    hideGreetings();
    hideScoreboard();
    hideVoteBoard();
    hideCard();
    hideTimer({ force: true });
    hideLabels();
    hideCounter();
    hideHydration();
    hideWheel();
    hidePoll();
    hideTracker();
    hideCredits();
    clearMedia();
  }

  function connectDirectly() {
    resetOverlaySurface();
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/overlay/events`);
    sendTransport = (payload) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload)); };
    socket.addEventListener('open', () => transportState('live'));
    socket.addEventListener('message', (message) => { try { receive(JSON.parse(message.data)); } catch { /* Ignore malformed transport data. */ } });
    socket.addEventListener('close', () => { transportState('reconnecting'); setTimeout(connectDirectly, 1_500); });
  }

  if (editorMode) {
    // The Wizard that frames this preview: the one on this PC, or its copy on the SlothBloom app pages.
    const EDITOR_ORIGINS = [location.origin, 'https://app.slothbloom.com'];
    resetOverlaySurface();
    status.textContent = 'PREVIEW';
    status.dataset.state = 'preview';
    addEventListener('message', (message) => {
      if (!EDITOR_ORIGINS.includes(message.origin) || message.source !== parent) return;
      if (message.data?.kind !== 'thsv.overlay-editor.preview') return;
      receive(message.data.event);
    });
    // A page at another address never receives this: the browser only delivers it to the address named.
    for (const origin of EDITOR_ORIGINS) parent.postMessage({ kind: 'thsv.overlay-editor.ready', moduleId }, origin);
    return;
  }

  if ('SharedWorker' in window) {
    try {
      resetOverlaySurface();
        const worker = new SharedWorker('/overlay/worker-1.3.6.js', 'thsv-browser-overlay-1.3.6');
      sendTransport = (payload) => worker.port.postMessage({ kind: 'transport.send', payload });
      worker.port.addEventListener('message', (message) => {
        if (message.data?.kind === 'transport.status') transportState(message.data.state);
        else receive(message.data);
      });
      worker.port.start();
      addEventListener('pagehide', () => {
        obsVisible=false;reportHostVisibility();
        sendTransport({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.unsubscribe', moduleId, rendererId });
        worker.port.postMessage({ kind: 'disconnect' });
      }, { once: true });
      return;
    } catch { /* Browser sources without SharedWorker use one direct connection. */ }
  }
  connectDirectly();
})();
