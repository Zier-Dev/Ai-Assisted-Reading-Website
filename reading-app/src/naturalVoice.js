const cache = new Map(); // text -> audio URL
const MAX_CACHE_SIZE = 300;
const pending = new Map();

let worker = null;
let ready = false;
let readyPromise = null;
let nextId = 1;
const waiting = new Map(); // message id -> { resolve, reject }

export const isNaturalVoiceReady = () => ready;

// ---------- Talking to the background worker ----------

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./voiceWorker.js", import.meta.url), {
      type: "module",
    });

    worker.onmessage = (event) => {
      const { type, id, blob, message } = event.data;
      const entry = waiting.get(id);
      if (!entry) return;

      waiting.delete(id);

      if (type === "error") entry.reject(new Error(message));
      else entry.resolve(blob ?? true);
    };

    worker.onerror = () => {
      for (const entry of waiting.values()) {
        entry.reject(new Error("The voice worker stopped."));
      }
      waiting.clear();
      worker = null;
      readyPromise = null;
      ready = false;
    };
  }

  return worker;
}

function callWorker(message) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ ...message, id });
  });
}

export function loadNaturalVoice() {
  if (!readyPromise) {
    readyPromise = callWorker({ type: "load" })
      .then(() => {
        ready = true;
      })
      .catch((error) => {
        readyPromise = null;
        ready = false;
        throw error;
      });
  }
  return readyPromise;
}

// ---------- Job queue (one at a time, student requests first) ----------
// priority 0 = the student asked for it, priority 1 = background preloading

const jobQueue = [];
let busy = false;

const sortQueue = () => jobQueue.sort((a, b) => a.priority - b.priority);

function processQueue() {
  if (busy || jobQueue.length === 0) return;

  const job = jobQueue.shift();
  busy = true;

  job
    .run()
    .then(job.resolve, job.reject)
    .finally(() => {
      busy = false;
      processQueue();
    });
}

function enqueue(run, priority, key) {
  return new Promise((resolve, reject) => {
    jobQueue.push({ run, priority, key, resolve, reject });
    sortQueue();
    processQueue();
  });
}

// A student asked for something that is waiting in the background queue
function bump(key) {
  const job = jobQueue.find((item) => item.key === key);
  if (job && job.priority > 0) {
    job.priority = 0;
    sortQueue();
  }
}

// Drop waiting background jobs (a job already running will finish)
export function cancelBackgroundSpeech() {
  for (let i = jobQueue.length - 1; i >= 0; i--) {
    if (jobQueue[i].priority > 0) {
      const [job] = jobQueue.splice(i, 1);
      const error = new Error("Cancelled");
      error.cancelled = true;
      job.reject(error);
    }
  }
}

// ---------- Cache ----------

function saveCache(key, url) {
  if (cache.has(key)) {
    URL.revokeObjectURL(cache.get(key));
    cache.delete(key);
  }

  cache.set(key, url);

  if (cache.size > MAX_CACHE_SIZE) {
    const oldestKey = cache.keys().next().value;
    URL.revokeObjectURL(cache.get(oldestKey));
    cache.delete(oldestKey);
  }
}

export function clearNaturalSpeechCache() {
  for (const url of cache.values()) URL.revokeObjectURL(url);
  cache.clear();
}

export function getCachedNaturalSpeechUrl(text) {
  return cache.get(text.trim()) || null;
}

// ---------- Public functions ----------
// "speed" is accepted so existing calls still work, but it is ignored here:
// the page changes audio.playbackRate instead.

export async function getNaturalSpeechUrl(text, speed = 1, priority = 0) {
  const key = text.trim();

  if (!key) throw new Error("Speech text cannot be empty.");

  if (cache.has(key)) return cache.get(key);

  if (pending.has(key)) {
    if (priority === 0) bump(key);
    return pending.get(key);
  }

  const generation = enqueue(
    async () => {
      if (cache.has(key)) return cache.get(key);

      await loadNaturalVoice();

      const blob = await callWorker({ type: "generate", text: key });

      const url = URL.createObjectURL(blob);
      saveCache(key, url);
      return url;
    },
    priority,
    key
  );

  pending.set(key, generation);

  try {
    return await generation;
  } finally {
    pending.delete(key);
  }
}

// Generate in the background (low priority)
export function preloadNaturalSpeech(text, speed = 1) {
  return getNaturalSpeechUrl(text, speed, 1).catch((error) => {
    if (!error.cancelled) console.warn("Speech preload failed:", error);
    return null;
  });
}

// Generate every word of a passage in the background
export function preloadPassageWords(paragraph, speed = 1) {
  const seen = new Set();

  for (const raw of paragraph.split(/\s+/)) {
    const word = raw.replace(/[^\w'-]/g, "").toLowerCase();

    if (!word || seen.has(word)) continue;

    seen.add(word);
    preloadNaturalSpeech(word, speed);
  }
}