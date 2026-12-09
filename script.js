(() => {
  const MAX_TOTAL_SECONDS = 99 * 3600 + 59 * 60 + 59; // 99:59:59
  const RING_RADIUS = 116;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  // DOM Elements
  const alarmOverlay = document.getElementById("alarmOverlay");
  const statusBadge = document.getElementById("statusBadge");
  const endTimeHint = document.getElementById("endTimeHint");
  const ringProgress = document.getElementById("ringProgress");
  const timeDisplay = document.getElementById("timeDisplay");
  const subDisplay = document.getElementById("subDisplay");
  const alarmBanner = document.getElementById("alarmBanner");
  const dismissAlarmBtn = document.getElementById("dismissAlarmBtn");

  const startPauseBtn = document.getElementById("startPauseBtn");
  const resetBtn = document.getElementById("resetBtn");

  const adjustSection = document.getElementById("adjustSection");
  const hoursInput = document.getElementById("hoursInput");
  const minutesInput = document.getElementById("minutesInput");
  const secondsInput = document.getElementById("secondsInput");
  const stepButtons = Array.from(document.querySelectorAll(".step-btn"));
  const presetButtons = Array.from(document.querySelectorAll("[data-preset]"));
  const quickAddButtons = Array.from(document.querySelectorAll("[data-add]"));

  const soundStyleSelect = document.getElementById("soundStyleSelect");
  const volumeRange = document.getElementById("volumeRange");
  const volumeValue = document.getElementById("volumeValue");
  const soundEnabledCheck = document.getElementById("soundEnabledCheck");
  const flashEnabledCheck = document.getElementById("flashEnabledCheck");
  const testAlertBtn = document.getElementById("testAlertBtn");
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const themeIcon = document.getElementById("themeIcon");

  // Timer State
  let configuredSeconds = 300; // Default 00:05:00
  let totalRunMs = configuredSeconds * 1000;
  let remainingMs = configuredSeconds * 1000;
  let status = "idle"; // 'idle' | 'running' | 'paused' | 'finished'
  let endTimestamp = 0;
  let tickTimerId = null;

  // Alarm & Audio State
  let audioCtx = null;
  let alarmIntervalId = null;
  let titleFlashId = null;
  let testTimeoutId = null;
  let isTestingAlert = false;
  const defaultTitle = "倒數計時器 | Countdown Timer";

  // Initialize SVG progress ring
  ringProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
  ringProgress.style.strokeDashoffset = "0";

  // Theme initialization
  function initTheme() {
    const saved = localStorage.getItem("countdown_theme");
    if (saved === "light") {
      document.body.classList.add("light-theme");
      themeIcon.textContent = "🌙";
    } else {
      themeIcon.textContent = "☀️";
    }
  }

  themeToggleBtn.addEventListener("click", () => {
    const isLight = document.body.classList.toggle("light-theme");
    themeIcon.textContent = isLight ? "🌙" : "☀️";
    localStorage.setItem("countdown_theme", isLight ? "light" : "dark");
  });

  // Audio helpers
  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(ctx, freq, startOffset, duration, type, peakGain) {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain), now + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playAlarmSoundOnce() {
    if (!soundEnabledCheck.checked) return;
    const volume = Number(volumeRange.value) / 100;
    if (volume <= 0) return;

    const ctx = ensureAudioContext();
    if (!ctx) return;

    const peak = 0.45 * volume;
    const style = soundStyleSelect.value;

    if (style === "beep") {
      // Classic digital triple-beep
      playTone(ctx, 880, 0, 0.14, "square", peak * 0.55);
      playTone(ctx, 880, 0.2, 0.14, "square", peak * 0.55);
      playTone(ctx, 1174.66, 0.4, 0.26, "square", peak * 0.6);
    } else if (style === "chime") {
      // Crisp melodic bell chime
      playTone(ctx, 1046.5, 0, 0.35, "triangle", peak);
      playTone(ctx, 1318.51, 0.16, 0.35, "triangle", peak);
      playTone(ctx, 1567.98, 0.32, 0.55, "sine", peak * 1.1);
    } else {
      // Urgent alternating pulse
      playTone(ctx, 784, 0, 0.12, "sawtooth", peak * 0.48);
      playTone(ctx, 1046.5, 0.14, 0.12, "sawtooth", peak * 0.52);
      playTone(ctx, 784, 0.28, 0.12, "sawtooth", peak * 0.48);
      playTone(ctx, 1046.5, 0.42, 0.22, "sawtooth", peak * 0.55);
    }
  }

  // Visual & Audio Alarm Control
  function startVisualFlash() {
    document.body.classList.add("alarm-active");
    if (flashEnabledCheck.checked) {
      document.body.classList.add("alarm-flashing");
      alarmOverlay.classList.add("active");
    }
  }

  function stopVisualFlash() {
    document.body.classList.remove("alarm-active", "alarm-flashing");
    alarmOverlay.classList.remove("active");
  }

  function startTitleFlash() {
    stopTitleFlash();
    let toggle = false;
    document.title = "⏰ 時間到！";
    titleFlashId = window.setInterval(() => {
      toggle = !toggle;
      document.title = toggle ? "⏰ 時間到！" : "🔔 倒數計時結束";
    }, 700);
  }

  function stopTitleFlash() {
    if (titleFlashId !== null) {
      clearInterval(titleFlashId);
      titleFlashId = null;
    }
  }

  function startAlarm() {
    stopTestAlert();
    startVisualFlash();
    alarmBanner.classList.remove("hidden");
    startTitleFlash();

    playAlarmSoundOnce();
    if (alarmIntervalId !== null) clearInterval(alarmIntervalId);
    alarmIntervalId = window.setInterval(playAlarmSoundOnce, 1350);
  }

  function stopAlarm() {
    if (alarmIntervalId !== null) {
      clearInterval(alarmIntervalId);
      alarmIntervalId = null;
    }
    stopVisualFlash();
    stopTitleFlash();
    alarmBanner.classList.add("hidden");
  }

  function stopTestAlert() {
    if (testTimeoutId !== null) {
      clearTimeout(testTimeoutId);
      testTimeoutId = null;
    }
    if (isTestingAlert) {
      isTestingAlert = false;
      testAlertBtn.textContent = "測試閃爍與音效";
      if (status !== "finished") {
        stopVisualFlash();
      }
    }
  }

  // Formatting Helpers
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function decomposeSeconds(totalSec) {
    const safe = clamp(Math.floor(totalSec), 0, MAX_TOTAL_SECONDS);
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const seconds = safe % 60;
    return { hours, minutes, seconds };
  }

  function formatDurationLabel(totalSec) {
    if (totalSec <= 0) return "未設定時間";
    const { hours, minutes, seconds } = decomposeSeconds(totalSec);
    const parts = [];
    if (hours > 0) parts.push(`${hours} 小時`);
    if (minutes > 0) parts.push(`${minutes} 分鐘`);
    if (seconds > 0) parts.push(`${seconds} 秒`);
    return `總計 ${parts.join(" ")}`;
  }

  function formatEndClock(timestamp) {
    const d = new Date(timestamp);
    return `預計於 ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} 結束`;
  }

  // Sync UI
  function syncInputsFromSeconds(totalSec) {
    const { hours, minutes, seconds } = decomposeSeconds(totalSec);
    hoursInput.value = String(hours);
    minutesInput.value = String(minutes);
    secondsInput.value = String(seconds);
  }

  function updateDisplay() {
    const displaySec = Math.ceil(remainingMs / 1000);
    const { hours, minutes, seconds } = decomposeSeconds(displaySec);
    const formatted = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
    timeDisplay.textContent = formatted;

    // Progress ring
    const ratio = totalRunMs > 0 ? clamp(remainingMs / totalRunMs, 0, 1) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    ringProgress.style.strokeDashoffset = offset.toFixed(2);

    // Status badge & hints
    statusBadge.className = "status-badge";
    if (status === "idle") {
      statusBadge.classList.add("status-idle");
      statusBadge.textContent = "待命中";
      endTimeHint.textContent = configuredSeconds > 0 ? "準備就緒，按開始計時" : "請先調整倒數時間";
      subDisplay.textContent = formatDurationLabel(configuredSeconds);
      startPauseBtn.textContent = "開始倒數";
      startPauseBtn.disabled = configuredSeconds <= 0;
      document.title = defaultTitle;
    } else if (status === "running") {
      statusBadge.classList.add("status-running");
      statusBadge.textContent = "倒數中";
      endTimeHint.textContent = formatEndClock(endTimestamp);
      subDisplay.textContent = formatDurationLabel(Math.round(totalRunMs / 1000));
      startPauseBtn.textContent = "暫停";
      startPauseBtn.disabled = false;
      document.title = `${formatted} - 倒數中`;
    } else if (status === "paused") {
      statusBadge.classList.add("status-paused");
      statusBadge.textContent = "已暫停";
      endTimeHint.textContent = "可繼續倒數或調整時間";
      subDisplay.textContent = `原設定 ${formatDurationLabel(configuredSeconds).replace("總計 ", "")}`;
      startPauseBtn.textContent = "繼續倒數";
      startPauseBtn.disabled = remainingMs <= 0;
      document.title = `⏸ ${formatted} - 已暫停`;
    } else if (status === "finished") {
      statusBadge.classList.add("status-finished");
      statusBadge.textContent = "時間到";
      endTimeHint.textContent = "點擊「停止提醒」或「重設」";
      subDisplay.textContent = "倒數計時已完成";
      startPauseBtn.textContent = "重新開始";
      startPauseBtn.disabled = configuredSeconds <= 0;
    }

    // Lock direct H/M/S inputs while actively running
    const lockManualInputs = status === "running";
    hoursInput.disabled = lockManualInputs;
    minutesInput.disabled = lockManualInputs;
    secondsInput.disabled = lockManualInputs;
    stepButtons.forEach((btn) => {
      btn.disabled = lockManualInputs;
    });
    presetButtons.forEach((btn) => {
      btn.disabled = lockManualInputs;
    });
    adjustSection.classList.toggle("locked", lockManualInputs);
  }

  // Timer Core
  function stopTicking() {
    if (tickTimerId !== null) {
      clearInterval(tickTimerId);
      tickTimerId = null;
    }
  }

  function tick() {
    if (status !== "running") return;
    const nextRemaining = Math.max(0, endTimestamp - Date.now());
    remainingMs = nextRemaining;

    if (remainingMs <= 0) {
      remainingMs = 0;
      status = "finished";
      stopTicking();
      updateDisplay();
      startAlarm();
      return;
    }

    updateDisplay();
  }

  function startTimer() {
    ensureAudioContext();
    stopAlarm();
    stopTestAlert();

    if (status === "finished" || remainingMs <= 0) {
      if (configuredSeconds <= 0) return;
      totalRunMs = configuredSeconds * 1000;
      remainingMs = totalRunMs;
    }

    if (remainingMs <= 0) return;

    status = "running";
    endTimestamp = Date.now() + remainingMs;
    stopTicking();
    tickTimerId = window.setInterval(tick, 100);
    updateDisplay();
  }

  function pauseTimer() {
    if (status !== "running") return;
    remainingMs = Math.max(0, endTimestamp - Date.now());
    status = "paused";
    stopTicking();
    updateDisplay();
  }

  function resetTimer() {
    stopTicking();
    stopAlarm();
    stopTestAlert();
    status = "idle";
    totalRunMs = configuredSeconds * 1000;
    remainingMs = totalRunMs;
    syncInputsFromSeconds(configuredSeconds);
    updateDisplay();
  }

  // Manual Adjustment Helpers
  function applyManualTotalSeconds(nextTotalSec, { isPreset = false } = {}) {
    if (status === "running") return;
    const clampedSec = clamp(Math.floor(nextTotalSec), 0, MAX_TOTAL_SECONDS);

    if (status === "finished") {
      stopAlarm();
      status = "idle";
    }

    if (status === "idle" || isPreset) {
      status = "idle";
      configuredSeconds = clampedSec;
      totalRunMs = clampedSec * 1000;
      remainingMs = totalRunMs;
    } else if (status === "paused") {
      remainingMs = clampedSec * 1000;
      if (remainingMs > totalRunMs) {
        totalRunMs = remainingMs;
      }
      if (clampedSec > 0 && configuredSeconds === 0) {
        configuredSeconds = clampedSec;
      }
    }

    syncInputsFromSeconds(clampedSec);
    updateDisplay();
  }

  function readInputsAsTotalSeconds() {
    const h = clamp(parseInt(hoursInput.value || "0", 10) || 0, 0, 99);
    const m = clamp(parseInt(minutesInput.value || "0", 10) || 0, 0, 59);
    const s = clamp(parseInt(secondsInput.value || "0", 10) || 0, 0, 59);
    return h * 3600 + m * 60 + s;
  }

  function handleInputCommit() {
    const total = readInputsAsTotalSeconds();
    applyManualTotalSeconds(total);
  }

  [hoursInput, minutesInput, secondsInput].forEach((input) => {
    input.addEventListener("input", () => {
      if (status === "running") return;
      // Allow typing smoothly without aggressive truncation while empty
      if (input.value === "") return;
      const max = input === hoursInput ? 99 : 59;
      const numeric = parseInt(input.value, 10);
      if (!Number.isNaN(numeric)) {
        if (numeric < 0) input.value = "0";
        if (numeric > max) input.value = String(max);
      }
      const total = readInputsAsTotalSeconds();
      if (status === "finished") {
        stopAlarm();
        status = "idle";
      }
      if (status === "idle") {
        configuredSeconds = total;
        totalRunMs = total * 1000;
        remainingMs = totalRunMs;
      } else if (status === "paused") {
        remainingMs = total * 1000;
        if (remainingMs > totalRunMs) totalRunMs = remainingMs;
      }
      updateDisplay();
    });

    input.addEventListener("blur", handleInputCommit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        handleInputCommit();
        input.blur();
      }
    });
  });

  // Stepper (+ / -) buttons
  stepButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (status === "running") return;
      ensureAudioContext();
      const unit = btn.dataset.unit;
      const delta = Number(btn.dataset.delta);
      const unitSeconds = unit === "hours" ? 3600 : unit === "minutes" ? 60 : 1;
      const currentSec = status === "paused" ? Math.ceil(remainingMs / 1000) : configuredSeconds;
      applyManualTotalSeconds(currentSec + delta * unitSeconds);
    });
  });

  // Preset buttons
  presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (status === "running") return;
      ensureAudioContext();
      const sec = Number(btn.dataset.preset);
      applyManualTotalSeconds(sec, { isPreset: true });
    });
  });

  // Quick add/subtract buttons (works both idle/paused AND while running!)
  quickAddButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudioContext();
      const deltaSec = Number(btn.dataset.add);

      if (status === "running") {
        const currentRemaining = Math.max(0, endTimestamp - Date.now());
        const nextMs = clamp(currentRemaining + deltaSec * 1000, 1000, MAX_TOTAL_SECONDS * 1000);
        endTimestamp = Date.now() + nextMs;
        remainingMs = nextMs;
        if (nextMs > totalRunMs) {
          totalRunMs = nextMs;
        }
        updateDisplay();
        return;
      }

      const baseSec = status === "paused" ? Math.ceil(remainingMs / 1000) : configuredSeconds;
      applyManualTotalSeconds(baseSec + deltaSec);
    });
  });

  // Primary Controls
  startPauseBtn.addEventListener("click", () => {
    if (status === "running") {
      pauseTimer();
    } else {
      startTimer();
    }
  });

  resetBtn.addEventListener("click", resetTimer);

  dismissAlarmBtn.addEventListener("click", () => {
    stopAlarm();
    if (status === "finished") {
      resetTimer();
    }
  });

  // Settings & Alert Testing
  volumeRange.addEventListener("input", () => {
    volumeValue.textContent = `${volumeRange.value}%`;
  });

  flashEnabledCheck.addEventListener("change", () => {
    if (status === "finished" || isTestingAlert) {
      if (flashEnabledCheck.checked) {
        document.body.classList.add("alarm-flashing");
        alarmOverlay.classList.add("active");
      } else {
        document.body.classList.remove("alarm-flashing");
        alarmOverlay.classList.remove("active");
      }
    }
  });

  testAlertBtn.addEventListener("click", () => {
    ensureAudioContext();
    if (status === "finished") return;

    if (isTestingAlert) {
      stopTestAlert();
      return;
    }

    isTestingAlert = true;
    testAlertBtn.textContent = "停止測試";
    startVisualFlash();
    playAlarmSoundOnce();

    testTimeoutId = window.setTimeout(() => {
      stopTestAlert();
    }, 2200);
  });

  // Keep accurate sync when tab regains visibility
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && status === "running") {
      tick();
    }
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      if (e.key === "Escape") {
        document.activeElement.blur();
      }
      return;
    }

    if (e.code === "Space") {
      e.preventDefault();
      if (status === "running") {
        pauseTimer();
      } else {
        startTimer();
      }
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      resetTimer();
    } else if (e.key === "Escape") {
      if (status === "finished") {
        stopAlarm();
        resetTimer();
      } else if (isTestingAlert) {
        stopTestAlert();
      }
    }
  });

  // Init
  initTheme();
  syncInputsFromSeconds(configuredSeconds);
  updateDisplay();
})();
