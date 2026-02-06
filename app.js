// ============================================================
// French Flashcards — app.js
// State management, SM-2 engine, UI rendering, event handlers
// ============================================================

(function () {
  "use strict";

  // --- Constants ---
  var STORAGE_KEY = "fr-flashcards-progress";
  var SETTINGS_KEY = "fr-flashcards-settings";
  var STREAK_KEY = "fr-flashcards-streak";
  var NEW_CARDS_PER_DAY = 50;

  // --- POS labels ---
  var POS_LABELS = {
    v: "verb", n: "noun", adj: "adj", adv: "adv",
    prep: "prep", conj: "conj", pron: "pron",
    det: "det", num: "num", interj: "interj"
  };

  // --- State ---
  var state = {
    mode: "study",          // "study" | "stats"
    currentCards: [],        // array of word objects for this session
    currentIndex: 0,
    flipped: false,
    sessionReviewed: 0,
    sessionTotal: 0,
    progress: {},            // { [wordId]: { easeFactor, interval, repetitions, nextReview } }
    settings: { theme: "light", newCardsPerDay: NEW_CARDS_PER_DAY, voiceName: "", speechRate: 0.85, autoSpeak: true }
  };

  // --- Helpers ---
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  function addDays(dateStr, days) {
    var d = new Date(dateStr + "T00:00:00");
    d.setDate(d.getDate() + Math.round(days));
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  // --- LocalStorage ---
  function loadProgress() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
    } catch (e) { /* quota exceeded — silently fail */ }
  }

  var DEFAULT_SETTINGS = {
    theme: "light",
    newCardsPerDay: NEW_CARDS_PER_DAY,
    voiceName: "",
    speechRate: 0.85,
    autoSpeak: true
  };

  function loadSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        return Object.assign({}, DEFAULT_SETTINGS, saved);
      }
      return Object.assign({}, DEFAULT_SETTINGS);
    } catch (e) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (e) {}
  }

  function loadStreak() {
    try {
      var raw = localStorage.getItem(STREAK_KEY);
      return raw ? JSON.parse(raw) : { count: 0, lastDate: null };
    } catch (e) { return { count: 0, lastDate: null }; }
  }

  function saveStreak(streak) {
    try {
      localStorage.setItem(STREAK_KEY, JSON.stringify(streak));
    } catch (e) {}
  }

  // --- SM-2 Engine ---
  function defaultProgress() {
    return {
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      nextReview: todayStr()
    };
  }

  function calculateSM2(cardProgress, rating) {
    // rating: 0=Again, 1=Hard, 2=Good, 3=Easy
    var p = Object.assign({}, cardProgress);

    // Update ease factor
    // EF' = EF + (0.1 - (3-rating) * (0.08 + (3-rating) * 0.02))
    var q = 3 - rating;
    p.easeFactor = p.easeFactor + (0.1 - q * (0.08 + q * 0.02));
    if (p.easeFactor < 1.3) p.easeFactor = 1.3;

    if (rating === 0) {
      // Again: reset
      p.repetitions = 0;
      p.interval = 1;
    } else if (rating === 1) {
      // Hard
      p.repetitions += 1;
      if (p.interval < 1) p.interval = 1;
      p.interval = Math.max(1, Math.round(p.interval * 1.2));
    } else if (rating === 2) {
      // Good
      p.repetitions += 1;
      if (p.repetitions === 1) {
        p.interval = 1;
      } else if (p.repetitions === 2) {
        p.interval = 6;
      } else {
        p.interval = Math.round(p.interval * p.easeFactor);
      }
    } else if (rating === 3) {
      // Easy
      p.repetitions += 1;
      if (p.repetitions === 1) {
        p.interval = 1;
      } else if (p.repetitions === 2) {
        p.interval = 6;
      } else {
        p.interval = Math.round(p.interval * p.easeFactor * 1.3);
      }
    }

    p.nextReview = addDays(todayStr(), p.interval);
    return p;
  }

  function getDueCards() {
    var today = todayStr();
    var due = [];
    for (var id in state.progress) {
      if (state.progress[id].nextReview <= today) {
        due.push(parseInt(id));
      }
    }
    return due;
  }

  function getNewCards(limit) {
    var newCards = [];
    for (var i = 0; i < WORDS.length; i++) {
      if (!state.progress[WORDS[i].id]) {
        newCards.push(WORDS[i].id);
        if (newCards.length >= limit) break;
      }
    }
    return newCards;
  }

  function buildSession() {
    var dueIds = getDueCards();
    var newIds = getNewCards(state.settings.newCardsPerDay);

    // Shuffle due cards
    for (var i = dueIds.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = dueIds[i]; dueIds[i] = dueIds[j]; dueIds[j] = tmp;
    }

    var allIds = dueIds.concat(newIds);
    var cards = [];
    for (var k = 0; k < allIds.length; k++) {
      var word = WORDS.find(function (w) { return w.id === allIds[k]; });
      if (word) cards.push(word);
    }

    state.currentCards = cards;
    state.currentIndex = 0;
    state.flipped = false;
    state.sessionReviewed = 0;
    state.sessionTotal = cards.length;
  }

  // --- Streak ---
  function updateStreak() {
    var streak = loadStreak();
    var today = todayStr();

    if (streak.lastDate === today) return streak;

    if (streak.lastDate) {
      var yesterday = addDays(today, -1);
      if (streak.lastDate === yesterday) {
        streak.count += 1;
      } else {
        streak.count = 1;
      }
    } else {
      streak.count = 1;
    }

    streak.lastDate = today;
    saveStreak(streak);
    return streak;
  }

  // --- Text-to-Speech ---
  var allVoices = [];
  var selectedVoice = null;

  function loadAllVoices() {
    allVoices = window.speechSynthesis.getVoices();
  }

  function pickVoiceByName(name) {
    for (var i = 0; i < allVoices.length; i++) {
      if (allVoices[i].name === name) return allVoices[i];
    }
    return null;
  }

  function getFirstFrenchVoice() {
    for (var i = 0; i < allVoices.length; i++) {
      if (allVoices[i].lang.indexOf("fr") === 0) return allVoices[i];
    }
    return null;
  }

  function populateVoiceSelect() {
    var sel = document.getElementById("voice-select");
    if (!sel) return;
    loadAllVoices();
    sel.innerHTML = "";

    if (allVoices.length === 0) {
      var opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Loading voices... (reopen Settings)";
      sel.appendChild(opt);
      return;
    }

    // Split into French and other voices
    var frenchVoices = [];
    var otherVoices = [];
    for (var i = 0; i < allVoices.length; i++) {
      if (allVoices[i].lang.indexOf("fr") === 0) {
        frenchVoices.push(allVoices[i]);
      } else {
        otherVoices.push(allVoices[i]);
      }
    }

    // French voices group
    if (frenchVoices.length > 0) {
      var grpFr = document.createElement("optgroup");
      grpFr.label = "French voices (recommended)";
      for (var j = 0; j < frenchVoices.length; j++) {
        var v = frenchVoices[j];
        var opt = document.createElement("option");
        opt.value = v.name;
        opt.textContent = v.name + " (" + v.lang + ")" + (v.localService ? "" : " [online]");
        grpFr.appendChild(opt);
      }
      sel.appendChild(grpFr);
    }

    // Other voices group
    if (otherVoices.length > 0) {
      var grpOther = document.createElement("optgroup");
      grpOther.label = "Other voices";
      for (var k = 0; k < otherVoices.length; k++) {
        var v2 = otherVoices[k];
        var opt2 = document.createElement("option");
        opt2.value = v2.name;
        opt2.textContent = v2.name + " (" + v2.lang + ")" + (v2.localService ? "" : " [online]");
        grpOther.appendChild(opt2);
      }
      sel.appendChild(grpOther);
    }

    // Restore saved selection
    var restored = false;
    if (state.settings.voiceName) {
      var found = pickVoiceByName(state.settings.voiceName);
      if (found) {
        sel.value = state.settings.voiceName;
        restored = true;
      }
    }

    // Default to first French voice
    if (!restored && frenchVoices.length > 0) {
      sel.value = frenchVoices[0].name;
    }

    selectedVoice = pickVoiceByName(sel.value);

    // Save auto-selected voice so it persists
    if (selectedVoice && !state.settings.voiceName) {
      state.settings.voiceName = selectedVoice.name;
      saveSettings();
    }
  }

  function speakWord(text) {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();

    // Re-resolve voice if not set yet (voices load async)
    if (!selectedVoice) {
      loadAllVoices();
      selectedVoice = pickVoiceByName(state.settings.voiceName) || getFirstFrenchVoice();
    }

    var utter = new SpeechSynthesisUtterance(text);
    utter.lang = "fr-FR";
    utter.rate = state.settings.speechRate;
    if (selectedVoice) {
      utter.voice = selectedVoice;
      utter.lang = selectedVoice.lang;  // match voice's actual lang tag
    }

    var btnFront = document.getElementById("btn-speak-front");
    var btnBack = document.getElementById("btn-speak-back");
    btnFront.classList.add("speaking");
    btnBack.classList.add("speaking");

    utter.onend = function () {
      btnFront.classList.remove("speaking");
      btnBack.classList.remove("speaking");
    };
    utter.onerror = function () {
      btnFront.classList.remove("speaking");
      btnBack.classList.remove("speaking");
    };

    window.speechSynthesis.speak(utter);
  }

  function initTTS() {
    if (!window.speechSynthesis) return;

    // Voices may load async — try now and also listen for the event
    loadAllVoices();
    if (allVoices.length > 0) {
      selectedVoice = pickVoiceByName(state.settings.voiceName) || getFirstFrenchVoice();
    }

    window.speechSynthesis.onvoiceschanged = function () {
      loadAllVoices();
      selectedVoice = pickVoiceByName(state.settings.voiceName) || getFirstFrenchVoice();
      populateVoiceSelect();
    };

    // Chrome workaround: voices sometimes need multiple calls or a delay
    // Retry a few times to catch late-loading voices
    var retries = 0;
    var retryInterval = setInterval(function () {
      loadAllVoices();
      if (allVoices.length > 0) {
        selectedVoice = pickVoiceByName(state.settings.voiceName) || getFirstFrenchVoice();
      }
      retries++;
      if (retries >= 10 || allVoices.length > 5) {
        clearInterval(retryInterval);
      }
    }, 250);
  }

  // --- UI Rendering ---
  function $(id) { return document.getElementById(id); }

  function renderCard() {
    var cardArea = $("card-area");
    var sessionComplete = $("session-complete");
    var emptySession = $("empty-session");

    if (state.currentCards.length === 0) {
      cardArea.style.display = "none";
      sessionComplete.style.display = "none";
      emptySession.style.display = "block";
      return;
    }

    if (state.currentIndex >= state.currentCards.length) {
      // Session complete
      cardArea.style.display = "none";
      emptySession.style.display = "none";
      sessionComplete.style.display = "block";
      $("session-stats").innerHTML =
        "Cards reviewed: <strong>" + state.sessionReviewed + "</strong><br>" +
        "Total in session: <strong>" + state.sessionTotal + "</strong>";
      return;
    }

    cardArea.style.display = "flex";
    sessionComplete.style.display = "none";
    emptySession.style.display = "none";

    var word = state.currentCards[state.currentIndex];
    $("card-french").textContent = word.french;
    $("card-english").textContent = word.english;
    $("pos-badge").textContent = POS_LABELS[word.pos] || word.pos;

    // Flip state
    var card = $("card");
    if (state.flipped) {
      card.classList.add("flipped");
    } else {
      card.classList.remove("flipped");
    }

    // Counter
    $("card-counter").textContent =
      (state.currentIndex + 1) + " / " + state.currentCards.length;

    // Session progress: learned, left in session, total available
    var totalLearned = Object.keys(state.progress).length;
    var leftInSession = state.currentCards.length - state.currentIndex;
    var totalWords = WORDS.length;
    $("session-progress").textContent =
      "Learned: " + totalLearned + " | Left: " + leftInSession + " | Total: " + totalWords;

    // Auto-speak the French word
    if (state.settings.autoSpeak) {
      speakWord(word.french);
    }
  }

  function renderProgressBar() {
    var total = state.sessionTotal;
    var pct = total > 0 ? Math.round((state.sessionReviewed / total) * 100) : 0;
    $("progress-bar").style.width = pct + "%";
  }

  function updateDueBadge() {
    var dueCount = getDueCards().length;
    var badge = $("due-badge");
    badge.textContent = dueCount;
    badge.style.display = dueCount > 0 ? "inline-block" : "none";
  }

  function renderStats() {
    var totalSeen = Object.keys(state.progress).length;
    var mastered = 0;
    var learning = 0;

    for (var id in state.progress) {
      if (state.progress[id].interval >= 21) {
        mastered++;
      } else {
        learning++;
      }
    }

    var newCount = WORDS.length - totalSeen;
    var dueCount = getDueCards().length;
    var streak = loadStreak();

    $("stat-total").textContent = totalSeen;
    $("stat-mastered").textContent = mastered;
    $("stat-due").textContent = dueCount;
    $("stat-streak").textContent = streak.count;

    // Breakdown bar
    var total = WORDS.length;
    $("seg-mastered").style.width = ((mastered / total) * 100) + "%";
    $("seg-learning").style.width = ((learning / total) * 100) + "%";
    $("seg-new").style.width = ((newCount / total) * 100) + "%";

    // Word grid (50x20 = 1000 boxes)
    var gridContainer = $("word-grid");
    gridContainer.innerHTML = "";
    var ratingClasses = ["rating-again", "rating-hard", "rating-good", "rating-easy"];

    for (var i = 0; i < WORDS.length; i++) {
      var word = WORDS[i];
      var box = document.createElement("div");
      box.className = "word-box";

      var prog = state.progress[word.id];
      if (prog && prog.lastRating !== undefined) {
        box.classList.add(ratingClasses[prog.lastRating]);
      } else {
        box.classList.add("rating-unseen");
      }

      box.title = word.french + " — " + word.english;
      gridContainer.appendChild(box);
    }
  }

  // --- Event Handlers ---
  function onFlip() {
    if (state.currentIndex >= state.currentCards.length) return;
    if (state.flipped) return;
    state.flipped = true;
    renderCard();
  }

  function onRate(rating) {
    if (state.currentIndex >= state.currentCards.length) return;

    var word = state.currentCards[state.currentIndex];
    var prev = state.progress[word.id] || defaultProgress();
    state.progress[word.id] = calculateSM2(prev, rating);
    state.progress[word.id].lastRating = rating;  // Store last rating for grid
    saveProgress();

    state.sessionReviewed++;
    updateStreak();

    // Advance to next card
    state.currentIndex++;
    state.flipped = false;
    renderCard();
    renderProgressBar();
    updateDueBadge();
  }

  function onNavigate(direction) {
    var newIndex = state.currentIndex + direction;
    if (newIndex < 0 || newIndex >= state.currentCards.length) return;
    state.currentIndex = newIndex;
    state.flipped = false;
    renderCard();
  }

  function onTabSwitch(tab) {
    state.mode = tab;

    $("tab-study").classList.toggle("active", tab === "study");
    $("tab-stats").classList.toggle("active", tab === "stats");
    $("tab-settings").classList.toggle("active", tab === "settings");
    $("study-container").style.display = tab === "study" ? "block" : "none";
    $("stats-container").style.display = tab === "stats" ? "block" : "none";
    $("settings-container").style.display = tab === "settings" ? "block" : "none";
    $("progress-bar-container").style.display = tab === "study" ? "block" : "none";

    if (tab === "stats") {
      renderStats();
    }
    if (tab === "settings") {
      renderSettings();
    }
  }

  function renderSettings() {
    populateVoiceSelect();
    $("speed-range").value = state.settings.speechRate;
    $("speed-value").textContent = state.settings.speechRate;
    $("auto-speak-toggle").checked = state.settings.autoSpeak;
    $("new-cards-range").value = state.settings.newCardsPerDay;
    $("new-cards-value").textContent = state.settings.newCardsPerDay;
  }

  function onThemeToggle() {
    var newTheme = state.settings.theme === "light" ? "dark" : "light";
    state.settings.theme = newTheme;
    applyTheme();
    saveSettings();
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.settings.theme);
    // Sun icon for dark mode (click to go light), moon for light mode (click to go dark)
    $("theme-icon").innerHTML = state.settings.theme === "dark" ? "&#9788;" : "&#9790;";
  }

  function initKeyboardShortcuts() {
    document.addEventListener("keydown", function (e) {
      // Don't intercept if user is typing in an input
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (state.mode !== "study") return;

      switch (e.code) {
        case "Space":
          e.preventDefault();
          onFlip();
          break;
        case "Digit1":
        case "Numpad1":
          onRate(0);
          break;
        case "Digit2":
        case "Numpad2":
          onRate(1);
          break;
        case "Digit3":
        case "Numpad3":
          onRate(2);
          break;
        case "Digit4":
        case "Numpad4":
          onRate(3);
          break;
        case "KeyS":
          var w = state.currentCards[state.currentIndex];
          if (w) speakWord(w.french);
          break;
        case "ArrowLeft":
          e.preventDefault();
          onNavigate(-1);
          break;
        case "ArrowRight":
          e.preventDefault();
          onNavigate(1);
          break;
      }
    });
  }

  function initEventListeners() {
    // Card click to flip
    $("card").addEventListener("click", function (e) {
      if (e.target.closest(".btn-speak")) return;
      onFlip();
    });

    // Speak buttons
    $("btn-speak-front").addEventListener("click", function (e) {
      e.stopPropagation();
      var word = state.currentCards[state.currentIndex];
      if (word) speakWord(word.french);
    });
    $("btn-speak-back").addEventListener("click", function (e) {
      e.stopPropagation();
      var word = state.currentCards[state.currentIndex];
      if (word) speakWord(word.french);
    });

    // Rating buttons
    var ratingBtns = document.querySelectorAll(".rating-buttons .btn");
    for (var i = 0; i < ratingBtns.length; i++) {
      ratingBtns[i].addEventListener("click", function (e) {
        var rating = parseInt(this.getAttribute("data-rating"));
        onRate(rating);
      });
    }

    // Nav buttons
    $("btn-prev").addEventListener("click", function () { onNavigate(-1); });
    $("btn-next").addEventListener("click", function () { onNavigate(1); });

    // Tabs
    $("tab-study").addEventListener("click", function () { onTabSwitch("study"); });
    $("tab-stats").addEventListener("click", function () { onTabSwitch("stats"); });
    $("tab-settings").addEventListener("click", function () { onTabSwitch("settings"); });

    // Settings: voice select
    $("voice-select").addEventListener("change", function () {
      state.settings.voiceName = this.value;
      selectedVoice = pickVoiceByName(this.value) || getFirstFrenchVoice();
      saveSettings();
    });

    // Settings: refresh voices button
    $("btn-voice-refresh").addEventListener("click", function () {
      loadAllVoices();
      populateVoiceSelect();
    });

    // Settings: preview button
    $("btn-voice-preview").addEventListener("click", function () {
      speakWord("Bonjour, comment allez-vous ?");
    });

    // Settings: speech speed
    $("speed-range").addEventListener("input", function () {
      var val = parseFloat(this.value);
      state.settings.speechRate = val;
      $("speed-value").textContent = val.toFixed(2);
      saveSettings();
    });

    // Settings: auto-speak toggle
    $("auto-speak-toggle").addEventListener("change", function () {
      state.settings.autoSpeak = this.checked;
      saveSettings();
    });

    // Settings: new cards per session
    $("new-cards-range").addEventListener("input", function () {
      var val = parseInt(this.value);
      state.settings.newCardsPerDay = val;
      $("new-cards-value").textContent = val;
      saveSettings();
    });

    // Theme toggle
    $("theme-toggle").addEventListener("click", onThemeToggle);

    // New session button
    $("btn-new-session").addEventListener("click", function () {
      buildSession();
      renderCard();
      renderProgressBar();
      updateDueBadge();
    });

    // Force session (when no cards due)
    $("btn-force-session").addEventListener("click", function () {
      // Add new cards even if none are due
      var newIds = getNewCards(state.settings.newCardsPerDay);
      var cards = [];
      for (var k = 0; k < newIds.length; k++) {
        var word = WORDS.find(function (w) { return w.id === newIds[k]; });
        if (word) cards.push(word);
      }
      state.currentCards = cards;
      state.currentIndex = 0;
      state.flipped = false;
      state.sessionReviewed = 0;
      state.sessionTotal = cards.length;
      renderCard();
      renderProgressBar();
    });

    initKeyboardShortcuts();
  }

  // --- Init ---
  function init() {
    state.progress = loadProgress();
    state.settings = loadSettings();
    applyTheme();
    initTTS();
    buildSession();
    renderCard();
    renderProgressBar();
    updateDueBadge();
    initEventListeners();
  }

  // Start the app
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
