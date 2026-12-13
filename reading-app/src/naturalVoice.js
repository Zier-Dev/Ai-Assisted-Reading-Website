const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const VOICE = "af_heart"; // try others from the demo, e.g. am_michael

let ttsPromise = null;
let ready = false;
const cache = new Map(); // "speed|text" -> audio URL

// Generating one clip at a time avoids errors from overlapping requests
let queue = Promise.resolve();
const runOneAtATime = (task) => {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
};

export const isNaturalVoiceReady = () => ready;

export function loadNaturalVoice() {
  if (!ttsPromise) {
    ttsPromise = import("kokoro-js")
      .then(({ KokoroTTS }) =>
        KokoroTTS.from_pretrained(MODEL_ID, { dtype: "q8", device: "wasm" })
      )
      .then((tts) => {
        ready = true;
        return tts;
      })
      .catch((error) => {
        ttsPromise = null; // allow a retry next time
        throw error;
      });
  }
  return ttsPromise;
}

export async function getNaturalSpeechUrl(text, speed = 1) {
  const key = `${speed}|${text}`;
  if (cache.has(key)) return cache.get(key);

  const tts = await loadNaturalVoice();

  const url = await runOneAtATime(async () => {
    const audio = await tts.generate(text, { voice: VOICE, speed });
    return URL.createObjectURL(audio.toBlob());
  });

  cache.set(key, url);
  return url;
}