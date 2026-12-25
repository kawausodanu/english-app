const engine = window.speechSynthesis;
export const speechSupported = Boolean(engine && window.SpeechSynthesisUtterance);
let playing;

if (speechSupported) engine.getVoices();

function setPlaying(button, isPlaying) {
  button.setAttribute("aria-pressed", String(isPlaying));
  button.querySelector("use").setAttribute("href", isPlaying ? "#icon-stop" : "#icon-audio");
}

export function stopSpeech() {
  if (!playing) return;
  const { button } = playing;
  playing = undefined;
  setPlaying(button, false);
  engine.cancel();
}

export function playSpeech(text, language, rate, button, onError) {
  const sameButton = playing?.button === button;
  stopSpeech();
  if (sameButton || !speechSupported) return;

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language;
  utterance.rate = rate;
  // iPhoneなどでは音声一覧の準備に時間がかかるので、タップのたびに確認する。
  const voices = engine.getVoices().filter((voice) =>
    voice.lang.toLowerCase().replace("_", "-") === language.toLowerCase()
  );
  const voice = voices.find((item) => item.localService) ?? voices[0];
  if (voice) utterance.voice = voice;

  function finish(event) {
    if (playing?.utterance !== utterance) return;
    playing = undefined;
    setPlaying(button, false);
    if (event.error && event.error !== "interrupted" && event.error !== "canceled") onError();
  }

  utterance.onend = finish;
  utterance.onerror = finish;
  playing = { button, utterance };
  setPlaying(button, true);
  try {
    // Safariのユーザー操作要件に合わせ、タップの処理内で直接再生する。
    engine.speak(utterance);
  } catch {
    playing = undefined;
    setPlaying(button, false);
    onError();
  }
}
