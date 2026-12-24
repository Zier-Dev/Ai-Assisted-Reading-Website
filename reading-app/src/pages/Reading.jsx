import { useState, useEffect, useRef } from "react";

import {
  loadNaturalVoice,
  isNaturalVoiceReady,
  getNaturalSpeechUrl,
  preloadNaturalSpeech,
  preloadPassageWords,
  cancelBackgroundSpeech,
} from "../naturalVoice";

import "../style/Reading.css";
import "../style/ReadingQuiz.css";
import Header from "../components/Header";


import {
  Settings,
  SignalLow,
  SignalMedium,
  SignalHigh,
  ArrowRight,
  Turtle,
  Snail,
  Rabbit,
  Play,
  Ban,
  X,
} from "lucide-react";

// Set to true to show the stressed syllable in CAPITALS (like GAR-den)
const SHOW_STRESS = false;

// Sounds written the way a Filipino reader reads the letters.
// Change any sound in this table.
const SOUND = {
  // vowels
  AA: "o", AE: "a", AH: "ah", AO: "o", AW: "aw", AY: "ay",
  EH: "e", ER: "er", EY: "ey", IH: "i", IY: "ee", OW: "oh",
  OY: "oy", UH: "u", UW: "oo",
  // consonants
  B: "b", CH: "ch", D: "d", DH: "d", F: "f", G: "g", HH: "h",
  JH: "j", K: "k", L: "l", M: "m", N: "n", NG: "ng", P: "p",
  R: "r", S: "s", SH: "sh", T: "t", TH: "th", V: "v", W: "w",
  Y: "y", Z: "z", ZH: "zh",
};

const VOICELESS = ["P", "T", "K", "F", "TH"];
const SIBILANT = ["S", "Z", "SH", "ZH", "CH", "JH"];

const baseOf = (phone) => (phone ? phone.replace(/\d/, "") : "");
const isVowelPhone = (phone) => /\d$/.test(phone || "");

function arpabetToRespelling(arpabet, word = "") {
  let phones = arpabet.toUpperCase().split(" ");

  // Words ending in "day" (Friday, Monday...): say "dey", not "dee"
  if (/day$/i.test(word) && phones.length >= 2) {
    const last = phones[phones.length - 1];
    const before = phones[phones.length - 2];

    if (before === "D" && /^(IY|EY)\d$/.test(last)) {
      phones = [...phones.slice(0, -1), "EY0"];
    }
  }

  const units = []; // each: { text, vowel, stressed }

  // Step 1: turn each sound into simple letters
  for (let i = 0; i < phones.length; i++) {
    const phone = phones[i];
    const base = baseOf(phone);
    const next = baseOf(phones[i + 1]);
    const isLast = i === phones.length - 1;

    // "-tion" / "-sion" endings: transmission -> syen
    if (base === "SH" && phones[i + 1] === "AH0" && phones[i + 2] === "N") {
      units.push({ text: "syen", vowel: true, stressed: false });
      i += 2;
      continue;
    }

    // "-neous", "-ious" sound: simultaneously -> nyus
    if (phone === "IY0" && phones[i + 1] === "AH0") {
      const endsWord = i + 1 === phones.length - 1;
      units.push({ text: endsWord ? "ya" : "yu", vowel: true, stressed: false });
      i += 1;
      continue;
    }

    let text;

    if (base === "AH") {
      // weak "uh": a at the start or end (about, sofa), e in the middle (fosel)
      text = phone.endsWith("0") ? (i === 0 || isLast ? "a" : "e") : "ah";
    } else if (base === "AA") {
      text = next === "R" ? "a" : isLast ? "ah" : "o"; // car, spa, hot
    } else if (base === "Z") {
      // z at the start or before a vowel, otherwise s (strategies -> stratejees)
      text = i === 0 || isVowelPhone(phones[i + 1]) ? "z" : "s";
    } else {
      text = SOUND[base] || "";
    }

    units.push({
      text,
      vowel: isVowelPhone(phone),
      stressed: phone.endsWith("1"),
    });
  }

  // Step 2: cut into syllables
  const vowelAt = [];
  units.forEach((unit, i) => {
    if (unit.vowel) vowelAt.push(i);
  });

  if (vowelAt.length === 0) return units.map((u) => u.text).join("");

  const cuts = [0];
  for (let n = 0; n < vowelAt.length - 1; n++) {
    const v = vowelAt[n];
    const gap = vowelAt[n + 1] - v - 1; // sounds between the two vowels
    const rFollows = units[v + 1]?.text === "r";

    // consonant + r/l starts the next syllable: ca-li-BRATE
    const startsWithLiquid =
      gap === 2 &&
      ["r", "l"].includes(units[v + 2]?.text) &&
      !["r", "l", "m", "n", "ng"].includes(units[v + 1]?.text);

    cuts.push((gap <= 1 && !rFollows) || startsWithLiquid ? v + 1 : v + 2);
  }
  cuts.push(units.length);

  // Step 3: join the syllables with dashes
  const syllables = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const part = units.slice(cuts[i], cuts[i + 1]);
    let text = part.map((u) => u.text).join("");

    if (SHOW_STRESS && vowelAt.length > 1 && part.some((u) => u.stressed)) {
      text = text.toUpperCase();
    }

    syllables.push(text);
  }

  return syllables.join("-");
}

// Find a word in the dictionary. If it isn't there, try it without its
// ending (-s, -es, -ed, -ing, -ly) so "calibrates" finds "calibrate".
function findPronunciation(word, dictionary) {
  const key = word.toLowerCase().replace(/'s$/, "");

  if (!key) return null;

  if (dictionary[key]) {
    return { arpabet: dictionary[key], base: key, type: "" };
  }

  const candidates = [];
  const add = (base, type) => {
    if (base.length > 1) candidates.push({ base, type });
  };

  if (key.endsWith("ies")) add(key.slice(0, -3) + "y", "s");
  if (key.endsWith("es")) add(key.slice(0, -2), "s");
  if (key.endsWith("s")) add(key.slice(0, -1), "s");

  if (key.endsWith("ied")) add(key.slice(0, -3) + "y", "ed");
  if (key.endsWith("ed")) {
    add(key.slice(0, -2), "ed");
    add(key.slice(0, -1), "ed");
    if (key[key.length - 3] === key[key.length - 4]) {
      add(key.slice(0, -3), "ed");
    }
  }

  if (key.endsWith("ing")) {
    add(key.slice(0, -3), "ing");
    add(key.slice(0, -3) + "e", "ing");
    if (key[key.length - 4] === key[key.length - 5]) {
      add(key.slice(0, -4), "ing");
    }
  }

  if (key.endsWith("ily")) add(key.slice(0, -3) + "y", "ly");
  if (key.endsWith("ly")) add(key.slice(0, -2), "ly");

  for (const { base, type } of candidates) {
    if (dictionary[base]) {
      return { arpabet: dictionary[base], base, type };
    }
  }

  return null;
}

// Returns the simple respelling of a word, or "" if it can't be found
function getRespelling(word, dictionary) {
  if (!dictionary) return "";

  // Hyphenated words: respell each part
  if (word.includes("-")) {
    const parts = word
      .split("-")
      .filter(Boolean)
      .map((part) => getRespelling(part, dictionary));

    return parts.length > 0 && parts.every(Boolean) ? parts.join("-") : "";
  }

  const found = findPronunciation(word, dictionary);

  if (!found) return "";

  const spelled = arpabetToRespelling(found.arpabet, found.base);
  const lastSound = baseOf(found.arpabet.split(" ").pop());

  if (found.type === "s") {
    return spelled + (SIBILANT.includes(lastSound) ? "-es" : "s");
  }

  if (found.type === "ed") {
    if (lastSound === "T" || lastSound === "D") return spelled + "-ed";
    return spelled + (VOICELESS.includes(lastSound) ? "t" : "d");
  }

  if (found.type === "ing") return spelled + "-ing";
  if (found.type === "ly") return spelled + "-lee";

  return spelled;
}

// Guess which word is being spoken from how far into the sentence the audio is.
// Longer words and words followed by a comma get more time.
function makeWordTimer(sentenceWords) {
  const weights = sentenceWords.map(
    (w) => w.replace(/[^\w']/g, "").length + 2 + (/[,;:]$/.test(w) ? 3 : 0)
  );
  const total = weights.reduce((sum, n) => sum + n, 0);

  return (fraction) => {
    let target = fraction * total;
    for (let i = 0; i < weights.length; i++) {
      target -= weights[i];
      if (target < 0) return i;
    }
    return weights.length - 1;
  };
}

function Reading({ user, token, onLogout }) {
  const API_URL = (
    import.meta.env.VITE_API_URL || "http://localhost:5000"
  ).replace(/\/$/, "");

  // Attach the signed login token to protected API requests.
  const apiFetch = (url, options = {}) => {
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    };
    return fetch(url, { ...options, headers });
  };

  // "9-Magsaysay" -> { grade: 9, name: "Magsaysay" }
const parseSection = (section) => {
  const text = String(section || "").trim();
  const match = text.match(/^(\d+)\s*[-–—]\s*(.+)$/);

  if (!match) return { grade: null, name: text };

  return { grade: Number(match[1]), name: match[2].trim() };
};

  const [difficulty, setDifficulty] = useState("Easy");
  const [started, setStarted] = useState(false);
  const [speed, setSpeed] = useState(0.9);
  const [speaking, setSpeaking] = useState(false);
  const [activeWord, setActiveWord] = useState(null);
  const [paragraph, setParagraph] = useState("");
  const [passageId, setPassageId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [wordInfo, setWordInfo] = useState(null);

  // Assessment mode and activity selection
  const [showActivityModal, setShowActivityModal] = useState(user?.role === "Student");
  const [activityError, setActivityError] = useState("");
  const [assessmentMode, setAssessmentMode] = useState(false);
  const [assignedAssessment, setAssignedAssessment] = useState(null);
  const [finishingAssessment, setFinishingAssessment] = useState(false);

  // Reading quiz states
  const [quizMode, setQuizMode] = useState(false);
  const [quizId, setQuizId] = useState(null);
  const [quizPassageId, setQuizPassageId] = useState(null);
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [quizAnswers, setQuizAnswers] = useState([]);
  const [quizResult, setQuizResult] = useState(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizError, setQuizError] = useState("");

  // Teacher assignment modal states
  const [showTeacherModal, setShowTeacherModal] = useState(false);
  const [teachers, setTeachers] = useState([]);
  const [selectedTeacher, setSelectedTeacher] = useState("");
  const [savingTeacher, setSavingTeacher] = useState(false);
  const [teacherError, setTeacherError] = useState("");

  const words = paragraph.split(/\s+/).filter(Boolean);

  const userId = user?.user_id ?? user?.id;

    const [hasAssessment, setHasAssessment] = useState(false);

  // Check for an assigned assessment while the activity popup is open
  useEffect(() => {
    if (!showActivityModal || !userId || user?.role !== "Student") return;

    let cancelled = false;

    async function checkAssessment() {
      try {
        const response = await apiFetch(
          `${API_URL}/api/students/${userId}/assessment`
        );
        if (!response.ok) return;

        const data = await response.json();
        if (!cancelled) setHasAssessment(Boolean(data.assessment));
      } catch (err) {
        console.error("Assessment check error:", err);
      }
    }

    checkAssessment();
    const timer = setInterval(checkAssessment, 30000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [API_URL, userId, user?.role, showActivityModal]);

  // Check if the student already has an assigned teacher
  useEffect(() => {
    if (!userId || user?.role !== "Student") return;

    let cancelled = false;

    async function checkTeacher() {
      try {
        const response = await apiFetch(
          `${API_URL}/api/students/${userId}/teacher`
        );

        if (!response.ok) {
          throw new Error("Failed to check your teacher assignment.");
        }

        const data = await response.json();

        if (cancelled) return;

        

        // No assigned teacher: load teachers and open the modal.
        if (!data.teacher_id) {
          setShowActivityModal(false); 

          const teacherResponse = await apiFetch(`${API_URL}/api/teachers`);

          if (!teacherResponse.ok) {
            throw new Error("Failed to load the list of teachers.");
          }

          const teacherData = await teacherResponse.json();

          console.log("Backend teacher data:", teacherData);

          if (cancelled) return;

          const teacherList = Array.isArray(teacherData)
            ? teacherData
            : teacherData.teachers || teacherData.rows || [];

          console.log("Parsed teacher list:", teacherList);

          setTeachers(teacherList);
          setShowTeacherModal(true);

          if (teacherList.length === 0) {
            setTeacherError(
              "No teachers are available yet. Please contact your administrator."
            );
          }
        }
      } catch (err) {
        if (cancelled) return;

        console.error("Teacher assignment error:", err);

        setTeacherError(
          err.message || "Unable to check your teacher assignment."
        );

        setShowTeacherModal(true);
      }
    }

    checkTeacher();

    return () => {
      cancelled = true;
    };
  }, [API_URL, userId, user?.role]);

  useEffect(() => {
  loadNaturalVoice().catch(() => {});
}, []);

  // Stop speech when leaving the page
  useEffect(() => {
  return () => {
    speakToken.current += 1;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
  };
}, []);

  const dictRef = useRef(null);
  const helpCache = useRef(new Map());

  useEffect(() => {
  import("cmu-pronouncing-dictionary").then((m) => {
    dictRef.current = m.dictionary;
  });
}, []);

useEffect(() => {
  if (!started || !paragraph) return;

  splitSentences(paragraph).forEach((sentence) =>
    preloadNaturalSpeech(sentence, 1)
  );
  preloadPassageWords(paragraph, 1);

  return () => cancelBackgroundSpeech();
}, [started, paragraph]);


const audioRef = useRef(null);
const speakToken = useRef(0);
const lastHighlight = useRef(-1);

// Highlight a word while the passage is being read (skips repeated updates)
const highlightWord = (index) => {
  if (index === lastHighlight.current) return;
  lastHighlight.current = index;
  setActiveWord(index);
};

const stopSpeech = () => {
  speakToken.current += 1;
  lastHighlight.current = -1;
  window.speechSynthesis.cancel();

  if (audioRef.current) {
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    audioRef.current = null;
  }

  setSpeaking(false);
  setActiveWord(null);
};

const changeSpeed = (newSpeed) => {
  stopSpeech();
  setSpeed(newSpeed);
};


const splitSentences = (text) =>
  (text.match(/[^.!?]+[.!?]*\s*/g) || [text])
    .map((sentence) => sentence.trim())
    .filter(Boolean);

// Preload the first sentence whenever a new passage is loaded.
useEffect(() => {
  if (!paragraph) return;

  let cancelled = false;

  const sentences = splitSentences(paragraph);

  if (!sentences.length) return;

  loadNaturalVoice()
    .then(() => {
      if (!cancelled) {
        preloadNaturalSpeech(sentences[0], speed);
      }
    })
    .catch((err) => {
      console.error("Voice initialization error:", err);
    });

  return () => {
    cancelled = true;
  };
}, [paragraph, speed]);


// Play NaturalVoice audio

const playUrl = (url, onProgress) =>
  new Promise((resolve) => {
    const audio = new Audio(url);
    audio.playbackRate = speed;
    audioRef.current = audio;

    let finished = false;
    let frame = null;

    // Report how far into the audio we are (0 to 1) on every screen frame
    const tick = () => {
      if (finished) return;

      if (onProgress && Number.isFinite(audio.duration) && audio.duration > 0) {
        onProgress(Math.min(audio.currentTime / audio.duration, 1));
      }

      frame = requestAnimationFrame(tick);
    };

    const finish = () => {
      if (finished) return;
      finished = true;

      cancelAnimationFrame(frame);

      audio.onended = null;
      audio.onerror = null;
      audio.onpause = null;

      if (audioRef.current === audio) {
        audioRef.current = null;
      }

      resolve();
    };

    audio.onended = finish;
    audio.onerror = finish;
    audio.onpause = finish;

    audio
      .play()
      .then(() => {
        frame = requestAnimationFrame(tick);
      })
      .catch(finish);
  });


const browserSpeak = (text, onDone, onBoundary) => {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = speed;
  utterance.onend = () => onDone?.();
  utterance.onerror = () => onDone?.();
  utterance.onboundary = (event) => {
    if (event.name === "word" || event.name === undefined) {
      onBoundary?.(event.charIndex);
    }
  };
  window.speechSynthesis.speak(utterance);
};

const speakWord = async (text, onDone) => {
  const token = speakToken.current;

  // Piper still downloading: speak right away with the browser voice
  if (!isNaturalVoiceReady()) {
    browserSpeak(text, onDone);
    return;
  }

  try {
    const url = await getNaturalSpeechUrl(text, speed);
    if (token !== speakToken.current) return;

    await playUrl(url);
    if (token === speakToken.current) onDone?.();
  } catch (err) {
    console.error("NaturalVoice playback error:", err);
    if (token === speakToken.current) browserSpeak(text, onDone);
  }
};

const speakAll = async () => {
  if (!paragraph) return;

  stopSpeech();

  const token = speakToken.current;
  const sentences = splitSentences(paragraph);

  // Words of each sentence, and where each sentence starts in the passage
  const sentenceWords = sentences.map((s) => s.split(/\s+/).filter(Boolean));
  const offsets = [];
  let running = 0;
  sentenceWords.forEach((list) => {
    offsets.push(running);
    running += list.length;
  });
  const timers = sentenceWords.map(makeWordTimer);
  const lastWord = words.length - 1;

  const finishSpeaking = () => {
    if (token !== speakToken.current) return;
    setSpeaking(false);
    setActiveWord(null);
    lastHighlight.current = -1;
  };

  // Backup voice: real word positions if the browser sends them,
  // otherwise a time-based estimate
  const useBrowserVoice = () => {
    const starts = [];
    paragraph.replace(/\S+/g, (match, offset) => {
      starts.push(offset);
      return match;
    });

    const wholeTimer = makeWordTimer(words);
    const totalWeight = words.reduce(
      (sum, w) =>
        sum + w.replace(/[^\w']/g, "").length + 2 + (/[,;:]$/.test(w) ? 3 : 0),
      0
    );
    const estimatedSeconds = (totalWeight * 0.06) / speed;

    let gotBoundary = false;
    let startedAt = 0;
    let interval = null;

    const stopTimer = () => {
      if (interval) clearInterval(interval);
      interval = null;
    };

    setSpeaking(true);

    const utterance = new SpeechSynthesisUtterance(paragraph);
    utterance.rate = speed;

    utterance.onstart = () => {
      startedAt = performance.now();

      interval = setInterval(() => {
        if (token !== speakToken.current) {
          stopTimer();
          return;
        }

        if (gotBoundary) return; // the browser gives real positions

        const fraction = Math.min(
          (performance.now() - startedAt) / 1000 / estimatedSeconds,
          0.99
        );

        highlightWord(Math.min(wholeTimer(fraction), lastWord));
      }, 100);
    };

    utterance.onboundary = (event) => {
      if (token !== speakToken.current) return;

      gotBoundary = true;

      let index = 0;
      for (let i = 0; i < starts.length; i++) {
        if (starts[i] <= event.charIndex) index = i;
        else break;
      }

      highlightWord(index);
    };

    const done = () => {
      stopTimer();
      finishSpeaking();
    };

    utterance.onend = done;
    utterance.onerror = done;

    window.speechSynthesis.speak(utterance);
  };

  console.log(
    "Listen is using:",
    isNaturalVoiceReady() ? "Piper voice" : "browser voice"
  );

  if (!isNaturalVoiceReady()) {
    useBrowserVoice();
    return;
  }

  let fellBack = false;

  try {
    setSpeaking(true);

    let next = getNaturalSpeechUrl(sentences[0], speed);

    for (let i = 0; i < sentences.length; i++) {
      const url = await next;
      if (token !== speakToken.current) return;

      if (i + 1 < sentences.length) {
        next = getNaturalSpeechUrl(sentences[i + 1], speed);
      }

      await playUrl(url, (fraction) => {
        if (token !== speakToken.current) return;
        highlightWord(Math.min(offsets[i] + timers[i](fraction), lastWord));
      });

      if (token !== speakToken.current) return;
    }
  } catch (err) {
    console.error("NaturalVoice reading error:", err);

    if (token === speakToken.current) {
      fellBack = true;
      useBrowserVoice();
    }
  } finally {
    if (!fellBack) finishSpeaking();
  }
};

// Ask the server for the Filipino word and the simple meaning
const loadWordHelp = async (word) => {
  if (!passageId) return;

  const key = `${passageId}|${word.toLowerCase()}`;

  const apply = (help) =>
    setWordInfo((current) =>
      current && current.word === word ? { ...current, help } : current
    );

  const cached = helpCache.current.get(key);

  if (cached) {
    apply(cached);
    return;
  }

  try {
    const response = await apiFetch(`${API_URL}/api/word-help`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word, passage_id: passageId }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not get the meaning.");
    }

    const help = { filipino: data.filipino, meaning: data.meaning };

    helpCache.current.set(key, help);
    apply(help);
  } catch (err) {
    console.error("Word help error:", err);
    apply("error");
  }
};

  

const handleWordClick = (word, index) => {
  const clean = word.replace(/[^\w'-]/g, "");

  if (!clean) return;

  stopSpeech();
  setActiveWord(index);

  const phonetic = getRespelling(clean, dictRef.current);

  setWordInfo({
    word: clean,
    phonetic,
    notFound: !phonetic,
    help: "loading",
  });

  loadWordHelp(clean);
  speakWord(clean, () => setActiveWord(null));
};



// Replay button inside the popup
const playWordAudio = () => {
  if (!wordInfo) return;
  stopSpeech();
  speakWord(wordInfo.word);
};

  // Mark the current passage as read in the database.
  async function markCurrentPassageAsRead() {
    if (!passageId) return true;

    if (!userId || user?.role !== "Student") {
      setError("Your student account ID is missing. Please log in again.");
      return false;
    }

    try {
      const response = await apiFetch(
        `${API_URL}/api/reading-passages/${passageId}/read`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            student_id: userId,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Failed to save this passage as read."
        );
      }

      // Clear the current passage ID after successfully saving.
      setPassageId(null);

      return true;
    } catch (err) {
      console.error("Mark passage as read error:", err);

      setError(err.message || "Failed to save reading progress.");

      return false;
    }
  }

  // Retrieve the next unread passage from the database.
  async function startReading() {
    setLoading(true);
    setError("");

    try {
      // Mark the currently displayed passage as read first.
      const markedAsRead = await markCurrentPassageAsRead();

      if (!markedAsRead) return;

      // Make sure the logged-in account is a student.
      if (!userId || user?.role !== "Student") {
        throw new Error(
          "Your student account ID is missing. Please log in again."
        );
      }

      // Request a passage from the backend.
      const response = await apiFetch(`${API_URL}/api/generate-reading`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          difficulty,
          student_id: userId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Failed to retrieve a reading passage."
        );
      }

      if (!data.paragraph || !data.paragraph.trim() || !data.passage_id) {
        throw new Error("The server returned an invalid reading passage.");
      }

      // Display the passage.
      setParagraph(data.paragraph.trim());

      // Remember its database ID.
      setPassageId(data.passage_id);

      setStarted(true);

      // Save the reading attempt history.
      try {
        const saveResponse = await apiFetch(
          `${API_URL}/api/reading-attempts`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              student_id: userId,
              difficulty,
            }),
          }
        );

        const saveData = await saveResponse.json();

        if (!saveResponse.ok) {
          throw new Error(
            saveData.message ||
              saveData.error ||
              "Failed to save reading attempt."
          );
        }

        console.log("Reading attempt saved:", saveData.attempt);
      } catch (saveError) {
        console.error("Saving attempt error:", saveError);

        setError(
          `Passage loaded, but the attempt was not saved: ${saveError.message}`
        );
      }
    } catch (err) {
      console.error("Reading passage error:", err);

      setError(err.message || "Cannot retrieve reading passage.");
    } finally {
      setLoading(false);
    }
  }

  // Cancel the current reading and go back to choosing a difficulty.
const handleCancelReading = () => {
  stopSpeech();
  setWordInfo(null);  
  setStarted(false);
  setParagraph("");
  setPassageId(null);
  setError("");
};

  // Finish reading and load the comprehension quiz.
  const handleFinishReading = async () => {
    if (!passageId || !userId) {
      setError(
        "The reading passage could not be identified. Please load it again."
      );
      return;
    }

    const currentPassageId = passageId;

    try {
      setQuizLoading(true);
      setQuizError("");
      setError("");

      stopSpeech();
      setWordInfo(null);  

      // IMPORTANT: GET the quiz using the passage ID.
      const response = await apiFetch(
        `${API_URL}/api/reading-passages/${currentPassageId}/quiz`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Unable to load the reading quiz."
        );
      }

      // Make sure the backend returned a valid quiz.
      if (!data.quiz_id) {
        throw new Error("The server did not return a quiz ID.");
      }

      if (!Array.isArray(data.questions) || data.questions.length !== 10) {
        throw new Error("The quiz must contain exactly 10 questions.");
      }

      // Mark the passage as read after successfully loading the quiz.
      const markedAsRead = await markCurrentPassageAsRead();

      if (!markedAsRead) return;

      // Save the quiz information.
      setQuizId(data.quiz_id);
      setQuizPassageId(currentPassageId);
      setQuizQuestions(data.questions);
      setQuizAnswers(Array(10).fill(null));
      setQuizResult(null);
      setQuizMode(true);
      setStarted(false);
    } catch (err) {
      console.error("Load reading quiz error:", err);

      setQuizError(err.message || "Unable to load the reading quiz.");
      setError(err.message || "Unable to load the reading quiz.");
    } finally {
      setQuizLoading(false);
    }
  };

  // Submit the 10 answers.
  // The backend checks the answer key and saves the score.
  const handleSubmitQuiz = async (event) => {
    event.preventDefault();

    if (quizAnswers.some((answer) => answer === null)) {
      setQuizError("Please answer all 10 questions before submitting.");
      return;
    }

    if (!quizId) {
      setQuizError("Quiz ID is missing. Please reload the quiz.");
      return;
    }

    try {
      setQuizSubmitting(true);
      setQuizError("");

      // IMPORTANT: Submit using the quiz ID, not the passage ID.
      const response = await apiFetch(
        `${API_URL}/api/reading-quizzes/${quizId}/attempts`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            student_id: userId,
            answers: quizAnswers,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.message || "Failed to submit your quiz."
        );
      }

      setQuizResult(data.attempt);
    } catch (err) {
      console.error("Submit quiz error:", err);

      setQuizError(err.message || "Failed to submit your quiz.");
    } finally {
      setQuizSubmitting(false);
    }
  };

  // Continue after completing the quiz.
  const handleContinueAfterQuiz = () => {
    setQuizMode(false);
    setQuizId(null);
    setQuizPassageId(null);
    setQuizQuestions([]);
    setQuizAnswers([]);
    setQuizResult(null);
    setQuizError("");
    setParagraph("");
    setPassageId(null);
    setStarted(false);
    setError("");
  };

  // Start the student's assigned assessment.
  const handleStartAssessment = async () => {
    if (!userId) {
      setActivityError(
        "Your student account ID is missing. Please log in again."
      );
      return;
    }

    try {
      setLoading(true);
      setActivityError("");

      const response = await apiFetch(
        `${API_URL}/api/students/${userId}/assessment`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || data.error || "Unable to load your assessment."
        );
      }

      if (!data.assessment) {
        setActivityError(
          "You don't have an assigned assessment yet. Please choose Practice Reading or contact your teacher."
        );
        return;
      }

      setAssignedAssessment(data.assessment);
      setAssessmentMode(true);
      setShowActivityModal(false);
      setStarted(false);
      setParagraph(data.assessment.paragraph || "");

      stopSpeech();
    } catch (err) {
      console.error("Load assessment error:", err);

      setActivityError(err.message || "Unable to load your assessment.");
    } finally {
      setLoading(false);
    }
  };

  // Finish and save the assigned assessment as completed.
  const handleFinishAssessment = async () => {
    if (!assignedAssessment?.assignment_id) return;

    try {
      setFinishingAssessment(true);

      const response = await apiFetch(
        `${API_URL}/api/student-assessments/${assignedAssessment.assignment_id}/finish`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            student_id: userId,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || data.error || "Unable to finish your assessment."
        );
      }

      setAssessmentMode(false);
      setAssignedAssessment(null);
      setHasAssessment(false);
      setParagraph("");
      setShowActivityModal(true);
      setActivityError("");
    } catch (err) {
      console.error("Finish assessment error:", err);

      setActivityError(err.message || "Unable to finish your assessment.");
    } finally {
      setFinishingAssessment(false);
    }
  };

  // Save the student's selected teacher.
  const handleTeacherSelection = async () => {
    if (!selectedTeacher) {
      setTeacherError("Please select a teacher first.");
      return;
    }

    if (!userId) {
      setTeacherError(
        "Your account information is missing. Please log in again."
      );
      return;
    }

    try {
      setSavingTeacher(true);
      setTeacherError("");

      const response = await apiFetch(
        `${API_URL}/api/students/${userId}/teacher`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            teacher_id: selectedTeacher,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || data.error || "Failed to assign teacher."
        );
      }

      setShowTeacherModal(false);
      setSelectedTeacher("");
      setTeacherError("");
      setShowActivityModal(true);
    } catch (err) {
      console.error("Teacher selection error:", err);

      setTeacherError(
        err.message || "Something went wrong while saving your teacher."
      );
    } finally {
      setSavingTeacher(false);
    }
  };

  // Sort by grade level (7, 8, 9, ...), then section name, then teacher name.
// Teachers without a grade-section go last.
const sortedTeachers = [...teachers].sort((a, b) => {
  const first = parseSection(a.section);
  const second = parseSection(b.section);

  if (first.grade === null && second.grade !== null) return 1;
  if (second.grade === null && first.grade !== null) return -1;
  if (first.grade !== second.grade) return first.grade - second.grade;

  return (
    first.name.localeCompare(second.name) ||
    (a.full_name || "").localeCompare(b.full_name || "")
  );
});

// Group them by grade level for the dropdown
const teacherGroups = [];

sortedTeachers.forEach((teacher) => {
  const { grade } = parseSection(teacher.section);
  const label = grade === null ? "No section yet" : `Grade ${grade}`;

  let group = teacherGroups.find((item) => item.label === label);

  if (!group) {
    group = { label, teachers: [] };
    teacherGroups.push(group);
  }

  group.teachers.push(teacher);
});

const chosenTeacher = teachers.find(
  (teacher) => String(teacher.user_id) === String(selectedTeacher)
);

  return (
    <div className="reading-page">
      <Header
        title="Reading Practice"
        onLogout={onLogout}
      />

      <main className="reading-content">
        <div className="welcome">
          <h2>
            Welcome,{" "}
            {user?.first_name || user?.name || "Student"}!
          </h2>

          <p>Practice your reading by choosing a difficulty level.</p>
        </div>

        {quizMode ? (
          <div className="reading-card reading-quiz-card">
            
          
            
            <div className="reading-title">
              <span>Reading Comprehension</span>
              <h2>10-Question Quiz</h2>
            </div>

            {quizResult ? (
              <div className="reading-quiz-result">
                <h2>Your Score</h2>

                <strong>
                  {quizResult.score} / {quizResult.total_questions}
                </strong>

                <p>You have completed the reading quiz.</p>

                <button
                  type="button"
                  className="start-button"
                  onClick={handleContinueAfterQuiz}
                >
                  Continue
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmitQuiz}
                className="reading-quiz-form"
              >
                {quizQuestions.map((item, index) => (
                  <div
                    className="reading-quiz-question"
                    key={item.question_number || index}
                  >
                    <h3>
                      {index + 1}. {item.question}
                    </h3>

                    <div className="reading-quiz-options">
                      {item.options.map((option, optionIndex) => (
                        <label key={optionIndex}>
                          <input
                            type="radio"
                            name={`reading-question-${index}`}
                            checked={quizAnswers[index] === optionIndex}
                            onChange={() =>
                              setQuizAnswers((current) =>
                                current.map((answer, answerIndex) =>
                                  answerIndex === index
                                    ? optionIndex
                                    : answer
                                )
                              )
                            }
                          />

                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}

                {quizError && (
                  <p className="error-message">{quizError}</p>
                )}

                <div className="reading-actions">
                  <button
                    type="submit"
                    className="start-button"
                    disabled={quizSubmitting}
                  >
                    {quizSubmitting ? "Submitting..." : "Submit Quiz"}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : assessmentMode ? (
          <div className="reading-card assessment-card">
            <div className="reading-title">
              <span>Assessment</span>
              <h2>
                {assignedAssessment?.title || "Reading Assessment"}
              </h2>
            </div>

            <div className="paragraph assessment-paragraph">
              {assignedAssessment?.paragraph}
            </div>



            <div className="reading-actions">
              <button
                className="start-button"
                onClick={handleFinishAssessment}
                disabled={finishingAssessment}
              >
                {finishingAssessment ? "Finishing..." : "Finish"}
              </button>
            </div>
          </div>
        ) : !started ? (
          <div className="reading-card">
            <h2>
              <div className="circle-icon-reading">
                <Settings />
              </div>{" "}
              Choose Difficulty
            </h2>

            <div className="difficulty-buttons">
              {[
                { level: "Easy", icon: <SignalLow size={18} /> },
                { level: "Medium", icon: <SignalMedium size={18} /> },
                { level: "Hard", icon: <SignalHigh size={18} /> },
              ].map(({ level, icon }) => (
                <button
                  key={level}
                  className={difficulty === level ? "selected" : ""}
                  onClick={() => setDifficulty(level)}
                  disabled={loading || showTeacherModal}
                >
                  &#x20;
                  {icon}
                  {level}
                </button>
              ))}
            </div>

            <p className="selected-difficulty">
              Selected: <strong>{difficulty}</strong>
            </p>

            {error && <p className="error-message">{error}</p>}

            <button
              className="start-button"
              onClick={startReading}
              disabled={loading || showTeacherModal}
            >
              {loading ? "Generating..." : "Start Reading"}
              <ArrowRight />
            </button>
          </div>
        ) : (
          <div className="reading-card reading-card-passage">

               <button
      type="button"
      className="cancel-reading"
      onClick={handleCancelReading}
      disabled={quizLoading}
    >
      Cancel Reading
    </button>
            
            <div className="reading-title">
              <span>{difficulty}</span>
              <h2>Reading Passage</h2>
            </div>

            <div className="speed-button">
              <span>Speed:</span>

              <button
                className={`speed-tap ${speed === 0.6 ? "active" : ""}`}
                onClick={() => changeSpeed(0.6)}
              >
               <Snail size={15}></Snail> Slow
              </button>

              <button
                className={`speed-tap ${speed === 1.0 ? "active" : ""}`}
                onClick={() => changeSpeed(1.0)}
              >
                <Turtle size={15}></Turtle> Normal
              </button>

              <button
                className={`speed-tap ${speed === 1.5 ? "active" : ""}`}
                onClick={() => changeSpeed(1.5)}
              >
                <Rabbit size={15}></Rabbit> Fast
              </button>
            </div>

            <div className="paragraph">
              {words.map((word, index) => (
                <span
                  key={index}
                  className={`clickable-word ${
                    activeWord === index ? "active" : ""
                  }`}
                  onClick={() => handleWordClick(word, index)}
                >
                  {word}{" "}
                </span>
              ))}
            </div>

    {wordInfo && (
  <div className="word-popup" role="dialog" aria-label="Word pronunciation">
    <button
      type="button"
      className="word-popup-close"
      onClick={() => setWordInfo(null)}
      aria-label="Close"
    >
      <X size={16} />
    </button>

    <h3>{wordInfo.word}</h3>

    {wordInfo.phonetic && (
      <p className="word-popup-phonetic">{wordInfo.phonetic}</p>
    )}

   {wordInfo.notFound && (
  <p className="word-popup-muted">Press "Hear it again" to listen.</p>
)}

{wordInfo.help === "error" && (
  <p className="word-popup-muted">
    Hindi makuha ang kahulugan ngayon. Subukan ulit mamaya.
  </p>
)}

{wordInfo.help === "loading" && (
  <p className="word-popup-muted">Hinahanap ang kahulugan...</p>
)}

{wordInfo.help && typeof wordInfo.help === "object" && (
  <div className="word-popup-help">
    <p className="word-popup-translation">
      <span>Sa Filipino:</span> <strong>{wordInfo.help.filipino}</strong>
    </p>
    <p className="word-popup-meaning">{wordInfo.help.meaning}</p>
  </div>
)}

    <button
      type="button"
      className="word-popup-play"
      onClick={playWordAudio}
    >
      <Play size={15} /> Hear it again
    </button>
  </div>
)}

            {error && <p className="error-message">{error}</p>}

            {error && <p className="error-message">{error}</p>}

            <div className="reading-actions">
              {speaking ? (
                <button className="read-button" onClick={stopSpeech}>
                  <Ban size={15}> </Ban> Stop
                </button>
              ) : (
                <button className="read-button" onClick={speakAll}>
                  <Play size={15}> </Play> Listen
                </button>
              )}

              <button
                className="start-button"
                onClick={handleFinishReading}
                disabled={quizLoading || loading}
              >
                {quizLoading ? "Preparing Quiz..." : "Finish Reading"}
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Activity selection modal */}
      {showActivityModal && !showTeacherModal && (
        <div className="teacher-modal-overlay">
          <div
            className="teacher-modal activity-modal"
            role="dialog"
            aria-modal="true"
          >
            <h2>Choose Your Activity</h2>

            <p>
              Would you like to practice reading or take your assessment?
            </p>

            {activityError && (
              <p className="teacher-modal-error">{activityError}</p>
            )}

            <button
              type="button"
              onClick={() => {
                setActivityError("");
                setShowActivityModal(false);
                setAssessmentMode(false);
              }}
            >
              Practice Reading
            </button>

            <button
  type="button"
  className="has-dot"
  onClick={handleStartAssessment}
  disabled={loading}
>
  {loading ? "Loading..." : "Assessment"}
  {hasAssessment && (
    <span className="notif-dot" title="You have an assigned assessment" />
  )}
</button>
          </div>
        </div>
      )}

     {/* Teacher assignment modal */}
{showTeacherModal && (
  <div className="teacher-modal-overlay">
    <div
      className="teacher-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-modal-title"
    >
      <h2 id="teacher-modal-title">Select Your Teacher</h2>

      <p>
        You don't have an assigned teacher yet. Please choose your grade
        level and section to find your teacher.
      </p>

      <select
        value={selectedTeacher}
        onChange={(event) => setSelectedTeacher(event.target.value)}
        disabled={savingTeacher}
      >
        <option value="">-- Choose your teacher --</option>

        {teacherGroups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.teachers.map((teacher) => {
              const { grade, name } = parseSection(teacher.section);

              return (
               <option key={teacher.user_id} value={teacher.user_id}>
                {teacher.section
                  ? `${teacher.section} | ${teacher.full_name}`
                  : `${teacher.full_name} (no section yet)`}
              </option>
              );
            })}
          </optgroup>
        ))}
      </select>

      {chosenTeacher && (
        <div className="teacher-choice-summary">
          <span>
            Grade:{" "}
            <strong>
              {parseSection(chosenTeacher.section).grade ?? "—"}
            </strong>
          </span>
          <span>
            Section:{" "}
            <strong>{parseSection(chosenTeacher.section).name || "—"}</strong>
          </span>
          <span>
            Teacher: <strong>{chosenTeacher.full_name}</strong>
          </span>
        </div>
      )}

      {teacherError && (
        <p className="teacher-modal-error">{teacherError}</p>
      )}

      <button
        onClick={handleTeacherSelection}
        disabled={savingTeacher || teachers.length === 0}
      >
        {savingTeacher ? "Saving..." : "Confirm Teacher"}
      </button>
    </div>
  </div>
)}
    </div>
  );
}

export default Reading;