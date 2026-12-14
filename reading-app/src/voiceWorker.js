import { TtsSession } from "@realtimex/piper-tts-web";

const VOICE_ID = "en_US-hfc_female-medium";

let sessionPromise = null;

function loadSession() {
  if (!sessionPromise) {
    sessionPromise = TtsSession.create({ voiceId: VOICE_ID }).catch(
      (error) => {
        sessionPromise = null; // allow a retry
        throw error;
      }
    );
  }
  return sessionPromise;
}

self.onmessage = async (event) => {
  const { type, id, text } = event.data;

  try {
    if (type === "load") {
      await loadSession();
      self.postMessage({ type: "ready", id });
      return;
    }

    if (type === "generate") {
      const session = await loadSession();
      const blob = await session.predict(text);
      self.postMessage({ type: "audio", id, blob });
    }
  } catch (error) {
    self.postMessage({
      type: "error",
      id,
      message: error?.message || String(error),
    });
  }
};